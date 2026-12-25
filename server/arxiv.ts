import { XMLParser } from 'fast-xml-parser';
import { SERVER_CONFIG } from './config.ts';
import type { ArxivCategory, ArxivPaper, ArxivSortBy } from './types.ts';

const ALLOWED_CATEGORIES = new Set<string>([
  'cs.AI',
  'cs.LG',
  'stat.ML',
  'q-bio',
  'physics',
  'quant-ph',
  'cond-mat',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

function sanitizeQuery(input: string): string {
  return input
    .replace(/[^\w\s\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function cleanWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function extractArxivId(rawId: string): string {
  const match = rawId.match(/abs\/(.+)$/);
  if (match) return match[1].trim();
  const tail = rawId.split('/').pop();
  return (tail || rawId).trim();
}

export function validateArxivHttpsUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.replace(/^http:\/\//i, 'https://'));
    const isArxivHost =
      parsed.hostname === 'arxiv.org' || parsed.hostname.endsWith('.arxiv.org');
    if (parsed.protocol === 'https:' && isArxivHost) {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

export async function searchArxivPapers(options: {
  query: string;
  category?: ArxivCategory;
  maxResults?: number;
  sortBy?: ArxivSortBy;
}): Promise<ArxivPaper[]> {
  const cleaned = sanitizeQuery(options.query);
  if (!cleaned) {
    throw new Error('Please provide a valid research query.');
  }

  const maxResults = Math.max(1, Math.min(20, Math.floor(options.maxResults ?? 8)));
  const sortBy: ArxivSortBy =
    options.sortBy === 'submittedDate' || options.sortBy === 'lastUpdatedDate'
      ? options.sortBy
      : 'relevance';
  const cat =
    options.category && ALLOWED_CATEGORIES.has(options.category) ? options.category : null;

  const termQuery = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((tok) => `all:${encodeURIComponent(tok)}`)
    .join('+AND+');

  const searchQuery = cat ? `cat:${encodeURIComponent(cat)}*+AND+(${termQuery})` : termQuery;
  const url =
    `${SERVER_CONFIG.arxiv.endpoint}?search_query=${searchQuery}` +
    `&start=0&max_results=${maxResults}&sortBy=${encodeURIComponent(sortBy)}&sortOrder=descending`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERVER_CONFIG.arxiv.timeoutMs);

  let xmlText = '';
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': SERVER_CONFIG.arxiv.userAgent,
        Accept: 'application/atom+xml, application/xml, text/xml',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`ArXiv API returned HTTP ${response.status}`);
    }
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > SERVER_CONFIG.arxiv.maxXmlBytes) {
      throw new Error('ArXiv response exceeded maximum permitted size.');
    }
    xmlText = await response.text();
    if (Buffer.byteLength(xmlText, 'utf8') > SERVER_CONFIG.arxiv.maxXmlBytes) {
      throw new Error('ArXiv response exceeded maximum permitted size.');
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('ArXiv request timed out. Please try again with a narrower query.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const parsed = parser.parse(xmlText) as {
    feed?: {
      entry?: Array<{
        id?: string;
        title?: string;
        summary?: string;
        published?: string;
        updated?: string;
        author?: { name?: string } | Array<{ name?: string }>;
        category?: { '@_term'?: string } | Array<{ '@_term'?: string }>;
        link?:
          | { '@_href'?: string; '@_title'?: string; '@_rel'?: string }
          | Array<{ '@_href'?: string; '@_title'?: string; '@_rel'?: string }>;
      }>;
    };
  };

  const entries = asArray(parsed?.feed?.entry);

  return entries
    .map((entry, idx): ArxivPaper | null => {
      const rawId = typeof entry.id === 'string' ? entry.id : '';
      const arxivId = extractArxivId(rawId);
      const title = cleanWhitespace(typeof entry.title === 'string' ? entry.title : '');
      const summary = cleanWhitespace(typeof entry.summary === 'string' ? entry.summary : '');
      if (!title || !summary) return null;

      const authors = asArray(entry.author)
        .map((a) => (typeof a?.name === 'string' ? cleanWhitespace(a.name) : ''))
        .filter(Boolean);

      const categories = asArray(entry.category)
        .map((c) => (typeof c?.['@_term'] === 'string' ? c['@_term'].trim() : ''))
        .filter(Boolean);

      const links = asArray(entry.link);
      const pdfLink = links.find((l) => l?.['@_title'] === 'pdf')?.['@_href'] ?? '';
      const absLink = links.find((l) => l?.['@_rel'] === 'alternate')?.['@_href'] ?? rawId;

      const safeAbs =
        validateArxivHttpsUrl(absLink) ||
        `https://arxiv.org/abs/${encodeURIComponent(arxivId)}`;
      const safePdf =
        validateArxivHttpsUrl(pdfLink) ||
        `https://arxiv.org/pdf/${encodeURIComponent(arxivId)}`;

      return {
        id: arxivId || `paper-${idx}`,
        arxivId: arxivId || `unknown-${idx}`,
        title,
        authors,
        summary,
        published: typeof entry.published === 'string' ? entry.published : '',
        updated: typeof entry.updated === 'string' ? entry.updated : '',
        categories,
        primaryCategory: categories[0] || (cat ?? 'cs.LG'),
        absUrl: safeAbs,
        pdfUrl: safePdf,
      };
    })
    .filter((item): item is ArxivPaper => item !== null);
}
