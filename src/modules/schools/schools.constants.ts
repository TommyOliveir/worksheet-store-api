import { SchoolPlan } from '@prisma/client';

interface SeatLimits {
  teacherSeats: number;
  studentSeats: number;
}

// The plans a school can pick when it registers. CUSTOM is agreed by contact,
// so it is not offered here and its seats are set by hand.
export const SELF_SERVE_PLANS = [
  SchoolPlan.SMALL,
  SchoolPlan.STANDARD,
  SchoolPlan.LARGE,
] as const;

export type SelfServePlan = (typeof SELF_SERVE_PLANS)[number];

// Copied onto the school when it is created. The school admin does not take
// a teacher seat.
export const SCHOOL_PLAN_SEATS: Record<SelfServePlan, SeatLimits> = {
  SMALL: { teacherSeats: 3, studentSeats: 50 },
  STANDARD: { teacherSeats: 8, studentSeats: 100 },
  LARGE: { teacherSeats: 20, studentSeats: 300 },
};

export const SCHOOL_TRIAL_DAYS = 30;

// Same name and limit as SCHOOL_NAME_MAX_LENGTH in the UI's
// features/schools/constants/schools.ts.
export const SCHOOL_NAME_MAX_LENGTH = 120;
// Same as SCHOOL_COUNTRY_MAX_LENGTH in the UI's
// features/schools/constants/schools.ts.
export const SCHOOL_COUNTRY_MAX_LENGTH = 80;
