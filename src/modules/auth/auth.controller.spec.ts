import { describe, expect, it, vi } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ThrottlerException,
  ThrottlerGuard,
  ThrottlerStorageService,
} from '@nestjs/throttler';
import { AuthController } from './auth.controller';

// The same global throttler app.module.ts registers.
async function createGuard() {
  const guard = new ThrottlerGuard(
    [{ name: 'default', ttl: 60_000, limit: 100 }],
    new ThrottlerStorageService(),
    new Reflector(),
  );
  await guard.onModuleInit();
  return guard;
}

function contextFor(
  handler: (...args: never[]) => unknown,
  ip = '203.0.113.7',
) {
  return {
    getHandler: () => handler,
    getClass: () => AuthController,
    switchToHttp: () => ({
      getRequest: () => ({ ip, headers: {} }),
      getResponse: () => ({ header: vi.fn() }),
    }),
  } as unknown as ExecutionContext;
}

describe('AuthController rate limits', () => {
  it.each([
    'login',
    'register',
    'google',
    'verifyEmail',
    'forgotPassword',
    'resetPassword',
  ] as const)(
    'should allow five %s requests per IP per minute and reject the sixth',
    async (route) => {
      const guard = await createGuard();
      const handler = AuthController.prototype[route];

      for (let i = 0; i < 5; i++) {
        await expect(guard.canActivate(contextFor(handler))).resolves.toBe(
          true,
        );
      }

      await expect(
        guard.canActivate(contextFor(handler)),
      ).rejects.toBeInstanceOf(ThrottlerException);
    },
  );

  it('should allow three verification emails per hour and reject the fourth', async () => {
    const guard = await createGuard();
    const handler = AuthController.prototype.resendVerification;

    for (let i = 0; i < 3; i++) {
      await expect(guard.canActivate(contextFor(handler))).resolves.toBe(true);
    }

    await expect(guard.canActivate(contextFor(handler))).rejects.toBeInstanceOf(
      ThrottlerException,
    );
  });

  it('should count each IP separately', async () => {
    const guard = await createGuard();
    const handler = AuthController.prototype.login;

    for (let i = 0; i < 5; i++) {
      await guard.canActivate(contextFor(handler));
    }

    await expect(
      guard.canActivate(contextFor(handler, '198.51.100.1')),
    ).resolves.toBe(true);
  });

  it('should leave refresh on the general limit', async () => {
    const guard = await createGuard();
    const handler = AuthController.prototype.refresh;

    for (let i = 0; i < 20; i++) {
      await expect(guard.canActivate(contextFor(handler))).resolves.toBe(true);
    }
  });
});
