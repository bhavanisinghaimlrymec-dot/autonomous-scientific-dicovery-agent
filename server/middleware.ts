import crypto from 'crypto';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
};

export const attachRequestId: RequestHandler = (req, res, next) => {
  const incoming = req.header('x-request-id');
  const id =
    incoming && /^[a-zA-Z0-9._-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
};

export const apiRequestLogger: RequestHandler = (req, res, next) => {
  if (req.path === '/health') {
    next();
    return;
  }
  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    console.log(
      `[api] ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${durationMs}ms req=${req.requestId ?? '-'}`
    );
  });
  next();
};

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  name: string;
}): RequestHandler {
  const buckets = new Map<string, RateLimitBucket>();

  // Periodic cleanup to keep memory bounded
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, options.windowMs);
  cleanup.unref();

  return (req: Request, res: Response, next) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.name}:${clientIp}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(options.maxRequests - 1));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.maxRequests - existing.count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests for ${options.name}. Please retry in ${retryAfterSec}s.`,
      });
      return;
    }

    next();
  };
}

export const apiNotFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: `API route not found: ${req.method} ${req.originalUrl.split('?')[0]}`,
  });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request payload exceeds the maximum allowed size.' });
    return;
  }

  console.error(`[api:error] req=${req.requestId ?? '-'}`, err instanceof Error ? err.message : err);
  if (res.headersSent) {
    return;
  }
  res.status(500).json({ error: 'Internal server error.' });
};
