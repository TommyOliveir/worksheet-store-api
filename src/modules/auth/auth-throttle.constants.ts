// Per IP, for the routes that take credentials or create accounts: enough for
// a person retyping a password, far too few for guessing one.
export const CREDENTIALS_THROTTLE = { default: { limit: 5, ttl: 60_000 } };
