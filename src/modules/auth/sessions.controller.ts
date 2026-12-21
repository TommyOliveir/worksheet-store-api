import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { SessionsService, SessionSummary } from './sessions.service';
import { AuthCookieService } from './auth-cookie.service';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { GetSessionId } from '../../common/decorators/get-session-id.decorator';

// The signed-in user's own sessions. Revoking takes effect on the next request
// of that session: JwtStrategy checks the row on every call.
@Controller('auth')
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
    private readonly authCookies: AuthCookieService,
  ) {}

  @Get('sessions')
  listSessions(
    @GetUser('id') userId: string,
    @GetSessionId() currentSessionId: string,
  ): Promise<SessionSummary[]> {
    return this.sessionsService.listActive(userId, currentSessionId);
  }

  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('sessions/:id')
  async revokeSession(
    @GetUser('id') userId: string,
    @GetSessionId() currentSessionId: string,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessionsService.revoke(userId, sessionId);

    // Ending this browser's own session is a logout.
    if (sessionId === currentSessionId) {
      this.authCookies.clearAuthCookies(res);
    }
  }

  // "Sign out everywhere else": this browser stays signed in.
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('sessions')
  async revokeOtherSessions(
    @GetUser('id') userId: string,
    @GetSessionId() currentSessionId: string,
  ): Promise<void> {
    await this.sessionsService.revokeAll(userId, currentSessionId);
  }

  // Signs out every device, this one included.
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout-all')
  async logoutAll(
    @GetUser('id') userId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessionsService.revokeAll(userId);
    this.authCookies.clearAuthCookies(res);
  }
}
