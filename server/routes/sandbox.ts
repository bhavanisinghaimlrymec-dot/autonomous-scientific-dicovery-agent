import { Router } from 'express';
import { SERVER_CONFIG } from '../config.ts';
import { createRateLimiter } from '../middleware.ts';
import { executePythonSandbox } from '../sandbox.ts';
import { sandboxExecuteRequestSchema } from '../schemas.ts';

export const sandboxRouter = Router();

const sandboxLimiter = createRateLimiter({
  windowMs: SERVER_CONFIG.rateLimit.windowMs,
  maxRequests: SERVER_CONFIG.rateLimit.sandboxMaxRequests,
  name: 'sandbox',
});

sandboxRouter.post('/execute', sandboxLimiter, async (req, res) => {
  const parsed = sandboxExecuteRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Code must be a non-empty string under 40,000 characters.' });
    return;
  }

  try {
    const result = await executePythonSandbox(parsed.data.code);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sandbox execution failed.';
    res.status(500).json({ error: message });
  }
});
