import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AuthTokenType, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { hashToken } from './token-hash.util';

// 256 bits: far beyond guessing, and short enough for a URL.
const TOKEN_BYTES = 32;

// Single-use tokens for the links sent by email.
@Injectable()
export class AuthTokenService {
  private readonly logger = new Logger(AuthTokenService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Returns the raw token for the email; only its hash is stored. Any unused
  // token of the same type is dropped, so only the newest link works.
  async issue(
    userId: string,
    type: AuthTokenType,
    ttlMs: number,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<string> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');

    await db.authToken.deleteMany({ where: { userId, type, usedAt: null } });
    await db.authToken.create({
      data: {
        userId,
        type,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + ttlMs),
      },
    });

    return token;
  }

  // Marks the token used and returns its user's id. Unknown, expired, used
  // and wrong-type tokens get the same 400, so the answer reveals nothing.
  async consume(
    token: string,
    type: AuthTokenType,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<string> {
    const record = await db.authToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });

    if (
      !record ||
      record.type !== type ||
      record.usedAt ||
      record.expiresAt <= new Date()
    ) {
      throw invalidLink();
    }

    // Conditional on still being unused, so of two requests racing with the
    // same link only one gets through.
    const { count } = await db.authToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    if (count === 0) {
      throw invalidLink();
    }

    return record.userId;
  }

  // Used tokens are kept until they expire, then swept with the rest.
  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async pruneExpiredTokens(): Promise<number> {
    try {
      const { count } = await this.prisma.authToken.deleteMany({
        where: { expiresAt: { lt: new Date() } },
      });
      this.logger.log(`Pruned ${count} expired auth token(s)`);
      return count;
    } catch (error) {
      // A failed sweep is retried tomorrow; it must not crash the app.
      this.logger.error('Failed to prune expired auth tokens', error);
      return 0;
    }
  }
}

function invalidLink(): BadRequestException {
  return new BadRequestException('This link is invalid or has expired');
}
