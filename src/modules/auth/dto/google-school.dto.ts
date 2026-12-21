import { Type } from 'class-transformer';
import { IsDefined, IsObject, ValidateNested } from 'class-validator';
import { GoogleLoginDto } from './google-login.dto';
import { CreateSchoolDto } from '../../schools/dto/create-school.dto';

// A Google sign-in and the school the account will run, created together.
export class GoogleSchoolDto extends GoogleLoginDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CreateSchoolDto)
  school!: CreateSchoolDto;
}
