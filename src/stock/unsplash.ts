import { createApi } from 'unsplash-js';
import { config } from '../config.js';
import { pickUnsplashMainImage } from './pick.js';
import type { StockSearchResultItem } from './types.js';

function client() {
  const accessKey = config.stock.unsplashAccessKey;
  if (!accessKey) {
    throw Object.assign(new Error('UNSPLASH_ACCESS_KEY is not set'), {
      status: 500,
      code: 'STOCK_CONFIG',
    });
  }
  return createApi({ accessKey });
}

export async function searchUnsplash(query: string): Promise<StockSearchResultItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const unsplash = client();
  const perPage = config.stock.searchUnsplashPerPage;

  try {
    const result = await unsplash.search.getPhotos(
      {
        query: trimmed,
        page: 1,
        perPage,
        orientation: 'landscape',
      },
      { signal: AbortSignal.timeout(30_000) },
    );

    if (result.type === 'error') {
      const msg = result.errors[0] ?? 'Unsplash search failed';
      const status = result.status === 401 || result.status === 403 ? 401 : 502;
      throw Object.assign(new Error(msg), { status, code: 'STOCK_UNSPLASH' });
    }

    return result.response.results.map((photo) => {
      const main = pickUnsplashMainImage(photo);
      const title =
        (photo.alt_description && photo.alt_description.trim()) ||
        (photo.description && photo.description.trim()) ||
        `Photo by ${photo.user.name}`;
      return {
        provider: 'unsplash' as const,
        title,
        image: main.url,
        thumbnail: photo.urls.thumb || photo.urls.small || main.url,
        pageUrl: photo.links.html,
        author: photo.user.name || 'Photographer',
        authorUrl: photo.user.links.html,
        width: main.width,
        height: main.height,
        downloadLocation: photo.links.download_location,
      };
    });
  } catch (e: unknown) {
    if ((e as { code?: string }).code === 'STOCK_UNSPLASH' || (e as { code?: string }).code === 'STOCK_CONFIG') {
      throw e;
    }
    const err = e as { name?: string; message?: string };
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw Object.assign(new Error('Unsplash request timed out'), {
        status: 504,
        code: 'STOCK_UNSPLASH',
      });
    }
    throw Object.assign(new Error(err.message || 'Unsplash search failed'), {
      status: 502,
      code: 'STOCK_UNSPLASH',
    });
  }
}

export async function trackUnsplashDownload(downloadLocation: string): Promise<void> {
  const loc = downloadLocation.trim();
  if (!loc) return;
  const unsplash = client();
  const result = await unsplash.photos.trackDownload({ downloadLocation: loc });
  if (result.type === 'error') {
    throw Object.assign(new Error(result.errors[0] ?? 'Unsplash trackDownload failed'), {
      status: 502,
      code: 'STOCK_UNSPLASH',
    });
  }
}
