import { Injectable, NotFoundException } from '@nestjs/common';
import type { PromptTemplate, Prisma } from '@prisma/client';
import type { CreateTemplateInput, PromptTemplateDto, TemplateVariable } from '@model-ui/shared';
import { PrismaService } from '../../infra/prisma.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';

@Injectable()
export class TemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  private toDto(t: PromptTemplate): PromptTemplateDto {
    return {
      id: t.id,
      title: t.title,
      content: t.content,
      variables: (t.variablesJson as unknown as TemplateVariable[]) ?? [],
      category: t.category,
      tags: t.tags,
      isFavorite: t.isFavorite,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  }

  async list(
    user: AuthenticatedUser,
    query: { q?: string; category?: string; tag?: string; favorite?: boolean },
  ): Promise<PromptTemplateDto[]> {
    const where: Prisma.PromptTemplateWhereInput = {
      userId: user.id,
      ...(query.category ? { category: query.category } : {}),
      ...(query.tag ? { tags: { has: query.tag } } : {}),
      ...(query.favorite !== undefined ? { isFavorite: query.favorite } : {}),
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q, mode: 'insensitive' } },
              { content: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.promptTemplate.findMany({
      where,
      orderBy: [{ isFavorite: 'desc' }, { updatedAt: 'desc' }],
      take: 200,
    });
    return rows.map((t) => this.toDto(t));
  }

  async create(user: AuthenticatedUser, input: CreateTemplateInput): Promise<PromptTemplateDto> {
    const created = await this.prisma.promptTemplate.create({
      data: {
        userId: user.id,
        organizationId: user.organizationId,
        title: input.title,
        content: input.content,
        variablesJson: input.variables,
        category: input.category ?? null,
        tags: input.tags,
        isFavorite: input.isFavorite,
      },
    });
    return this.toDto(created);
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    input: Partial<CreateTemplateInput>,
  ): Promise<PromptTemplateDto> {
    await this.getOwnedOrThrow(user.id, id);
    const updated = await this.prisma.promptTemplate.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
        ...(input.variables !== undefined ? { variablesJson: input.variables } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        ...(input.isFavorite !== undefined ? { isFavorite: input.isFavorite } : {}),
      },
    });
    return this.toDto(updated);
  }

  async delete(user: AuthenticatedUser, id: string): Promise<void> {
    await this.getOwnedOrThrow(user.id, id);
    await this.prisma.promptTemplate.delete({ where: { id } });
  }

  async getOwnedOrThrow(userId: string, id: string): Promise<PromptTemplate> {
    const template = await this.prisma.promptTemplate.findUnique({ where: { id } });
    if (!template || template.userId !== userId) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Template not found' });
    }
    return template;
  }
}
