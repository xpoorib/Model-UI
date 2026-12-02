/** Hard application limits enforced on both client and server. */
export const LIMITS = {
  /** Maximum characters for a single user message. */
  maxMessageLength: 32_000,
  maxSystemPromptLength: 8_000,
  maxTitleLength: 120,
  maxTemplateContentLength: 20_000,
  maxTemplateNameLength: 120,
  maxTagsPerTemplate: 10,
  maxTagLength: 32,
  maxVariablesPerTemplate: 12,
  maxAttachmentsPerMessage: 5,
  /** 20 MB per uploaded file. */
  maxFileSizeBytes: 20 * 1024 * 1024,
  maxNameLength: 80,
  maxPasswordLength: 128,
  minPasswordLength: 10,
  /** Default streaming idle timeout before a provider request is aborted (ms). */
  streamIdleTimeoutMs: 120_000,
  /** Hard cap for a single generation (ms). */
  streamHardTimeoutMs: 300_000,
} as const;

export const RATE_LIMITS = {
  /** login/register/reset attempts per IP. */
  auth: { limit: 10, windowMs: 60_000 },
  /** chat streaming requests per user. */
  chat: { limit: 30, windowMs: 60_000 },
  /** file uploads per user. */
  upload: { limit: 20, windowMs: 60_000 },
  /** generic authenticated API calls per user. */
  api: { limit: 600, windowMs: 60_000 },
} as const;

/** MIME types accepted for chat attachments. */
export const ALLOWED_ATTACHMENT_MIME = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'application/json',
  'text/javascript',
  'application/typescript',
  'application/x-yaml',
  'application/xml',
  'text/x-python',
] as const;

export const TEXT_ATTACHMENT_MIME = [
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'application/json',
  'text/javascript',
  'application/typescript',
  'application/x-yaml',
  'application/xml',
  'text/x-python',
] as const;

export const MODEL_OPTION_RANGES = {
  temperature: { min: 0, max: 2 },
  maxTokens: { min: 1, max: 200_000 },
  topP: { min: 0, max: 1 },
} as const;

export const PAGE_SIZE_DEFAULT = 50;
export const PAGE_SIZE_MAX = 200;
