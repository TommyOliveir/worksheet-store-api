import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuthTokenType } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PasswordResetService } from './password-reset.service';
import { AuthTokenService } from './auth-token.service';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../../prisma/prisma.service';

function setup(user: unknown = null) {
  const prisma = {
    user: {
      findFirst: vi.fn().mockResolvedValue(user),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    session: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  const tokens = {
    issue: vi.fn().mockResolvedValue('raw-token'),
    consume: vi.fn().mockResolvedValue('user-1'),
  };
  const mail = {
    assertConfigured: vi.fn(),
    sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
  };
  const service = new PasswordResetService(
    prisma as unknown as PrismaService,
    tokens as unknown as AuthTokenService,
    mail as unknown as MailService,
  );
  return { prisma, tokens, mail, service };
}

const account = { id: 'user-1', email: 'A@Example.com' };

describe('PasswordResetService.requestReset', () => {
  it('should email a 30-minute reset link to an existing account', async () => {
    const { prisma, tokens, mail, service } = setup(account);

    await service.requestReset(' a@example.com ');

    await vi.waitFor(() =>
      expect(mail.sendPasswordResetEmail).toHaveBeenCalledWith(
        'A@Example.com',
        'raw-token',
      ),
    );
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { email: { equals: 'a@example.com', mode: 'insensitive' } },
    });
    expect(tokens.issue).toHaveBeenCalledWith(
      'user-1',
      AuthTokenType.PASSWORD_RESET,
      30 * 60 * 1000,
    );
  });

  it('should answer the same way for an unknown email and send nothing', async () => {
    const { prisma, tokens, mail, service } = setup(null);

    await expect(service.requestReset('nobody@example.com')).resolves.toBe(
      undefined,
    );

    await vi.waitFor(() => expect(prisma.user.findFirst).toHaveBeenCalled());
    expect(tokens.issue).not.toHaveBeenCalled();
    expect(mail.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('should not fail the request when the email cannot be sent', async () => {
    const { mail, service } = setup(account);
    mail.sendPasswordResetEmail.mockRejectedValue(
      new ServiceUnavailableException(),
    );

    await expect(service.requestReset('a@example.com')).resolves.toBe(
      undefined,
    );
    await vi.waitFor(() =>
      expect(mail.sendPasswordResetEmail).toHaveBeenCalled(),
    );
  });

  it('should answer 503 for every email when no mail provider is configured', async () => {
    const { prisma, mail, service } = setup(account);
    mail.assertConfigured.mockImplementation(() => {
      throw new ServiceUnavailableException();
    });

    await expect(service.requestReset('a@example.com')).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });
});

describe('PasswordResetService.resetPassword', () => {
  it('should set the new password, verify the email and end every session', async () => {
    const { prisma, tokens, service } = setup();

    await service.resetPassword('raw-token', 'new-password');

    expect(tokens.consume).toHaveBeenCalledWith(
      'raw-token',
      AuthTokenType.PASSWORD_RESET,
      prisma,
    );
    const [{ where, data }] = prisma.user.update.mock.calls[0];
    expect(where).toEqual({ id: 'user-1' });
    expect(await bcrypt.compare('new-password', data.password)).toBe(true);
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', emailVerifiedAt: null },
      data: { emailVerifiedAt: expect.any(Date) },
    });
    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date), refreshTokenHash: null },
    });
  });

  it('should change nothing when the link is invalid', async () => {
    const { prisma, tokens, service } = setup();
    tokens.consume.mockRejectedValue(new BadRequestException());

    await expect(
      service.resetPassword('bad-token', 'new-password'),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.session.updateMany).not.toHaveBeenCalled();
  });
});
