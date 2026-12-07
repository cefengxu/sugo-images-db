import dotenv from 'dotenv';
dotenv.config();

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clampPerPage(name: string, fallback: number, max: number): number {
  const parsed = parseInt(process.env[name] ?? String(fallback), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(1, parsed));
}

export function collectPexelsApiKeys(): string[] {
  const entries: { order: number; key: string }[] = [];
  for (const [name, value] of Object.entries(process.env)) {
    const m = /^PEXELS_API_KEY_(\d+)$/.exec(name);
    if (!m || value == null) continue;
    const key = String(value).trim();
    if (!key) continue;
    entries.push({ order: Number.parseInt(m[1], 10), key });
  }
  entries.sort((a, b) => a.order - b.order);
  return entries.map((e) => e.key);
}

export const config = {
  host: process.env.HOST || '0.0.0.0',
  port: num(process.env.PORT, 1016),
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  jwtSecret: process.env.JWT_SECRET || '',
  mysql: {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: num(process.env.MYSQL_PORT, 3306),
    user: process.env.MYSQL_USER || '',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || '',
  },
  oss: {
    bucket: process.env.OSS_BUCKET || '',
    region: process.env.OSS_REGION || '',
    endpoint: process.env.OSS_ENDPOINT || '',
    publicEndpoint: process.env.OSS_PUBLIC_ENDPOINT || '',
    accessKeyId: process.env.OSS_ACCESS_KEY_ID || '',
    accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET || '',
  },
  stock: {
    unsplashAccessKey: process.env.UNSPLASH_ACCESS_KEY?.trim() || '',
    unsplashApplicationId: process.env.UNSPLASH_APPLICATION_ID?.trim() || '',
    unsplashSecretKey: process.env.UNSPLASH_SECRET_KEY?.trim() || '',
    searchPexelsPerPage: clampPerPage('SEARCH_PEXELS_PER_PAGE', 5, 80),
    searchUnsplashPerPage: clampPerPage('SEARCH_UNSPLASH_PER_PAGE', 5, 30),
  },
  lookupLogDir: process.env.LOOKUP_LOG_DIR || 'logs/lookup',
  lookupLogMaxBytes: num(process.env.LOOKUP_LOG_MAX_BYTES, 10 * 1024 * 1024),
};

export function isOssConfigured(): boolean {
  const o = config.oss;
  return Boolean(o.bucket && o.endpoint && o.accessKeyId && o.accessKeySecret);
}

export function isOssPublicConfigured(): boolean {
  return Boolean((config.oss.publicEndpoint || '').trim());
}
