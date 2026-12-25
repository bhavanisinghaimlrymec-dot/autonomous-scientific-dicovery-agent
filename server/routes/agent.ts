import { Router } from 'express';
import { validateArxivHttpsUrl } from '../arxiv.ts';
import { SERVER_CONFIG } from '../config.ts';
import {
  MODEL_ID,
  extractJsonObject,
  formatGeminiError,
  getGeminiClient,
  runWithRetry,
} from '../gemini.ts';
import { createRateLimiter } from '../middleware.ts';
import { RL_STRATEGIES, computeRewardAndAdvance } from '../rl.ts';
import {
  analyzeFigureRequestSchema,
  evaluateRlRequestSchema,
  fixCodeRequestSchema,
  generateCodeRequestSchema,
  hypothesizeRequestSchema,
  synthesizeDraftRequestSchema,
} from '../schemas.ts';
import type { Hypothesis, RLState, RLStrategyId, ResearchManuscript, Verdict } from '../types.ts';

export const agentRouter = Router();

const agentLimiter = createRateLimiter({
  windowMs: SERVER_CONFIG.rateLimit.windowMs,
  maxRequests: SERVER_CONFIG.rateLimit.agentMaxRequests,
  name: 'agent',
});

agentRouter.use(agentLimiter);

agentRouter.post('/analyze-figure', async (req, res) => {
  const parsed = analyzeFigureRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid figure upload payload. Supported formats: PNG, JPEG, WebP (base64).',
    });
    return;
  }

  try {
    const ai = getGeminiClient();
    const { fileName, mimeType, base64Data, researchContext } = parsed.data;

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are a multimodal scientific figure analyst. Carefully inspect plots, diagrams, tables, or microscopy images. Extract concrete visual observations, variables, axes, trends, anomalies, plausible governing equations, and testable scientific hypotheses. Respond ONLY with valid JSON matching the requested schema.',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: 'text',
            text: `Analyze this scientific figure ("${fileName}").${researchContext ? ` Research context: ${researchContext}` : ''} Provide structured observations that an autonomous researcher can use to formulate testable Python simulations.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              extractedVariables: { type: 'array', items: { type: 'string' } },
              keyTrends: { type: 'array', items: { type: 'string' } },
              anomalies: { type: 'array', items: { type: 'string' } },
              candidateEquations: { type: 'array', items: { type: 'string' } },
              suggestedHypotheses: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'summary',
              'extractedVariables',
              'keyTrends',
              'anomalies',
              'candidateEquations',
              'suggestedHypotheses',
            ],
          },
        },
        generation_config: { thinking_level: 'medium' },
        store: false,
      })
    );

    const analysis = extractJsonObject<{
      summary: string;
      extractedVariables: string[];
      keyTrends: string[];
      anomalies: string[];
      candidateEquations: string[];
      suggestedHypotheses: string[];
    }>(interaction.output_text, 'figure analysis');

    res.json({ analysis });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

agentRouter.post('/hypothesize', async (req, res) => {
  const parsed = hypothesizeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid hypothesis generation request.' });
    return;
  }

  try {
    const ai = getGeminiClient();
    const { query, iteration, strategy, papers, figures = [], priorIterations = [] } = parsed.data;
    const strategyMeta = RL_STRATEGIES.find((s) => s.id === strategy) ?? RL_STRATEGIES[0];

    const paperBlock =
      papers.length > 0
        ? papers
            .map(
              (p, i) =>
                `[${i + 1}] arXiv:${p.arxivId} (${p.published.slice(0, 10)}) — "${p.title}"\nAuthors: ${p.authors.slice(0, 4).join(', ')}\nAbstract: ${p.summary.slice(0, 650)}`
            )
            .join('\n\n')
        : 'No external preprints provided; reason from first principles and clearly note baseline assumptions.';

    const figureBlock =
      figures.length > 0
        ? figures
            .map(
              (f) =>
                `Figure "${f.fileName}": ${f.summary}\nVariables: ${f.extractedVariables.join(', ')}\nTrends: ${f.keyTrends.join('; ')}\nCandidate equations: ${f.candidateEquations.join('; ')}`
            )
            .join('\n\n')
        : 'None uploaded.';

    const historyBlock =
      priorIterations.length > 0
        ? priorIterations
            .map(
              (it) =>
                `Iter ${it.iteration} (${it.strategy}): "${it.hypothesisTitle}" | Verdict: ${it.verdict} | Reward: ${it.reward.toFixed(3)} | Metrics: ${JSON.stringify(it.metrics)} | Critique: ${it.critique}`
            )
            .join('\n')
        : 'This is the initial discovery iteration (no prior experimental outcomes).';

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are an autonomous principal research scientist. Formulate one sharp, quantitatively falsifiable hypothesis that can be tested via a pure Python 3.11 mathematical/computational simulation (using only standard library modules such as math, statistics, random, fractions, decimal, itertools, collections). Avoid vague statements. Ground your hypothesis directly in the provided ArXiv literature, multimodal figures, and prior iteration feedback. Return ONLY valid JSON.',
        input: `Research Inquiry: ${query}
Current RL Iteration: ${iteration}
Selected RL Exploration Strategy: ${strategyMeta.label} — ${strategyMeta.description}

Retrieved ArXiv Preprints:
${paperBlock}

Multimodal Figure Insights:
${figureBlock}

Prior Experimental Trajectory:
${historyBlock}

Formulate the next testable hypothesis that advances empirical understanding under the "${strategyMeta.label}" strategy.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              statement: { type: 'string' },
              nullHypothesis: { type: 'string' },
              mechanism: { type: 'string' },
              noveltyRationale: { type: 'string' },
              experimentalProtocol: { type: 'string' },
              falsificationCriteria: { type: 'string' },
              citedArxivIds: { type: 'array', items: { type: 'string' } },
              targetMetrics: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'title',
              'statement',
              'nullHypothesis',
              'mechanism',
              'noveltyRationale',
              'experimentalProtocol',
              'falsificationCriteria',
              'citedArxivIds',
              'targetMetrics',
            ],
          },
        },
        generation_config: { thinking_level: 'high' },
        store: false,
      })
    );

    const raw = extractJsonObject<Omit<Hypothesis, 'id' | 'iteration' | 'strategy'>>(
      interaction.output_text,
      'hypothesis'
    );

    const hypothesis: Hypothesis = {
      id: `hyp-${Date.now()}-${iteration}`,
      iteration,
      strategy: strategy as RLStrategyId,
      ...raw,
    };

    res.json({ hypothesis });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

agentRouter.post('/generate-code', async (req, res) => {
  const parsed = generateCodeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid code generation request.' });
    return;
  }

  try {
    const ai = getGeminiClient();
    const { query, hypothesis, strategy } = parsed.data;
    const strategyMeta = RL_STRATEGIES.find((s) => s.id === strategy) ?? RL_STRATEGIES[0];

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL_ID,
        system_instruction: `You are a computational research engineer writing self-contained, deterministic experimental Python 3.11 code for an isolated security sandbox.

STRICT SANDBOX CONSTRAINTS (CRITICAL):
- Allowed imports ONLY: math, cmath, statistics, random, json, itertools, collections, functools, operator, fractions, decimal, time, heapq, bisect, copy, dataclasses, typing.
- DO NOT import numpy, scipy, pandas, matplotlib, os, sys, subprocess, socket, urllib, http, pathlib, io, shutil, or any third-party package.
- DO NOT call open(), eval(), exec(), compile(), getattr(), setattr(), globals(), locals(), vars(), dir(), or access any dunder attribute (anything starting with __).
- Keep total runtime strictly under 2 seconds (e.g., 100–500 Monte Carlo trials, grid sweeps of 12–30 points).
- Set random.seed(42) (or vary seed cleanly across replicates) so results are reproducible.

REQUIRED STRUCTURED OUTPUTS:
1. Print human-readable scientific summary lines (mean, std, 95% CI, relative delta %, Welch t-stat or Mann-Whitney/effect size Cohen's d).
2. Print EXACTLY ONE metrics line starting with __METRICS_JSON__: followed by compact single-line JSON of numeric/string summary metrics.
3. Print 1 or 2 plot lines, each starting with __PLOT_JSON__: followed by compact single-line JSON matching:
   {"id":"plot-1","title":"Descriptive Title","type":"line","xKey":"x","xLabel":"Parameter X","yLabel":"Measured Metric","series":[{"key":"proposed","label":"Proposed Mechanism","color":"#1d4ed8"},{"key":"baseline","label":"Baseline Control","color":"#64748b","dashed":true}],"data":[{"x":0.1,"proposed":0.82,"baseline":0.71}, ...]}
   Valid types: "line", "bar", "area", "scatter". Limit data points to 10-40 points per plot so JSON stays clean and single-line (no newlines inside JSON!).
4. Return ONLY valid JSON with fields "code" and "rationale".`,
        input: `Research Inquiry: ${query}
Strategy: ${strategyMeta.label}
Hypothesis: ${hypothesis.title}
Statement: ${hypothesis.statement}
Null Hypothesis: ${hypothesis.nullHypothesis}
Mechanism: ${hypothesis.mechanism}
Protocol: ${hypothesis.experimentalProtocol}
Falsification Criteria: ${hypothesis.falsificationCriteria}
Target Metrics: ${hypothesis.targetMetrics.join(', ')}

Write a genuine mathematical/algorithmic simulation in pure Python 3.11 that directly tests this hypothesis against the null/baseline, computes real dispersion/uncertainty statistics, and prints __METRICS_JSON__: and __PLOT_JSON__: outputs.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              rationale: { type: 'string' },
            },
            required: ['code', 'rationale'],
          },
        },
        generation_config: { thinking_level: 'high' },
        store: false,
      })
    );

    const result = extractJsonObject<{ code: string; rationale: string }>(
      interaction.output_text,
      'experiment code'
    );

    res.json(result);
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

agentRouter.post('/fix-code', async (req, res) => {
  const parsed = fixCodeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid code repair payload.' });
    return;
  }

  try {
    const ai = getGeminiClient();
    const { code, errorOutput, hypothesisTitle } = parsed.data;

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You repair pure Python 3.11 scientific scripts for an isolated sandbox. Allowed imports ONLY: math, cmath, statistics, random, json, itertools, collections, functools, operator, fractions, decimal, time, heapq, bisect, copy, dataclasses, typing. Never use open(), eval(), exec(), numpy, matplotlib, os, sys, or dunder attributes. Preserve __METRICS_JSON__: and __PLOT_JSON__: single-line stdout outputs. Return ONLY valid JSON with "code" and "rationale".',
        input: `Hypothesis: ${hypothesisTitle ?? 'Scientific Experiment'}
Original Python Code:
\`\`\`python
${code}
\`\`\`

Sandbox Error / Traceback:
\`\`\`
${errorOutput}
\`\`\`

Fix the issue cleanly while preserving the scientific validity and structured JSON output markers.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              rationale: { type: 'string' },
            },
            required: ['code', 'rationale'],
          },
        },
        generation_config: { thinking_level: 'medium' },
        store: false,
      })
    );

    const result = extractJsonObject<{ code: string; rationale: string }>(
      interaction.output_text,
      'code fix'
    );
    res.json(result);
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

agentRouter.post('/evaluate-rl', async (req, res) => {
  const parsed = evaluateRlRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid RL evaluation payload.' });
    return;
  }

  try {
    const ai = getGeminiClient();
    const { query, strategy, hypothesis, sandboxResult, rlState, rlParams } = parsed.data;

    const executionReliability = sandboxResult.blocked
      ? 0.0
      : !sandboxResult.success
        ? 0.15
        : sandboxResult.plotCount > 0 && Object.keys(sandboxResult.metrics).length > 0
          ? 1.0
          : Object.keys(sandboxResult.metrics).length > 0 || sandboxResult.plotCount > 0
            ? 0.8
            : 0.6;

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are an impartial scientific RL critic evaluating an experiment run. Score empiricalRigor, novelty, and effectMagnitude strictly between 0.0 and 1.0 based on the actual Python execution output and falsification criteria. Be calibrated and critical: penalize failed runs, missing baselines, or weak evidence. Choose verdict from Supported, Partial, Inconclusive, Refuted. Respond ONLY with valid JSON.',
        input: `Research Inquiry: ${query}
Strategy Executed: ${strategy}
Hypothesis: ${hypothesis.title}
Statement: ${hypothesis.statement}
Falsification Criteria: ${hypothesis.falsificationCriteria}
Novelty Claim: ${hypothesis.noveltyRationale}

Sandbox Execution Success: ${sandboxResult.success} (Blocked: ${sandboxResult.blocked})
Extracted Metrics: ${JSON.stringify(sandboxResult.metrics)}
Plot Series Count: ${sandboxResult.plotCount}
Stdout Excerpt:
${sandboxResult.stdout.slice(0, 3500)}
Stderr Excerpt:
${sandboxResult.stderr.slice(0, 1200)}

Provide calibrated critic scores in [0, 1], an objective verdict, and a concise 2-3 sentence scientific critique suggesting what should be investigated next.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              empiricalRigor: { type: 'number' },
              novelty: { type: 'number' },
              effectMagnitude: { type: 'number' },
              verdict: {
                type: 'string',
                enum: ['Supported', 'Partial', 'Inconclusive', 'Refuted'],
              },
              critique: { type: 'string' },
            },
            required: ['empiricalRigor', 'novelty', 'effectMagnitude', 'verdict', 'critique'],
          },
        },
        generation_config: { thinking_level: 'medium' },
        store: false,
      })
    );

    const critic = extractJsonObject<{
      empiricalRigor: number;
      novelty: number;
      effectMagnitude: number;
      verdict: Verdict;
      critique: string;
    }>(interaction.output_text, 'RL critic evaluation');

    const { reward, nextState } = computeRewardAndAdvance(
      rlState as RLState,
      strategy as RLStrategyId,
      {
        empiricalRigor: critic.empiricalRigor,
        novelty: critic.novelty,
        executionReliability,
        effectMagnitude: critic.effectMagnitude,
        verdict: critic.verdict,
        critique: critic.critique,
      },
      rlParams
    );

    res.json({ reward, nextState });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

agentRouter.post('/synthesize-draft', async (req, res) => {
  const parsed = synthesizeDraftRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid manuscript synthesis request.' });
    return;
  }

  try {
    const ai = getGeminiClient();
    const { query, papers, figures = [], iterations, cumulativeReturn } = parsed.data;

    const papersSummary = papers
      .map(
        (p) =>
          `arXiv:${p.arxivId} | "${p.title}" | ${p.authors.slice(0, 4).join(', ')} (${p.published.slice(0, 4)}) | ${p.absUrl}`
      )
      .join('\n');

    const iterSummary = iterations
      .map(
        (it) =>
          `Iteration ${it.iteration} (${it.strategy})\nHypothesis: ${it.hypothesis.title} — ${it.hypothesis.statement}\nNull: ${it.hypothesis.nullHypothesis}\nFalsification: ${it.hypothesis.falsificationCriteria}\nExecuted OK: ${it.sandboxSuccess}\nMetrics: ${JSON.stringify(it.metrics)}\nRL Reward: ${it.reward.total.toFixed(3)} (Verdict: ${it.reward.verdict})\nCritique: ${it.reward.critique}\nStdout: ${it.stdout.slice(0, 1200)}`
      )
      .join('\n\n');

    const figuresSummary =
      figures.length > 0
        ? figures
            .map((f) => `${f.fileName}: ${f.summary} Trends: ${f.keyTrends.join('; ')}`)
            .join('\n')
        : 'No multimodal figure attachments.';

    const interaction = await runWithRetry(() =>
      ai.interactions.create({
        model: MODEL_ID,
        system_instruction:
          'You are an academic research author drafting a rigorous preprint manuscript based strictly on actual retrieved ArXiv citations, uploaded figure observations, and executed Python simulation outputs. Never fabricate numbers or citations not present in the provided context. Clearly distinguish simulation/computational results from physical laboratory experiments and document limitations honestly. Produce clean academic prose using plain paragraphs and markdown tables where appropriate (avoid raw HTML). Respond ONLY with valid JSON.',
        input: `Research Inquiry: ${query}
Total RL Discounted Return: ${cumulativeReturn.toFixed(4)}

Retrieved ArXiv References:
${papersSummary || 'No ArXiv papers retrieved.'}

Multimodal Figure Observations:
${figuresSummary}

Executed Experimental Iterations:
${iterSummary}

Draft a cohesive scientific research paper with:
- title
- subtitle
- abstract (160-240 words)
- keywords (4-6 terms)
- sections: Introduction, Literature Context, Hypothesis & Methodology, Experimental Results & RL Trajectory, Discussion & Limitations, Conclusion
- references (only referencing actual provided arXivIds and URLs)
- bibtex (valid BibTeX entries for the referenced preprints + a citation entry for this draft).`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              subtitle: { type: 'string' },
              abstract: { type: 'string' },
              keywords: { type: 'array', items: { type: 'string' } },
              sections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    heading: { type: 'string' },
                    content: { type: 'string' },
                  },
                  required: ['heading', 'content'],
                },
              },
              references: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    arxivId: { type: 'string' },
                    citation: { type: 'string' },
                    url: { type: 'string' },
                  },
                  required: ['arxivId', 'citation', 'url'],
                },
              },
              bibtex: { type: 'string' },
            },
            required: [
              'title',
              'subtitle',
              'abstract',
              'keywords',
              'sections',
              'references',
              'bibtex',
            ],
          },
        },
        generation_config: { thinking_level: 'high' },
        store: false,
      })
    );

    const raw = extractJsonObject<Omit<ResearchManuscript, 'generatedAt'>>(
      interaction.output_text,
      'research manuscript'
    );

    const safeReferences = raw.references.map((ref) => ({
      ...ref,
      url:
        validateArxivHttpsUrl(ref.url) ||
        `https://arxiv.org/abs/${encodeURIComponent(ref.arxivId)}`,
    }));

    const manuscript: ResearchManuscript = {
      ...raw,
      references: safeReferences,
      generatedAt: new Date().toISOString(),
    };

    res.json({ manuscript });
  } catch (err) {
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});
