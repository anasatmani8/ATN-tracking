import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { createAnthropicProvider } from './anthropic.ts';
import { createOpenAIProvider } from './openai.ts';
import type { CoachProvider } from './types.ts';

export const KI_CONNECT_URL = 'https://chat.kiconnect.nrw/api/v1';

/** Builds the configured provider from server-side settings; null when something is missing. */
export function providerFromEnv(env: (k: string) => string, timeoutMs: number): CoachProvider | null {
  const which = env('COACH_PROVIDER') || (env('KI_API_KEY') ? 'kiconnect' : 'anthropic');
  if (which === 'anthropic' && env('ANTHROPIC_API_KEY')) {
    const effort = env('COACH_EFFORT') as 'low' | 'medium' | 'high' | '';
    return createAnthropicProvider({
      client: new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), timeout: timeoutMs, maxRetries: 1 }),
      model: env('COACH_MODEL') || undefined,
      effort: effort || undefined,
    });
  }
  const openaiModel = env('COACH_MODEL') || env('OPENAI_MODEL');
  if (which === 'openai' && env('OPENAI_API_KEY') && openaiModel) {
    return createOpenAIProvider({ client: new OpenAI({ apiKey: env('OPENAI_API_KEY'), timeout: timeoutMs, maxRetries: 1 }), model: openaiModel });
  }
  const kiModel = env('COACH_MODEL') || env('KI_MODEL');
  if (which === 'kiconnect' && env('KI_API_KEY') && kiModel) {
    return createOpenAIProvider({
      id: 'kiconnect',
      client: new OpenAI({ apiKey: env('KI_API_KEY'), baseURL: env('KI_BASE_URL') || KI_CONNECT_URL, timeout: timeoutMs, maxRetries: 1 }),
      model: kiModel,
    });
  }
  return null;
}
