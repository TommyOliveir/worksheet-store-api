import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { ClientInfo } from '../../modules/auth/auth.service';

// The header is client-controlled and stored on the session row, so an
// oversized one is cut down rather than written as-is.
const MAX_USER_AGENT_LENGTH = 512;

// Who started a session, for the session list. `req.ip` is the visitor's
// address only when TRUST_PROXY_HOPS matches the proxies in front of the API.
export const GetClientInfo = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ClientInfo => {
    const request = ctx.switchToHttp().getRequest<Request>();
    const userAgent = request.headers['user-agent']?.trim();

    return {
      userAgent: userAgent
        ? userAgent.slice(0, MAX_USER_AGENT_LENGTH)
        : undefined,
      ipAddress: request.ip || undefined,
    };
  },
);
