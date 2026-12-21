import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { WorksheetsModule } from './modules/worksheets/worksheets.module';
import { OrdersModule } from './modules/orders/orders.module';
import { SchoolsModule } from './modules/schools/schools.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { StripeModule } from './modules/stripe/stripe.module.js';
import { WebhooksModule } from './modules/webhooks/webhooks.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    // Per-IP limit on every route; auth routes set a stricter one with
    // @Throttle. The store is in memory, which is right for the single API
    // instance: running several would need a shared (e.g. Redis) store.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }]),
    PrismaModule,
    AuthModule,
    UsersModule,
    WorksheetsModule,
    OrdersModule,
    SchoolsModule,
    StripeModule,
    WebhooksModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Registered before JwtAuthGuard, so a throttled request is turned away
    // before the session lookup reaches the database.
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
  ],
})
export class AppModule {}
