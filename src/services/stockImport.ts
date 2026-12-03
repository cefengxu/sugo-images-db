import axios from 'axios';
import { AppError } from '../errors.js';
import { parseImageMeta, savePendingImageFromBuffer } from './images.js';
import { trackUnsplashDownload } from '../stock/unsplash.js';
import type { StockProvider } from '../stock/types.js';

const MAX_BYTES = 10 * 1024 * 1024;

function guessMime(contentType: string | undefined, url: string): string {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  if (ct === 'image/jpeg' || ct === 'image/png' || ct === 'image/webp') return ct;
  const lower = url.toLowerCase();
  if (lower.includes('.png')) return 'image/png';
  if (lower.includes('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export async function importStockImage(opts: {
  qid: string;
  provider: StockProvider;
  imageUrl: string;
  pageUrl?: string;
  author?: string;
  authorUrl?: string;
  downloadLocation?: string;
}) {
  const provider = opts.provider;
  if (provider !== 'pexels' && provider !== 'unsplash') {
    throw new AppError(400, 'VALIDATION', 'provider must be pexels or unsplash');
  }
  const imageUrl = String(opts.imageUrl || '').trim();
  if (!imageUrl) throw new AppError(400, 'VALIDATION', 'imageUrl required');

  if (provider === 'unsplash' && opts.downloadLocation) {
    try {
      await trackUnsplashDownload(opts.downloadLocation);
    } catch (err: any) {
      // Tracking failure should not block import, but surface warning in notes.
      console.warn('[unsplash] trackDownload failed:', err?.message);
    }
  }

  let response;
  try {
    response = await axios.get<ArrayBuffer>(imageUrl, {
      responseType: 'arraybuffer',
      timeout: 60_000,
      maxContentLength: MAX_BYTES,
      maxBodyLength: MAX_BYTES,
      headers: { Accept: 'image/*,*/*' },
    });
  } catch (err: any) {
    throw new AppError(502, 'STOCK_DOWNLOAD', err?.message || 'failed to download image');
  }

  const buffer = Buffer.from(response.data);
  if (buffer.length > MAX_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'file exceeds 10MB');
  }

  const contentType = response.headers['content-type'];
  const mime = guessMime(contentType == null ? undefined : String(contentType), imageUrl);
  const author = String(opts.author || '').trim() || 'Unknown';
  const pageUrl = String(opts.pageUrl || '').trim();
  const meta = parseImageMeta({
    source_platform: provider,
    author,
    license: provider === 'pexels' ? 'Pexels License' : 'Unsplash License',
    source_url: pageUrl || imageUrl,
    commercial_ok: true,
    attribution_required: provider === 'unsplash',
    notes: opts.authorUrl ? `photographer: ${opts.authorUrl}` : undefined,
  });

  return savePendingImageFromBuffer({ qid: opts.qid, buffer, mime, meta });
}
