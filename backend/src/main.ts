import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { json } from 'express';
import { AppModule } from './app.module';
import { rejectCrossSiteWrites } from './common/cross-site.middleware';

async function bootstrap() {
  // Lock CORS to the known frontend origin(s) instead of reflecting any Origin.
  // CORS_ORIGIN is a comma-separated list; defaults to the local dev frontend.
  // (In the nginx /api-proxy deployment, calls are same-origin so this is moot.)
  const corsOrigin = (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  // Own body parser with a hard size cap so a huge payload can't drive the
  // NLP/skill-extraction endpoints into CPU/memory exhaustion (no auth in front).
  const app = await NestFactory.create(AppModule, {
    cors: { origin: corsOrigin, credentials: false },
    bodyParser: false,
  });
  app.use(rejectCrossSiteWrites(corsOrigin));
  // JSON only: the SPA never posts forms, and form posts skip the CORS preflight.
  app.use(json({ limit: '1mb' }));

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );
  const port = parseInt(process.env.PORT ?? '8000', 10);
  // Bind 0.0.0.0 so the container's published port is reachable; restrict WHERE
  // that port is exposed at the compose level (127.0.0.1 in docker-compose.yml).
  await app.listen(port, '0.0.0.0');
  // eslint-disable-next-line no-console
  console.log(`[jobtrail-backend] listening on :${port}`);
}

bootstrap();
