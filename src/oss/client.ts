// @ts-expect-error ali-oss has no bundled types
import OSS from 'ali-oss';
import { config, isOssConfigured, isOssPublicConfigured } from '../config.js';
import { AppError } from '../errors.js';

let cached: InstanceType<typeof OSS> | null = null;

export function isOssReadyForWrite(): boolean {
  return isOssConfigured();
}

export function isOssReadyForRead(): boolean {
  return isOssConfigured() && isOssPublicConfigured();
}

export function getOssClient() {
  if (!isOssConfigured()) {
    throw new AppError(502, 'OSS_NOT_CONFIGURED', 'OSS is not configured');
  }
  if (cached) return cached;

  const region = config.oss.region.startsWith('oss-')
    ? config.oss.region
    : `oss-${config.oss.region || 'cn-guangzhou'}`;

  cached = new OSS({
    region,
    accessKeyId: config.oss.accessKeyId,
    accessKeySecret: config.oss.accessKeySecret,
    bucket: config.oss.bucket,
    endpoint: config.oss.endpoint,
    secure: true,
  });
  return cached;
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
}
