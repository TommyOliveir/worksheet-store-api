import { describe, expect, it, vi } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { ThrottlerException, ThrottlerStorageService } from '@nestjs/throttler';
import { EmailThrottleGuard } from './email-throttle.guard';

class FakeController {
  login() {}
  forgotPassword() {}
}

function loginContext(body: unknown, handler = FakeController.prototype.login) {
  const res = { header: vi.fn() };
  const context = {
    getClass: () => FakeController,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => ({ body }),
      getResponse: () => res,
    }),
  } as unknown as ExecutionContext;
  return { context, res };
}

async function attempt(guard: EmailThrottleGuard, email: string) {
  return guard.canActivate(loginContext({ email, password: 'x' }).context);
}

describe('EmailThrottleGuard', () => {
  it('should allow ten attempts for one email and block the eleventh', async () => {
    const guard = new EmailThrottleGuard(new ThrottlerStorageService());

    for (let i = 0; i < 10; i++) {
      await expect(attempt(guard, 'a@example.com')).resolves.toBe(true);
    }

    const { context, res } = loginContext({ email: 'a@example.com' });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ThrottlerException,
    );
    expect(res.header).toHaveBeenCalledWith('Retry-After', expect.any(String));
  });

  it('should count an email regardless of case and surrounding spaces', async () => {
    const guard = new EmailThrottleGuard(new ThrottlerStorageService());

    for (let i = 0; i < 10; i++) {
      await attempt(guard, i % 2 ? 'A@Example.com ' : 'a@example.com');
    }

    await expect(attempt(guard, ' A@EXAMPLE.COM')).rejects.toBeInstanceOf(
      ThrottlerException,
    );
  });

  it('should not let one blocked email block another', async () => {
    const guard = new EmailThrottleGuard(new ThrottlerStorageService());

    for (let i = 0; i < 11; i++) {
      await attempt(guard, 'a@example.com').catch(() => undefined);
    }

    await expect(attempt(guard, 'b@example.com')).resolves.toBe(true);
  });

  it('should count each route separately', async () => {
    const guard = new EmailThrottleGuard(new ThrottlerStorageService());

    for (let i = 0; i < 10; i++) {
      await attempt(guard, 'a@example.com');
    }

    await expect(
      guard.canActivate(
        loginContext(
          { email: 'a@example.com' },
          FakeController.prototype.forgotPassword,
        ).context,
      ),
    ).resolves.toBe(true);
  });

  it.each([undefined, null, {}, { email: 42 }, { email: '  ' }])(
    'should leave a body without a usable email to validation: %j',
    async (body) => {
      const storage = new ThrottlerStorageService();
      const increment = vi.spyOn(storage, 'increment');
      const guard = new EmailThrottleGuard(storage);

      await expect(guard.canActivate(loginContext(body).context)).resolves.toBe(
        true,
      );
      expect(increment).not.toHaveBeenCalled();
    },
  );
});
