import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { Response } from 'express';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { AuthCookieService } from './auth-cookie.service';

function setup() {
  const sessionsService = {
    listActive: vi.fn().mockResolvedValue([]),
    revoke: vi.fn().mockResolvedValue(undefined),
    revokeAll: vi.fn().mockResolvedValue(undefined),
  };
  const authCookies = { clearAuthCookies: vi.fn() };
  const controller = new SessionsController(
    sessionsService as unknown as SessionsService,
    authCookies as unknown as AuthCookieService,
  );
  const res = {} as Response;
  return { controller, sessionsService, authCookies, res };
}

describe('SessionsController', () => {
  it('should keep this browser signed in when it revokes another session', async () => {
    const { controller, sessionsService, authCookies, res } = setup();

    await controller.revokeSession('user-1', 'current', 'other', res);

    expect(sessionsService.revoke).toHaveBeenCalledWith('user-1', 'other');
    expect(authCookies.clearAuthCookies).not.toHaveBeenCalled();
  });

  it('should clear the cookies when it revokes its own session', async () => {
    const { controller, authCookies, res } = setup();

    await controller.revokeSession('user-1', 'current', 'current', res);

    expect(authCookies.clearAuthCookies).toHaveBeenCalledWith(res);
  });

  it('should keep the cookies when the session to revoke is not found', async () => {
    const { controller, sessionsService, authCookies, res } = setup();
    sessionsService.revoke.mockRejectedValue(new NotFoundException());

    await expect(
      controller.revokeSession('user-1', 'current', 'current', res),
    ).rejects.toThrow(NotFoundException);
    expect(authCookies.clearAuthCookies).not.toHaveBeenCalled();
  });

  it('should keep the current session when signing out other devices', async () => {
    const { controller, sessionsService } = setup();

    await controller.revokeOtherSessions('user-1', 'current');

    expect(sessionsService.revokeAll).toHaveBeenCalledWith('user-1', 'current');
  });

  it('should revoke every session and clear the cookies on logout-all', async () => {
    const { controller, sessionsService, authCookies, res } = setup();

    await controller.logoutAll('user-1', res);

    expect(sessionsService.revokeAll).toHaveBeenCalledWith('user-1');
    expect(authCookies.clearAuthCookies).toHaveBeenCalledWith(res);
  });
});
