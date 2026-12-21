import { describe, expect, it, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SchoolsService } from './schools.service';
import { PrismaService } from '../../prisma/prisma.service';

const school = {
  id: 'school-1',
  name: 'Hillside Primary',
  country: 'Ireland',
  plan: 'STANDARD' as const,
  teacherSeats: 8,
  studentSeats: 100,
  trialEndsAt: new Date('2027-01-20T00:00:00.000Z'),
  createdAt: new Date(),
  updatedAt: new Date(),
};

const adminMembership = {
  id: 'membership-1',
  schoolId: school.id,
  userId: 'user-1',
  role: 'ADMIN' as const,
  createdAt: new Date(),
  school,
};

function setup() {
  const prisma = {
    school: { create: vi.fn().mockResolvedValue(school) },
    schoolMembership: {
      findUnique: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(0),
    },
  };
  const service = new SchoolsService(prisma as unknown as PrismaService);
  return { prisma, service };
}

const dto = { name: 'Hillside Primary', plan: 'STANDARD' as const };

describe('SchoolsService.listPlans', () => {
  it('should offer only the self-serve plans with their seats and trial', () => {
    const { service } = setup();

    expect(service.listPlans()).toEqual([
      { plan: 'SMALL', teacherSeats: 3, studentSeats: 50, trialDays: 30 },
      { plan: 'STANDARD', teacherSeats: 8, studentSeats: 100, trialDays: 30 },
      { plan: 'LARGE', teacherSeats: 20, studentSeats: 300, trialDays: 30 },
    ]);
  });
});

describe('SchoolsService.createForUser', () => {
  it('should copy the plan seats and make the user the school admin', async () => {
    const { prisma, service } = setup();
    const before = Date.now();

    await service.createForUser(prisma as never, 'user-1', {
      ...dto,
      plan: 'LARGE',
    });

    const [{ data }] = prisma.school.create.mock.calls[0];
    expect(data).toMatchObject({
      name: 'Hillside Primary',
      country: null,
      plan: 'LARGE',
      teacherSeats: 20,
      studentSeats: 300,
      members: { create: { userId: 'user-1', role: 'ADMIN' } },
    });
    const trialMs = data.trialEndsAt.getTime() - before;
    expect(trialMs).toBeGreaterThanOrEqual(30 * 24 * 60 * 60 * 1000);
    expect(trialMs).toBeLessThan(31 * 24 * 60 * 60 * 1000);
  });

  it('should report a concurrent second school for the same user as a conflict', async () => {
    const { prisma, service } = setup();
    prisma.school.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.createForUser(prisma as never, 'user-1', dto),
    ).rejects.toThrow(ConflictException);
  });

  it('should rethrow any other database error', async () => {
    const { prisma, service } = setup();
    prisma.school.create.mockRejectedValue(new Error('connection lost'));

    await expect(
      service.createForUser(prisma as never, 'user-1', dto),
    ).rejects.toThrow('connection lost');
  });
});

describe('SchoolsService.create', () => {
  it('should refuse a user who already belongs to a school', async () => {
    const { prisma, service } = setup();
    prisma.schoolMembership.findUnique.mockResolvedValue(adminMembership);

    await expect(service.create('user-1', dto)).rejects.toThrow(
      new ConflictException('You already belong to a school'),
    );
    expect(prisma.school.create).not.toHaveBeenCalled();
  });

  it('should create the school and return it with its seat usage', async () => {
    const { prisma, service } = setup();
    prisma.schoolMembership.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(adminMembership);

    const mine = await service.create('user-1', dto);

    expect(prisma.school.create).toHaveBeenCalledOnce();
    expect(mine).toMatchObject({ id: 'school-1', role: 'ADMIN' });
  });
});

describe('SchoolsService.findMine', () => {
  it('should answer 404 for a user without a school', async () => {
    const { service } = setup();

    await expect(service.findMine('user-1')).rejects.toThrow(NotFoundException);
  });

  it('should count used seats per role among accounts that still exist', async () => {
    const { prisma, service } = setup();
    prisma.schoolMembership.findUnique.mockResolvedValue(adminMembership);
    prisma.schoolMembership.count
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(37);

    const mine = await service.findMine('user-1');

    expect(mine).toEqual({
      id: 'school-1',
      name: 'Hillside Primary',
      country: 'Ireland',
      plan: 'STANDARD',
      role: 'ADMIN',
      trialEndsAt: school.trialEndsAt,
      seats: {
        teachers: { used: 2, limit: 8 },
        students: { used: 37, limit: 100 },
      },
    });
    expect(prisma.schoolMembership.count).toHaveBeenCalledWith({
      where: {
        schoolId: 'school-1',
        role: 'TEACHER',
        user: { deletedAt: null },
      },
    });
  });
});
