import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
  ConflictException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { RegisterSchoolDto } from './dto/register-school.dto';
import { LoginDto } from './dto/login.dto';
import { Prisma, User } from '@prisma/client';
import { AUTH_CONFIG, AuthConfig } from './auth.config';
import { AuthTokens } from './auth-cookie.service';
import { GoogleLoginDto } from './dto/google-login.dto';
import { GoogleSchoolDto } from './dto/google-school.dto';
import { GoogleIdentity, GoogleTokenVerifier } from './google-token.verifier';
import { hashesMatch, hashToken } from './token-hash.util';
import { EmailVerificationService } from './email-verification.service';
import { SchoolsService } from '../schools/schools.service';

export interface AuthResult {
  user: Omit<User, 'password'>;
  tokens: AuthTokens;
}

// Recorded on the session row so the user can tell their sessions apart.
export interface ClientInfo {
  userAgent?: string;
  ipAddress?: string;
}

// Writes whatever else a sign-up creates (a school), in the same transaction
// as the account.
type WithAccount = (
  tx: Prisma.TransactionClient,
  user: User,
) => Promise<unknown>;

// Thrown when a refresh lost a race with another refresh of the same session,
// typically two tabs whose access tokens expired together. The session is
// fine and the winner's cookies are already in the browser, so the caller must
// not clear them. A 409 rather than a 401 tells the client to simply retry
// its request instead of treating the session as gone.
export class StaleRefreshTokenException extends ConflictException {
  constructor() {
    super('Refresh token was already rotated');
  }
}

// How long after a rotation a mismatching refresh token is still taken for a
// concurrent request rather than a replay of a stolen token.
const REFRESH_REUSE_GRACE_MS = 30_000;

// Compared against when no account matches the email, so a missing user and a
// wrong password take the same time to reject. Without it, response times
// disclose which emails are registered.
const ABSENT_USER_PASSWORD_HASH = bcrypt.hashSync('absent-user', 10);

function withoutPassword(user: User): Omit<User, 'password'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { password: _, ...result } = user;
  return result;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    private readonly googleVerifier: GoogleTokenVerifier,
    private readonly emailVerification: EmailVerificationService,
    private readonly schools: SchoolsService,
  ) {}

  async register(
    dto: RegisterDto,
    client: ClientInfo = {},
  ): Promise<AuthResult> {
    return this.createAccount(dto, client);
  }

  // A new account that runs a new school: the user, the school, its admin
  // membership and the session are written together, so a failure leaves no
  // account without the school it was made for.
  async registerSchool(
    dto: RegisterSchoolDto,
    client: ClientInfo = {},
  ): Promise<AuthResult> {
    const { school, ...account } = dto;
    return this.createAccount(account, client, (tx, user) =>
      this.schools.createForUser(tx, user.id, school),
    );
  }

  async login(dto: LoginDto, client: ClientInfo = {}): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    // An account made through Google sign-in has no password. It is rejected
    // exactly like a missing one, so the response does not disclose which
    // accounts are Google-only.
    if (!user?.password) {
      await bcrypt.compare(dto.password, ABSENT_USER_PASSWORD_HASH);
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.startSession(this.prisma, user, client);

    // Housekeeping only, and nothing depends on the outcome, so a failure
    // here must not cost the user their login.
    await this.pruneExpiredSessions(user.id).catch(() => undefined);

    return { user: withoutPassword(user), tokens };
  }

  // Signs in with a Google ID token, creating the account on first use. The
  // result is the same session and cookies a password login produces.
  async googleLogin(
    dto: GoogleLoginDto,
    client: ClientInfo = {},
  ): Promise<AuthResult> {
    return this.signInWithGoogle(dto, client);
  }

  // Signs in with Google (creating or linking the account as googleLogin
  // does) and creates the school it will run, in one transaction. An account
  // that already belongs to a school gets a 409 and no session.
  async googleRegisterSchool(
    dto: GoogleSchoolDto,
    client: ClientInfo = {},
  ): Promise<AuthResult> {
    const { school, ...login } = dto;
    return this.signInWithGoogle(login, client, (tx, user) =>
      this.schools.createForUser(tx, user.id, school),
    );
  }

  private async signInWithGoogle(
    dto: GoogleLoginDto,
    client: ClientInfo,
    withAccount?: WithAccount,
  ): Promise<AuthResult> {
    const identity = await this.googleVerifier.verify(dto.credential);

    // Linking by email is only safe when Google vouches for the address;
    // otherwise anyone could claim an existing account's email.
    if (!identity.emailVerified) {
      throw new UnauthorizedException('Google account email is not verified');
    }

    let result: AuthResult;
    try {
      result = await this.startGoogleSession(identity, client, withAccount);
    } catch (error) {
      // Two first-time sign-ins for the same Google account can both miss the
      // lookup and race to create it. The loser retries, and then finds the
      // row the winner wrote.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        result = await this.startGoogleSession(identity, client, withAccount);
      } else {
        throw error;
      }
    }

    await this.pruneExpiredSessions(result.user.id).catch(() => undefined);

    return result;
  }

  // Exchanges the session's current refresh token for a new pair. The old
  // refresh token stops working the moment this succeeds.
  async refresh(sessionId: string, refreshToken: string): Promise<AuthResult> {
    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Session is no longer valid');
    }

    const presentedHash = hashToken(refreshToken);

    if (!hashesMatch(session.refreshTokenHash, presentedHash)) {
      const rotatedRecently =
        session.refreshedAt !== null &&
        Date.now() - session.refreshedAt.getTime() < REFRESH_REUSE_GRACE_MS;

      if (rotatedRecently) {
        throw new StaleRefreshTokenException();
      }

      // A token that was already exchanged is being presented again. Either
      // it was stolen and used, or it is being replayed now; there is no
      // telling which copy is the real user's, so the whole session ends.
      await this.revokeSession(sessionId);
      throw new UnauthorizedException('Session is no longer valid');
    }

    const tokens = await this.signTokens(session.user, sessionId);
    const rotated = await this.updateRefreshTokenHash(
      sessionId,
      presentedHash,
      tokens.refreshToken,
    );

    if (!rotated) {
      throw new StaleRefreshTokenException();
    }

    return { user: withoutPassword(session.user), tokens };
  }

  // Swaps in the hash of a newly issued refresh token, but only if the
  // session still holds `previousHash`. Of two refreshes racing with the same
  // token exactly one gets a row back; the other must not hand out tokens.
  async updateRefreshTokenHash(
    sessionId: string,
    previousHash: string,
    refreshToken: string,
  ): Promise<boolean> {
    const { count } = await this.prisma.session.updateMany({
      where: { id: sessionId, refreshTokenHash: previousHash, revokedAt: null },
      data: {
        refreshTokenHash: hashToken(refreshToken),
        refreshedAt: new Date(),
        // Sliding window: an active session lives on, an idle one lapses
        // REFRESH_EXPIRES_IN after its last refresh.
        expiresAt: this.sessionExpiresAt(),
      },
    });

    return count === 1;
  }

  async revokeSession(sessionId: string): Promise<void> {
    // updateMany keeps logout idempotent: revoking a session that is already
    // revoked or no longer there is a no-op rather than an error. The hash is
    // cleared as well so nothing about the row can still be refreshed.
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), refreshTokenHash: null },
    });
  }

  private startGoogleSession(
    identity: GoogleIdentity,
    client: ClientInfo,
    withAccount?: WithAccount,
  ): Promise<AuthResult> {
    // One transaction, as in register: an account must not be created or
    // linked without the session that was the point of the request.
    return this.prisma.$transaction(async (tx) => {
      const user = await this.findOrCreateGoogleUser(tx, identity);
      await withAccount?.(tx, user);
      const tokens = await this.startSession(tx, user, client);
      return { user: withoutPassword(user), tokens };
    });
  }

  private async findOrCreateGoogleUser(
    db: Prisma.TransactionClient,
    { googleId, email, fullName }: GoogleIdentity,
  ): Promise<User> {
    const linked = await db.user.findUnique({ where: { googleId } });
    if (linked) {
      return linked;
    }

    // Emails are stored as typed at signup, while Google reports them in
    // lower case, so the match ignores case.
    const existing = await db.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });

    if (existing) {
      if (existing.googleId) {
        throw new ConflictException(
          'This email is linked to a different Google account',
        );
      }
      // Linking proves ownership of the email the same way a Google sign-up
      // does, so an unverified password account becomes verified.
      return db.user.update({
        where: { id: existing.id },
        data: {
          googleId,
          emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
        },
      });
    }

    // As in register, the role is left to the schema default (BUYER).
    // Google only hands over verified emails (googleLogin checks), so the
    // address counts as verified from the start.
    return db.user.create({
      data: { email, fullName, googleId, emailVerifiedAt: new Date() },
    });
  }

  private async createAccount(
    dto: RegisterDto,
    client: ClientInfo,
    withAccount?: WithAccount,
  ): Promise<AuthResult> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existing) {
      throw new ConflictException('User with this email already exists');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    let result: AuthResult;
    try {
      // Written together: a session that failed after the user was created
      // would report an error for an account that now exists, and the retry
      // would be rejected as a duplicate email with no way forward.
      result = await this.prisma.$transaction(async (tx) => {
        // `role` is deliberately not read from the request. It defaults to
        // BUYER in the schema, so signup cannot be used to mint an ADMIN.
        const user = await tx.user.create({
          data: {
            email: dto.email,
            password: hashedPassword,
            fullName: dto.fullName,
          },
        });

        await withAccount?.(tx, user);
        const tokens = await this.startSession(tx, user, client);
        return { user: withoutPassword(user), tokens };
      });
    } catch (error) {
      // Two concurrent signups for the same email both clear the check above;
      // the unique index decides, and the loser reports the same conflict.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('User with this email already exists');
      }

      throw error;
    }

    // After the commit: the email carries a token for the saved account.
    await this.sendVerificationLink(result.user);
    return result;
  }

  // The account exists either way, so a failed email doesn't fail sign-up:
  // it is logged, and the user can ask for another one from the banner.
  private async sendVerificationLink(user: Pick<User, 'id' | 'email'>) {
    try {
      await this.emailVerification.sendLink(user);
    } catch {
      this.logger.warn(`Verification email not sent for new user ${user.id}`);
    }
  }

  private async startSession(
    db: Prisma.TransactionClient,
    user: User,
    client: ClientInfo,
  ): Promise<AuthTokens> {
    // The id is chosen here rather than by the database so the tokens, which
    // carry it, can be signed before the row is written, and the row is then
    // created with its refresh-token hash in a single insert.
    const sessionId = randomUUID();
    const tokens = await this.signTokens(user, sessionId);

    await db.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        expiresAt: this.sessionExpiresAt(),
        userAgent: client.userAgent,
        ipAddress: client.ipAddress,
        refreshTokenHash: hashToken(tokens.refreshToken),
      },
    });

    return tokens;
  }

  private async signTokens(user: User, sessionId: string): Promise<AuthTokens> {
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { sub: user.id, email: user.email, sid: sessionId },
        {
          secret: this.config.accessSecret,
          expiresIn: this.config.accessTtlSeconds,
        },
      ),
      // `jti` makes every refresh token unique. Without it two refreshes in
      // the same second would produce identical tokens, and the one already
      // used would still match the stored hash.
      this.jwtService.signAsync(
        { sub: user.id, sid: sessionId, jti: randomUUID() },
        {
          secret: this.config.refreshSecret,
          expiresIn: this.config.refreshTtlSeconds,
        },
      ),
    ]);

    return { accessToken, refreshToken };
  }

  private sessionExpiresAt(): Date {
    return new Date(Date.now() + this.config.refreshTtlSeconds * 1000);
  }

  private async pruneExpiredSessions(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({
      where: { userId, expiresAt: { lt: new Date() } },
    });
  }
}
