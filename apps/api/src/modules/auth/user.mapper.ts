import type { User } from '@prisma/client';
import type { UserPreferences, UserDto } from '@model-ui/shared';

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  accent: 'indigo',
  fontSize: 'md',
  defaultModelId: null,
  defaultSystemPrompt: null,
  storeConversations: true,
  shareWithAdmins: false,
  useForAnalytics: false,
};

export function parsePreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFERENCES };
  return { ...DEFAULT_PREFERENCES, ...(raw as Partial<UserPreferences>) };
}

export function mapUserToDto(user: User & { organization?: { name: string } | null }): UserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl,
    role: user.role,
    organizationId: user.organizationId ?? '',
    organizationName: user.organization?.name ?? '',
    emailVerified: user.emailVerified,
    preferences: parsePreferences(user.preferences),
    createdAt: user.createdAt.toISOString(),
  };
}

export function userSelect() {
  return {
    id: true,
    name: true,
    email: true,
    avatarUrl: true,
    role: true,
    organizationId: true,
    preferences: true,
    emailVerified: true,
    lastLoginAt: true,
    createdAt: true,
    organization: { select: { name: true } },
  } as const;
}
