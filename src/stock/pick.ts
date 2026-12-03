function scaledDims(
  width: number,
  height: number,
  variantLongEdge: number,
): { width: number; height: number } {
  const longEdge = Math.max(width, height, 1);
  const scale = Math.min(1, variantLongEdge / longEdge);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function pickUnsplashMainImage(
  photo: {
    width: number;
    height: number;
    urls: { raw: string; full: string; regular: string; small: string; thumb: string };
  },
): { url: string; width: number; height: number } {
  return { url: photo.urls.regular, ...scaledDims(photo.width, photo.height, 1080) };
}

export function pickPexelsMainImage(photo: {
  width: number;
  height: number;
  src: Record<string, string>;
}): { url: string; width: number; height: number } {
  const src = photo.src ?? {};
  const longEdge = Math.max(photo.width, photo.height, 1);
  const prefer = [
    { key: 'large2x', nominal: 1280 },
    { key: 'large', nominal: 650 },
    { key: 'original', nominal: longEdge },
    { key: 'landscape', nominal: 1200 },
    { key: 'medium', nominal: 350 },
  ] as const;
  for (const { key, nominal } of prefer) {
    const url = src[key];
    if (url) return { url, ...scaledDims(photo.width, photo.height, nominal) };
  }
  const fallback = src.small || src.tiny || '';
  return { url: fallback, width: photo.width, height: photo.height };
}
