import { describe, it, expect, vi, beforeEach } from 'vitest';

const ossConfig = {
  bucket: 'mybucket',
  publicEndpoint: 'oss-ap-southeast-1.aliyuncs.com',
};

vi.mock('../src/config.js', () => ({
  config: {
    oss: ossConfig,
  },
  isOssPublicConfigured: () => Boolean((ossConfig.publicEndpoint || '').trim()),
}));

describe('oss urls', () => {
  beforeEach(() => {
    ossConfig.bucket = 'mybucket';
    ossConfig.publicEndpoint = 'oss-ap-southeast-1.aliyuncs.com';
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

  it('adds preview process query', async () => {
    const { previewUrl, thumbUrl } = await import('../src/oss/urls.js');
    expect(previewUrl('Q1/a.jpg')).toBe(
      'https://mybucket.oss-ap-southeast-1.aliyuncs.com/Q1/a.jpg?x-oss-process=image/resize,w_1280/format,webp',
    );
    expect(thumbUrl('Q1/a.jpg')).toContain('w_240');
  });

  it('attachImageUrls adds url fields', async () => {
    const { attachImageUrls } = await import('../src/oss/urls.js');
    const out = attachImageUrls({ id: 1, file_path: 'Q1/a.jpg' });
    expect(out.url).toContain('Q1/a.jpg');
    expect(out.preview_url).toContain('w_1280');
    expect(out.thumb_url).toContain('w_240');
  });

  it('falls back to /uploads when public endpoint missing', async () => {
    ossConfig.publicEndpoint = '';
    const { publicUrl, previewUrl } = await import('../src/oss/urls.js');
    expect(publicUrl('Q1/a.jpg')).toBe('/uploads/Q1/a.jpg');
    expect(previewUrl('Q1/a.jpg')).toBe('/uploads/Q1/a.jpg');
  });
});
