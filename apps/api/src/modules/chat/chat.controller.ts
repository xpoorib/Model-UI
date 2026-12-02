import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { chatRequestSchema, RATE_LIMITS, type ChatRequestInput } from '@model-ui/shared';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimit } from '../../common/decorators/rate-limit.decorator';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { AuditService } from '../audit/audit.service';
import { ChatService } from './chat.service';
import { StreamRegistry } from './stream-registry';

const streamParam = z.object({ messageId: z.string().cuid() });
const regenerateSchema = z.object({
  assistantMessageId: z.string().cuid().optional(),
});

@ApiTags('chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Controller('chat')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly registry: StreamRegistry,
    private readonly audit: AuditService,
  ) {}

  /**
   * Send a prompt and receive a streamed response over SSE.
   * The stream ends with a `done` or `error` event; cancellation happens by
   * aborting the fetch (or POST /chat/streams/:messageId/stop).
   */
  @Post()
  @RateLimit({ scope: 'chat', ...RATE_LIMITS.chat })
  async send(
    @Body(new ZodValidationPipe(chatRequestSchema)) dto: ChatRequestInput,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    await this.chat.generate(
      user.id,
      {
        conversationId: dto.conversationId,
        content: dto.content,
        attachmentIds: dto.attachmentIds,
        overrides: dto.overrides,
      },
      res,
    );
  }

  /** Regenerate the latest (or a specific) assistant response. */
  @Post('regenerate')
  @RateLimit({ scope: 'chat', ...RATE_LIMITS.chat })
  async regenerate(
    @Body(
      new ZodValidationPipe(
        z.object({
          conversationId: z.string().cuid(),
          assistantMessageId: z.string().cuid().optional(),
        }),
      ),
    )
    dto: { conversationId: string; assistantMessageId?: string },
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    await this.chat.generate(
      user.id,
      {
        conversationId: dto.conversationId,
        regenerateMessageId: dto.assistantMessageId,
      },
      res,
    );
  }

  /** Stop an in-flight generation (equivalent to aborting the fetch). */
  @Post('streams/:messageId/stop')
  @HttpCode(HttpStatus.OK)
  async stop(
    @Param(new ZodValidationPipe(streamParam)) params: { messageId: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const stopped = this.chat.stopStream(user.id, params.messageId);
    return { stopped };
  }

  @Get('streams')
  listActiveStreams() {
    return this.registry.list();
  }

  @Delete('streams/:messageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async adminStop(
    @Param(new ZodValidationPipe(streamParam)) params: { messageId: string },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.audit.log('chat.stream_stopped', 'message', params.messageId, {
      userId: user.id,
      organizationId: user.organizationId,
    });
    this.registry.stop(params.messageId);
  }
}
