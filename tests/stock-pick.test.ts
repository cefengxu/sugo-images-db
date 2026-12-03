import { describe, it, expect } from 'vitest';
import { pickPexelsMainImage, pickUnsplashMainImage } from '../src/stock/pick.js';

describe('stock pick helpers', () => {
  it('prefers pexels large2x when present', () => {
    const picked = pickPexelsMainImage({
      width: 2000,
      height: 1000,
      src: {
        large2x: 'https://example.com/large2x.jpg',
        large: 'https://example.com/large.jpg',
        tiny: 'https://example.com/tiny.jpg',
      },
    });
    expect(picked.url).toContain('large2x');
  });

  it('uses unsplash regular', () => {
    const picked = pickUnsplashMainImage({
      width: 4000,
      height: 3000,
      urls: {
        raw: 'https://example.com/raw',
        full: 'https://example.com/full',
        regular: 'https://example.com/regular',
        small: 'https://example.com/small',
        thumb: 'https://example.com/thumb',
      },
    });
    expect(picked.url).toContain('regular');
    expect(picked.width).toBeLessThanOrEqual(1080);
  });
});
