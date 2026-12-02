import type { AiProvider, AiCredential, AiModel } from '@prisma/client';
import type { AiModelDto, AiProviderDto, CredentialDto } from '@model-ui/shared';

export function mapCredentialToDto(c: AiCredential): CredentialDto {
  return {
    id: c.id,
    name: c.name,
    status: c.status,
    maskedApiKey: c.maskedApiKey,
    usageLimit: c.usageLimit,
    usageCount: c.usageCount,
    expiresAt: c.expiresAt?.toISOString() ?? null,
    lastUsedAt: c.lastUsedAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
  };
}

export function mapModelToDto(m: AiModel, provider: { id: string; name: string; providerType: AiProvider['providerType'] }): AiModelDto {
  return {
    id: m.id,
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.providerType,
    modelId: m.modelId,
    displayName: m.displayName,
    contextWindow: m.contextWindow,
    supportsStreaming: m.supportsStreaming,
    supportsFiles: m.supportsFiles,
    supportsTools: m.supportsTools,
    isActive: m.isActive,
  };
}

export function mapProviderToDto(
  p: AiProvider & { credentials: AiCredential[]; models: AiModel[] },
): AiProviderDto {
  return {
    id: p.id,
    name: p.name,
    providerType: p.providerType,
    baseUrl: p.baseUrl,
    apiVersion: p.apiVersion,
    status: p.status,
    isDefault: p.isDefault,
    healthStatus: p.healthStatus,
    lastHealthCheckAt: p.lastHealthCheckAt?.toISOString() ?? null,
    credentials: p.credentials.map(mapCredentialToDto),
    models: p.models.map((m) => mapModelToDto(m, p)),
    createdAt: p.createdAt.toISOString(),
  };
}
