import { Injectable, NotFoundException } from '@nestjs/common';
import { AuthTokenType, User } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { AuthTokenService } from './auth-token.service';

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: AuthTokenService,
    private readonly mail: MailService,
  ) {}

  // Emails a fresh link; the previous one stops working.
  async sendLink(user: Pick<User, 'id' | 'email'>): Promise<void> {
    const token = await this.tokens.issue(
      user.id,
      AuthTokenType.EMAIL_VERIFICATION,
      VERIFICATION_TTL_MS,
    );
    await this.mail.sendVerificationEmail(user.email, token);
  }

  // "Resend the email" for a signed-in user. Already verified: nothing to do.
  async resend(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.emailVerifiedAt) {
      return;
    }

    await this.sendLink(user);
  }

  async verify(token: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const userId = await this.tokens.consume(
        token,
        AuthTokenType.EMAIL_VERIFICATION,
        tx,
      );
      // updateMany keeps the first verification time if it is already set.
      await tx.user.updateMany({
        where: { id: userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: new Date() },
      });
    });
  }
}
