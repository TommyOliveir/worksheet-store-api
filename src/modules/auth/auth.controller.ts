import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { User } from '@prisma/client';
import {
  AuthService,
  AuthResult,
  ClientInfo,
  StaleRefreshTokenException,
} from './auth.service';
import { AuthCookieService } from './auth-cookie.service';
import { RegisterDto } from './dto/register.dto';
import { RegisterSchoolDto } from './dto/register-school.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { GoogleSchoolDto } from './dto/google-school.dto';
import { RefreshTokenContext } from './strategies/jwt-refresh.strategy';
import { Public } from '../../common/decorators/public.decorator';
import { GetSessionId } from '../../common/decorators/get-session-id.decorator';
import { GetClientInfo } from '../../common/decorators/get-client-info.decorator';
import { JwtRefreshGuard } from '../../common/guards/jwt-refresh.guard';
import { EmailThrottleGuard } from '../../common/guards/email-throttle.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { EmailVerificationService } from './email-verification.service';
import { PasswordResetService } from './password-reset.service';
import { EmailTokenDto } from './dto/email-token.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { CREDENTIALS_THROTTLE } from './auth-throttle.constants';

// Tokens travel only as httpOnly cookies; the body carries the user alone.
export interface AuthResponse {
  user: Omit<User, 'password'>;
}

// Each resend is an email out of our sending quota and into the user's inbox.
const RESEND_VERIFICATION_THROTTLE = {
  default: { limit: 3, ttl: 60 * 60_000 },
};

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authCookies: AuthCookieService,
    private readonly emailVerification: EmailVerificationService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.authService.register(dto, client));
  }

  // Signing up as a school: the account and the school in one request. A
  // signed-in user adds a school with POST /schools instead.
  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @Post('register-school')
  async registerSchool(
    @Body() dto: RegisterSchoolDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(
      res,
      await this.authService.registerSchool(dto, client),
    );
  }

  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @UseGuards(EmailThrottleGuard)
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.authService.login(dto, client));
  }

  // The browser gets an ID token from Google Identity Services and posts it
  // here; the API verifies it and starts an ordinary cookie session.
  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('google')
  async google(
    @Body() dto: GoogleLoginDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.authService.googleLogin(dto, client));
  }

  // Signing up as a school with Google: the Google account (created or
  // linked as in /auth/google) and its school in one request.
  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @Post('google-school')
  async googleSchool(
    @Body() dto: GoogleSchoolDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(
      res,
      await this.authService.googleRegisterSchool(dto, client),
    );
  }

  // @Public() because the access token is expected to have expired by the
  // time this is called; JwtRefreshGuard checks the refresh token instead.
  @Public()
  @UseGuards(JwtRefreshGuard)
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(
    @Req() req: Request & { user: RefreshTokenContext },
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { sessionId, refreshToken } = req.user;

    try {
      return this.respond(
        res,
        await this.authService.refresh(sessionId, refreshToken),
      );
    } catch (error) {
      // A lost race leaves the winning request's fresh cookies in the
      // browser; clearing here would delete those and sign the user out.
      if (!(error instanceof StaleRefreshTokenException)) {
        this.authCookies.clearAuthCookies(res);
      }
      throw error;
    }
  }

  // Deliberately not @Public(): the guard has to resolve the session before
  // the handler can revoke it. A caller whose access token has expired
  // refreshes and retries; one whose session is already gone gets a 401,
  // which the client treats as a completed logout.
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(
    @GetSessionId() sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.revokeSession(sessionId);
    this.authCookies.clearAuthCookies(res);
  }

  // Opened from the emailed link, possibly in a browser with no session.
  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('verify-email')
  async verifyEmail(@Body() dto: EmailTokenDto): Promise<void> {
    await this.emailVerification.verify(dto.token);
  }

  @Throttle(RESEND_VERIFICATION_THROTTLE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('resend-verification')
  async resendVerification(@GetUser('id') userId: string): Promise<void> {
    await this.emailVerification.resend(userId);
  }

  // Always 204, whether or not the email has an account.
  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @UseGuards(EmailThrottleGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto): Promise<void> {
    await this.passwordReset.requestReset(dto.email);
  }

  // Ends every session, this browser's included if it had one, so the user
  // signs in again with the new password.
  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('reset-password')
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.passwordReset.resetPassword(dto.token, dto.password);
    this.authCookies.clearAuthCookies(res);
  }

  private respond(res: Response, { user, tokens }: AuthResult): AuthResponse {
    this.authCookies.setAuthCookies(res, tokens);
    return { user };
  }
}
