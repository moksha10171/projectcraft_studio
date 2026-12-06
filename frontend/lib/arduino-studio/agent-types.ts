/** AI provider settings the user configures in the assistant drawer (stored in localStorage). */

export type AIProvider = 'gemini' | 'groq' | 'openai' | 'anthropic' | 'custom';

export const PROVIDER_LABELS: Record<AIProvider, string> = {
  gemini: 'Google Gemini',
  groq: 'Groq',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  custom: 'Custom / Local',
};

export const PROVIDER_DEFAULT_MODELS: Record<AIProvider, string> = {
  gemini: 'gemini-flash-latest',
  groq: 'openai/gpt-oss-120b',
  openai: 'gpt-5.4-mini',
  anthropic: 'claude-haiku-5-5',
  custom: 'local-model',
};

/**
 * Suggested IDs, newest first, with a previous release kept for fallback. Any ID the provider accepts can be typed,
 * so a stale suggestion never blocks anyone. Gemini's "-latest" alias follows Google's newest Flash model.
 */
export const PROVIDER_MODEL_SUGGESTIONS: Record<AIProvider, string[]> = {
  gemini: ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.1-pro-preview'],
  groq: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  openai: ['gpt-5.4-mini', 'gpt-6.2-astra', 'gpt-6-astra'],
  anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2'],
  custom: [],
};

export const PROVIDER_BASE_URLS: Record<AIProvider, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  groq: 'https://api.groq.com/openai/v1',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  custom: 'http://localhost:11434/v1',
};

/** Output limit for a new provider. Reasoning models spend part of it thinking before they answer. */
export const DEFAULT_MAX_TOKENS = 16384;

// ─── Model Section (a single AI agent config) ────────────────────────────────

export interface ModelSection {
  id: string;
  name: string;                   // Display name e.g. "My Gemini Flash"
  provider: AIProvider;
  apiKey: string;                 // User-supplied key (stored in localStorage only)
  model: string;                  // Model identifier
  baseUrl?: string;               // Custom provider URL override
  systemPromptOverride?: string;  // Optional custom system prompt
  temperature?: number;           // 0.0–1.0, default 0.2
  maxTokens?: number;             // Max output tokens, default DEFAULT_MAX_TOKENS
  supportsNativeTools?: boolean;  // When false, use text tool_call fallback (Ollama etc.)
  isActive: boolean;              // Whether this is the currently selected model
  addedAt: number;                // Timestamp for ordering
}

export function createModelSection(
  provider: AIProvider = 'gemini',
  name?: string
): ModelSection {
  return {
    id: `model_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name || `${PROVIDER_LABELS[provider]} Agent`,
    provider,
    apiKey: '',
    model: PROVIDER_DEFAULT_MODELS[provider],
    baseUrl: PROVIDER_BASE_URLS[provider],
    temperature: 0.2, // Exact edits and tool arguments favour low randomness.
    maxTokens: DEFAULT_MAX_TOKENS,
    supportsNativeTools: provider !== 'custom',
    isActive: false,
    addedAt: Date.now(),
  };
}
