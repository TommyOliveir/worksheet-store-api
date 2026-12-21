import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Response } from 'express';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthCookieService } from '../auth/auth-cookie.service';

function setup() {
  const usersService = { deleteAccount: vi.fn().mockResolvedValue(undefined) };
  const authCookies = { clearAuthCookies: vi.fn() };
  const controller = new UsersController(
    usersService as unknown as UsersService,
    authCookies as unknown as AuthCookieService,
  );
  return { controller, usersService, authCookies, res: {} as Response };
}

const dto = { confirmEmail: 'a@example.com', password: 'secret' };

describe('UsersController.deleteAccount', () => {
  it('should sign this browser out once the account is deleted', async () => {
    const { controller, usersService, authCookies, res } = setup();

    await controller.deleteAccount('user-1', dto, res);

    expect(usersService.deleteAccount).toHaveBeenCalledWith('user-1', dto);
    expect(authCookies.clearAuthCookies).toHaveBeenCalledWith(res);
  });

  it('should keep the session when the deletion is refused', async () => {
    const { controller, usersService, authCookies, res } = setup();
    usersService.deleteAccount.mockRejectedValue(new ForbiddenException());

    await expect(controller.deleteAccount('user-1', dto, res)).rejects.toThrow(
      ForbiddenException,
    );
    expect(authCookies.clearAuthCookies).not.toHaveBeenCalled();
  });
});
