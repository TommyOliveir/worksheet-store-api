import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { SchoolMembership, User } from '@prisma/client';
import { UsersService } from './users.service';
import { PrismaService } from '../../prisma/prisma.service';

const buyer: User = {
  id: 'user-1',
  email: 'Buyer@Example.com',
  password: bcrypt.hashSync('correct-password', 4),
  googleId: 'google-sub-1',
  emailVerifiedAt: new Date(),
  deletedAt: null,
  fullName: 'A Buyer',
  role: 'BUYER',
  createdAt: new Date(),
  updatedAt: new Date(),
};

type UserRow = User & {
  schoolMembership?: Pick<SchoolMembership, 'role'> | null;
};

function setup(user: UserRow | null = buyer) {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue(user),
      update: vi.fn().mockReturnValue('user.update'),
    },
    session: { deleteMany: vi.fn().mockReturnValue('session.deleteMany') },
    authToken: { deleteMany: vi.fn().mockReturnValue('authToken.deleteMany') },
    $transaction: vi.fn().mockResolvedValue([]),
  };
  const service = new UsersService(prisma as unknown as PrismaService);
  return { prisma, service };
}

const confirmed = {
  confirmEmail: ' buyer@example.com ',
  password: 'correct-password',
};

describe('UsersService.deleteAccount', () => {
  it('should strip personal data and end every session in one transaction', async () => {
    const { prisma, service } = setup();

    await service.deleteAccount('user-1', confirmed);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: {
        email: 'deleted+user-1@deleted.invalid',
        fullName: 'Deleted user',
        password: null,
        googleId: null,
        emailVerifiedAt: null,
        deletedAt: expect.any(Date),
      },
    });
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(prisma.authToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(prisma.$transaction).toHaveBeenCalledWith([
      'session.deleteMany',
      'authToken.deleteMany',
      'user.update',
    ]);
  });

  it.each([
    [
      'a wrong password',
      { ...confirmed, password: 'wrong' },
      'Password is incorrect',
    ],
    [
      'no password',
      { confirmEmail: confirmed.confirmEmail },
      'Password is incorrect',
    ],
    [
      'another email',
      { ...confirmed, confirmEmail: 'someone@example.com' },
      "The email doesn't match this account",
    ],
  ])(
    'should refuse with %s and change nothing',
    async (_label, dto, message) => {
      const { prisma, service } = setup();

      await expect(service.deleteAccount('user-1', dto)).rejects.toThrow(
        new ForbiddenException(message),
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('should delete a Google-only account with the email alone', async () => {
    const { prisma, service } = setup({ ...buyer, password: null });

    await service.deleteAccount('user-1', { confirmEmail: buyer.email });

    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });

  it.each(['TEACHER', 'ADMIN'] as const)(
    'should refuse to delete a %s account',
    async (role) => {
      const { prisma, service } = setup({ ...buyer, role });

      await expect(service.deleteAccount('user-1', confirmed)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('should refuse to delete the admin of a school', async () => {
    const { prisma, service } = setup({
      ...buyer,
      schoolMembership: { role: 'ADMIN' },
    });

    await expect(service.deleteAccount('user-1', confirmed)).rejects.toThrow(
      new ForbiddenException(
        'School admin accounts cannot be deleted here. Please contact support.',
      ),
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('should delete a teacher of a school', async () => {
    const { prisma, service } = setup({
      ...buyer,
      schoolMembership: { role: 'TEACHER' },
    });

    await service.deleteAccount('user-1', confirmed);

    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });

  it('should answer 404 when the user no longer exists', async () => {
    const { service } = setup(null);

    await expect(service.deleteAccount('gone', confirmed)).rejects.toThrow(
      NotFoundException,
    );
  });
});
