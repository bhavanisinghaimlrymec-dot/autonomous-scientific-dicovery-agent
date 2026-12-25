import express from 'express';
import { SERVER_CONFIG } from './config.ts';
import {
  apiNotFoundHandler,
  apiRequestLogger,
  attachRequestId,
  errorHandler,
  securityHeaders,
} from './middleware.ts';
import { agentRouter } from './routes/agent.ts';
import { arxivRouter } from './routes/arxiv.ts';
import { healthRouter } from './routes/health.ts';
import { rlRouter } from './routes/rl.ts';
import { sandboxRouter } from './routes/sandbox.ts';

export function createApiRouter(): express.Router {
  const api = express.Router();
  api.use(apiRequestLogger);
  api.use('/health', healthRouter);
  api.use('/arxiv', arxivRouter);
  api.use('/agent', agentRouter);
  api.use('/sandbox', sandboxRouter);
  api.use('/rl', rlRouter);
  api.use(apiNotFoundHandler);
  return api;
}

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeaders);
  app.use(attachRequestId);
  app.use(express.json({ limit: SERVER_CONFIG.jsonBodyLimit }));
  app.use('/api', createApiRouter());

  return app;
}

export { errorHandler };
