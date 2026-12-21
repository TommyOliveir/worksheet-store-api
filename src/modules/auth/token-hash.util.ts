import { createHash, timingSafeEqual } from 'crypto';

// SHA-256 rather than bcrypt. The tokens hashed here (refresh tokens, email
// link tokens) are long random values, not guessable passwords, so a slow hash
// adds nothing; and bcrypt only reads the first 72 bytes, which for refresh
// JWTs is the header plus the user id, so every token a user was ever issued
// would compare equal.
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function hashesMatch(a: string | null, b: string): boolean {
  if (!a || a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
