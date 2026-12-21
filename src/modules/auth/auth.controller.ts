import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { User } from '@prisma/client';
import {
  AuthService,
  AuthResult,
  ClientInfo,
  StaleRefreshTokenException,
} from './auth.service';
import { AuthCookieService } from './auth-cookie.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleLoginDto } from './dto/google-login.dto';
import { RefreshTokenContext } from './strategies/jwt-refresh.strategy';
import { Public } from '../../common/decorators/public.decorator';
import { GetSessionId } from '../../common/decorators/get-session-id.decorator';
import { GetClientInfo } from '../../common/decorators/get-client-info.decorator';
import { JwtRefreshGuard } from '../../common/guards/jwt-refresh.guard';
import { LoginAttemptsGuard } from '../../common/guards/login-attempts.guard';

// Tokens travel only as httpOnly cookies; the body carries the user alone.
export interface AuthResponse {
  user: Omit<User, 'password'>;
}

// Per IP, for the routes that take credentials or create accounts: enough for
// a person retyping a password, far too few for guessing one.
const CREDENTIALS_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authCookies: AuthCookieService,
  ) {}

  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.authService.register(dto, client));
  }

  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @UseGuards(LoginAttemptsGuard)
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.authService.login(dto, client));
  }

  // The browser gets an ID token from Google Identity Services and posts it
  // here; the API verifies it and starts an ordinary cookie session.
  @Public()
  @Throttle(CREDENTIALS_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('google')
  async google(
    @Body() dto: GoogleLoginDto,
    @Res({ passthrough: true }) res: Response,
    @GetClientInfo() client: ClientInfo,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.authService.googleLogin(dto, client));
  }

  // @Public() because the access token is expected to have expired by the
  // time this is called; JwtRefreshGuard checks the refresh token instead.
  @Public()
  @UseGuards(JwtRefreshGuard)
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(
    @Req() req: Request & { user: RefreshTokenContext },
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { sessionId, refreshToken } = req.user;

    try {
      return this.respond(
        res,
        await this.authService.refresh(sessionId, refreshToken),
      );
    } catch (error) {
      // A lost race leaves the winning request's fresh cookies in the
      // browser; clearing here would delete those and sign the user out.
      if (!(error instanceof StaleRefreshTokenException)) {
        this.authCookies.clearAuthCookies(res);
      }
      throw error;
    }
  }

  // Deliberately not @Public(): the guard has to resolve the session before
  // the handler can revoke it. A caller whose access token has expired
  // refreshes and retries; one whose session is already gone gets a 401,
  // which the client treats as a completed logout.
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('logout')
  async logout(
    @GetSessionId() sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.authService.revokeSession(sessionId);
    this.authCookies.clearAuthCookies(res);
  }

  private respond(res: Response, { user, tokens }: AuthResult): AuthResponse {
    this.authCookies.setAuthCookies(res, tokens);
    return { user };
  }
}
