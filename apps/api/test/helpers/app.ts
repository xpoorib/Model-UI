import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module';

/**
 * Builds a fully-wired Nest application for supertest integration tests.
 * The embedded Postgres must already be running (see global-setup.ts).
 */
export async function createTestApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  app.set('trust proxy', 1);
  app.use(cookieParser());
  await app.init();
  return app;
}
