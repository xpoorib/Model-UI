import { Injectable, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../infra/prisma.service';
import { clientIp } from '../../common/guards/rate-limit.guard';
import { maskSecrets, redactIp } from '../../utils/mask';

export interface AuditEntry {
  userId?: string | null;
  organizationId?: string | null;
  metadata?: Record<string, unknown>;
  req?: Request;
}

/**
 * Append-only audit logging for security-relevant events:
 * logins, provider config changes, key access, model calls, admin actions.
 * Sensitive values are masked; IPs are pseudonymized.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');

  constructor(private readonly prisma: PrismaService) {}

  async log(
    action: string,
    resourceType: string,
    resourceId?: string | null,
    entry: AuditEntry = {},
  ): Promise<void> {
    try {
      const meta = entry.metadata
        ? JSON.parse(maskSecrets(JSON.stringify(entry.metadata)))
        : null;
      await this.prisma.auditLog.create({
        data: {
          action,
          resourceType,
          resourceId: resourceId ?? null,
          userId: entry.userId ?? null,
          organizationId: entry.organizationId ?? null,
          metadata: meta,
          ipAddress: redactIp(entry.req ? clientIp(entry.req) : null),
          userAgent: entry.req?.headers['user-agent']?.slice(0, 200) ?? null,
        },
      });
    } catch (err) {
      // Audit logging must never break the request path.
      this.logger.error(`Failed to write audit log: ${err instanceof Error ? err.message : err}`);
    }
  }
}
