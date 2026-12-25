import { GoogleGenAI } from '@google/genai';
import { SERVER_CONFIG } from './config.ts';

export const MODEL_ID = SERVER_CONFIG.gemini.modelId;

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Check Settings > Secrets.');
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|503|502|504|ECONNRESET|ETIMEDOUT|overloaded|unavailable/i.test(msg);
}

export async function runWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries = SERVER_CONFIG.gemini.maxRetries
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isTransientError(err)) {
        const delayMs = SERVER_CONFIG.gemini.retryBaseDelayMs * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export function extractJsonObject<T>(rawText: string | undefined, fallbackHint: string): T {
  if (!rawText) {
    throw new Error(`Model returned empty output while generating ${fallbackHint}.`);
  }
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as T;
    }
    throw new Error(`Failed to parse structured JSON for ${fallbackHint}.`);
  }
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'Unexpected model API error.';
  if (/API_KEY_INVALID|GEMINI_API_KEY is not configured|401/i.test(msg)) {
    return {
      status: 400,
      message: 'API key is missing or invalid. Please check your key in Settings > Secrets.',
    };
  }
  if (/PERMISSION_DENIED|403/i.test(msg)) {
    return {
      status: 403,
      message: 'Permission denied by the Gemini API. Please verify your key in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
    return {
      status: 429,
      message: 'Rate limit or quota reached for the Gemini API. Please wait briefly or check your billing tier.',
    };
  }
  return { status: 502, message: msg };
}
