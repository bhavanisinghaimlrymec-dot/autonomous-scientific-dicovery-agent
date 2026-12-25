import { Router } from 'express';
import {
  DEFAULT_RL_PARAMS,
  RL_STRATEGIES,
  createInitialRLState,
  recomputePolicy,
} from '../rl.ts';
import { rlInitRequestSchema, rlRecomputeRequestSchema } from '../schemas.ts';
import type { RLState } from '../types.ts';

export const rlRouter = Router();

rlRouter.get('/strategies', (_req, res) => {
  res.json({
    strategies: RL_STRATEGIES,
    defaultParams: DEFAULT_RL_PARAMS,
  });
});

rlRouter.post('/init', (req, res) => {
  const parsed = rlInitRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid RL hyperparameters.' });
    return;
  }
  const params = parsed.data.rlParams ?? DEFAULT_RL_PARAMS;
  res.json({
    rlParams: params,
    rlState: createInitialRLState(params),
  });
});

rlRouter.post('/recompute', (req, res) => {
  const parsed = rlRecomputeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid RL state or hyperparameters.' });
    return;
  }
  const updated = recomputePolicy(parsed.data.rlState as RLState, parsed.data.rlParams);
  res.json({ rlState: updated });
});
