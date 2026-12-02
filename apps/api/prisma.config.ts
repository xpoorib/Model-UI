import 'dotenv/config';
import { defineConfig } from '@prisma/prisma7/config';

/**
 * Prisma 7 configuration. Connection URLs live here (not in schema.prisma).
 * Runtime connections use driver adapters (see src/infra/prisma.service.ts);
 * this URL is used by migrate commands in environments with normal network
 * access (the schema engine binary downloads automatically there).
 */
export default defineConfig({
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://modelui:modelui_dev_pw@localhost:5432/modelui?schema=public',
  },
});
