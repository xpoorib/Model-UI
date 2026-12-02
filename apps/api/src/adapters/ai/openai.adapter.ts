import { OpenAICompatibleAdapter } from './openai-compatible.adapter';

/**
 * OpenAI adapter — the OpenAI-compatible flow against api.openai.com.
 * Kept as a distinct class so provider-specific defaults (base URL, error
 * copy) can evolve independently of generic compatible endpoints.
 */
export class OpenAIAdapter extends OpenAICompatibleAdapter {
  constructor() {
    super('OPENAI');
  }

  protected override displayName(): string {
    return 'OpenAI';
  }
}
