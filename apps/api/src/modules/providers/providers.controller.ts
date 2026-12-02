import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  createCredentialSchema,
  createModelSchema,
  createProviderSchema,
  updateCredentialSchema,
  updateModelSchema,
  updateProviderSchema,
  type CreateCredentialInput,
  type CreateProviderInput,
  type UpdateCredentialInput,
  type UpdateProviderInput,
} from '@model-ui/shared';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { ProvidersService, SUGGESTED_MODELS } from './providers.service';

const cuidParam = z.object({ id: z.string().cuid() });
const cuidModelParam = z.object({ modelId: z.string().cuid() });

@ApiTags('providers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RateLimitGuard)
@Controller('providers')
export class ProvidersController {
  constructor(
    private readonly providers: ProvidersService,
    private readonly audit: AuditService,
  ) {}

  /* ── Providers ─────────────────────────────────────────────────────────── */

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.providers.listProviders(user);
  }

  @Post()
  async create(
    @Body(new ZodValidationPipe(createProviderSchema)) dto: CreateProviderInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const provider = await this.providers.createProvider(user, dto);
    await this.audit.log('provider.created', 'ai_provider', provider.id, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { providerType: dto.providerType, name: dto.name },
    });
    return provider;
  }

  @Patch(':id')
  async update(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @Body(new ZodValidationPipe(updateProviderSchema)) dto: UpdateProviderInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const provider = await this.providers.updateProvider(user, params.id, dto);
    await this.audit.log('provider.updated', 'ai_provider', params.id, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { fields: Object.keys(dto) },
    });
    return provider;
  }

  @Delete(':id')
  async remove(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.providers.deleteProvider(user, params.id);
    await this.audit.log('provider.deleted', 'ai_provider', params.id, {
      userId: user.id,
      organizationId: user.organizationId,
    });
    return { ok: true };
  }

  /* ── Credentials ───────────────────────────────────────────────────────── */

  @Get(':id/credentials')
  listCredentials(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.providers.listCredentials(user, params.id);
  }

  @Post(':id/credentials')
  async createCredential(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @Body(new ZodValidationPipe(createCredentialSchema)) dto: CreateCredentialInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const credential = await this.providers.createCredential(user, params.id, dto);
    await this.audit.log('provider.credential_created', 'ai_credential', credential.id, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { providerId: params.id },
    });
    return credential;
  }

  @Patch(':id/credentials/:credentialId')
  async updateCredential(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @Param('credentialId') credentialId: string,
    @Body(new ZodValidationPipe(updateCredentialSchema)) dto: UpdateCredentialInput,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    void params;
    const credential = await this.providers.updateCredential(user, credentialId, dto);
    await this.audit.log('provider.credential_updated', 'ai_credential', credentialId, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { fields: Object.keys(dto) },
    });
    return credential;
  }

  @Delete(':id/credentials/:credentialId')
  async deleteCredential(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @Param('credentialId') credentialId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.providers.deleteCredential(user, credentialId);
    await this.audit.log('provider.credential_deleted', 'ai_credential', credentialId, {
      userId: user.id,
      organizationId: user.organizationId,
      metadata: { providerId: params.id },
    });
    return { ok: true };
  }

  /* ── Models ────────────────────────────────────────────────────────────── */

  @Get('models')
  listModels(@CurrentUser() user: AuthenticatedUser) {
    return this.providers.listModels(user);
  }

  @Get('suggested-models')
  suggested() {
    return SUGGESTED_MODELS;
  }

  @Patch('models/:modelId')
  async updateModel(
    @Param(new ZodValidationPipe(cuidModelParam)) params: { modelId: string },
    @Body(new ZodValidationPipe(updateModelSchema)) dto: Record<string, unknown>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.providers.updateModel(user, params.modelId, dto as never);
  }

  @Delete('models/:modelId')
  async deleteModel(
    @Param(new ZodValidationPipe(cuidModelParam)) params: { modelId: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.providers.deleteModel(user, params.modelId);
    return { ok: true };
  }

  @Post(':id/models')
  async addModel(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @Body(new ZodValidationPipe(createModelSchema)) dto: { modelId: string; displayName?: string; contextWindow?: number },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.providers.addModel(user, params.id, dto);
  }

  /* ── Health & sync ─────────────────────────────────────────────────────── */

  @Post(':id/health-check')
  async healthCheck(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.providers.healthCheck(user, params.id);
  }

  @Post(':id/sync-models')
  async syncModels(
    @Param(new ZodValidationPipe(cuidParam)) params: { id: string },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.providers.syncModels(user, params.id);
  }
}
