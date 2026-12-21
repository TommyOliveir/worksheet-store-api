import { describe, expect, it, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { MailService } from './mail.service';
import { loadMailConfig, MailConfig } from './mail.config';

const baseConfig: MailConfig = {
  resendApiKey: 're_test',
  from: 'Store <no-reply@example.com>',
  clientUrl: 'https://store.example.com',
  isProduction: true,
};

function setup(
  config: Partial<MailConfig> = {},
  result: unknown = { data: { id: 'email-1' }, error: null },
) {
  const send = vi.fn().mockResolvedValue(result);
  const client = { emails: { send } } as unknown as Resend;
  const service = new MailService({ ...baseConfig, ...config }, client);
  return { service, send };
}

describe('MailService', () => {
  it('should send a verification email that links to the UI page', async () => {
    const { service, send } = setup();

    await service.sendVerificationEmail('a@example.com', 'tok_en-1');

    const [payload] = send.mock.calls[0];
    expect(payload).toMatchObject({
      from: 'Store <no-reply@example.com>',
      to: 'a@example.com',
      subject: 'Confirm your email address',
    });
    expect(payload.html).toContain(
      'https://store.example.com/verify-email?token=tok_en-1',
    );
    expect(payload.text).toContain(
      'https://store.example.com/verify-email?token=tok_en-1',
    );
  });

  it('should send a reset email that links to the reset page', async () => {
    const { service, send } = setup();

    await service.sendPasswordResetEmail('a@example.com', 'tok');

    const [payload] = send.mock.calls[0];
    expect(payload.subject).toBe('Reset your password');
    expect(payload.html).toContain(
      'https://store.example.com/reset-password?token=tok',
    );
  });

  it('should answer 503 when Resend reports an error', async () => {
    const { service } = setup(
      {},
      {
        data: null,
        error: { name: 'validation_error', message: 'bad', statusCode: 422 },
      },
    );

    await expect(
      service.sendVerificationEmail('a@example.com', 'tok'),
    ).rejects.toThrow(
      new ServiceUnavailableException('Email could not be sent'),
    );
  });

  it('should answer 503 when Resend cannot be reached', async () => {
    const { service, send } = setup();
    send.mockRejectedValue(new TypeError('fetch failed'));

    await expect(
      service.sendVerificationEmail('a@example.com', 'tok'),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('should refuse to send in production without a Resend client', async () => {
    const service = new MailService(baseConfig, null);

    expect(() => service.assertConfigured()).toThrow(
      ServiceUnavailableException,
    );
    await expect(
      service.sendVerificationEmail('a@example.com', 'tok'),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('should log the link instead of sending outside production', async () => {
    const service = new MailService(
      { ...baseConfig, isProduction: false },
      null,
    );

    await expect(
      service.sendVerificationEmail('a@example.com', 'tok'),
    ).resolves.toBeUndefined();
  });
});

describe('loadMailConfig', () => {
  function configService(values: Record<string, string>) {
    return {
      get: (key: string, fallback?: string) => values[key] ?? fallback,
    } as unknown as ConfigService;
  }

  it('should require a sender when an API key is set', () => {
    expect(() =>
      loadMailConfig(configService({ RESEND_API_KEY: 're_test' })),
    ).toThrow('MAIL_FROM must be set when RESEND_API_KEY is set');
  });

  it('should strip trailing slashes from the client URL', () => {
    expect(
      loadMailConfig(
        configService({ CLIENT_URL: 'https://store.example.com/' }),
      ).clientUrl,
    ).toBe('https://store.example.com');
  });

  it('should boot without email configured', () => {
    expect(loadMailConfig(configService({})).resendApiKey).toBeUndefined();
  });
});
