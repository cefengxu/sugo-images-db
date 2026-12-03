import { describe, it, expect } from 'vitest';

describe('config', () => {
  it('exports mysql port as number', async () => {
    const { config } = await import('../src/config.js');
    expect(typeof config.mysql.port).toBe('number');
  });
});