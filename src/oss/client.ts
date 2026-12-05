// @ts-expect-error ali-oss has no bundled types
import OSS from 'ali-oss';
import { config, isOssConfigured, isOssPublicConfigured } from '../config.js';
import { AppError } from '../errors.js';

export const SIGN_EXPIRES_SEC = 7200;

let cached: InstanceType<typeof OSS> | null = null;
let cachedSign: InstanceType<typeof OSS> | null = null;

export function isOssReadyForWrite(): boolean {
  return isOssConfigured();
}

export function isOssReadyForRead(): boolean {
  return isOssConfigured() && isOssPublicConfigured();
}

function ossRegion(): string {
  return config.oss.region.startsWith('oss-')
    ? config.oss.region
    : `oss-${config.oss.region || 'cn-guangzhou'}`;
}

export function getOssClient() {
  if (!isOssConfigured()) {
    throw new AppError(502, 'OSS_NOT_CONFIGURED', 'OSS is not configured');
  }
  if (cached) return cached;

  cached = new OSS({
    region: ossRegion(),
    accessKeyId: config.oss.accessKeyId,
    accessKeySecret: config.oss.accessKeySecret,
    bucket: config.oss.bucket,
    endpoint: config.oss.endpoint,
    secure: true,
  });
  return cached;
}

/** Client bound to public endpoint so signed URLs are browser-reachable. */
export function getOssSignClient() {
  if (!isOssReadyForRead()) {
    throw new AppError(502, 'OSS_NOT_CONFIGURED', 'OSS is not configured');
  }
  if (cachedSign) return cachedSign;

  const ep = (config.oss.publicEndpoint || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  cachedSign = new OSS({
    region: ossRegion(),
    accessKeyId: config.oss.accessKeyId,
    accessKeySecret: config.oss.accessKeySecret,
    bucket: config.oss.bucket,
    endpoint: ep,
    secure: true,
  });
  return cachedSign;
}

export function signObjectUrl(
  key: string,
  opts: { expires?: number; process?: string } = {},
): string {
  const client = getOssSignClient();
  const k = String(key || '').replace(/^\/+/, '');
  const params: { expires: number; process?: string } = {
    expires: opts.expires ?? SIGN_EXPIRES_SEC,
  };
  if (opts.process) params.process = opts.process;
  return client.signatureUrl(k, params);
}

export async function putObject(key: string, buffer: Buffer, mime: string) {
  if (!isOssReadyForWrite()) {
    throw new AppError(502, 'OSS_NOT_CONFIGURED', 'OSS is not configured');
  }
  try {
    const client = getOssClient();
    await client.put(key, buffer, {
      headers: { 'Content-Type': mime },
    });
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    throw new AppError(502, 'OSS_UPLOAD_FAILED', err?.message || 'OSS upload failed');
  }
}

export async function deleteObject(key: string) {
  if (!key) return;
  if (!isOssReadyForWrite()) return;
  try {
    const client = getOssClient();
    await client.delete(key);
  } catch (err: any) {
    const code = err?.code || err?.name || '';
    const status = err?.status || err?.statusCode;
    if (status === 404 || String(code).includes('NoSuchKey') || String(code).includes('NotFound')) {
      return;
    }
    // Best-effort: object may already be gone
    if (String(err?.message || '').toLowerCase().includes('no such key')) return;
    throw new AppError(502, 'OSS_DELETE_FAILED', err?.message || 'OSS delete failed');
  }
}

/** Test helper */
export function resetOssClientCache() {
  cached = null;
  cachedSign = null;
}
