import type { ProviderType } from '@model-ui/shared';
import { AnthropicAdapter } from './anthropic.adapter';
import { AzureOpenAIAdapter } from './azure-openai.adapter';
import { GeminiAdapter } from './gemini.adapter';
import { OpenAIAdapter } from './openai.adapter';
import { OpenAICompatibleAdapter } from './openai-compatible.adapter';
import type { ProviderAdapter } from './adapter.types';

/**
 * Adapter registry — the single extension point of the provider integration
 * layer. Registering a new provider type requires no changes to the chat engine.
 */
const ADAPTERS: Record<ProviderType, ProviderAdapter> = {
  OPENAI: new OpenAIAdapter(),
  ANTHROPIC: new AnthropicAdapter(),
  GEMINI: new GeminiAdapter(),
  AZURE_OPENAI: new AzureOpenAIAdapter(),
  OPENAI_COMPATIBLE: new OpenAICompatibleAdapter(),
};

export function getAdapter(providerType: ProviderType): ProviderAdapter {
  const adapter = ADAPTERS[providerType];
  if (!adapter) {
    throw new Error(`No adapter registered for provider type: ${providerType}`);
  }
  return adapter;
}

export function defaultBaseUrlFor(providerType: ProviderType): string | null {
  switch (providerType) {
    case 'OPENAI':
      return 'https://api.openai.com/v1';
    case 'ANTHROPIC':
      return 'https://api.anthropic.com';
    case 'GEMINI':
      return 'https://generativelanguage.googleapis.com';
    case 'AZURE_OPENAI':
      return null; // must be provided by the user
    case 'OPENAI_COMPATIBLE':
      return null; // must be provided by the user
  }
}

export const SUPPORTED_PROVIDER_TYPES = Object.keys(ADAPTERS) as ProviderType[];
