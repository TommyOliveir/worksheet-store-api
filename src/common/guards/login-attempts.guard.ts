import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { createHash } from 'crypto';
import { Request, Response } from 'express';

// Per-account limit on login attempts, on top of the per-IP limit the global
// ThrottlerGuard applies. Without it, an attacker spreading guesses for one
// account over many IPs would never hit a limit.
const LOGIN_ATTEMPTS_LIMIT = 10;
const LOGIN_ATTEMPTS_TTL_MS = 15 * 60 * 1000;
const THROTTLER_NAME = 'login-email';

@Injectable()
export class LoginAttemptsGuard implements CanActivate {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const email = readEmail(http.getRequest<Request>().body);

    // Guards run before the ValidationPipe; a body without a usable email is
    // left for it to reject with a 400.
    if (!email) {
      return true;
    }

    // Hashed so the in-memory store never holds email addresses.
    const key = createHash('sha256').update(`login:${email}`).digest('hex');
    const { isBlocked, timeToBlockExpire } = await this.storage.increment(
      key,
      LOGIN_ATTEMPTS_TTL_MS,
      LOGIN_ATTEMPTS_LIMIT,
      LOGIN_ATTEMPTS_TTL_MS,
      THROTTLER_NAME,
    );

    if (isBlocked) {
      http
        .getResponse<Response>()
        .header('Retry-After', `${timeToBlockExpire}`);
      throw new ThrottlerException();
    }

    return true;
  }
}

function readEmail(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('email' in body)) {
    return null;
  }

  const { email } = body;
  if (typeof email !== 'string' || !email.trim()) {
    return null;
  }

  return email.trim().toLowerCase();
}
