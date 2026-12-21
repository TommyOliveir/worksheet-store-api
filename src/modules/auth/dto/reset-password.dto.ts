import { IsString, MinLength } from 'class-validator';
import { PASSWORD_MIN_LENGTH } from '../password.constants';
import { EmailTokenDto } from './email-token.dto';

export class ResetPasswordDto extends EmailTokenDto {
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  password!: string;
}
