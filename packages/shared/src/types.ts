export type Role = 'USER' | 'ADMIN';

export type MessageRole = 'USER' | 'ASSISTANT' | 'SYSTEM';

export type MessageStatus = 'COMPLETED' | 'STREAMING' | 'FAILED' | 'STOPPED';

export type ProviderType =
  | 'OPENAI'
  | 'ANTHROPIC'
  | 'GEMINI'
  | 'AZURE_OPENAI'
  | 'OPENAI_COMPATIBLE';

export type ProviderStatus = 'ACTIVE' | 'INACTIVE';

export type CredentialStatus = 'ACTIVE' | 'DISABLED' | 'EXPIRED' | 'REVOKED';

export type Theme = 'light' | 'dark' | 'system';

export type FontSize = 'sm' | 'md' | 'lg';

export type Accent =
  | 'indigo'
  | 'blue'
  | 'violet'
  | 'emerald'
  | 'rose'
  | 'amber';

export interface UserPreferences {
  theme?: Theme;
  accent?: Accent;
  fontSize?: FontSize;
  defaultModelId?: string | null;
  defaultSystemPrompt?: string | null;
  defaultTemperature?: number;
  defaultMaxTokens?: number | null;
  defaultTopP?: number | null;
  storeConversations: boolean;
  shareWithAdmins: boolean;
  useForAnalytics: boolean;
}

export interface SessionDto {
  id: string;
  deviceLabel: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface UserDto {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: Role;
  organizationId: string;
  organizationName: string;
  emailVerified: boolean;
  preferences: UserPreferences;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  user: UserDto;
}

export interface AiModelDto {
  id: string;
  providerId: string;
  providerName: string;
  providerType: ProviderType;
  modelId: string;
  displayName: string;
  contextWindow: number | null;
  supportsStreaming: boolean;
  supportsFiles: boolean;
  supportsTools: boolean;
  isActive: boolean;
}

export interface AiProviderDto {
  id: string;
  name: string;
  providerType: ProviderType;
  baseUrl: string | null;
  apiVersion: string | null;
  status: ProviderStatus;
  isDefault: boolean;
  healthStatus: 'UNKNOWN' | 'OK' | 'ERROR';
  lastHealthCheckAt: string | null;
  credentials: CredentialDto[];
  models: AiModelDto[];
  createdAt: string;
}

export interface CredentialDto {
  id: string;
  name: string;
  status: CredentialStatus;
  /** Masked, e.g. `sk-…f3ab` — never the real key. */
  maskedApiKey: string;
  usageLimit: number | null;
  usageCount: number;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface ConversationDto {
  id: string;
  title: string;
  modelId: string | null;
  systemPrompt: string | null;
  temperature: number | null;
  maxTokens: number | null;
  topP: number | null;
  isPinned: boolean;
  isArchived: boolean;
  messageCount: number;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UsageMetadata {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  estimatedCost: number | null;
  latencyMs: number | null;
}

export interface AttachmentDto {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  fileUrl: string;
  createdAt: string;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  modelId: string | null;
  providerId: string | null;
  usage: UsageMetadata | null;
  attachments: AttachmentDto[];
  createdAt: string;
}

export interface PromptTemplateDto {
  id: string;
  title: string;
  content: string;
  variables: TemplateVariable[];
  category: string | null;
  tags: string[];
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateVariable {
  name: string;
  description?: string;
  defaultValue?: string;
}

export interface ApiErrorShape {
  error: {
    code: string;
    message: string;
    details?: unknown;
    correlationId?: string;
  };
}

export interface HealthCheckResult {
  ok: boolean;
  detail?: string;
}

/* ── Streaming protocol (SSE event payloads) ─────────────────────────────── */

export type StreamEvent =
  | { type: 'start'; messageId: string; conversationId: string; model: string }
  | { type: 'delta'; content: string }
  | {
      type: 'usage';
      usage: {
        promptTokens?: number | null;
        completionTokens?: number | null;
        totalTokens?: number | null;
        estimatedCost?: number | null;
        latencyMs?: number | null;
      };
    }
  | { type: 'done'; messageId: string; status: 'COMPLETED' | 'STOPPED' }
  | { type: 'error'; code: string; message: string; retryable: boolean };

export interface ChatRequest {
  conversationId: string;
  content: string;
  attachmentIds?: string[];
  /** Optional per-message overrides of conversation-level settings. */
  overrides?: {
    modelId?: string;
    systemPrompt?: string;
    temperature?: number;
    maxTokens?: number;
    topP?: number;
  };
}

export interface ConversationExport {
  format: 'json';
  conversation: ConversationDto;
  messages: (MessageDto & { attachments: AttachmentDto[] })[];
  exportedAt: string;
  exportedBy: string;
}

export interface AdminUserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  organizationName: string;
  isDisabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  conversationCount: number;
  totalTokens: number;
}

export interface UsageSummaryDto {
  totalRequests: number;
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCost: number;
  byModel: { modelId: string; requests: number; totalTokens: number; estimatedCost: number }[];
  byDay: { day: string; requests: number; totalTokens: number; estimatedCost: number }[];
}
