import { Injectable, Logger } from '@nestjs/common';
import { AuthTokenType } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { AuthTokenService } from './auth-token.service';

const RESET_TTL_MS = 30 * 60 * 1000;

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: AuthTokenService,
    private readonly mail: MailService,
  ) {}

  // Answers the same way, and about as fast, whether or not the email has an
  // account: the lookup and the email happen after the response, so neither
  // the status nor the timing tells an attacker which emails are registered.
  async requestReset(email: string): Promise<void> {
    this.mail.assertConfigured();

    void this.sendResetLink(email).catch((error: unknown) => {
      this.logger.error(
        'Failed to process a password reset request',
        error instanceof Error ? error.stack : String(error),
      );
    });
  }

  // Sets the new password, verifies the email (the link proved ownership of
  // it) and ends every session, so whoever knew the old password is out.
  async resetPassword(token: string, password: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const userId = await this.tokens.consume(
        token,
        AuthTokenType.PASSWORD_RESET,
        tx,
      );
      // Hashed after the token check, so invalid links cost no bcrypt work.
      const hashedPassword = await bcrypt.hash(password, 10);

      await tx.user.update({
        where: { id: userId },
        data: { password: hashedPassword },
      });
      await tx.user.updateMany({
        where: { id: userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
      // The same change AuthService.revokeSession makes, for every session.
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date(), refreshTokenHash: null },
      });
    });
  }

  private async sendResetLink(email: string): Promise<void> {
    // Emails are stored as typed at signup, so the match ignores case.
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email.trim(), mode: 'insensitive' } },
    });

    if (!user) {
      return;
    }

    const token = await this.tokens.issue(
      user.id,
      AuthTokenType.PASSWORD_RESET,
      RESET_TTL_MS,
    );

    try {
      await this.mail.sendPasswordResetEmail(user.email, token);
    } catch {
      // MailService has logged the provider's error; this adds whose it was.
      this.logger.error(`Password reset email not sent for user ${user.id}`);
    }
  }
}
