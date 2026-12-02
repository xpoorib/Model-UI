import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ProviderType } from '@model-ui/shared';
import { PrismaService } from '../../infra/prisma.service';
import { CryptoService } from '../../infra/crypto/crypto.service';
import { getAdapter } from '../../adapters/ai/adapter.factory';
import { maskApiKey } from '../../utils/mask';
import { mapProviderToDto } from './providers.mapper';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';

/** Default model seeds offered when creating a provider. */
export const SUGGESTED_MODELS: Record<ProviderType, { modelId: string; displayName: string }[]> = {
  OPENAI: [
    { modelId: 'gpt-4o', displayName: 'GPT-4o' },
    { modelId: 'gpt-4o-mini', displayName: 'GPT-4o mini' },
    { modelId: 'o3-mini', displayName: 'o3-mini' },
  ],
  ANTHROPIC: [
    { modelId: 'claude-sonnet-4-5', displayName: 'Claude Sonnet 4.5' },
    { modelId: 'claude-haiku-4-5', displayName: 'Claude Haiku 4.5' },
  ],
  GEMINI: [
    { modelId: 'gemini-2.0-flash', displayName: 'Gemini 2.0 Flash' },
    { modelId: 'gemini-1.5-pro', displayName: 'Gemini 1.5 Pro' },
  ],
  AZURE_OPENAI: [],
  OPENAI_COMPATIBLE: [
    { modelId: 'llama3.2', displayName: 'Llama 3.2' },
    { modelId: 'qwen2.5', displayName: 'Qwen 2.5' },
  ],
};

@Injectable()
export class ProvidersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  /* ── Authorization helper ──────────────────────────────────────────────── */

  private assertAccess(
    user: AuthenticatedUser,
    resource: { organizationId: string },
  ): void {
    if (user.organizationId && resource.organizationId !== user.organizationId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have access to this resource',
      });
    }
  }

  /* ── Providers ─────────────────────────────────────────────────────────── */

  async listProviders(user: AuthenticatedUser) {
    const providers = await this.prisma.aiProvider.findMany({
      where: { organizationId: user.organizationId ?? undefined },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: {
        credentials: { orderBy: { createdAt: 'asc' } },
        models: { orderBy: { modelId: 'asc' } },
      },
    });
    return providers.map((p) => mapProviderToDto(p));
  }

  async createProvider(
    user: AuthenticatedUser,
    input: {
      name: string;
      providerType: ProviderType;
      baseUrl?: string;
      apiVersion?: string;
      models: { modelId: string; displayName?: string; contextWindow?: number }[];
    },
  ) {
    const provider = await this.prisma.aiProvider.create({
      data: {
        organizationId: user.organizationId!,
        name: input.name,
        providerType: input.providerType,
        baseUrl: input.baseUrl ?? null,
        apiVersion: input.apiVersion ?? null,
        createdById: user.id,
        models: {
          create: input.models.map((m) => ({
            modelId: m.modelId,
            displayName: m.displayName ?? m.modelId,
            contextWindow: m.contextWindow ?? null,
          })),
        },
      },
      include: { credentials: true, models: true },
    });
    return mapProviderToDto(provider);
  }

  async updateProvider(
    user: AuthenticatedUser,
    providerId: string,
    input: {
      name?: string;
      baseUrl?: string;
      apiVersion?: string | null;
      status?: 'ACTIVE' | 'INACTIVE';
      isDefault?: boolean;
    },
  ) {
    const provider = await this.getProviderOrThrow(providerId);
    this.assertAccess(user, provider);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.aiProvider.updateMany({
          where: { organizationId: provider.organizationId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.aiProvider.update({
        where: { id: providerId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
          ...(input.apiVersion !== undefined ? { apiVersion: input.apiVersion } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        },
        include: { credentials: true, models: true },
      });
    });
    return mapProviderToDto(updated);
  }

  async deleteProvider(user: AuthenticatedUser, providerId: string): Promise<void> {
    const provider = await this.getProviderOrThrow(providerId);
    this.assertAccess(user, provider);
    await this.prisma.aiProvider.delete({ where: { id: providerId } });
  }

  /* ── Credentials ───────────────────────────────────────────────────────── */

  async listCredentials(user: AuthenticatedUser, providerId: string) {
    const provider = await this.getProviderOrThrow(providerId);
    this.assertAccess(user, provider);
    const credentials = await this.prisma.aiCredential.findMany({
      where: { aiProviderId: providerId },
      orderBy: { createdAt: 'asc' },
    });
    return credentials.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      maskedApiKey: c.maskedApiKey,
      usageLimit: c.usageLimit,
      usageCount: c.usageCount,
      expiresAt: c.expiresAt?.toISOString() ?? null,
      lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    }));
  }

  /**
   * Stores a provider API key encrypted at rest (AES-256-GCM). The plaintext
   * key is never persisted, logged, or returned after this call.
   */
  async createCredential(
    user: AuthenticatedUser,
    providerId: string,
    input: {
      name: string;
      apiKey: string;
      usageLimit?: number | null;
      expiresAt?: string | null;
    },
  ) {
    const provider = await this.getProviderOrThrow(providerId);
    this.assertAccess(user, provider);

    const { ciphertext, keyVersion } = this.crypto.encrypt(input.apiKey);
    const credential = await this.prisma.aiCredential.create({
      data: {
        organizationId: provider.organizationId,
        aiProviderId: providerId,
        name: input.name,
        encryptedApiKey: ciphertext,
        keyVersion,
        maskedApiKey: maskApiKey(input.apiKey),
        usageLimit: input.usageLimit ?? null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        createdById: user.id,
      },
    });
    return {
      id: credential.id,
      name: credential.name,
      status: credential.status,
      maskedApiKey: credential.maskedApiKey,
      usageLimit: credential.usageLimit,
      usageCount: credential.usageCount,
      expiresAt: credential.expiresAt?.toISOString() ?? null,
      lastUsedAt: credential.lastUsedAt?.toISOString() ?? null,
      createdAt: credential.createdAt.toISOString(),
    };
  }

  async updateCredential(
    user: AuthenticatedUser,
    credentialId: string,
    input: {
      name?: string;
      status?: 'ACTIVE' | 'DISABLED';
      usageLimit?: number | null;
      expiresAt?: string | null;
      apiKey?: string;
    },
  ) {
    const credential = await this.getCredentialOrThrow(credentialId);
    this.assertAccess(user, credential);

    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.status !== undefined) data.status = input.status;
    if (input.usageLimit !== undefined) data.usageLimit = input.usageLimit;
    if (input.expiresAt !== undefined) {
      data.expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    }
    if (input.apiKey !== undefined) {
      const { ciphertext, keyVersion } = this.crypto.encrypt(input.apiKey);
      data.encryptedApiKey = ciphertext;
      data.keyVersion = keyVersion;
      data.maskedApiKey = maskApiKey(input.apiKey);
      data.status = 'ACTIVE';
    }
    const updated = await this.prisma.aiCredential.update({
      where: { id: credentialId },
      data,
    });
    return {
      id: updated.id,
      name: updated.name,
      status: updated.status,
      maskedApiKey: updated.maskedApiKey,
      usageLimit: updated.usageLimit,
      usageCount: updated.usageCount,
      expiresAt: updated.expiresAt?.toISOString() ?? null,
      lastUsedAt: updated.lastUsedAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async deleteCredential(user: AuthenticatedUser, credentialId: string): Promise<void> {
    const credential = await this.getCredentialOrThrow(credentialId);
    this.assertAccess(user, credential);
    await this.prisma.aiCredential.delete({ where: { id: credentialId } });
  }

  /* ── Models ────────────────────────────────────────────────────────────── */

  async listModels(user: AuthenticatedUser, providerId?: string) {
    const models = await this.prisma.aiModel.findMany({
      where: {
        isActive: true,
        provider: {
          status: 'ACTIVE',
          organizationId: user.organizationId ?? undefined,
          ...(providerId ? { id: providerId } : {}),
        },
      },
      orderBy: { displayName: 'asc' },
      include: { provider: { select: { id: true, name: true, providerType: true } } },
    });
    return models.map((m) => ({
      id: m.id,
      providerId: m.provider.id,
      providerName: m.provider.name,
      providerType: m.provider.providerType,
      modelId: m.modelId,
      displayName: m.displayName,
      contextWindow: m.contextWindow,
      supportsStreaming: m.supportsStreaming,
      supportsFiles: m.supportsFiles,
      supportsTools: m.supportsTools,
      isActive: m.isActive,
    }));
  }

  async addModel(
    user: AuthenticatedUser,
    providerId: string,
    input: {
      modelId: string;
      displayName?: string;
      contextWindow?: number;
      supportsStreaming?: boolean;
      supportsFiles?: boolean;
      supportsTools?: boolean;
    },
  ) {
    const provider = await this.getProviderOrThrow(providerId);
    this.assertAccess(user, provider);
    const existing = await this.prisma.aiModel.findUnique({
      where: { aiProviderId_modelId: { aiProviderId: providerId, modelId: input.modelId } },
    });
    if (existing) {
      throw new ConflictException({
        code: 'MODEL_EXISTS',
        message: `Model ${input.modelId} already exists on this provider`,
      });
    }
    const model = await this.prisma.aiModel.create({
      data: {
        aiProviderId: providerId,
        modelId: input.modelId,
        displayName: input.displayName ?? input.modelId,
        contextWindow: input.contextWindow ?? null,
        supportsStreaming: input.supportsStreaming ?? true,
        supportsFiles: input.supportsFiles ?? false,
        supportsTools: input.supportsTools ?? false,
      },
    });
    return model;
  }

  async updateModel(
    user: AuthenticatedUser,
    modelId: string,
    input: Partial<{
      displayName: string;
      contextWindow: number | null;
      supportsStreaming: boolean;
      supportsFiles: boolean;
      supportsTools: boolean;
      isActive: boolean;
      priceInput: number | null;
      priceOutput: number | null;
    }>,
  ) {
    const model = await this.prisma.aiModel.findUnique({
      where: { id: modelId },
      include: { provider: { select: { organizationId: true } } },
    });
    if (!model) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Model not found' });
    this.assertAccess(user, model.provider);
    return this.prisma.aiModel.update({ where: { id: modelId }, data: input });
  }

  async deleteModel(user: AuthenticatedUser, modelId: string): Promise<void> {
    const model = await this.prisma.aiModel.findUnique({
      where: { id: modelId },
      include: { provider: { select: { organizationId: true } } },
    });
    if (!model) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Model not found' });
    this.assertAccess(user, model.provider);
    await this.prisma.aiModel.delete({ where: { id: modelId } });
  }

  /** Pull the live model list from the provider endpoint and upsert locally. */
  async syncModels(user: AuthenticatedUser, providerId: string) {
    const provider = await this.getProviderOrThrow(providerId);
    this.assertAccess(user, provider);
    const credential = await this.getUsableCredential(providerId);
    const adapter = getAdapter(provider.providerType);
    const apiKey = credential
      ? this.crypto.decrypt(credential.encryptedApiKey)
      : '';
    const remote = await adapter.listModels({
      apiKey,
      baseUrl: provider.baseUrl,
      apiVersion: provider.apiVersion,
    });

    let added = 0;
    for (const modelId of remote) {
      const existing = await this.prisma.aiModel.findUnique({
        where: { aiProviderId_modelId: { aiProviderId: providerId, modelId } },
      });
      if (!existing) {
        await this.prisma.aiModel.create({
          data: { aiProviderId: providerId, modelId, displayName: modelId },
        });
        added++;
      }
    }
    await this.prisma.aiProvider.update({
      where: { id: providerId },
      data: { healthStatus: 'OK', lastHealthCheckAt: new Date() },
    });
    return { discovered: remote.length, added };
  }

  async healthCheck(user: AuthenticatedUser, providerId: string) {
    const provider = await this.getProviderOrThrow(providerId);
    this.assertAccess(user, provider);
    const credential = await this.getUsableCredential(providerId);
    const adapter = getAdapter(provider.providerType);
    const apiKey = credential ? this.crypto.decrypt(credential.encryptedApiKey) : '';
    const result = await adapter.healthCheck({
      apiKey,
      baseUrl: provider.baseUrl,
      apiVersion: provider.apiVersion,
    });
    await this.prisma.aiProvider.update({
      where: { id: providerId },
      data: {
        healthStatus: result.ok ? 'OK' : 'ERROR',
        lastHealthCheckAt: new Date(),
      },
    });
    return result;
  }

  /* ── Internals shared with the chat engine ─────────────────────────────── */

  async getProviderOrThrow(providerId: string) {
    const provider = await this.prisma.aiProvider.findUnique({ where: { id: providerId } });
    if (!provider) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Provider not found' });
    return provider;
  }

  private async getCredentialOrThrow(credentialId: string) {
    const credential = await this.prisma.aiCredential.findUnique({
      where: { id: credentialId },
    });
    if (!credential) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Credential not found' });
    return credential;
  }

  /**
   * Picks the best usable credential for a provider: ACTIVE, unexpired,
   * under its usage limit; prefers most recently used. Excludes and marks
   * expired ones.
   */
  async getUsableCredential(providerId: string) {
    const now = new Date();
    const credentials = await this.prisma.aiCredential.findMany({
      where: { aiProviderId: providerId },
      orderBy: [{ status: 'asc' }, { lastUsedAt: 'desc' }],
    });

    for (const c of credentials) {
      if (c.status === 'ACTIVE' && c.expiresAt && c.expiresAt < now) {
        await this.prisma.aiCredential.update({
          where: { id: c.id },
          data: { status: 'EXPIRED' },
        });
        continue;
      }
      if (c.status !== 'ACTIVE') continue;
      if (c.usageLimit !== null && c.usageCount >= c.usageLimit) continue;
      return c;
    }
    return null;
  }

  /** Resolves (provider, model, credential) for a chat call, or explains why not. */
  async resolveModelForChat(user: AuthenticatedUser, aiModelId: string) {
    const model = await this.prisma.aiModel.findUnique({
      where: { id: aiModelId },
      include: { provider: true },
    });
    if (!model || !model.isActive) {
      throw new NotFoundException({ code: 'MODEL_NOT_FOUND', message: 'Selected model is not available' });
    }
    this.assertAccess(user, model.provider);
    if (model.provider.status !== 'ACTIVE') {
      throw new ConflictException({
        code: 'PROVIDER_INACTIVE',
        message: `Provider "${model.provider.name}" is currently disabled`,
      });
    }
    const credential = await this.getUsableCredential(model.provider.id);
    if (!credential) {
      throw new ConflictException({
        code: 'NO_ACTIVE_CREDENTIAL',
        message: 'No active API key is configured for this provider. Add one in Settings → Providers.',
      });
    }
    return { model, provider: model.provider, credential };
  }

  async markCredentialUsed(credentialId: string): Promise<void> {
    await this.prisma.aiCredential.update({
      where: { id: credentialId },
      data: { lastUsedAt: new Date(), usageCount: { increment: 1 } },
    });
  }

  async getDefaultModel(user: AuthenticatedUser) {
    if (!user.organizationId) return null;
    const defaultProvider = await this.prisma.aiProvider.findFirst({
      where: { organizationId: user.organizationId, status: 'ACTIVE', isDefault: true },
    });
    const provider =
      defaultProvider ??
      (await this.prisma.aiProvider.findFirst({
        where: { organizationId: user.organizationId, status: 'ACTIVE' },
      }));
    if (!provider) return null;
    const model = await this.prisma.aiModel.findFirst({
      where: { aiProviderId: provider.id, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!model) return null;
    return {
      id: model.id,
      providerId: provider.id,
      providerName: provider.name,
      providerType: provider.providerType,
      modelId: model.modelId,
      displayName: model.displayName,
      contextWindow: model.contextWindow,
      supportsStreaming: model.supportsStreaming,
      supportsFiles: model.supportsFiles,
      supportsTools: model.supportsTools,
      isActive: model.isActive,
    };
  }
}
