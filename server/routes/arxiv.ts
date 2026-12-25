import { Router } from 'express';
import { searchArxivPapers } from '../arxiv.ts';
import { SERVER_CONFIG } from '../config.ts';
import { createRateLimiter } from '../middleware.ts';
import { arxivCategoryEnum, arxivSortByEnum } from '../schemas.ts';
import type { ArxivCategory, ArxivSortBy } from '../types.ts';

export const arxivRouter = Router();

const arxivLimiter = createRateLimiter({
  windowMs: SERVER_CONFIG.rateLimit.windowMs,
  maxRequests: SERVER_CONFIG.rateLimit.arxivMaxRequests,
  name: 'arxiv',
});

arxivRouter.get('/search', arxivLimiter, async (req, res) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const categoryRaw = typeof req.query.category === 'string' ? req.query.category : 'all';
    const maxRaw = typeof req.query.maxResults === 'string' ? Number(req.query.maxResults) : 8;
    const sortRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'relevance';

    if (!query || query.length < 2) {
      res.status(400).json({ error: 'Search query must be at least 2 characters.' });
      return;
    }

    const parsedCategory = arxivCategoryEnum.safeParse(categoryRaw);
    const category: ArxivCategory = parsedCategory.success ? parsedCategory.data : 'all';
    const parsedSort = arxivSortByEnum.safeParse(sortRaw);
    const sortBy: ArxivSortBy = parsedSort.success ? parsedSort.data : 'relevance';

    const papers = await searchArxivPapers({
      query,
      category,
      maxResults: Number.isFinite(maxRaw) ? maxRaw : 8,
      sortBy,
    });

    res.json({ papers, count: papers.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch ArXiv preprints.';
    res.status(502).json({ error: message });
  }
});
