export type NavTab = 'workspace' | 'literature' | 'experiments' | 'policy' | 'manuscript';

export type ArxivCategory =
  | 'all'
  | 'cs.AI'
  | 'cs.LG'
  | 'stat.ML'
  | 'q-bio'
  | 'physics'
  | 'quant-ph'
  | 'cond-mat';

export type RLStrategyId =
  | 'baseline_comparison'
  | 'ablation_study'
  | 'sensitivity_sweep'
  | 'boundary_stress_test'
  | 'cross_domain_synthesis';

export interface RLStrategyMeta {
  id: RLStrategyId;
  label: string;
  description: string;
}

export interface RLWeights {
  empiricalRigor: number;
  novelty: number;
  executionReliability: number;
  effectMagnitude: number;
}

export interface RLHyperparams {
  explorationConstant: number;
  temperature: number;
  discountFactor: number;
  weights: RLWeights;
}

export interface RLStrategyStats {
  id: RLStrategyId;
  label: string;
  visits: number;
  totalReward: number;
  meanReward: number;
  ucbScore: number;
  policyProb: number;
}

export interface RewardBreakdown {
  total: number;
  empiricalRigor: number;
  novelty: number;
  executionReliability: number;
  effectMagnitude: number;
  verdict: 'Supported' | 'Partial' | 'Inconclusive' | 'Refuted';
  critique: string;
}

export interface RLHistoryPoint {
  iteration: number;
  strategy: RLStrategyId;
  strategyLabel: string;
  reward: number;
  cumulativeReturn: number;
  empiricalRigor: number;
  novelty: number;
  executionReliability: number;
  effectMagnitude: number;
  verdict: 'Supported' | 'Partial' | 'Inconclusive' | 'Refuted';
}

export interface RLState {
  strategies: Record<RLStrategyId, RLStrategyStats>;
  history: RLHistoryPoint[];
  nextRecommended: RLStrategyId;
  totalIterations: number;
  cumulativeReturn: number;
}

export interface ArxivPaper {
  id: string;
  arxivId: string;
  title: string;
  authors: string[];
  summary: string;
  published: string;
  updated: string;
  categories: string[];
  primaryCategory: string;
  absUrl: string;
  pdfUrl: string;
}

export interface FigureAnalysis {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  summary: string;
  extractedVariables: string[];
  keyTrends: string[];
  anomalies: string[];
  candidateEquations: string[];
  suggestedHypotheses: string[];
  analyzedAt: string;
}

export interface Hypothesis {
  id: string;
  iteration: number;
  strategy: RLStrategyId;
  title: string;
  statement: string;
  nullHypothesis: string;
  mechanism: string;
  noveltyRationale: string;
  experimentalProtocol: string;
  falsificationCriteria: string;
  citedArxivIds: string[];
  targetMetrics: string[];
}

export interface PlotSeries {
  key: string;
  label: string;
  color?: string;
  dashed?: boolean;
}

export interface ExperimentPlot {
  id: string;
  title: string;
  type: 'line' | 'bar' | 'scatter' | 'area';
  xKey: string;
  xLabel: string;
  yLabel: string;
  series: PlotSeries[];
  data: Array<Record<string, number | string>>;
}

export interface SandboxResult {
  success: boolean;
  blocked: boolean;
  blockReason?: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  plots: ExperimentPlot[];
  metrics: Record<string, number | string>;
  executedAt: string;
}

export interface ExperimentIteration {
  iteration: number;
  strategy: RLStrategyId;
  hypothesis: Hypothesis;
  code: string;
  codeRationale: string;
  sandboxResult: SandboxResult;
  reward: RewardBreakdown;
  timestamp: string;
}

export interface ManuscriptSection {
  heading: string;
  content: string;
}

export interface ResearchManuscript {
  title: string;
  subtitle: string;
  abstract: string;
  keywords: string[];
  sections: ManuscriptSection[];
  references: Array<{
    arxivId: string;
    citation: string;
    url: string;
  }>;
  bibtex: string;
  generatedAt: string;
}

export interface TraceEvent {
  id: string;
  timestamp: string;
  stage: 'literature' | 'multimodal' | 'hypothesis' | 'code' | 'sandbox' | 'rl' | 'manuscript' | 'error';
  message: string;
  detail?: string;
}

export interface DiscoverySession {
  id: string;
  query: string;
  category: ArxivCategory;
  maxIterations: number;
  createdAt: string;
  updatedAt: string;
  papers: ArxivPaper[];
  selectedPaperIds: string[];
  figures: FigureAnalysis[];
  iterations: ExperimentIteration[];
  rlParams: RLHyperparams;
  rlState: RLState;
  manuscript: ResearchManuscript | null;
  trace: TraceEvent[];
}
