import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  School,
  SchoolPlan,
  SchoolRole,
  SchoolMembership,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateSchoolDto } from './dto/create-school.dto';
import {
  SCHOOL_PLAN_SEATS,
  SCHOOL_TRIAL_DAYS,
  SELF_SERVE_PLANS,
  SelfServePlan,
} from './schools.constants';

const ALREADY_MEMBER = 'You already belong to a school';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SchoolPlanOffer {
  plan: SelfServePlan;
  teacherSeats: number;
  studentSeats: number;
  trialDays: number;
}

interface SeatUsage {
  used: number;
  limit: number;
}

export interface MySchool {
  id: string;
  name: string;
  country: string | null;
  plan: SchoolPlan;
  role: SchoolRole;
  trialEndsAt: Date;
  seats: { teachers: SeatUsage; students: SeatUsage };
}

@Injectable()
export class SchoolsService {
  constructor(private readonly prisma: PrismaService) {}

  listPlans(): SchoolPlanOffer[] {
    return SELF_SERVE_PLANS.map((plan) => ({
      plan,
      ...SCHOOL_PLAN_SEATS[plan],
      trialDays: SCHOOL_TRIAL_DAYS,
    }));
  }

  // For a signed-in user registering a school.
  async create(userId: string, dto: CreateSchoolDto): Promise<MySchool> {
    const membership = await this.prisma.schoolMembership.findUnique({
      where: { userId },
    });
    if (membership) {
      throw new ConflictException(ALREADY_MEMBER);
    }

    await this.createForUser(this.prisma, userId, dto);
    return this.findMine(userId);
  }

  // Takes the database client so sign-up can create the account and its
  // school in one transaction. The school and its admin membership are one
  // nested write, so neither exists without the other.
  async createForUser(
    db: Prisma.TransactionClient,
    userId: string,
    dto: CreateSchoolDto,
  ): Promise<School> {
    try {
      return await db.school.create({
        data: {
          name: dto.name,
          country: dto.country || null,
          plan: dto.plan,
          ...SCHOOL_PLAN_SEATS[dto.plan],
          trialEndsAt: new Date(Date.now() + SCHOOL_TRIAL_DAYS * DAY_MS),
          members: { create: { userId, role: SchoolRole.ADMIN } },
        },
      });
    } catch (error) {
      // Two requests from the same user both passed the membership check;
      // the unique userId decides.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(ALREADY_MEMBER);
      }
      throw error;
    }
  }

  async findMine(userId: string): Promise<MySchool> {
    const membership = await this.prisma.schoolMembership.findUnique({
      where: { userId },
      include: { school: true },
    });

    if (!membership) {
      throw new NotFoundException('You are not a member of a school');
    }

    const [teachers, students] = await Promise.all([
      this.countSeats(membership, SchoolRole.TEACHER),
      this.countSeats(membership, SchoolRole.STUDENT),
    ]);
    const { school } = membership;

    return {
      id: school.id,
      name: school.name,
      country: school.country,
      plan: school.plan,
      role: membership.role,
      trialEndsAt: school.trialEndsAt,
      seats: {
        teachers: { used: teachers, limit: school.teacherSeats },
        students: { used: students, limit: school.studentSeats },
      },
    };
  }

  // Deleted accounts keep their row (orders point at it) but free the seat.
  private countSeats(
    membership: SchoolMembership,
    role: SchoolRole,
  ): Promise<number> {
    return this.prisma.schoolMembership.count({
      where: {
        schoolId: membership.schoolId,
        role,
        user: { deletedAt: null },
      },
    });
  }
}
