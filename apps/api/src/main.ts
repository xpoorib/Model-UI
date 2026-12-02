import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { loadEnv } from './config/env';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger:
      env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'trace'
        ? ['log', 'debug', 'error', 'warn']
        : ['log', 'error', 'warn'],
  });

  // Behind proxies (preview environment / nginx): honor X-Forwarded-For.
  app.set('trust proxy', 1);

  // Security headers (CSP relaxed for the API: Swagger UI needs inline scripts).
  app.use(
    helmet({
      contentSecurityPolicy: env.ENABLE_OPENAPI_DOCS ? false : undefined,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cookieParser());

  // CORS for direct API consumers; the web app proxies same-origin by default.
  const origins = env.WEB_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'x-correlation-id'],
    exposedHeaders: ['x-correlation-id'],
  });

  app.setGlobalPrefix('api', { exclude: ['health'] });
  // Request validation uses the per-route ZodValidationPipe (shared schemas);
  // no global class-validator pipe is required.

  // OpenAPI docs (disabled by default in production)
  if (env.ENABLE_OPENAPI_DOCS) {
    const config = new DocumentBuilder()
      .setTitle('Model UI API')
      .setDescription(
        'Provider-agnostic AI chat API: conversations, streaming chat, providers, templates, files, usage, admin.',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  app.enableShutdownHooks();

  await app.listen(env.API_PORT, '0.0.0.0');
  const url = await app.getUrl();
  Logger.log(`Model UI API listening on ${url} (${env.NODE_ENV})`, 'Bootstrap');
  Logger.log(`Swagger docs: ${url}/api/docs`, 'Bootstrap');
}

bootstrap().catch((err) => {
  // Fail fast on configuration errors — print a clear, actionable message.
  // eslint-disable-next-line no-console
  console.error('Failed to start API:', err instanceof Error ? err.message : err);
  process.exit(1);
});
