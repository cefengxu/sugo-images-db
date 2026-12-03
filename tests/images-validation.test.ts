import { describe, it, expect } from 'vitest';
import { parseImageMeta, assertAllowedMime } from '../src/services/images.js';
import { AppError } from '../src/errors.js';

describe('parseImageMeta', () => {
  it('rejects missing required fields', () => {
    expect(() => parseImageMeta({})).toThrow(AppError);
  });

  it('parses booleans', () => {
    const meta = parseImageMeta({
      source_platform: 'self',
      author: 'me',
      license: 'CC0',
      commercial_ok: 'true',
      attribution_required: 'false',
    });
    expect(meta.commercial_ok).toBe(true);
    expect(meta.attribution_required).toBe(false);
  });
});

describe('assertAllowedMime', () => {
  it('rejects gif', () => {
    expect(() => assertAllowedMime('image/gif')).toThrow(AppError);
  });
});