// @ts-expect-error ali-oss has no bundled types
import OSS from 'ali-oss';
import { config, isOssConfigured } from '../config.js';

export type OssProbeResult = {
  status: 'ok' | 'unconfigured' | 'error';
  message: string;
};

export async function probeOss(): Promise<OssProbeResult> {
  if (!isOssConfigured()) {
    return { status: 'unconfigured', message: 'OSS not configured' };
  }
  try {
    const region = config.oss.region.startsWith('oss-')
      ? config.oss.region
      : `oss-${config.oss.region || 'cn-guangzhou'}`;
    const client = new OSS({
      region,
      accessKeyId: config.oss.accessKeyId,
      accessKeySecret: config.oss.accessKeySecret,
      bucket: config.oss.bucket,
      endpoint: config.oss.endpoint,
      secure: true,
    });
    await client.getBucketInfo(config.oss.bucket);
    return { status: 'ok', message: 'OSS reachable' };
  } catch (err: any) {
    return { status: 'error', message: err?.message || 'OSS probe failed' };
  }
}