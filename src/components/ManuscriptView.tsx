import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Loader2, Printer, RefreshCw } from 'lucide-react';
import type { ExperimentIteration, ResearchManuscript } from '../types';
import { AcademicMarkdown } from '../lib/markdown';
import { downloadTextFile } from '../lib/storage';
import { ScientificPlot } from './ScientificPlot';

interface ManuscriptViewProps {
  manuscript: ResearchManuscript | null;
  iterations: ExperimentIteration[];
  isSynthesizing: boolean;
  onSynthesize: () => Promise<void>;
}

function manuscriptToMarkdown(m: ResearchManuscript): string {
  const lines: string[] = [
    `# ${m.title}`,
    `### ${m.subtitle}`,
    '',
    '*Meridian Autonomous Scientific Discovery Agent*',
    '',
    '## Abstract',
    m.abstract,
    '',
    `**Keywords:** ${m.keywords.join(', ')}`,
    '',
  ];
  for (const s of m.sections) {
    lines.push(`## ${s.heading}`, '', s.content, '');
  }
  lines.push('## References', '');
  m.references.forEach((r, idx) => {
    lines.push(`${idx + 1}. ${r.citation} (${r.url})`);
  });
  return lines.join('\n');
}

export function ManuscriptView({
  manuscript,
  iterations,
  isSynthesizing,
  onSynthesize,
}: ManuscriptViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyMarkdown = async () => {
    if (!manuscript) return;
    await navigator.clipboard.writeText(manuscriptToMarkdown(manuscript));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadMd = () => {
    if (!manuscript) return;
    const slug = manuscript.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);
    downloadTextFile(`${slug || 'manuscript'}.md`, manuscriptToMarkdown(manuscript), 'text/markdown;charset=utf-8');
  };

  const handleDownloadBib = () => {
    if (!manuscript) return;
    downloadTextFile('references.bib', manuscript.bibtex, 'application/x-bibtex;charset=utf-8');
  };

  const allPlots = iterations.flatMap((it) =>
    it.sandboxResult.plots.map((p) => ({ plot: p, iteration: it.iteration, title: it.hypothesis.title }))
  );

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-100">
            Research Manuscript
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Formatted draft synthesized directly from verified ArXiv citations and executed Python simulation data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSynthesize}
            disabled={isSynthesizing || iterations.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:bg-blue-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSynthesizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {manuscript ? 'Regenerate Draft' : 'Synthesize Draft'}
          </button>

          {manuscript && (
            <>
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy MD'}
              </button>
              <button
                type="button"
                onClick={handleDownloadMd}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Markdown
              </button>
              <button
                type="button"
                onClick={handleDownloadBib}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                BibTeX
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print PDF
              </button>
            </>
          )}
        </div>
      </div>

      {!manuscript ? (
        <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-md p-12 text-center">
          <h2 className="font-editorial text-xl font-semibold text-slate-900 dark:text-slate-100">
            No Manuscript Synthesized Yet
          </h2>
          <p className="mt-2 text-sm text-slate-500 max-w-md mx-auto">
            {iterations.length === 0
              ? 'Run at least one autonomous discovery iteration from the Workspace tab so the agent has empirical simulation results to cite.'
              : 'Experimental results are ready. Click Synthesize Draft above to compile your formatted preprint paper.'}
          </p>
        </div>
      ) : (
        <article className="print-container max-w-4xl mx-auto border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md px-6 sm:px-12 py-10 sm:py-14 space-y-8">
          {/* Paper Header */}
          <header className="text-center border-b border-slate-200 dark:border-slate-800 pb-8 space-y-3">
            <div className="text-xs font-mono text-slate-500">
              Computational Preprint Draft · {manuscript.generatedAt.slice(0, 10)}
            </div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-slate-900 dark:text-slate-100 leading-tight text-balance">
              {manuscript.title}
            </h1>
            <p className="font-editorial italic text-lg text-slate-600 dark:text-slate-400">
              {manuscript.subtitle}
            </p>
            <div className="pt-2 text-xs text-slate-500">
              Meridian Autonomous Researcher · Computational Simulation & Literature Synthesis
            </div>
          </header>

          {/* Abstract */}
          <section className="bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 rounded-md p-6">
            <h2 className="font-editorial text-sm font-bold text-slate-900 dark:text-slate-100 mb-2">
              Abstract
            </h2>
            <p className="text-[15px] leading-[1.7] text-slate-700 dark:text-slate-300">
              {manuscript.abstract}
            </p>
            <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-800 dark:text-slate-200">Keywords: </span>
              {manuscript.keywords.join(' · ')}
            </div>
          </section>

          {/* Body Sections */}
          <div className="space-y-7">
            {manuscript.sections.map((section, idx) => (
              <section key={idx}>
                <h2 className="font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-100 mb-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                  {idx + 1}. {section.heading}
                </h2>
                <AcademicMarkdown content={section.content} />
              </section>
            ))}
          </div>

          {/* Embedded Empirical Figures */}
          {allPlots.length > 0 && (
            <section className="space-y-5 pt-4 border-t border-slate-200 dark:border-slate-800">
              <h2 className="font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-100">
                Empirical Figures
              </h2>
              <div className="space-y-5">
                {allPlots.map((entry, idx) => (
                  <div key={`${entry.plot.id}-${idx}`} className="space-y-1.5">
                    <ScientificPlot plot={entry.plot} height={270} />
                    <p className="text-xs text-slate-500">
                      <strong className="text-slate-700 dark:text-slate-300">Figure {idx + 1}.</strong> Generated during Iteration {entry.iteration} ({entry.title}).
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* References */}
          <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <h2 className="font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-100">
              References
            </h2>
            {manuscript.references.length === 0 ? (
              <p className="text-sm text-slate-500">No external ArXiv preprints cited in this run.</p>
            ) : (
              <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300 list-decimal pl-5">
                {manuscript.references.map((ref, idx) => (
                  <li key={idx} className="leading-relaxed">
                    <span>{ref.citation} </span>
                    <a
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-mono text-xs"
                    >
                      arXiv:{ref.arxivId}
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* BibTeX Block */}
          <section className="no-print space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">BibTeX Citation</h3>
            <pre className="p-4 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto leading-relaxed">
              {manuscript.bibtex}
            </pre>
          </section>
        </article>
      )}
    </div>
  );
}
