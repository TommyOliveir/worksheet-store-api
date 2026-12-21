import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { AuthCookieService } from './auth-cookie.service';
import { AUTH_CONFIG, loadAuthConfig } from './auth.config';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtRefreshStrategy } from './strategies/jwt-refresh.strategy';
import { SessionCleanupService } from './session-cleanup.service';
import { GoogleTokenVerifier } from './google-token.verifier';
import { AuthTokenService } from './auth-token.service';
import { EmailVerificationService } from './email-verification.service';
import { PasswordResetService } from './password-reset.service';
import { MailModule } from '../mail/mail.module';
import { SchoolsModule } from '../schools/schools.module';

@Module({
  imports: [
    PassportModule,
    MailModule,
    SchoolsModule,
    // No default secret: access and refresh tokens are signed with different
    // ones, so every sign call names its own.
    JwtModule.register({}),
  ],
  controllers: [AuthController, SessionsController],
  providers: [
    {
      provide: AUTH_CONFIG,
      useFactory: loadAuthConfig,
      inject: [ConfigService],
    },
    AuthService,
    AuthCookieService,
    SessionsService,
    JwtStrategy,
    JwtRefreshStrategy,
    SessionCleanupService,
    GoogleTokenVerifier,
    AuthTokenService,
    EmailVerificationService,
    PasswordResetService,
  ],
  exports: [AuthService, AuthCookieService],
})
export class AuthModule {}
