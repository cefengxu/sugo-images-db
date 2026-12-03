import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import type { Express } from 'express';
import { pool } from '../db.js';
import { AppError } from '../errors.js';
import { deleteObject, isOssReadyForWrite, putObject } from '../oss/client.js';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function assertAllowedMime(mime: string) {
  if (!ALLOWED.has(mime)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA', 'only jpeg/png/webp allowed');
  }
}

function parseBool(v: unknown, field: string, required: boolean): boolean | null {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError(400, 'VALIDATION', `missing ${field}`);
    return null;
  }
  if (v === true || v === 'true' || v === '1' || v === 1) return true;
  if (v === false || v === 'false' || v === '0' || v === 0) return false;
  throw new AppError(400, 'VALIDATION', `invalid boolean ${field}`);
}

export function parseImageMeta(body: Record<string, unknown>) {
  const source_platform = String(body.source_platform || '').trim();
  const author = String(body.author || '').trim();
  const license = String(body.license || '').trim();
  if (!source_platform || !author || !license) {
    throw new AppError(400, 'VALIDATION', 'source_platform, author, license required');
  }
  return {
    source_platform,
    author,
    license,
    source_url: body.source_url ? String(body.source_url) : null,
    commercial_ok: parseBool(body.commercial_ok, 'commercial_ok', true) as boolean,
    attribution_required: parseBool(body.attribution_required, 'attribution_required', false),
    notes: body.notes ? String(body.notes) : null,
  };
}

function extForMime(mime: string) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

export async function savePendingImage(opts: {
  qid: string;
  file: Express.Multer.File;
  meta: ReturnType<typeof parseImageMeta>;
}) {
  const [attrs] = await pool.query<RowDataPacket[]>(
    `SELECT wikidata_qid FROM attractions WHERE wikidata_qid = :qid`,
    { qid: opts.qid },
  );
  if (!attrs[0]) throw new AppError(404, 'NOT_FOUND', 'attraction not found');

  if (!isOssReadyForWrite()) {
    throw new AppError(502, 'OSS_NOT_CONFIGURED', 'OSS is not configured');
  }

  assertAllowedMime(opts.file.mimetype);
  const ext = extForMime(opts.file.mimetype);
  const key = path.posix.join(opts.qid, `${randomUUID()}.${ext}`);

  await putObject(key, opts.file.buffer, opts.file.mimetype);

  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO attraction_images
      (wikidata_qid, file_path, mime, bytes, source_platform, author, license,
       source_url, commercial_ok, attribution_required, notes, status)
     VALUES
      (:qid, :file_path, :mime, :bytes, :source_platform, :author, :license,
       :source_url, :commercial_ok, :attribution_required, :notes, 'pending')`,
    {
      qid: opts.qid,
      file_path: key,
      mime: opts.file.mimetype,
      bytes: opts.file.size,
      ...opts.meta,
    },
  );

  return { id: result.insertId, file_path: key };
}

export async function savePendingImageFromBuffer(opts: {
  qid: string;
  buffer: Buffer;
  mime: string;
  meta: ReturnType<typeof parseImageMeta>;
}) {
  const file = {
    buffer: opts.buffer,
    mimetype: opts.mime,
    size: opts.buffer.length,
  } as Express.Multer.File;
  return savePendingImage({ qid: opts.qid, file, meta: opts.meta });
}

export async function setImageStatus(id: number, status: 'confirmed' | 'rejected') {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM attraction_images WHERE id = :id`,
    { id },
  );
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'image not found');
  await pool.query(
    `UPDATE attraction_images
     SET status = :status, reviewed_at = CURRENT_TIMESTAMP, reviewed_by = 'local'
     WHERE id = :id`,
    { id, status },
  );
}

export async function deleteImage(id: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, file_path FROM attraction_images WHERE id = :id`,
    { id },
  );
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'image not found');

  const filePath = String(rows[0].file_path || '');
  await pool.query(`DELETE FROM attraction_images WHERE id = :id`, { id });

  if (filePath) {
    await deleteObject(filePath);
  }
}
