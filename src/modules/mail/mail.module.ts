import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';
import {
  createResendClient,
  loadMailConfig,
  MAIL_CONFIG,
  MailConfig,
  RESEND_CLIENT,
} from './mail.config';

@Module({
  providers: [
    {
      provide: MAIL_CONFIG,
      useFactory: loadMailConfig,
      inject: [ConfigService],
    },
    {
      provide: RESEND_CLIENT,
      useFactory: (config: MailConfig) => createResendClient(config),
      inject: [MAIL_CONFIG],
    },
    MailService,
  ],
  exports: [MailService],
})
export class MailModule {}
