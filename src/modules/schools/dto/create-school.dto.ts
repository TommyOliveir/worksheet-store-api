import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  SCHOOL_COUNTRY_MAX_LENGTH,
  SCHOOL_NAME_MAX_LENGTH,
  SELF_SERVE_PLANS,
  SelfServePlan,
} from '../schools.constants';

// Trimmed before validation, so a name of only spaces counts as empty.
function trim({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateSchoolDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SCHOOL_NAME_MAX_LENGTH)
  name!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(SCHOOL_COUNTRY_MAX_LENGTH)
  country?: string;

  // CUSTOM is left out on purpose: it is agreed by contact, not self-serve.
  @IsIn(SELF_SERVE_PLANS)
  plan!: SelfServePlan;
}
