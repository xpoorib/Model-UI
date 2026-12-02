import { Injectable } from '@nestjs/common';
import type { UsageSummaryDto } from '@model-ui/shared';
import { PrismaService } from '../../infra/prisma.service';

@Injectable()
export class UsageService {
  constructor(private readonly prisma: PrismaService) {}

  /** Aggregated usage for the current user over the last N days. */
  async summarize(userId: string, days: number): Promise<UsageSummaryDto> {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const records = await this.prisma.usageRecord.findMany({
      where: { userId, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    });

    return this.aggregate(records);
  }

  /** Aggregated usage across an organization (admins use the admin endpoints). */
  async summarizeOrganization(organizationId: string, days: number): Promise<UsageSummaryDto> {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const records = await this.prisma.usageRecord.findMany({
      where: { organizationId, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    });
    return this.aggregate(records);
  }

  private aggregate(
    records: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      estimatedCost: number | null;
      modelId: string;
      createdAt: Date;
    }[],
  ): UsageSummaryDto {
    const byModel = new Map<string, { requests: number; totalTokens: number; estimatedCost: number }>();
    const byDay = new Map<string, { requests: number; totalTokens: number; estimatedCost: number }>();
    let promptTokens = 0;
    let completionTokens = 0;
    let totalTokens = 0;
    let estimatedCost = 0;

    for (const r of records) {
      promptTokens += r.promptTokens;
      completionTokens += r.completionTokens;
      totalTokens += r.totalTokens;
      estimatedCost += r.estimatedCost ?? 0;

      const m = byModel.get(r.modelId) ?? { requests: 0, totalTokens: 0, estimatedCost: 0 };
      m.requests += 1;
      m.totalTokens += r.totalTokens;
      m.estimatedCost += r.estimatedCost ?? 0;
      byModel.set(r.modelId, m);

      const day = r.createdAt.toISOString().slice(0, 10);
      const d = byDay.get(day) ?? { requests: 0, totalTokens: 0, estimatedCost: 0 };
      d.requests += 1;
      d.totalTokens += r.totalTokens;
      d.estimatedCost += r.estimatedCost ?? 0;
      byDay.set(day, d);
    }

    return {
      totalRequests: records.length,
      totalTokens,
      promptTokens,
      completionTokens,
      estimatedCost,
      byModel: [...byModel.entries()].map(([modelId, v]) => ({ modelId, ...v })),
      byDay: [...byDay.entries()].map(([day, v]) => ({ day, ...v })),
    };
  }
}
