import dotenv from 'dotenv';
dotenv.config();

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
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
};

export function isOssConfigured(): boolean {
  const o = config.oss;
  return Boolean(o.bucket && o.endpoint && o.accessKeyId && o.accessKeySecret);
}