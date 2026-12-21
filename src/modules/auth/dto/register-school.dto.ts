import { Type } from 'class-transformer';
import { IsDefined, IsObject, ValidateNested } from 'class-validator';
import { RegisterDto } from './register.dto';
import { CreateSchoolDto } from '../../schools/dto/create-school.dto';

// A new account and the school it will run, created together.
export class RegisterSchoolDto extends RegisterDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CreateSchoolDto)
  school!: CreateSchoolDto;
}
