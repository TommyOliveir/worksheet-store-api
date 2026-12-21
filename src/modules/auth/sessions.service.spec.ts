import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { SessionsService } from './sessions.service';
import { PrismaService } from '../../prisma/prisma.service';

function setup(rows: unknown[] = [], updatedCount = 1) {
  const prisma = {
    session: {
      findMany: vi.fn().mockResolvedValue(rows),
      updateMany: vi.fn().mockResolvedValue({ count: updatedCount }),
    },
  };
  const service = new SessionsService(prisma as unknown as PrismaService);
  return { prisma, service };
}

function row(id: string, createdAt: string, refreshedAt: string | null) {
  return {
    id,
    userAgent: 'UA',
    ipAddress: '203.0.113.7',
    createdAt: new Date(createdAt),
    refreshedAt: refreshedAt ? new Date(refreshedAt) : null,
  };
}

describe('SessionsService.listActive', () => {
  it('should query only the live sessions of the user, without token hashes', async () => {
    const { prisma, service } = setup();

    await service.listActive('user-1', 'current');

    const [query] = prisma.session.findMany.mock.calls[0];
    expect(query.where).toEqual({
      userId: 'user-1',
      revokedAt: null,
      expiresAt: { gt: expect.any(Date) },
    });
    expect(query.select).not.toHaveProperty('refreshTokenHash');
  });

  it('should put the current session first, then the most recently active', async () => {
    const { service } = setup([
      row('old', '2026-12-01T00:00:00Z', null),
      row('current', '2026-12-02T00:00:00Z', null),
      row('recent', '2026-12-01T00:00:00Z', '2026-12-20T00:00:00Z'),
    ]);

    const sessions = await service.listActive('user-1', 'current');

    expect(sessions.map((s) => [s.id, s.current])).toEqual([
      ['current', true],
      ['recent', false],
      ['old', false],
    ]);
  });

  it('should fall back to the creation time when a session never refreshed', async () => {
    const { service } = setup([row('s1', '2026-12-01T00:00:00Z', null)]);

    const [session] = await service.listActive('user-1', 'other');

    expect(session.lastActiveAt).toEqual(new Date('2026-12-01T00:00:00Z'));
    expect(session).not.toHaveProperty('refreshedAt');
  });
});

describe('SessionsService.revoke', () => {
  it('should revoke only a live session that belongs to the user', async () => {
    const { prisma, service } = setup();

    await service.revoke('user-1', 'session-2');

    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'session-2',
        userId: 'user-1',
        revokedAt: null,
        expiresAt: { gt: expect.any(Date) },
      },
      data: { revokedAt: expect.any(Date), refreshTokenHash: null },
    });
  });

  it('should answer 404 for a session of another user or one already ended', async () => {
    const { service } = setup([], 0);

    await expect(service.revoke('user-1', 'foreign')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('SessionsService.revokeAll', () => {
  it('should keep the given session and revoke the others', async () => {
    const { prisma, service } = setup();

    await service.revokeAll('user-1', 'current');

    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null, id: { not: 'current' } },
      data: { revokedAt: expect.any(Date), refreshTokenHash: null },
    });
  });

  it('should revoke every session when none is kept', async () => {
    const { prisma, service } = setup();

    await service.revokeAll('user-1');

    const [update] = prisma.session.updateMany.mock.calls[0];
    expect(update.where).toEqual({ userId: 'user-1', revokedAt: null });
  });
});
