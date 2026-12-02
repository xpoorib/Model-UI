import { Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AdminUserDto } from '@model-ui/shared';
import { PrismaService } from '../../infra/prisma.service';
import { UsageService } from '../usage/usage.service';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usage: UsageService,
  ) {}

  private assertAdmin(user: { role: string }): void {
    if (user.role !== 'ADMIN') {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Admin access required' });
    }
  }

  async listUsers(
    admin: { role: string },
    query: { q?: string; role?: 'USER' | 'ADMIN'; page: number; pageSize: number },
  ): Promise<{ items: AdminUserDto[]; total: number; page: number; pageSize: number }> {
    this.assertAdmin(admin);
    const where = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' as const } },
              { email: { contains: query.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [total, users] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isDisabled: true,
          createdAt: true,
          lastLoginAt: true,
          organization: { select: { name: true } },
          _count: { select: { conversations: { where: { deletedAt: null } } } },
        },
      }),
    ]);

    const items: AdminUserDto[] = await Promise.all(
      users.map(async (u) => {
        const agg = await this.prisma.usageRecord.aggregate({
          where: { userId: u.id },
          _sum: { totalTokens: true },
        });
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          organizationName: u.organization?.name ?? '',
          isDisabled: u.isDisabled,
          createdAt: u.createdAt.toISOString(),
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          conversationCount: u._count.conversations,
          totalTokens: agg._sum.totalTokens ?? 0,
        };
      }),
    );
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async updateUser(
    admin: { id: string; role: string; organizationId: string | null },
    userId: string,
    input: { role?: 'USER' | 'ADMIN'; isDisabled?: boolean },
  ) {
    this.assertAdmin(admin);
    if (userId === admin.id && input.role === 'USER') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Admins cannot demote their own account',
      });
    }
    const target = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw new NotFoundException({ code: 'NOT_FOUND', message: 'User not found' });

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.isDisabled !== undefined ? { isDisabled: input.isDisabled } : {}),
      },
      select: { id: true, name: true, email: true, role: true, isDisabled: true },
    });
    // Disabling an account revokes every active session immediately.
    if (input.isDisabled) {
      await this.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return updated;
  }

  /** Global usage analytics (all organizations). */
  async platformUsage(admin: { role: string }, days: number) {
    this.assertAdmin(admin);
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const records = await this.prisma.usageRecord.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    });
    const byModel = new Map<string, { requests: number; totalTokens: number; estimatedCost: number }>();
    const byDay = new Map<string, { requests: number; totalTokens: number; estimatedCost: number }>();
    let totalTokens = 0;
    let estimatedCost = 0;
    for (const r of records) {
      totalTokens += r.totalTokens;
      estimatedCost += r.estimatedCost ?? 0;
      const m = byModel.get(r.modelId) ?? { requests: 0, totalTokens: 0, estimatedCost: 0 };
      m.requests++;
      m.totalTokens += r.totalTokens;
      m.estimatedCost += r.estimatedCost ?? 0;
      byModel.set(r.modelId, m);
      const day = r.createdAt.toISOString().slice(0, 10);
      const d = byDay.get(day) ?? { requests: 0, totalTokens: 0, estimatedCost: 0 };
      d.requests++;
      d.totalTokens += r.totalTokens;
      d.estimatedCost += r.estimatedCost ?? 0;
      byDay.set(day, d);
    }
    return {
      totalRequests: records.length,
      totalTokens,
      estimatedCost,
      byModel: [...byModel.entries()].map(([modelId, v]) => ({ modelId, ...v })),
      byDay: [...byDay.entries()].map(([day, v]) => ({ day, ...v })),
    };
  }

  /** Platform-wide provider/model availability for the admin dashboard. */
  async providerOverview(admin: { role: string }) {
    this.assertAdmin(admin);
    const providers = await this.prisma.aiProvider.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        organization: { select: { name: true } },
        models: { select: { id: true, modelId: true, isActive: true } },
        credentials: { select: { id: true, status: true } },
        _count: { select: { usageRecords: true } },
      },
    });
    return providers.map((p) => ({
      id: p.id,
      name: p.name,
      providerType: p.providerType,
      status: p.status,
      healthStatus: p.healthStatus,
      lastHealthCheckAt: p.lastHealthCheckAt?.toISOString() ?? null,
      organizationName: p.organization.name,
      modelCount: p.models.length,
      activeModelCount: p.models.filter((m) => m.isActive).length,
      credentialCount: p.credentials.length,
      activeCredentialCount: p.credentials.filter((c) => c.status === 'ACTIVE').length,
      totalCalls: p._count.usageRecords,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  /** Abuse monitoring: recent errors, provider failures and audit trail. */
  async abuseOverview(admin: { role: string }, limit: number) {
    this.assertAdmin(admin);
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const [failedMessages, providerErrors, auditActions] = await Promise.all([
      this.prisma.message.findMany({
        where: { status: 'FAILED', createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          error: true,
          createdAt: true,
          modelId: true,
          conversation: { select: { userId: true, title: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        where: { action: { in: ['chat.provider_error', 'auth.login'] }, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      this.prisma.auditLog.count({ where: { createdAt: { gte: since } } }),
    ]);
    const failedLogins = providerErrors.filter(
      (a) => a.action === 'auth.login',
    ).length;
    return {
      failedMessages: failedMessages.map((m) => ({
        id: m.id,
        error: m.error,
        modelId: m.modelId,
        userId: m.conversation.userId,
        createdAt: m.createdAt.toISOString(),
      })),
      providerErrorEvents: providerErrors
        .filter((a) => a.action === 'chat.provider_error')
        .slice(0, limit)
        .map((a) => ({
          id: a.id,
          metadata: a.metadata,
          userId: a.userId,
          createdAt: a.createdAt.toISOString(),
        })),
      failedLoginCount: failedLogins,
      auditEventCount24h: auditActions,
    };
  }

  async listAuditLogs(
    admin: { role: string },
    query: { action?: string; userId?: string; page: number; pageSize: number },
  ) {
    this.assertAdmin(admin);
    const where = {
      ...(query.action ? { action: query.action } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { user: { select: { name: true, email: true } } },
      }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        action: r.action,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        metadata: r.metadata,
        ipAddress: r.ipAddress,
        userId: r.userId,
        userName: r.user?.name ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async listOrganizations(admin: { role: string }) {
    this.assertAdmin(admin);
    const orgs = await this.prisma.organization.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        owner: { select: { name: true, email: true } },
        _count: { select: { members: true, conversations: true, providers: true } },
      },
    });
    return orgs.map((o) => ({
      id: o.id,
      name: o.name,
      plan: o.plan,
      ownerName: o.owner.name,
      ownerEmail: o.owner.email,
      memberCount: o._count.members,
      conversationCount: o._count.conversations,
      providerCount: o._count.providers,
      createdAt: o.createdAt.toISOString(),
    }));
  }
}
