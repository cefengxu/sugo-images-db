import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '../src/errors.js';

const { query } = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../src/db.js', () => ({
  pool: {
    query: (...args: unknown[]) => query(...args),
  },
}));

describe('createAttraction', () => {
  beforeEach(() => {
    query.mockReset();
    vi.resetModules();
  });

  it('inserts and returns row', async () => {
    query
      .mockResolvedValueOnce([[]]) // existing check
      .mockResolvedValueOnce([{ affectedRows: 1 }]) // insert
      .mockResolvedValueOnce([
        [
          {
            wikidata_qid: 'Q999',
            name_zh: '新景点',
            countries_zh: '德国',
            country_primary_zh: '德国',
          },
        ],
      ]);

    const { createAttraction } = await import('../src/services/attractions.js');
    const row = await createAttraction({
      wikidata_qid: 'Q999',
      name_zh: '新景点',
      countries_zh: '德国',
    });
    expect(row.wikidata_qid).toBe('Q999');
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('throws CONFLICT when qid exists', async () => {
    query.mockResolvedValueOnce([[{ wikidata_qid: 'Q999' }]]);
    const { createAttraction } = await import('../src/services/attractions.js');
    await expect(
      createAttraction({
        wikidata_qid: 'Q999',
        name_zh: '重复',
        countries_zh: '法国',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' } satisfies Partial<AppError>);
  });
});
