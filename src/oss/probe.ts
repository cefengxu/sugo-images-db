import { config, isOssConfigured, isOssPublicConfigured } from '../config.js';
import { getOssClient, resetOssClientCache } from './client.js';

export type OssProbeResult = {
  status: 'ok' | 'unconfigured' | 'error';
  message: string;
};

export async function probeOss(): Promise<OssProbeResult> {
  if (!isOssConfigured()) {
    return { status: 'unconfigured', message: 'OSS not configured' };
  }
  try {
    resetOssClientCache();
    const client = getOssClient();
    await client.getBucketInfo(config.oss.bucket);
    if (!isOssPublicConfigured()) {
      return {
        status: 'ok',
        message: 'OSS reachable (warning: OSS_PUBLIC_ENDPOINT missing; reads may fail)',
      };
    }
    return { status: 'ok', message: 'OSS reachable' };
  } catch (err: any) {
    return { status: 'error', message: err?.message || 'OSS probe failed' };
  }
}
