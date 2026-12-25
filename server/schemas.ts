import { z } from 'zod';

export const rlStrategyEnum = z.enum([
  'baseline_comparison',
  'ablation_study',
  'sensitivity_sweep',
  'boundary_stress_test',
  'cross_domain_synthesis',
]);

export const arxivCategoryEnum = z.enum([
  'all',
  'cs.AI',
  'cs.LG',
  'stat.ML',
  'q-bio',
  'physics',
  'quant-ph',
  'cond-mat',
]);

export const arxivSortByEnum = z.enum(['relevance', 'submittedDate', 'lastUpdatedDate']);

export const verdictEnum = z.enum(['Supported', 'Partial', 'Inconclusive', 'Refuted']);

export const paperSchema = z.object({
  id: z.string().max(120),
  arxivId: z.string().max(120),
  title: z.string().max(500),
  authors: z.array(z.string().max(120)).max(25),
  summary: z.string().max(4000),
  published: z.string().max(60),
  updated: z.string().max(60).optional(),
  categories: z.array(z.string().max(40)).max(15).optional(),
  primaryCategory: z.string().max(40),
  absUrl: z.string().max(300),
  pdfUrl: z.string().max(300).optional(),
});

export const figureSchema = z.object({
  fileName: z.string().max(200),
  summary: z.string().max(2000),
  extractedVariables: z.array(z.string().max(120)).max(20),
  keyTrends: z.array(z.string().max(400)).max(15),
  anomalies: z.array(z.string().max(400)).max(15),
  candidateEquations: z.array(z.string().max(300)).max(10),
  suggestedHypotheses: z.array(z.string().max(500)).max(10),
});

export const rlParamsSchema = z.object({
  explorationConstant: z.number().finite().min(0).max(3),
  temperature: z.number().finite().min(0.05).max(2),
  discountFactor: z.number().finite().min(0.1).max(1),
  weights: z.object({
    empiricalRigor: z.number().finite().min(0).max(1),
    novelty: z.number().finite().min(0).max(1),
    executionReliability: z.number().finite().min(0).max(1),
    effectMagnitude: z.number().finite().min(0).max(1),
  }),
});

export const rlStateSchema = z.object({
  strategies: z.record(
    z.string(),
    z.object({
      id: rlStrategyEnum,
      label: z.string().max(100),
      visits: z.number().int().min(0).max(10_000),
      totalReward: z.number().finite(),
      meanReward: z.number().finite(),
      ucbScore: z.number().finite(),
      policyProb: z.number().finite(),
    })
  ),
  history: z
    .array(
      z.object({
        iteration: z.number().int().min(1).max(10_000),
        strategy: rlStrategyEnum,
        strategyLabel: z.string().max(100),
        reward: z.number().finite(),
        cumulativeReturn: z.number().finite(),
        empiricalRigor: z.number().finite(),
        novelty: z.number().finite(),
        executionReliability: z.number().finite(),
        effectMagnitude: z.number().finite(),
        verdict: verdictEnum,
      })
    )
    .max(200),
  nextRecommended: rlStrategyEnum,
  totalIterations: z.number().int().min(0).max(10_000),
  cumulativeReturn: z.number().finite(),
});

export const analyzeFigureRequestSchema = z.object({
  fileName: z.string().min(1).max(200),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  base64Data: z
    .string()
    .min(10)
    .max(8_000_000)
    .regex(/^[A-Za-z0-9+/=\r\n]+$/, 'base64Data must contain valid base64 characters.'),
  researchContext: z.string().max(1000).optional(),
});

export const hypothesizeRequestSchema = z.object({
  query: z.string().min(2).max(500),
  iteration: z.number().int().min(1).max(20),
  strategy: rlStrategyEnum,
  papers: z.array(paperSchema).max(12),
  figures: z.array(figureSchema).max(5).optional(),
  priorIterations: z
    .array(
      z.object({
        iteration: z.number().int().min(1),
        strategy: z.string().max(80),
        hypothesisTitle: z.string().max(500),
        verdict: z.string().max(40),
        reward: z.number().finite(),
        critique: z.string().max(2000),
        metrics: z.record(z.string(), z.union([z.number().finite(), z.string().max(200)])),
      })
    )
    .max(12)
    .optional(),
});

export const generateCodeRequestSchema = z.object({
  query: z.string().min(2).max(500),
  hypothesis: z.object({
    title: z.string().max(500),
    statement: z.string().max(2000),
    nullHypothesis: z.string().max(1500),
    mechanism: z.string().max(2000),
    experimentalProtocol: z.string().max(2000),
    falsificationCriteria: z.string().max(1500),
    targetMetrics: z.array(z.string().max(120)).max(20),
  }),
  strategy: rlStrategyEnum,
});

export const fixCodeRequestSchema = z.object({
  code: z.string().min(1).max(40_000),
  errorOutput: z.string().min(1).max(8_000),
  hypothesisTitle: z.string().max(400).optional(),
});

export const sandboxExecuteRequestSchema = z.object({
  code: z.string().min(1).max(40_000),
});

export const evaluateRlRequestSchema = z.object({
  query: z.string().min(2).max(500),
  strategy: rlStrategyEnum,
  hypothesis: z.object({
    title: z.string().max(500),
    statement: z.string().max(2000),
    falsificationCriteria: z.string().max(1500),
    noveltyRationale: z.string().max(1500),
  }),
  sandboxResult: z.object({
    success: z.boolean(),
    blocked: z.boolean(),
    stdout: z.string().max(12_000),
    stderr: z.string().max(4_000),
    metrics: z.record(z.string(), z.union([z.number().finite(), z.string().max(200)])),
    plotCount: z.number().int().min(0).max(50),
  }),
  rlState: rlStateSchema,
  rlParams: rlParamsSchema,
});

export const rlRecomputeRequestSchema = z.object({
  rlState: rlStateSchema,
  rlParams: rlParamsSchema,
});

export const rlInitRequestSchema = z.object({
  rlParams: rlParamsSchema.optional(),
});

export const synthesizeDraftRequestSchema = z.object({
  query: z.string().min(2).max(500),
  papers: z.array(paperSchema).max(15),
  figures: z.array(figureSchema).max(5).optional(),
  iterations: z
    .array(
      z.object({
        iteration: z.number().int().min(1),
        strategy: z.string().max(80),
        hypothesis: z.object({
          title: z.string().max(500),
          statement: z.string().max(2000),
          nullHypothesis: z.string().max(1500),
          mechanism: z.string().max(2000),
          falsificationCriteria: z.string().max(1500),
          citedArxivIds: z.array(z.string().max(120)).max(20),
        }),
        sandboxSuccess: z.boolean(),
        stdout: z.string().max(4_000),
        metrics: z.record(z.string(), z.union([z.number().finite(), z.string().max(200)])),
        reward: z.object({
          total: z.number().finite(),
          empiricalRigor: z.number().finite(),
          novelty: z.number().finite(),
          executionReliability: z.number().finite(),
          effectMagnitude: z.number().finite(),
          verdict: z.string().max(40),
          critique: z.string().max(2000),
        }),
      })
    )
    .max(30),
  cumulativeReturn: z.number().finite(),
});
