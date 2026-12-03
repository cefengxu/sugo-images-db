import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { searchStock } from '../stock/search.js';
import type { StockProvider } from '../stock/types.js';

export const stockRouter = Router();

function parseProviders(raw: unknown): StockProvider[] {
  const text = String(raw || 'pexels,unsplash')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const out: StockProvider[] = [];
  for (const p of text) {
    if (p === 'pexels' || p === 'unsplash') {
      if (!out.includes(p)) out.push(p);
    } else {
      throw new AppError(400, 'VALIDATION', 'providers must be pexels and/or unsplash');
    }
  }
  return out.length ? out : ['pexels', 'unsplash'];
}

stockRouter.get(
  '/search',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) throw new AppError(400, 'VALIDATION', 'q required');
    const providers = parseProviders(req.query.providers);
    try {
      const data = await searchStock({ q, providers });
      res.json(data);
    } catch (err: any) {
      throw new AppError(err.status || 502, err.code || 'STOCK_SEARCH', err.message || 'search failed');
    }
  }),
);
