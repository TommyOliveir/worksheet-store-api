import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { AuthTokenType } from '@prisma/client';
import { AuthTokenService } from './auth-token.service';
import { hashToken } from './token-hash.util';
import { PrismaService } from '../../prisma/prisma.service';

function setup(record: unknown = null, updatedCount = 1) {
  const prisma = {
    authToken: {
      findUnique: vi.fn().mockResolvedValue(record),
      updateMany: vi.fn().mockResolvedValue({ count: updatedCount }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockResolvedValue({}),
    },
  };
  const service = new AuthTokenService(prisma as unknown as PrismaService);
  return { prisma, service };
}

function tokenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'token-1',
    userId: 'user-1',
    type: AuthTokenType.PASSWORD_RESET,
    tokenHash: hashToken('raw-token'),
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

describe('AuthTokenService.issue', () => {
  it('should store only the hash of a random URL-safe token', async () => {
    const { prisma, service } = setup();

    const token = await service.issue(
      'user-1',
      AuthTokenType.EMAIL_VERIFICATION,
      60_000,
    );

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [{ data }] = prisma.authToken.create.mock.calls[0];
    expect(data).toMatchObject({
      userId: 'user-1',
      type: AuthTokenType.EMAIL_VERIFICATION,
      tokenHash: hashToken(token),
    });
    expect(JSON.stringify(data)).not.toContain(token);
  });

  it('should drop the unused tokens of the same type first', async () => {
    const { prisma, service } = setup();

    await service.issue('user-1', AuthTokenType.PASSWORD_RESET, 60_000);

    expect(prisma.authToken.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        type: AuthTokenType.PASSWORD_RESET,
        usedAt: null,
      },
    });
  });

  it('should issue a different token every time', async () => {
    const { service } = setup();

    const first = await service.issue('u', AuthTokenType.PASSWORD_RESET, 1);
    const second = await service.issue('u', AuthTokenType.PASSWORD_RESET, 1);

    expect(first).not.toBe(second);
  });
});

describe('AuthTokenService.consume', () => {
  it('should mark a valid token used and return its user', async () => {
    const { prisma, service } = setup(tokenRow());

    await expect(
      service.consume('raw-token', AuthTokenType.PASSWORD_RESET),
    ).resolves.toBe('user-1');
    expect(prisma.authToken.updateMany).toHaveBeenCalledWith({
      where: { id: 'token-1', usedAt: null },
      data: { usedAt: expect.any(Date) },
    });
  });

  it.each([
    ['unknown', null],
    ['expired', tokenRow({ expiresAt: new Date(Date.now() - 1) })],
    ['already used', tokenRow({ usedAt: new Date() })],
    ['of another type', tokenRow({ type: AuthTokenType.EMAIL_VERIFICATION })],
  ])('should reject a token that is %s', async (_label, row) => {
    const { prisma, service } = setup(row);

    await expect(
      service.consume('raw-token', AuthTokenType.PASSWORD_RESET),
    ).rejects.toThrow(
      new BadRequestException('This link is invalid or has expired'),
    );
    expect(prisma.authToken.updateMany).not.toHaveBeenCalled();
  });

  it('should reject the loser of two requests racing with the same token', async () => {
    const { service } = setup(tokenRow(), 0);

    await expect(
      service.consume('raw-token', AuthTokenType.PASSWORD_RESET),
    ).rejects.toThrow(BadRequestException);
  });
});
