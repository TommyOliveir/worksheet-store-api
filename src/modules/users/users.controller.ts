import {
  Controller,
  Get,
  Patch,
  Delete,
  Body,
  HttpCode,
  HttpStatus,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { AuthCookieService } from '../auth/auth-cookie.service';
import { CREDENTIALS_THROTTLE } from '../auth/auth-throttle.constants';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { User } from '@prisma/client';

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly authCookies: AuthCookieService,
  ) {}

  @Get('me')
  async getProfile(
    @GetUser('id') userId: string,
  ): Promise<Omit<User, 'password'>> {
    return this.usersService.findProfile(userId);
  }

  @Patch('me')
  async updateProfile(
    @GetUser('id') userId: string,
    @Body() dto: UpdateUserDto,
  ): Promise<Omit<User, 'password'>> {
    return this.usersService.updateProfile(userId, dto);
  }

  // Takes the password, so it gets the login route's rate limit.
  @Throttle(CREDENTIALS_THROTTLE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('me')
  async deleteAccount(
    @GetUser('id') userId: string,
    @Body() dto: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.usersService.deleteAccount(userId, dto);
    this.authCookies.clearAuthCookies(res);
  }
}
