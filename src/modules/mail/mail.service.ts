import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Resend } from 'resend';
import { MAIL_CONFIG, MailConfig, RESEND_CLIENT } from './mail.config';

type MailKind = 'verification' | 'passwordReset';

interface MailContent {
  subject: string;
  text: string;
  html: string;
}

// The UI page each link opens; it reads the token from `?token=`.
const LINK_PATHS: Record<MailKind, string> = {
  verification: '/verify-email',
  passwordReset: '/reset-password',
};

// The link is the only dynamic value, and it is built from our own origin and
// a base64url token, so it needs no HTML escaping.
const TEMPLATES: Record<MailKind, (link: string) => MailContent> = {
  verification: (link) => ({
    subject: 'Confirm your email address',
    text: `Confirm your email address to finish setting up your account:\n\n${link}\n\nThe link works for 24 hours. If you didn't create an account, you can ignore this email.`,
    html: `<p>Confirm your email address to finish setting up your account:</p><p><a href="${link}">Confirm email address</a></p><p>The link works for 24 hours. If you didn't create an account, you can ignore this email.</p>`,
  }),
  passwordReset: (link) => ({
    subject: 'Reset your password',
    text: `Someone asked to reset the password for your account. To choose a new password, open this link:\n\n${link}\n\nThe link works for 30 minutes. If you didn't ask for this, you can ignore this email: your password stays the same.`,
    html: `<p>Someone asked to reset the password for your account.</p><p><a href="${link}">Choose a new password</a></p><p>The link works for 30 minutes. If you didn't ask for this, you can ignore this email: your password stays the same.</p>`,
  }),
};

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @Inject(MAIL_CONFIG) private readonly config: MailConfig,
    @Inject(RESEND_CLIENT) private readonly client: Resend | null,
  ) {}

  // In production, no provider means no email can go out: a 503 rather than a
  // link that silently never arrives. Callers that must answer the same way
  // whether or not an account exists call this before anything else.
  assertConfigured(): void {
    if (!this.client && this.config.isProduction) {
      throw new ServiceUnavailableException('Email is not configured');
    }
  }

  sendVerificationEmail(to: string, token: string): Promise<void> {
    return this.send('verification', to, token);
  }

  sendPasswordResetEmail(to: string, token: string): Promise<void> {
    return this.send('passwordReset', to, token);
  }

  private async send(kind: MailKind, to: string, token: string) {
    this.assertConfigured();

    const link = `${this.config.clientUrl}${LINK_PATHS[kind]}?token=${encodeURIComponent(token)}`;

    // Development without a Resend key: the link is logged so the flow can
    // still be followed. assertConfigured() keeps this out of production.
    if (!this.client) {
      this.logger.warn(`RESEND_API_KEY is not set; ${kind} link: ${link}`);
      return;
    }

    const content = TEMPLATES[kind](link);
    const failure = await this.client.emails
      .send({ from: this.config.from, to, ...content })
      .then(({ error }) => error)
      .catch((error: unknown) => error);

    if (failure) {
      // The provider's error name and message only: no addresses or tokens.
      this.logger.error(`Failed to send ${kind} email: ${describe(failure)}`);
      throw new ServiceUnavailableException('Email could not be sent');
    }
  }
}

function describe(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const name = 'name' in error ? `${String(error.name)}: ` : '';
    return `${name}${String(error.message)}`;
  }
  return String(error);
}
