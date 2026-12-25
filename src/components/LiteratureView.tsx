import { useState, type ChangeEvent } from 'react';
import { ExternalLink, Loader2, Search, Trash2, Upload } from 'lucide-react';
import type { ArxivCategory, ArxivPaper, FigureAnalysis } from '../types';
import { ARXIV_CATEGORIES } from '../lib/constants';

interface LiteratureViewProps {
  query: string;
  category: ArxivCategory;
  papers: ArxivPaper[];
  selectedPaperIds: string[];
  figures: FigureAnalysis[];
  isSearching: boolean;
  isAnalyzingFigure: boolean;
  onSearchArxiv: (query: string, category: ArxivCategory, sortBy: 'relevance' | 'submittedDate' | 'lastUpdatedDate') => Promise<void>;
  onTogglePaper: (paperId: string) => void;
  onAnalyzeFigure: (file: File) => Promise<void>;
  onRemoveFigure: (id: string) => void;
}

export function LiteratureView({
  query,
  category,
  papers,
  selectedPaperIds,
  figures,
  isSearching,
  isAnalyzingFigure,
  onSearchArxiv,
  onTogglePaper,
  onAnalyzeFigure,
  onRemoveFigure,
}: LiteratureViewProps) {
  const [searchText, setSearchText] = useState(query);
  const [selectedCat, setSelectedCat] = useState<ArxivCategory>(category);
  const [sortBy, setSortBy] = useState<'relevance' | 'submittedDate' | 'lastUpdatedDate'>('relevance');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchText.trim()) return;
    await onSearchArxiv(searchText.trim(), selectedCat, sortBy);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setUploadError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setUploadError('Please upload a PNG, JPEG, or WebP scientific figure.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Figure size must be under 5 MB.');
      return;
    }
    await onAnalyzeFigure(file);
  };

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100">
              Literature & Multimodal Input
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Query the live ArXiv Atom feed and attach experimental plots or diagrams for hypothesis grounding.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500 tabular-nums">
            {selectedPaperIds.length} of {papers.length} selected for synthesis
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search ArXiv preprints (e.g., adaptive gradient clipping convergence)"
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
          </div>

          <select
            value={selectedCat}
            onChange={(e) => setSelectedCat(e.target.value as ArxivCategory)}
            aria-label="ArXiv domain filter"
            className="px-3 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          >
            {ARXIV_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'relevance' | 'submittedDate' | 'lastUpdatedDate')}
            aria-label="Sort ArXiv results"
            className="px-3 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          >
            <option value="relevance">Relevance</option>
            <option value="submittedDate">Newest submitted</option>
            <option value="lastUpdatedDate">Recently updated</option>
          </select>

          <button
            type="submit"
            disabled={isSearching}
            className="px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSearching && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            Scrape ArXiv
          </button>
        </form>

        {/* Papers list */}
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md divide-y divide-slate-200 dark:divide-slate-800">
          {papers.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No ArXiv preprints loaded yet. Run a query above or launch an autonomous discovery loop from the Workspace tab.
            </div>
          ) : (
            papers.map((paper) => {
              const isSelected = selectedPaperIds.includes(paper.id);
              const isExpanded = expandedId === paper.id;
              return (
                <article key={paper.id} className="p-4 sm:p-5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                  <div className="flex items-start gap-3.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onTogglePaper(paper.id)}
                      aria-label={`Include ${paper.title}`}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-slate-500 mb-1">
                        <span>arXiv:{paper.arxivId}</span>
                        <span aria-hidden="true">·</span>
                        <span>{paper.primaryCategory}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{paper.published.slice(0, 10)}</span>
                        <a
                          href={paper.absUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-auto inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-sans"
                        >
                          Abstract
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      </div>

                      <h3 className="font-editorial text-lg font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {paper.title}
                      </h3>

                      <p className="text-xs text-slate-500 mt-1">
                        {paper.authors.slice(0, 6).join(', ')}
                        {paper.authors.length > 6 ? ` +${paper.authors.length - 6} more` : ''}
                      </p>

                      <p className={`text-sm text-slate-700 dark:text-slate-300 mt-2.5 leading-relaxed ${isExpanded ? '' : 'line-clamp-3'}`}>
                        {paper.summary}
                      </p>

                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : paper.id)}
                        className="mt-2 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {isExpanded ? 'Show less' : 'Read full abstract'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* Multimodal Figure Inspector */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-100">
              Multimodal Figure Inspector
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Upload a scientific chart, phase diagram, or architecture plot to extract equations and testable hypotheses.
            </p>
          </div>

          <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer transition-colors whitespace-nowrap shrink-0">
            {isAnalyzingFigure ? (
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" aria-hidden="true" />
            ) : (
              <Upload className="w-4 h-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
            )}
            <span>{isAnalyzingFigure ? 'Analyzing figure...' : 'Upload Figure'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              disabled={isAnalyzingFigure}
              className="sr-only"
            />
          </label>
        </div>

        {uploadError && (
          <div className="p-3 text-sm text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-md">
            {uploadError}
          </div>
        )}

        {figures.length === 0 ? (
          <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-md p-8 text-center text-sm text-slate-500">
            No scientific figures attached yet. Upload a PNG, JPEG, or WebP plot to feed visual evidence directly into hypothesis formulation.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {figures.map((fig) => (
              <article
                key={fig.id}
                className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md p-4 flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{fig.fileName}</h3>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">
                      {fig.mimeType} · {fig.analyzedAt.slice(0, 16).replace('T', ' ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveFigure(fig.id)}
                    aria-label={`Remove ${fig.fileName}`}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {fig.dataUrl && (
                  <div className="border border-slate-100 dark:border-slate-800 rounded overflow-hidden bg-slate-50 dark:bg-slate-950 max-h-56 flex items-center justify-center">
                    <img
                      src={fig.dataUrl}
                      alt={fig.summary}
                      referrerPolicy="no-referrer"
                      className="max-h-56 w-auto object-contain"
                    />
                  </div>
                )}

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{fig.summary}</p>

                {fig.extractedVariables.length > 0 && (
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">Variables: </span>
                    {fig.extractedVariables.join(' · ')}
                  </div>
                )}

                {fig.keyTrends.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">Observed Trends</h4>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {fig.keyTrends.map((t, idx) => (
                        <li key={idx}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {fig.candidateEquations.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">Candidate Equations</h4>
                    <div className="space-y-1">
                      {fig.candidateEquations.map((eq, idx) => (
                        <code
                          key={idx}
                          className="block text-xs font-mono bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 rounded text-slate-800 dark:text-slate-200"
                        >
                          {eq}
                        </code>
                      ))}
                    </div>
                  </div>
                )}

                {fig.suggestedHypotheses.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">Follow-up Hypotheses</h4>
                    <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {fig.suggestedHypotheses.map((h, idx) => (
                        <li key={idx}>{h}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
