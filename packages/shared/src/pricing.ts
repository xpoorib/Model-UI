/**
 * Token pricing table and cost estimation.
 *
 * Prices are USD per 1,000,000 tokens (input / output) and are best-effort
 * reference prices for cost *estimation* only. Admins can override per-model
 * pricing stored on AiModel records; the adapter falls back to this table.
 */

export interface ModelPrice {
  input: number;
  output: number;
  /** Matched as a prefix of the model id; longer matches win. */
  match: string;
}

export const MODEL_PRICES: ModelPrice[] = [
  // OpenAI
  { match: 'gpt-4o-mini', input: 0.15, output: 0.6 },
  { match: 'gpt-4o', input: 2.5, output: 10 },
  { match: 'o1-mini', input: 1.1, output: 4.4 },
  { match: 'o1', input: 15, output: 60 },
  { match: 'gpt-4-turbo', input: 10, output: 30 },
  { match: 'gpt-4-32k', input: 60, output: 120 },
  { match: 'gpt-4', input: 30, output: 60 },
  { match: 'gpt-3.5-turbo', input: 0.5, output: 1.5 },
  { match: 'text-embedding', input: 0.02, output: 0 },
  // Anthropic
  { match: 'claude-3-5-sonnet', input: 3, output: 15 },
  { match: 'claude-3-5-haiku', input: 0.8, output: 4 },
  { match: 'claude-3-opus', input: 15, output: 75 },
  { match: 'claude-3-sonnet', input: 3, output: 15 },
  { match: 'claude-3-haiku', input: 0.25, output: 1.25 },
  // Google Gemini
  { match: 'gemini-2.0-flash', input: 0.1, output: 0.4 },
  { match: 'gemini-1.5-pro', input: 1.25, output: 5 },
  { match: 'gemini-1.5-flash', input: 0.075, output: 0.3 },
  { match: 'gemini-1.0-pro', input: 0.5, output: 1.5 },
  // OpenAI-compatible (self-hosted / OSS)
  { match: 'llama-3.2', input: 0, output: 0 },
  { match: 'llama-3.1', input: 0, output: 0 },
  { match: 'llama3', input: 0, output: 0 },
  { match: 'mistral', input: 0, output: 0 },
  { match: 'qwen', input: 0, output: 0 },
  { match: 'deepseek-chat', input: 0.14, output: 0.28 },
  { match: 'deepseek', input: 0.27, output: 1.1 },
];

/**
 * Estimate cost in USD. `override` comes from per-model admin-configured
 * pricing ({ input, output } USD per 1M tokens) and takes precedence.
 */
export function estimateCost(
  modelId: string,
  promptTokens: number | null | undefined,
  completionTokens: number | null | undefined,
  override?: { input: number; output: number } | null,
): number | null {
  if (promptTokens == null && completionTokens == null) return null;
  const price =
    override ??
    pickPrice(modelId) ?? { input: 0, output: 0 };
  const p = promptTokens ?? 0;
  const c = completionTokens ?? 0;
  return (p * price.input + c * price.output) / 1_000_000;
}

function pickPrice(modelId: string): ModelPrice | undefined {
  const id = modelId.toLowerCase();
  let best: ModelPrice | undefined;
  let bestLen = -1;
  for (const p of MODEL_PRICES) {
    if (id.includes(p.match) && p.match.length > bestLen) {
      best = p;
      bestLen = p.match.length;
    }
  }
  return best;
}

/**
 * Rough client-side token estimate (~4 chars per token for English).
 * Never used for billing — real usage comes from provider responses.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}
