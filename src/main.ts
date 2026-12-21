import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

// How many proxies sit in front of the API, so `req.ip` (which rate limiting
// keys on) is the visitor's address rather than the last proxy's.
// Only that many X-Forwarded-For entries are trusted; any further ones were
// written by the client and could be forged. Unset or 0 locally.
function trustedProxyHops(value: string | undefined): number {
  if (!value?.trim()) {
    return 0;
  }

  const hops = Number(value);
  if (!Number.isInteger(hops) || hops < 0) {
    throw new Error(`Invalid TRUST_PROXY_HOPS value: "${value}"`);
  }

  return hops;
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // Preserves req.body as a Buffer for raw route handlers
  });

  const proxyHops = trustedProxyHops(process.env.TRUST_PROXY_HOPS);
  if (proxyHops > 0) {
    app.set('trust proxy', proxyHops);
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Auth tokens arrive as cookies.
  app.use(cookieParser());

  // Credentialed requests need an exact origin; the browser refuses to send
  // cookies to a CORS response that allows `*`.
  app.enableCors({
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    credentials: true,
  });

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`Application is running on: http://localhost:${port}`);
}

bootstrap();
