import { describe, it, expect } from 'vitest';
import { AppError } from '../src/errors.js';

describe('AppError', () => {
  it('carries status and code', () => {
    const err = new AppError(400, 'VALIDATION', 'missing field');
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION');
    expect(err.message).toBe('missing field');
  });
});