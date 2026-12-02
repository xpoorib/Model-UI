import { Injectable, NotFoundException } from '@nestjs/common';
import type { UserPreferences } from '@model-ui/shared';
import { PrismaService } from '../../infra/prisma.service';
import { mapUserToDto, parsePreferences, userSelect } from '../auth/user.mapper';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userSelect(),
    });
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'User not found' });
    return mapUserToDto(user as never);
  }

  async updateProfile(
    userId: string,
    data: { name?: string; avatarUrl?: string | null },
  ) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: userSelect(),
    });
    return mapUserToDto(user as never);
  }

  async updatePreferences(userId: string, patch: Partial<UserPreferences>) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { preferences: true },
    });
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'User not found' });
    const merged = { ...parsePreferences(user.preferences), ...patch };
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { preferences: merged },
      select: userSelect(),
    });
    return mapUserToDto(updated as never);
  }

  /** Full data export: profile, conversations (with messages), templates, usage. */
  async exportAllData(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userSelect(),
    });
    if (!user) throw new NotFoundException({ code: 'NOT_FOUND', message: 'User not found' });

    const [conversations, templates, usage] = await Promise.all([
      this.prisma.conversation.findMany({
        where: { userId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        include: {
          messages: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'asc' },
            include: { attachments: { include: { file: true } } },
          },
        },
      }),
      this.prisma.promptTemplate.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.usageRecord.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
        preferences: parsePreferences(user.preferences),
      },
      conversations: conversations.map((c) => ({
        id: c.id,
        title: c.title,
        modelId: c.modelId,
        systemPrompt: c.systemPrompt,
        temperature: c.temperature,
        maxTokens: c.maxTokens,
        topP: c.topP,
        isPinned: c.isPinned,
        isArchived: c.isArchived,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        messages: c.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          status: m.status,
          modelId: m.modelId,
          tokenUsage: m.tokenUsage,
          latencyMs: m.latencyMs,
          createdAt: m.createdAt,
          attachments: m.attachments.map((a) => ({
            fileName: a.file.fileName,
            fileSize: a.file.fileSize,
            mimeType: a.file.mimeType,
          })),
        })),
      })),
      promptTemplates: templates,
      usageRecords: usage,
    };
  }

  /** Hard account deletion: cascades via FK to conversations, sessions, keys. */
  async deleteAccount(userId: string): Promise<void> {
    const ownedOrgs = await this.prisma.organization.count({ where: { ownerId: userId } });
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { organizationId: true },
    });
    // Personal orgs are deleted with their owner; shared orgs keep other members.
    await this.prisma.$transaction(async (tx) => {
      if (user?.organizationId) {
        const org = await tx.organization.findUnique({
          where: { id: user.organizationId },
          select: { ownerId: true },
        });
        if (org?.ownerId === userId) {
          const members = await tx.organizationMember.count({
            where: { organizationId: user.organizationId },
          });
          if (members <= 1) {
            await tx.organization.delete({ where: { id: user.organizationId } });
          } else {
            await tx.organizationMember.deleteMany({ where: { userId } });
          }
        }
      }
      void ownedOrgs;
      await tx.user.delete({ where: { id: userId } });
    });
  }
}
