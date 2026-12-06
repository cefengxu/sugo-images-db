import { config, isOssConfigured, isOssPublicConfigured } from '../config.js';
import { SIGN_EXPIRES_SEC, signObjectUrl } from './client.js';

export { SIGN_EXPIRES_SEC };

/** Unsigned public-style URL (virtual host / CDN). Prefer readableUrl for private buckets. */
export function publicUrl(key: string): string {
  const k = String(key || '').replace(/^\/+/, '');
  if (!isOssPublicConfigured()) {
    return `/uploads/${k}`;
  }
  const ep = (config.oss.publicEndpoint || '').trim();
  if (/^https?:\/\//i.test(ep)) {
    return `${ep.replace(/\/+$/, '')}/${k}`;
  }
  const host = ep.replace(/\/+$/, '');
  return `https://${config.oss.bucket}.${host}/${k}`;
}

/** Browser-readable URL: signed when OSS credentials are available (~2h). */
export function readableUrl(key: string, process?: string): string {
  const k = String(key || '').replace(/^\/+/, '');
  if (!isOssPublicConfigured()) {
    return `/uploads/${k}`;
  }
  if (isOssConfigured()) {
    try {
      return signObjectUrl(k, { process, expires: SIGN_EXPIRES_SEC });
    } catch {
      // fall through to unsigned
    }
  }
  if (process) {
    return `${publicUrl(k)}?x-oss-process=${process}`;
  }
  return publicUrl(k);
}

export function previewUrl(key: string, width = 1280): string {
  const w = Math.max(1, Math.floor(width));
  const k = String(key || '').replace(/^\/+/, '');
  if (!isOssPublicConfigured()) return `/uploads/${k}`;
  return readableUrl(k, `image/resize,w_${w}/format,webp`);
}

export function thumbUrl(key: string): string {
  return previewUrl(key, 240);
}

export function attachImageUrls<T extends { file_path: string }>(img: T) {
  return {
    ...img,
    url: readableUrl(img.file_path),
    preview_url: previewUrl(img.file_path, 1280),
    thumb_url: thumbUrl(img.file_path),
  };
}
