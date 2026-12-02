import { Controller, Get } from '@nestjs/common';
import { Public } from './common/decorators/public.decorator';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from './infra/prisma.service';
import { RedisService } from './infra/redis.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Liveness + dependency readiness probe (used by Docker/Compose healthchecks). */
  @Get()
  @Public()
  async health() {
    let db = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      db = true;
    } catch {
      db = false;
    }
    return {
      status: db ? 'ok' : 'degraded',
      db,
      redis: this.redis.available,
      time: new Date().toISOString(),
    };
  }
}
