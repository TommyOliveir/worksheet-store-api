import { IsEmail, IsOptional, IsString } from 'class-validator';

export class DeleteAccountDto {
  // Typed by the user to confirm they mean this account.
  @IsEmail()
  confirmEmail!: string;

  // Required when the account has a password; Google-only accounts have none.
  @IsOptional()
  @IsString()
  password?: string;
}
