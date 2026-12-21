import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

// One row of the "where you're signed in" list. Never carries token hashes.
export interface SessionSummary {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  // A session's tokens rotate on every refresh, so the last rotation is the
  // closest thing to "last used" the row records.
  lastActiveAt: Date;
  current: boolean;
}

// What the revoke updates write: the same as AuthService.revokeSession, so a
// revoked session can neither authenticate nor refresh.
function revokedNow() {
  return { revokedAt: new Date(), refreshTokenHash: null };
}

@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  // The user's live sessions, the current one first, then most recent use.
  async listActive(
    userId: string,
    currentSessionId: string,
  ): Promise<SessionSummary[]> {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        refreshedAt: true,
      },
    });

    return sessions
      .map(({ refreshedAt, ...session }) => ({
        ...session,
        lastActiveAt: refreshedAt ?? session.createdAt,
        current: session.id === currentSessionId,
      }))
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          b.lastActiveAt.getTime() - a.lastActiveAt.getTime(),
      );
  }

  // Scoped to the user, so one account cannot revoke another's session; a
  // foreign, unknown or already-ended id all answer the same 404.
  async revoke(userId: string, sessionId: string): Promise<void> {
    const { count } = await this.prisma.session.updateMany({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: revokedNow(),
    });

    if (count === 0) {
      throw new NotFoundException('Session not found');
    }
  }

  // Ends every live session of the user, except `keepSessionId` when given.
  async revokeAll(userId: string, keepSessionId?: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
      },
      data: revokedNow(),
    });
  }
}
