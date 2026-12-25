import { Router } from 'express';
import { MODEL_ID } from '../gemini.ts';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    ok: true,
    model: MODEL_ID,
    timestamp: new Date().toISOString(),
  });
});
