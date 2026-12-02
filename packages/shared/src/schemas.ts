import { z } from 'zod';
import {
  LIMITS,
  MODEL_OPTION_RANGES,
  PAGE_SIZE_MAX,
} from './constants';

/* ── Pagination / query params ─────────────────────────────────────────────── */

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(50),
});

/* ── Auth ──────────────────────────────────────────────────────────────────── */

export const passwordSchema = z
  .string()
  .min(LIMITS.minPasswordLength, `Password must be at least ${LIMITS.minPasswordLength} characters`)
  .max(LIMITS.maxPasswordLength)
  .regex(/[a-zA-Z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.maxNameLength),
  email: z.string().trim().toLowerCase().email().max(254),
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(LIMITS.maxPasswordLength),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10).max(200),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.maxNameLength).optional(),
  avatarUrl: z.string().url().max(2048).nullish(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/* ── Preferences / appearance ──────────────────────────────────────────────── */

export const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  accent: z
    .enum(['indigo', 'blue', 'violet', 'emerald', 'rose', 'amber'])
    .optional(),
  fontSize: z.enum(['sm', 'md', 'lg']).optional(),
  defaultModelId: z.string().cuid().nullish(),
  defaultSystemPrompt: z.string().max(LIMITS.maxSystemPromptLength).nullish(),
  defaultTemperature: z
    .number()
    .min(MODEL_OPTION_RANGES.temperature.min)
    .max(MODEL_OPTION_RANGES.temperature.max)
    .optional(),
  defaultMaxTokens: z
    .number()
    .int()
    .min(MODEL_OPTION_RANGES.maxTokens.min)
    .max(MODEL_OPTION_RANGES.maxTokens.max)
    .nullish(),
  defaultTopP: z
    .number()
    .min(MODEL_OPTION_RANGES.topP.min)
    .max(MODEL_OPTION_RANGES.topP.max)
    .nullish(),
  storeConversations: z.boolean().optional(),
  shareWithAdmins: z.boolean().optional(),
  useForAnalytics: z.boolean().optional(),
});
export type PreferencesInput = z.infer<typeof preferencesSchema>;

/* ── Conversations ─────────────────────────────────────────────────────────── */

const sampling = z.object({
  temperature: z
    .number()
    .min(MODEL_OPTION_RANGES.temperature.min)
    .max(MODEL_OPTION_RANGES.temperature.max),
  maxTokens: z
    .number()
    .int()
    .min(MODEL_OPTION_RANGES.maxTokens.min)
    .max(MODEL_OPTION_RANGES.maxTokens.max),
  topP: z.number().min(MODEL_OPTION_RANGES.topP.min).max(MODEL_OPTION_RANGES.topP.max),
});

export const createConversationSchema = z.object({
  title: z.string().trim().max(LIMITS.maxTitleLength).optional(),
  modelId: z.string().min(1).max(200),
  systemPrompt: z.string().max(LIMITS.maxSystemPromptLength).nullish(),
  ...sampling.partial().shape,
});
export type CreateConversationInput = z.infer<typeof createConversationSchema>;

export const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(LIMITS.maxTitleLength).optional(),
  isPinned: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  modelId: z.string().min(1).max(200).optional(),
  systemPrompt: z.string().max(LIMITS.maxSystemPromptLength).nullish(),
  ...sampling.partial().shape,
});
export type UpdateConversationInput = z.infer<typeof updateConversationSchema>;

export const listConversationsSchema = paginationSchema.extend({
  q: z.string().trim().max(200).optional(),
  archived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

/* ── Chat / messages ───────────────────────────────────────────────────────── */

export const chatRequestSchema = z.object({
  conversationId: z.string().cuid(),
  content: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(LIMITS.maxMessageLength),
  attachmentIds: z.array(z.string().cuid()).max(LIMITS.maxAttachmentsPerMessage).optional(),
  overrides: z
    .object({
      modelId: z.string().min(1).max(200).optional(),
      systemPrompt: z.string().max(LIMITS.maxSystemPromptLength).optional(),
      ...sampling.shape,
    })
    .partial()
    .optional(),
});
export type ChatRequestInput = z.infer<typeof chatRequestSchema>;

export const editMessageSchema = z.object({
  content: z.string().trim().min(1).max(LIMITS.maxMessageLength),
});

export const listMessagesSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
  before: z.string().cuid().optional(),
});

export const branchConversationSchema = z.object({
  messageId: z.string().cuid().optional(),
  title: z.string().trim().max(LIMITS.maxTitleLength).optional(),
});

export const exportFormatSchema = z.object({
  format: z.enum(['json', 'markdown', 'text']).default('json'),
});

/* ── Prompt templates ──────────────────────────────────────────────────────── */

export const templateVariableSchema = z.object({
  name: z.string().trim().min(1).max(64).regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Variable names must be alphanumeric'),
  description: z.string().trim().max(300).optional(),
  defaultValue: z.string().max(2000).optional(),
});

export const createTemplateSchema = z.object({
  title: z.string().trim().min(1).max(LIMITS.maxTemplateNameLength),
  content: z.string().min(1).max(LIMITS.maxTemplateContentLength),
  variables: z.array(templateVariableSchema).max(LIMITS.maxVariablesPerTemplate).default([]),
  category: z.string().trim().max(64).optional(),
  tags: z.array(z.string().trim().min(1).max(LIMITS.maxTagLength)).max(LIMITS.maxTagsPerTemplate).default([]),
  isFavorite: z.boolean().default(false),
});
export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;

export const updateTemplateSchema = createTemplateSchema.partial();

export const listTemplatesSchema = z.object({
  q: z.string().trim().max(200).optional(),
  category: z.string().trim().max(64).optional(),
  tag: z.string().trim().max(LIMITS.maxTagLength).optional(),
  favorite: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

/* ── Providers & credentials ───────────────────────────────────────────────── */

export const providerTypeSchema = z.enum([
  'OPENAI',
  'ANTHROPIC',
  'GEMINI',
  'AZURE_OPENAI',
  'OPENAI_COMPATIBLE',
]);
export type ProviderTypeInput = z.infer<typeof providerTypeSchema>;

const modelSeedSchema = z.object({
  modelId: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(200).optional(),
  contextWindow: z.number().int().positive().max(10_000_000).optional(),
  supportsStreaming: z.boolean().optional(),
  supportsFiles: z.boolean().optional(),
  supportsTools: z.boolean().optional(),
});

export const createProviderSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    providerType: providerTypeSchema,
    /** Required for OPENAI_COMPATIBLE / optional override for others. */
    baseUrl: z.string().url().max(500).optional(),
    apiVersion: z.string().trim().max(50).optional(),
    models: z.array(modelSeedSchema).max(100).default([]),
  })
  .refine(
    (v) => v.providerType === 'OPENAI_COMPATIBLE' ? Boolean(v.baseUrl) : true,
    { message: 'baseUrl is required for OPENAI_COMPATIBLE providers', path: ['baseUrl'] },
  )
  .refine(
    (v) => v.providerType === 'AZURE_OPENAI' ? Boolean(v.baseUrl) : true,
    { message: 'Azure OpenAI requires the resource baseUrl (e.g. https://myresource.openai.azure.com)', path: ['baseUrl'] },
  );
export type CreateProviderInput = z.infer<typeof createProviderSchema>;

export const updateProviderSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  baseUrl: z.string().url().max(500).optional(),
  apiVersion: z.string().trim().max(50).nullish(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  isDefault: z.boolean().optional(),
});
export type UpdateProviderInput = z.infer<typeof updateProviderSchema>;

export const createCredentialSchema = z.object({
  name: z.string().trim().min(1).max(100),
  apiKey: z.string().trim().min(8, 'API key looks too short').max(4096),
  usageLimit: z.number().int().min(1).max(100_000_000).nullish(),
  expiresAt: z.string().datetime({ offset: true }).nullish(),
});
export type CreateCredentialInput = z.infer<typeof createCredentialSchema>;

export const updateCredentialSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  usageLimit: z.number().int().min(1).max(100_000_000).nullish(),
  expiresAt: z.string().datetime({ offset: true }).nullish(),
  apiKey: z.string().trim().min(8).max(4096).optional(),
});
export type UpdateCredentialInput = z.infer<typeof updateCredentialSchema>;

export const createModelSchema = modelSeedSchema;
export const updateModelSchema = modelSeedSchema.partial().extend({
  isActive: z.boolean().optional(),
});

/* ── Admin ─────────────────────────────────────────────────────────────────── */

export const adminListUsersSchema = paginationSchema.extend({
  q: z.string().trim().max(200).optional(),
  role: z.enum(['USER', 'ADMIN']).optional(),
});

export const adminUpdateUserSchema = z.object({
  role: z.enum(['USER', 'ADMIN']).optional(),
  isDisabled: z.boolean().optional(),
});

export const adminListAuditSchema = paginationSchema.extend({
  action: z.string().trim().max(100).optional(),
  userId: z.string().cuid().optional(),
});

export const adminUsageSchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  userId: z.string().cuid().optional(),
});

/* ── Utility ───────────────────────────────────────────────────────────────── */

/** Interpolate {{variable}} placeholders in a template. */
export function interpolateTemplate(
  content: string,
  values: Record<string, string>,
): { result: string; missing: string[] } {
  const missing: string[] = [];
  const result = content.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, name: string) => {
    const v = values[name];
    if (v === undefined || v === null) {
      missing.push(name);
      return `{{${name}}}`;
    }
    return v;
  });
  return { result, missing: [...new Set(missing)] };
}

export const templateVariablePattern = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;
