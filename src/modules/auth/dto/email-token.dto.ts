import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

// The token from an emailed link. Ours are 43 characters (32 bytes in
// base64url); the cap only stops oversized input before it is hashed.
export class EmailTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  token!: string;
}
