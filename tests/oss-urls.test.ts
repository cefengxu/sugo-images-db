import { describe, it, expect, vi, beforeEach } from 'vitest';

const ossConfig = {
  bucket: 'mybucket',
  publicEndpoint: 'oss-ap-southeast-1.aliyuncs.com',
  endpoint: 'oss-ap-southeast-1-internal.aliyuncs.com',
  accessKeyId: 'id',
  accessKeySecret: 'secret',
  region: 'oss-ap-southeast-1',
};

vi.mock('../src/config.js', () => ({
  config: {
    oss: ossConfig,
  },
  isOssPublicConfigured: () => Boolean((ossConfig.publicEndpoint || '').trim()),
  isOssConfigured: () =>
    Boolean(ossConfig.bucket && ossConfig.endpoint && ossConfig.accessKeyId && ossConfig.accessKeySecret),
}));

vi.mock('../src/oss/client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/oss/client.js')>();
  return {
    ...actual,
    signObjectUrl: (key: string, opts: { process?: string; expires?: number } = {}) => {
      const base = `https://signed.example/${key}?e=${opts.expires ?? 7200}`;
      return opts.process ? `${base}&process=${opts.process}` : base;
    },
  };
});

describe('oss urls', () => {
  beforeEach(() => {
    ossConfig.bucket = 'mybucket';
    ossConfig.publicEndpoint = 'oss-ap-southeast-1.aliyuncs.com';
    ossConfig.endpoint = 'oss-ap-southeast-1-internal.aliyuncs.com';
    ossConfig.accessKeyId = 'id';
    ossConfig.accessKeySecret = 'secret';
    vi.resetModules();
  });

  it('builds virtual-host public URL', async () => {
    const { publicUrl } = await import('../src/oss/urls.js');
    expect(publicUrl('Q1/a.jpg')).toBe(
      'https://mybucket.oss-ap-southeast-1.aliyuncs.com/Q1/a.jpg',
    );
  });

  it('builds from absolute public base', async () => {
    ossConfig.publicEndpoint = 'https://cdn.example.com/img/';
    const { publicUrl } = await import('../src/oss/urls.js');
    expect(publicUrl('Q1/a.jpg')).toBe('https://cdn.example.com/img/Q1/a.jpg');
  });

  it('preview and attach use signed readable URLs', async () => {
    const { previewUrl, thumbUrl, attachImageUrls, readableUrl } = await import('../src/oss/urls.js');
    expect(readableUrl('Q1/a.jpg')).toContain('signed.example/Q1/a.jpg');
    expect(previewUrl('Q1/a.jpg')).toContain('process=image/resize,w_1280/format,webp');
    expect(thumbUrl('Q1/a.jpg')).toContain('w_240');
    const out = attachImageUrls({ id: 1, file_path: 'Q1/a.jpg' });
    expect(out.url).toContain('signed.example');
    expect(out.preview_url).toContain('w_1280');
    expect(out.thumb_url).toContain('w_240');
  });

  it('falls back to /uploads when public endpoint missing', async () => {
    ossConfig.publicEndpoint = '';
    const { publicUrl, previewUrl, readableUrl } = await import('../src/oss/urls.js');
    expect(publicUrl('Q1/a.jpg')).toBe('/uploads/Q1/a.jpg');
    expect(previewUrl('Q1/a.jpg')).toBe('/uploads/Q1/a.jpg');
    expect(readableUrl('Q1/a.jpg')).toBe('/uploads/Q1/a.jpg');
  });
});
