import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export const MAIL_CONFIG = Symbol('MAIL_CONFIG');
// The Resend client, or null when RESEND_API_KEY is not set.
export const RESEND_CLIENT = Symbol('RESEND_CLIENT');

export interface MailConfig {
  // Optional so a deploy without it still boots; email-sending routes then
  // answer 503, and outside production the links are logged instead.
  resendApiKey?: string;
  from: string;
  // The UI's origin, which the links in the emails point at.
  clientUrl: string;
  isProduction: boolean;
}

export function loadMailConfig(config: ConfigService): MailConfig {
  const resendApiKey =
    config.get<string>('RESEND_API_KEY')?.trim() || undefined;
  const from = config.get<string>('MAIL_FROM')?.trim() ?? '';

  if (resendApiKey && !from) {
    throw new Error('MAIL_FROM must be set when RESEND_API_KEY is set');
  }

  return {
    resendApiKey,
    from,
    clientUrl: config
      .get<string>('CLIENT_URL', 'http://localhost:3000')
      .replace(/\/+$/, ''),
    isProduction: config.get<string>('NODE_ENV') === 'production',
  };
}

export function createResendClient(config: MailConfig): Resend | null {
  return config.resendApiKey ? new Resend(config.resendApiKey) : null;
}
