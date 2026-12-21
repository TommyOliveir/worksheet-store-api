import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AuthTokenType } from '@prisma/client';
import { EmailVerificationService } from './email-verification.service';
import { AuthTokenService } from './auth-token.service';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../../prisma/prisma.service';

function setup(user: unknown = null) {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(user),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
  const tokens = {
    issue: vi.fn().mockResolvedValue('raw-token'),
    consume: vi.fn().mockResolvedValue('user-1'),
  };
  const mail = { sendVerificationEmail: vi.fn().mockResolvedValue(undefined) };
  const service = new EmailVerificationService(
    prisma as unknown as PrismaService,
    tokens as unknown as AuthTokenService,
    mail as unknown as MailService,
  );
  return { prisma, tokens, mail, service };
}

describe('EmailVerificationService', () => {
  it('should email a 24-hour verification link', async () => {
    const { tokens, mail, service } = setup();

    await service.sendLink({ id: 'user-1', email: 'a@example.com' });

    expect(tokens.issue).toHaveBeenCalledWith(
      'user-1',
      AuthTokenType.EMAIL_VERIFICATION,
      24 * 60 * 60 * 1000,
    );
    expect(mail.sendVerificationEmail).toHaveBeenCalledWith(
      'a@example.com',
      'raw-token',
    );
  });

  it('should resend the link to an unverified user', async () => {
    const { mail, service } = setup({
      id: 'user-1',
      email: 'a@example.com',
      emailVerifiedAt: null,
    });

    await service.resend('user-1');

    expect(mail.sendVerificationEmail).toHaveBeenCalledOnce();
  });

  it('should not send anything to a user who is already verified', async () => {
    const { tokens, mail, service } = setup({
      id: 'user-1',
      email: 'a@example.com',
      emailVerifiedAt: new Date(),
    });

    await service.resend('user-1');

    expect(tokens.issue).not.toHaveBeenCalled();
    expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('should answer 404 when the user no longer exists', async () => {
    const { service } = setup(null);

    await expect(service.resend('gone')).rejects.toThrow(NotFoundException);
  });

  it('should verify the token owner without overwriting an earlier verification', async () => {
    const { prisma, tokens, service } = setup();

    await service.verify('raw-token');

    expect(tokens.consume).toHaveBeenCalledWith(
      'raw-token',
      AuthTokenType.EMAIL_VERIFICATION,
      prisma,
    );
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', emailVerifiedAt: null },
      data: { emailVerifiedAt: expect.any(Date) },
    });
  });

  it('should change nothing when the token is rejected', async () => {
    const { prisma, tokens, service } = setup();
    tokens.consume.mockRejectedValue(new BadRequestException());

    await expect(service.verify('bad')).rejects.toThrow(BadRequestException);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });
});
