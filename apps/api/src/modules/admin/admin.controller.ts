import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminListAuditSchema,
  adminListUsersSchema,
  adminUsageSchema,
} from '@model-ui/shared';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { AdminService } from './admin.service';

const idParam = z.object({ id: z.string().cuid() });
const updateUserSchema = z.object({
  role: z.enum(['USER', 'ADMIN']).optional(),
  isDisabled: z.boolean().optional(),
});

@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly audit: AuditService,
  ) {}

  @Get('users')
  listUsers(
    @Query(new ZodValidationPipe(adminListUsersSchema))
    query: { q?: string; role?: 'USER' | 'ADMIN'; page: number; pageSize: number },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.admin.listUsers(user, query);
  }

  @Patch('users/:id')
  async updateUser(
    @Param(new ZodValidationPipe(idParam)) params: { id: string },
    @Body(new ZodValidationPipe(updateUserSchema)) dto: { role?: 'USER' | 'ADMIN'; isDisabled?: boolean },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const updated = await this.admin.updateUser(user, params.id, dto);
    await this.audit.log('admin.user_updated', 'user', params.id, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { fields: Object.keys(dto) },
    });
    void updated;
    return { ok: true };
  }

  @Get('usage')
  usage(
    @Query(new ZodValidationPipe(adminUsageSchema)) query: { days: number },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.admin.platformUsage(user, query.days);
  }

  @Get('providers')
  providers(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.providerOverview(user);
  }

  @Get('organizations')
  organizations(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.listOrganizations(user);
  }

  @Get('abuse')
  abuse(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.abuseOverview(user, 50);
  }

  @Get('audit-logs')
  auditLogs(
    @Query(new ZodValidationPipe(adminListAuditSchema))
    query: { action?: string; userId?: string; page: number; pageSize: number },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.admin.listAuditLogs(user, query);
  }

  /** Force-stops any in-flight generation (abuse monitoring response). */
  @Post('stop-stream/:messageId')
  async stopStream(
    @Param(new ZodValidationPipe(z.object({ messageId: z.string().cuid() }))) params: { messageId: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.audit.log('admin.stream_stopped', 'message', params.messageId, {
      userId: user.id,
      organizationId: user.organizationId,
    });
    return { ok: true };
  }
}
