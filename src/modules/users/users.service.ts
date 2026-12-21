import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { Role, SchoolRole, User } from '@prisma/client';

// What a deleted account keeps: nothing that identifies the person. The email
// stays unique (the column requires it) and can never receive mail (.invalid
// is a reserved TLD), so the address is free to sign up with again.
function anonymizedUser(userId: string) {
  return {
    email: `deleted+${userId}@deleted.invalid`,
    fullName: 'Deleted user',
    password: null,
    googleId: null,
    emailVerifiedAt: null,
    deletedAt: new Date(),
  };
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findProfile(id: string): Promise<Omit<User, 'password'>> {
    const user = await this.prisma.user.findUnique({
      where: { id },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password: _, ...result } = user;
    return result;
  }

  // Anonymizes the account rather than deleting the row: orders reference it
  // and are kept as purchase records. Sessions and email links go entirely.
  // 403 rather than 401 for a failed check, since the client reads a 401 as
  // a lost session and would sign the user out.
  async deleteAccount(userId: string, dto: DeleteAccountDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { schoolMembership: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // A teacher's worksheets and an admin's role need someone to decide what
    // happens to them; that is not a self-service action.
    if (user.role !== Role.BUYER) {
      throw new ForbiddenException(
        'Teacher and admin accounts cannot be deleted here. Please contact support.',
      );
    }

    // The school would be left with nobody to run it.
    if (user.schoolMembership?.role === SchoolRole.ADMIN) {
      throw new ForbiddenException(
        'School admin accounts cannot be deleted here. Please contact support.',
      );
    }

    if (dto.confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new ForbiddenException("The email doesn't match this account");
    }

    if (user.password) {
      const isPasswordValid =
        dto.password !== undefined &&
        (await bcrypt.compare(dto.password, user.password));

      if (!isPasswordValid) {
        throw new ForbiddenException('Password is incorrect');
      }
    }

    await this.prisma.$transaction([
      this.prisma.session.deleteMany({ where: { userId } }),
      this.prisma.authToken.deleteMany({ where: { userId } }),
      this.prisma.user.update({
        where: { id: userId },
        data: anonymizedUser(userId),
      }),
    ]);
  }

  async updateProfile(
    id: string,
    dto: UpdateUserDto,
  ): Promise<Omit<User, 'password'>> {
    const user = await this.prisma.user.update({
      where: { id },
      data: dto,
    });

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password: _, ...result } = user;
    return result;
  }
}
