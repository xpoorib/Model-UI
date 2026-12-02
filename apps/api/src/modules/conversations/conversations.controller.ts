import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  branchConversationSchema,
  createConversationSchema,
  editMessageSchema,
  exportFormatSchema,
  listConversationsSchema,
  listMessagesSchema,
  updateConversationSchema,
  type CreateConversationInput,
  type UpdateConversationInput,
} from '@model-ui/shared';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { ConversationsService } from './conversations.service';

const idParam = z.object({ id: z.string().cuid() });
const messageParam = z.object({ id: z.string().cuid(), messageId: z.string().cuid() });
const purgeSchema = z.object({ confirm: z.literal(true) });

@ApiTags('conversations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(listConversationsSchema))
    query: { q?: string; archived: boolean; page: number; pageSize: number },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conversations.list(user.id, query);
  }

  @Get('trash')
  listTrashed(@CurrentUser() user: AuthenticatedUser) {
    return this.conversations.listTrashed(user.id);
  }

  @Post('trash/empty')
  @HttpCode(HttpStatus.OK)
  async emptyTrash(@CurrentUser() user: AuthenticatedUser) {
    const count = await this.conversations.emptyTrash(user.id);
    await this.audit.log('conversation.trash_emptied', 'conversation', null, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { count },
    });
    return { purged: count };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body(new ZodValidationPipe(createConversationSchema)) dto: CreateConversationInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const conversation = await this.conversations.create(user, dto);
    return this.conversations.get(user.id, conversation.id);
  }

  @Get(':id')
  get(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conversations.get(user.id, params.id);
  }

  @Patch(':id')
  async update(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @Body(new ZodValidationPipe(updateConversationSchema)) dto: UpdateConversationInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conversations.update(user.id, params.id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async softDelete(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.conversations.softDelete(user.id, params.id);
    await this.audit.log('conversation.deleted', 'conversation', params.id, {
      userId: user.id,
      organizationId: user.organizationId,
    });
  }

  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  restore(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conversations.restore(user.id, params.id);
  }

  @Post(':id/purge')
  @HttpCode(HttpStatus.NO_CONTENT)
  async purge(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @Body(new ZodValidationPipe(purgeSchema)) _confirm: { confirm: true },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.conversations.purge(user.id, params.id);
    await this.audit.log('conversation.purged', 'conversation', params.id, {
      userId: user.id,
      organizationId: user.organizationId,
    });
  }

  @Get(':id/export')
  async export(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @Query(new ZodValidationPipe(exportFormatSchema)) query: { format: 'json' | 'markdown' | 'text' },
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const result = await this.conversations.export(user.id, params.id, query.format);
    res.setHeader('content-type', result.contentType);
    res.setHeader('content-disposition', `attachment; filename="${result.filename}"`);
    res.send(result.body);
  }

  @Post(':id/branch')
  @HttpCode(HttpStatus.CREATED)
  async branch(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @Body(new ZodValidationPipe(branchConversationSchema)) dto: { messageId?: string; title?: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conversations.branch(user.id, params.id, dto);
  }

  /* ── Messages ──────────────────────────────────────────────────────────── */

  @Get(':id/messages')
  listMessages(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @Query(new ZodValidationPipe(listMessagesSchema)) query: { limit: number; before?: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conversations.listMessages(user.id, params.id, query.limit, query.before);
  }

  @Patch(':id/messages/:messageId')
  editMessage(
    @Param(new ZodValidationPipe(messageParam)) params: { id: string; messageId: string },
    @Body(new ZodValidationPipe(editMessageSchema)) dto: { content: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.conversations.editMessage(user.id, params.messageId, dto.content);
  }

  @Delete(':id/messages/:messageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteMessage(
    @Param(new ZodValidationPipe(messageParam)) params: { id: string; messageId: string },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.conversations.deleteMessage(user.id, params.messageId);
  }
}
