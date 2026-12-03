import { config, isOssPublicConfigured } from '../config.js';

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

export function previewUrl(key: string, width = 1280): string {
  const w = Math.max(1, Math.floor(width));
  const base = publicUrl(key);
  if (base.startsWith('/uploads/')) return base;
  return `${base}?x-oss-process=image/resize,w_${w}/format,webp`;
}

export function thumbUrl(key: string): string {
  return previewUrl(key, 240);
}

export function attachImageUrls<T extends { file_path: string }>(img: T) {
  return {
    ...img,
    url: publicUrl(img.file_path),
    preview_url: previewUrl(img.file_path, 1280),
    thumb_url: thumbUrl(img.file_path),
  };
}
