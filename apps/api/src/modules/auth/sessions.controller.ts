import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { AuthService } from './auth.service';

const sessionIdSchema = z.object({ sessionId: z.string().cuid() });
const revokeAllSchema = z.object({ confirm: z.literal(true) });

@ApiTags('sessions')
@UseGuards(JwtAuthGuard)
@Controller('auth/sessions')
export class SessionsController {
  constructor(
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  /** List active device sessions for the current user. */
  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.listSessions(user.id, user.sessionId);
  }

  /** Revoke a specific device session. */
  @Delete(':sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @Param(new ZodValidationPipe(sessionIdSchema)) params: { sessionId: string },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.auth.revokeSession(user.id, params.sessionId);
    await this.audit.log('auth.session.revoked', 'session', params.sessionId, {
      userId: user.id,
      organizationId: user.organizationId,
    });
  }

  /** Revoke every other device session. Requires explicit confirmation. */
  @Post('revoke-all')
  @HttpCode(HttpStatus.OK)
  async revokeAll(
    @Body(new ZodValidationPipe(revokeAllSchema)) _body: { confirm: true },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const count = await this.auth.revokeAllOtherSessions(user.id, user.sessionId);
    await this.audit.log('auth.session.revoked_all', 'user', user.id, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { count },
    });
    return { revoked: count };
  }
}
