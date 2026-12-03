import axios from 'axios';
import { collectPexelsApiKeys, config } from '../config.js';
import { pickPexelsMainImage } from './pick.js';
import type { StockSearchResultItem } from './types.js';

const PEXELS_SEARCH = 'https://api.pexels.com/v1/search';

let pexelsKeyRoundRobin = 0;

type PexelsPhotosResponse = {
  photos?: Array<{
    alt?: string;
    photographer?: string;
    photographer_url?: string;
    url: string;
    width: number;
    height: number;
    src: Record<string, string>;
  }>;
};

export async function searchPexels(query: string): Promise<StockSearchResultItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const keys = collectPexelsApiKeys();
  if (!keys.length) {
    throw Object.assign(new Error('No Pexels API keys configured'), { status: 500, code: 'STOCK_CONFIG' });
  }

  const startSlot = pexelsKeyRoundRobin % keys.length;
  pexelsKeyRoundRobin += 1;
  const perPage = config.stock.searchPexelsPerPage;

  for (let offset = 0; offset < keys.length; offset++) {
    const apiKey = keys[(startSlot + offset) % keys.length];
    try {
      const { data } = await axios.get<PexelsPhotosResponse>(PEXELS_SEARCH, {
        params: {
          query: trimmed,
          per_page: perPage,
          page: 1,
          orientation: 'landscape',
        },
        headers: { Authorization: apiKey },
        timeout: 30_000,
      });

      return (data.photos ?? []).map((photo) => {
        const main = pickPexelsMainImage(photo);
        return {
          provider: 'pexels' as const,
          title: (photo.alt && photo.alt.trim()) || `Photo by ${photo.photographer || 'Photographer'}`,
          image: main.url,
          thumbnail: photo.src.tiny || photo.src.small || photo.src.medium || main.url,
          pageUrl: photo.url,
          author: photo.photographer || 'Photographer',
          authorUrl: (photo.photographer_url && photo.photographer_url.trim()) || photo.url,
          width: main.width,
          height: main.height,
        };
      });
    } catch (error: unknown) {
      const err = error as { response?: { status?: number }; message?: string };
      const status = err.response?.status;
      if ((status === 429 || status === 401) && offset < keys.length - 1) continue;
      throw Object.assign(new Error(err.message || 'Pexels search failed'), {
        status: status === 401 ? 401 : 502,
        code: 'STOCK_PEXELS',
      });
    }
  }

  throw Object.assign(new Error('Pexels search failed'), { status: 502, code: 'STOCK_PEXELS' });
}
