import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  preferencesSchema,
  updateProfileSchema,
  type PreferencesInput,
  type UpdateProfileInput,
} from '@model-ui/shared';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { AuthService } from '../auth/auth.service';
import { UsersService } from './users.service';

const deleteAccountSchema = z.object({
  confirm: z.literal('DELETE'),
  password: z.string().min(1),
});

@ApiTags('users')
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.users.getProfile(user.id);
  }

  @Patch('me')
  async updateProfile(
    @Body(new ZodValidationPipe(updateProfileSchema)) dto: UpdateProfileInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const updated = await this.users.updateProfile(user.id, {
      name: dto.name,
      avatarUrl: dto.avatarUrl ?? undefined,
    });
    return updated;
  }

  @Patch('me/preferences')
  async updatePreferences(
    @Body(new ZodValidationPipe(preferencesSchema)) dto: PreferencesInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.users.updatePreferences(user.id, dto);
  }

  @Get('me/export')
  async exportData(@CurrentUser() user: AuthenticatedUser) {
    await this.audit.log('users.data_exported', 'user', user.id, {
      userId: user.id,
      organizationId: user.organizationId,
    });
    return this.users.exportAllData(user.id);
  }

  /**
   * Permanently delete the account and all associated data.
   * Requires typed confirmation ("DELETE") and the account password.
   */
  @Delete('me')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAccount(
    @Body(new ZodValidationPipe(deleteAccountSchema)) dto: { confirm: 'DELETE'; password: string },
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    const ok = await this.auth.verifyPassword(user.id, dto.password);
    if (!ok) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Password confirmation failed',
      });
    }
    await this.users.deleteAccount(user.id);
    await this.audit.log('users.account_deleted', 'user', user.id, {
      userId: user.id,
      organizationId: user.organizationId,
    });
  }
}
