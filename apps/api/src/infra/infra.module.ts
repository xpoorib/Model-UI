import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { CryptoService } from './crypto/crypto.service';
import { RedisService } from './redis.service';
import { RateLimitService } from './rate-limit/rate-limit.service';
import { StorageService } from './storage/storage.service';

/**
 * Global infrastructure providers — a single PrismaClient instance (one
 * connection pool), crypto, storage, redis and rate limiting, injectable in
 * every feature module without re-importing.
 */
@Global()
@Module({
  providers: [PrismaService, CryptoService, RedisService, RateLimitService, StorageService],
  exports: [PrismaService, CryptoService, RedisService, RateLimitService, StorageService],
})
export class InfraModule {}
