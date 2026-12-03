import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '../src/errors.js';

const { putObject, deleteObject, isOssReadyForWrite, query } = vi.hoisted(() => ({
  putObject: vi.fn<(key: string, buffer: Buffer, mime: string) => Promise<void>>(
    async () => undefined,
  ),
  deleteObject: vi.fn<(key: string) => Promise<void>>(async () => undefined),
  isOssReadyForWrite: vi.fn(() => true),
  query: vi.fn(),
}));

vi.mock('../src/oss/client.js', () => ({
  putObject,
  deleteObject,
  isOssReadyForWrite: () => isOssReadyForWrite(),
}));

vi.mock('../src/db.js', () => ({
  pool: {
    query: (...args: unknown[]) => query(...args),
  },
}));

describe('savePendingImage OSS', () => {
  beforeEach(() => {
    putObject.mockReset();
    deleteObject.mockReset();
    isOssReadyForWrite.mockReset();
    isOssReadyForWrite.mockReturnValue(true);
    query.mockReset();
    vi.resetModules();
  });

  it('puts object then inserts row', async () => {
    query
      .mockResolvedValueOnce([[{ wikidata_qid: 'Q1' }]])
      .mockResolvedValueOnce([{ insertId: 42 }]);

    const { savePendingImage } = await import('../src/services/images.js');
    const file = {
      buffer: Buffer.from('abc'),
      mimetype: 'image/jpeg',
      size: 3,
    } as unknown as Express.Multer.File;

    const saved = await savePendingImage({
      qid: 'Q1',
      file,
      meta: {
        source_platform: 't',
        author: 'a',
        license: 'CC0',
        source_url: null,
        commercial_ok: true,
        attribution_required: false,
        notes: null,
      },
    });

    expect(putObject).toHaveBeenCalledOnce();
    const [key, , mime] = putObject.mock.calls[0] as unknown as [string, Buffer, string];
    expect(key).toMatch(/^Q1\/.+\.jpg$/);
    expect(mime).toBe('image/jpeg');
    expect(saved.id).toBe(42);
    expect(saved.file_path).toMatch(/^Q1\//);
  });

  it('does not insert when OSS put fails', async () => {
    query.mockResolvedValueOnce([[{ wikidata_qid: 'Q1' }]]);
    putObject.mockRejectedValueOnce(new AppError(502, 'OSS_UPLOAD_FAILED', 'boom'));

    const { savePendingImage } = await import('../src/services/images.js');
    const file = {
      buffer: Buffer.from('abc'),
      mimetype: 'image/png',
      size: 3,
    } as unknown as Express.Multer.File;

    await expect(
      savePendingImage({
        qid: 'Q1',
        file,
        meta: {
          source_platform: 't',
          author: 'a',
          license: 'CC0',
          source_url: null,
          commercial_ok: true,
          attribution_required: false,
          notes: null,
        },
      }),
    ).rejects.toMatchObject({ code: 'OSS_UPLOAD_FAILED' });

    expect(query).toHaveBeenCalledTimes(1);
  });

  it('deleteImage removes DB row then OSS object', async () => {
    query
      .mockResolvedValueOnce([[{ id: 7, file_path: 'Q1/a.jpg' }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const { deleteImage } = await import('../src/services/images.js');
    await deleteImage(7);
    expect(deleteObject).toHaveBeenCalledWith('Q1/a.jpg');
  });
});
