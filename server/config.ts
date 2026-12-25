function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const SERVER_CONFIG = {
  port: parsePositiveInt(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  jsonBodyLimit: '10mb',
  gemini: {
    modelId: process.env.GEMINI_MODEL_ID || 'gemini-helium',
    maxRetries: 2,
    retryBaseDelayMs: 600,
  },
  arxiv: {
    endpoint: 'https://export.arxiv.org/api/query',
    timeoutMs: 14_000,
    maxXmlBytes: 2 * 1024 * 1024,
    userAgent: 'MeridianResearch/1.0 (Academic Discovery Workbench)',
  },
  sandbox: {
    maxCodeLength: 40_000,
    maxOutputBytes: 64 * 1024,
    timeoutMs: 6_000,
    cpuLimitSeconds: 5,
    memoryLimitBytes: 512 * 1024 * 1024,
    maxConcurrentRuns: 4,
  },
  rateLimit: {
    windowMs: 60_000,
    agentMaxRequests: 60,
    sandboxMaxRequests: 40,
    arxivMaxRequests: 30,
  },
} as const;
