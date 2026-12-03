import { searchPexels } from './pexels.js';
import { searchUnsplash } from './unsplash.js';
import type { StockProvider, StockSearchResultItem } from './types.js';

export async function searchStock(opts: {
  q: string;
  providers: StockProvider[];
}): Promise<{ query: string; results: StockSearchResultItem[] }> {
  const q = opts.q.trim();
  const providers = opts.providers.length ? opts.providers : (['pexels', 'unsplash'] as StockProvider[]);
  const tasks: Promise<StockSearchResultItem[]>[] = [];

  if (providers.includes('pexels')) tasks.push(searchPexels(q));
  if (providers.includes('unsplash')) tasks.push(searchUnsplash(q));

  const settled = await Promise.allSettled(tasks);
  const results: StockSearchResultItem[] = [];
  const errors: string[] = [];

  for (const item of settled) {
    if (item.status === 'fulfilled') results.push(...item.value);
    else errors.push(item.reason?.message || 'provider failed');
  }

  if (!results.length && errors.length) {
    throw Object.assign(new Error(errors.join('; ')), {
      status: 502,
      code: 'STOCK_SEARCH',
    });
  }

  return { query: q, results };
}
