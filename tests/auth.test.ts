import { describe, it, expect, vi } from 'vitest';
import { optionalAuth } from '../src/middleware/auth.js';

describe('optionalAuth', () => {
  it('always calls next in phase-1', () => {
    const next = vi.fn();
    optionalAuth({} as any, {} as any, next);
    expect(next).toHaveBeenCalledOnce();
  });
});