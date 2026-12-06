import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const { putObject, deleteObject } = vi.hoisted(() => ({
  putObject: vi.fn<(key: string, buffer: Buffer, mime: string) => Promise<void>>(
    async () => undefined,
  ),
  deleteObject: vi.fn<(key: string) => Promise<void>>(async () => undefined),
}));

vi.mock('../src/oss/client.js', () => ({
  putObject,
  deleteObject,
  SIGN_EXPIRES_SEC: 7200,
  isOssReadyForWrite: () => true,
  isOssReadyForRead: () => true,
  getOssClient: () => ({}),
  getOssSignClient: () => ({}),
  signObjectUrl: (key: string) => `https://example-bucket.test/${key}?signed=1`,
  resetOssClientCache: () => undefined,
}));

vi.mock('../src/oss/urls.js', () => ({
  publicUrl: (key: string) => `https://example-bucket.test/${key}`,
  readableUrl: (key: string) => `https://example-bucket.test/${key}?signed=1`,
  previewUrl: (key: string) => `https://example-bucket.test/${key}?x-oss-process=image/resize,w_1280/format,webp`,
  thumbUrl: (key: string) => `https://example-bucket.test/${key}?x-oss-process=image/resize,w_240/format,webp`,
  attachImageUrls: (img: { file_path: string }) => ({
    ...img,
    url: `https://example-bucket.test/${img.file_path}?signed=1`,
    preview_url: `https://example-bucket.test/${img.file_path}?preview`,
    thumb_url: `https://example-bucket.test/${img.file_path}?thumb`,
  }),
}));

import request from 'supertest';
import '../src/config.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';

const QID = 'QTEST_E2E';
const NAME_ZH = 'E2E冒烟测试景点';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const meta = {
  source_platform: 'e2e',
  author: 'smoke',
  license: 'CC0',
  commercial_ok: 'true',
  attribution_required: 'false',
};

describe.skipIf(!process.env.MYSQL_HOST)('e2e API smoke', () => {
  const app = createApp();
  let confirmedImageId: number;
  let rejectedImageId: number;
  let confirmedKey = '';

  beforeAll(async () => {
    putObject.mockClear();
    deleteObject.mockClear();
    await pool.query(
      `INSERT INTO attractions (wikidata_qid, name_zh, name_en)
       VALUES (:qid, :name_zh, :name_en)
       ON DUPLICATE KEY UPDATE name_zh = VALUES(name_zh), name_en = VALUES(name_en)`,
      { qid: QID, name_zh: NAME_ZH, name_en: 'E2E Smoke Attraction' },
    );
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM attractions WHERE wikidata_qid = :qid`, { qid: QID });
    await fs.rm(path.resolve(config.uploadDir, QID), { recursive: true, force: true });
  });

  it('POST upload missing meta fields returns 400', async () => {
    const res = await request(app)
      .post(`/api/attractions/${QID}/images`)
      .attach('file', PNG, { filename: 'tiny.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe('VALIDATION');
  });

  it('uploads 1x1 PNG with required meta returns 201', async () => {
    const res = await request(app)
      .post(`/api/attractions/${QID}/images`)
      .attach('file', PNG, { filename: 'tiny.png', contentType: 'image/png' })
      .field('source_platform', meta.source_platform)
      .field('author', meta.author)
      .field('license', meta.license)
      .field('commercial_ok', meta.commercial_ok)
      .field('attribution_required', meta.attribution_required);
    expect(res.status).toBe(201);
    expect(res.body.id).toBeTypeOf('number');
    expect(res.body.file_path).toMatch(new RegExp(`^${QID}/`));
    confirmedImageId = res.body.id;
    confirmedKey = res.body.file_path;
    expect(putObject).toHaveBeenCalled();
  });

  it('lookup has no confirmed images before confirm', async () => {
    const res = await request(app).get('/api/v1/lookup').query({ name: NAME_ZH });
    expect(res.status).toBe(200);
    const hit = res.body.results.find(
      (row: { wikidata_qid: string }) => row.wikidata_qid === QID,
    );
    if (hit) {
      expect(hit.images).toEqual([]);
    } else {
      const urls = res.body.results.flatMap((row: { images: { url?: string }[] }) =>
        row.images.map((img) => img.url),
      );
      expect(urls.filter(Boolean)).toEqual([]);
    }
  });

  it('after confirm lookup returns image url', async () => {
    const confirm = await request(app).post(`/api/images/${confirmedImageId}/confirm`);
    expect(confirm.status).toBe(200);
    expect(confirm.body.ok).toBe(true);

    const res = await request(app).get('/api/v1/lookup').query({ name: NAME_ZH });
    expect(res.status).toBe(200);
    const hit = res.body.results.find(
      (row: { wikidata_qid: string }) => row.wikidata_qid === QID,
    );
    expect(hit).toBeDefined();
    const confirmed = hit.images.find((img: { id: number }) => img.id === confirmedImageId);
    expect(confirmed?.url).toMatch(new RegExp(`^https://example-bucket\\.test/${QID}/`));
  });

  it('rejected image id is omitted from lookup', async () => {
    const up = await request(app)
      .post(`/api/attractions/${QID}/images`)
      .attach('file', PNG, { filename: 'tiny2.png', contentType: 'image/png' })
      .field('source_platform', meta.source_platform)
      .field('author', meta.author)
      .field('license', meta.license)
      .field('commercial_ok', meta.commercial_ok)
      .field('attribution_required', meta.attribution_required);
    expect(up.status).toBe(201);
    rejectedImageId = up.body.id;

    const rej = await request(app).post(`/api/images/${rejectedImageId}/reject`);
    expect(rej.status).toBe(200);

    const res = await request(app).get('/api/v1/lookup').query({ name: NAME_ZH });
    const hit = res.body.results.find(
      (row: { wikidata_qid: string }) => row.wikidata_qid === QID,
    );
    expect(hit).toBeDefined();
    const ids = hit.images.map((img: { id: number }) => img.id);
    expect(ids).toContain(confirmedImageId);
    expect(ids).not.toContain(rejectedImageId);
  });

  it('DELETE removes image row and OSS object', async () => {
    const detailBefore = await request(app).get(`/api/attractions/${QID}`);
    expect(detailBefore.status).toBe(200);
    const target = detailBefore.body.images.find(
      (img: { id: number }) => img.id === confirmedImageId,
    );
    expect(target).toBeDefined();
    expect(target.url).toContain('example-bucket.test');
    expect(target.preview_url).toBeTruthy();
    expect(target.thumb_url).toBeTruthy();

    deleteObject.mockClear();
    const del = await request(app).delete(`/api/images/${confirmedImageId}`);
    expect(del.status).toBe(200);
    expect(del.body.ok).toBe(true);
    expect(deleteObject).toHaveBeenCalledWith(confirmedKey);

    const detailAfter = await request(app).get(`/api/attractions/${QID}`);
    const ids = (detailAfter.body.images || []).map((img: { id: number }) => img.id);
    expect(ids).not.toContain(confirmedImageId);

    const missing = await request(app).delete(`/api/images/${confirmedImageId}`);
    expect(missing.status).toBe(404);
  });
});
