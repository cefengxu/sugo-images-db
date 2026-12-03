# Attraction Images DB Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 搭建 TypeScript/Express 景点图库：导入常用景点、本地上传与人工审核、按中英文名只读查图，并探测 OSS 连通性。

**Architecture:** 单仓 Express API + `public/` 静态管理页 + MySQL RDS；图片落 `uploads/`；写接口挂可升级的 auth 钩子（本期放行）；`GET /api/v1/lookup` 仅返回 `confirmed` 图。

**Tech Stack:** TypeScript, Express, mysql2, multer, dotenv, xlsx, ali-oss（仅 probe）, vitest, supertest, npm

**Spec:** `docs/superpowers/specs/2026-12-03-attraction-images-db-design.md`

---

## File Structure

| Path | Responsibility |
|------|----------------|
| `package.json` / `tsconfig.json` | 脚本与编译 |
| `.env.example` | MySQL / JWT / OSS 变量模板（不含密钥） |
| `.gitignore` | 忽略 `.env`、`node_modules/`、`dist/`、`uploads/` |
| `src/config.ts` | 读取环境变量 |
| `src/db.ts` | mysql2 连接池 |
| `src/errors.ts` | `AppError` + Express 错误处理 |
| `src/middleware/auth.ts` | 预留 JWT 钩子，本期 next() |
| `src/oss/probe.ts` | OSS 配置检测与连通性探测 |
| `src/services/attractions.ts` | 景点查询 |
| `src/services/images.ts` | 上传、确认、拒绝 |
| `src/services/lookup.ts` | 按名匹配逻辑 |
| `src/routes/health.ts` | `/api/health` |
| `src/routes/attractions.ts` | 景点列表/详情/上传 |
| `src/routes/images.ts` | confirm / reject |
| `src/routes/lookup.ts` | `/api/v1/lookup` |
| `src/app.ts` | 组装 Express app（供测试导入） |
| `src/server.ts` | listen |
| `scripts/migrate.ts` | 建表 |
| `scripts/import-attractions.ts` | 导入 xlsx |
| `public/index.html` / `styles.css` / `app.js` | 管理页 |
| `tests/*.test.ts` | 单元与 API 测试 |

---

### Task 1: 项目脚手架

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `.env.example`
- Modify: `.gitignore`
- Create: `tests/smoke-config.test.ts`

- [ ] **Step 1: 写失败测试（配置模块尚未存在）**

```ts
// tests/smoke-config.test.ts
import { describe, it, expect } from 'vitest';

describe('config', () => {
  it('exports mysql port as number', async () => {
    const { config } = await import('../src/config.js');
    expect(typeof config.mysql.port).toBe('number');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/smoke-config.test.ts`
Expected: FAIL（无法解析 `../src/config.js`）

- [ ] **Step 3: 写入脚手架文件**

`package.json`:

```json
{
  "name": "sugo-images-db",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc",
    "start": "node dist/server.js",
    "migrate": "tsx scripts/migrate.ts",
    "import:attractions": "tsx scripts/import-attractions.ts",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "ali-oss": "^6.23.0",
    "dotenv": "^16.6.1",
    "express": "^4.19.2",
    "multer": "^1.4.5-lts.1",
    "mysql2": "^3.22.3",
    "xlsx": "^0.18.5"
  },
  "devDependencies": {
    "@types/express": "^4.17.21",
    "@types/multer": "^1.4.12",
    "@types/node": "^22.10.0",
    "@types/supertest": "^6.0.2",
    "supertest": "^7.0.0",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2",
    "vitest": "^2.1.8"
  }
}
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": ".",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true
  },
  "include": ["src/**/*", "scripts/**/*", "tests/**/*"]
}
```

`.env.example`:

```env
MYSQL_HOST=
MYSQL_PORT=3306
MYSQL_USER=
MYSQL_PASSWORD=
MYSQL_DATABASE=
JWT_SECRET=
PORT=1016
UPLOAD_DIR=uploads
OSS_BUCKET=
OSS_REGION=
OSS_ENDPOINT=
OSS_PUBLIC_ENDPOINT=
OSS_ACCESS_KEY_ID=
OSS_ACCESS_KEY_SECRET=
```

`.gitignore` 追加：

```
.env
node_modules/
dist/
uploads/
```

`src/config.ts`:

```ts
import dotenv from 'dotenv';
dotenv.config();

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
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
```

- [ ] **Step 4: 安装依赖并跑通测试**

Run:

```bash
cd /root/sugo-images-db && npm install && npx vitest run tests/smoke-config.test.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json tsconfig.json .env.example .gitignore src/config.ts tests/smoke-config.test.ts
git commit -m "chore: scaffold TypeScript Express project"
```

---

### Task 2: 错误类型、DB 池、App 骨架

**Files:**
- Create: `src/errors.ts`
- Create: `src/db.ts`
- Create: `src/app.ts`
- Create: `src/server.ts`
- Create: `tests/errors.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/errors.test.ts
import { describe, it, expect } from 'vitest';
import { AppError } from '../src/errors.js';

describe('AppError', () => {
  it('carries status and code', () => {
    const err = new AppError(400, 'VALIDATION', 'missing field');
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION');
    expect(err.message).toBe('missing field');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/errors.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

`src/errors.ts`:

```ts
import type { ErrorRequestHandler, Request, Response, NextFunction } from 'express';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: { code: 'FILE_TOO_LARGE', message: 'file exceeds 10MB' } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'internal error' } });
};
```

`src/db.ts`:

```ts
import mysql from 'mysql2/promise';
import { config } from './config.js';

export const pool = mysql.createPool({
  host: config.mysql.host,
  port: config.mysql.port,
  user: config.mysql.user,
  password: config.mysql.password,
  database: config.mysql.database,
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: true,
});

export async function pingDb(): Promise<boolean> {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
    return true;
  } finally {
    conn.release();
  }
}
```

`src/app.ts`:

```ts
import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { errorHandler } from './errors.js';

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/uploads', express.static(path.resolve(config.uploadDir)));
  app.use(express.static(path.resolve('public')));
  // routes registered in later tasks
  app.use(errorHandler);
  return app;
}
```

`src/server.ts`:

```ts
import fs from 'node:fs';
import { config } from './config.js';
import { createApp } from './app.js';

fs.mkdirSync(config.uploadDir, { recursive: true });
const app = createApp();
app.listen(config.port, () => {
  console.log(`listening on http://127.0.0.1:${config.port}`);
});
```

- [ ] **Step 4: 跑测试**

Run: `npx vitest run tests/errors.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/errors.ts src/db.ts src/app.ts src/server.ts tests/errors.test.ts
git commit -m "feat: add errors, db pool, and express app skeleton"
```

---

### Task 3: 数据库迁移

**Files:**
- Create: `scripts/migrate.ts`
- Create: `tests/migrate-sql.test.ts`

- [ ] **Step 1: 写失败测试（校验 SQL 片段导出）**

把建表 SQL 抽到 `src/schema.ts` 便于测试：

```ts
// tests/migrate-sql.test.ts
import { describe, it, expect } from 'vitest';
import { SCHEMA_SQL } from '../src/schema.js';

describe('SCHEMA_SQL', () => {
  it('creates attractions and attraction_images', () => {
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attractions/i);
    expect(SCHEMA_SQL).toMatch(/CREATE TABLE IF NOT EXISTS attraction_images/i);
    expect(SCHEMA_SQL).toMatch(/wikidata_qid/);
    expect(SCHEMA_SQL).toMatch(/status ENUM\('pending','confirmed','rejected'\)/);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/migrate-sql.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 schema + migrate**

`src/schema.ts`:

```ts
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS attractions (
  wikidata_qid VARCHAR(32) NOT NULL PRIMARY KEY,
  name_zh VARCHAR(512) NULL,
  name_en VARCHAR(512) NULL,
  countries_zh VARCHAR(512) NULL,
  type_zh VARCHAR(512) NULL,
  type_group VARCHAR(64) NULL,
  lat DOUBLE NULL,
  lon DOUBLE NULL,
  is_world_heritage TINYINT(1) NOT NULL DEFAULT 0,
  unesco_id VARCHAR(64) NULL,
  tour_score INT NULL,
  meta_json JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_attractions_name_zh (name_zh(191)),
  KEY idx_attractions_name_en (name_en(191)),
  KEY idx_attractions_tour_score (tour_score)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS attraction_images (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  wikidata_qid VARCHAR(32) NOT NULL,
  file_path VARCHAR(1024) NOT NULL,
  mime VARCHAR(128) NOT NULL,
  bytes INT UNSIGNED NOT NULL,
  source_platform VARCHAR(255) NOT NULL,
  author VARCHAR(255) NOT NULL,
  license VARCHAR(255) NOT NULL,
  source_url VARCHAR(1024) NULL,
  commercial_ok TINYINT(1) NOT NULL,
  attribution_required TINYINT(1) NULL,
  notes TEXT NULL,
  status ENUM('pending','confirmed','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TIMESTAMP NULL,
  reviewed_by VARCHAR(128) NULL,
  KEY idx_images_qid_status (wikidata_qid, status),
  CONSTRAINT fk_images_attraction FOREIGN KEY (wikidata_qid)
    REFERENCES attractions(wikidata_qid) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;
```

`scripts/migrate.ts`:

```ts
import { pool } from '../src/db.js';
import { SCHEMA_SQL } from '../src/schema.js';

async function main() {
  const statements = SCHEMA_SQL.split(';').map((s) => s.trim()).filter(Boolean);
  for (const sql of statements) {
    await pool.query(sql);
  }
  console.log('migrate ok');
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
```

- [ ] **Step 4: 跑单测并执行迁移**

Run:

```bash
npx vitest run tests/migrate-sql.test.ts
npm run migrate
```

Expected: 测试 PASS；控制台 `migrate ok`

- [ ] **Step 5: Commit**

```bash
git add src/schema.ts scripts/migrate.ts tests/migrate-sql.test.ts
git commit -m "feat: add MySQL schema migration"
```

---

### Task 4: Auth 钩子 + Health + OSS probe

**Files:**
- Create: `src/middleware/auth.ts`
- Create: `src/oss/probe.ts`
- Create: `src/routes/health.ts`
- Modify: `src/app.ts`
- Create: `tests/health.test.ts`
- Create: `tests/auth.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/auth.test.ts
import { describe, it, expect, vi } from 'vitest';
import { optionalAuth } from '../src/middleware/auth.js';

describe('optionalAuth', () => {
  it('always calls next in phase-1', () => {
    const next = vi.fn();
    optionalAuth({} as any, {} as any, next);
    expect(next).toHaveBeenCalledOnce();
  });
});
```

```ts
// tests/health.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

vi.mock('../src/db.js', () => ({
  pingDb: vi.fn(async () => true),
  pool: {},
}));
vi.mock('../src/oss/probe.js', () => ({
  probeOss: vi.fn(async () => ({ status: 'unconfigured', message: 'OSS not configured' })),
}));

describe('GET /api/health', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns mysql and oss fields', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.mysql).toEqual({ ok: true });
    expect(res.body.oss.status).toBe('unconfigured');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/auth.test.ts tests/health.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/middleware/auth.ts`:

```ts
import type { RequestHandler } from 'express';

/**
 * Phase-1: always allow.
 * Later: if config.jwtSecret is set, verify Bearer token.
 */
export const optionalAuth: RequestHandler = (_req, _res, next) => {
  next();
};
```

`src/oss/probe.ts`:

```ts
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
```

`src/routes/health.ts`:

```ts
import { Router } from 'express';
import { pingDb } from '../db.js';
import { probeOss } from '../oss/probe.js';
import { asyncHandler } from '../errors.js';

export const healthRouter = Router();

healthRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    let mysqlOk = false;
    let mysqlError: string | undefined;
    try {
      mysqlOk = await pingDb();
    } catch (err: any) {
      mysqlError = err?.message || 'ping failed';
    }
    const oss = await probeOss();
    res.json({
      mysql: { ok: mysqlOk, ...(mysqlError ? { error: mysqlError } : {}) },
      oss,
    });
  }),
);
```

在 `createApp()` 中、`errorHandler` 之前加入：

```ts
import { healthRouter } from './routes/health.js';
// ...
app.use('/api/health', healthRouter);
```

- [ ] **Step 4: 跑测试**

Run: `npx vitest run tests/auth.test.ts tests/health.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/middleware/auth.ts src/oss/probe.ts src/routes/health.ts src/app.ts tests/auth.test.ts tests/health.test.ts
git commit -m "feat: add health endpoint, auth stub, and OSS probe"
```

---

### Task 5: 景点列表与详情服务

**Files:**
- Create: `src/services/attractions.ts`
- Create: `src/routes/attractions.ts`
- Modify: `src/app.ts`
- Create: `tests/attractions-service.test.ts`

- [ ] **Step 1: 写失败测试（纯函数：filter SQL 片段）**

在 `src/services/attractions.ts` 导出 `buildAttractionListQuery`：

```ts
// tests/attractions-service.test.ts
import { describe, it, expect } from 'vitest';
import { buildAttractionListQuery } from '../src/services/attractions.js';

describe('buildAttractionListQuery', () => {
  it('applies pending filter', () => {
    const { sql, params } = buildAttractionListQuery({ q: '故宫', filter: 'pending', page: 1, pageSize: 50 });
    expect(sql).toMatch(/pending_count > 0/);
    expect(params.qLike).toBe('%故宫%');
    expect(params.limit).toBe(50);
    expect(params.offset).toBe(0);
  });

  it('defaults filter to all', () => {
    const { sql } = buildAttractionListQuery({ page: 2, pageSize: 50 });
    expect(sql).not.toMatch(/HAVING/);
    expect(sql).toMatch(/LIMIT :limit OFFSET :offset/);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/attractions-service.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 service + route**

`src/services/attractions.ts`:

```ts
import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { AppError } from '../errors.js';

export type AttractionFilter = 'all' | 'pending' | 'confirmed' | 'none';

export function buildAttractionListQuery(input: {
  q?: string;
  filter?: AttractionFilter;
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, input.page || 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize || 50));
  const filter = input.filter || 'all';
  const q = (input.q || '').trim();

  const where: string[] = [];
  const params: Record<string, unknown> = {
    limit: pageSize,
    offset: (page - 1) * pageSize,
  };

  if (q) {
    where.push('(a.name_zh LIKE :qLike OR a.name_en LIKE :qLike)');
    params.qLike = `%${q}%`;
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  let having = '';
  if (filter === 'pending') having = 'HAVING pending_count > 0';
  if (filter === 'confirmed') having = 'HAVING confirmed_count > 0';
  if (filter === 'none') having = 'HAVING confirmed_count = 0 AND pending_count = 0';

  const sql = `
    SELECT a.wikidata_qid, a.name_zh, a.name_en, a.countries_zh, a.type_zh,
           a.tour_score, a.lat, a.lon, a.is_world_heritage, a.unesco_id,
           COALESCE(SUM(i.status = 'confirmed'), 0) AS confirmed_count,
           COALESCE(SUM(i.status = 'pending'), 0) AS pending_count
    FROM attractions a
    LEFT JOIN attraction_images i ON i.wikidata_qid = a.wikidata_qid
    ${whereSql}
    GROUP BY a.wikidata_qid
    ${having}
    ORDER BY a.tour_score DESC, a.wikidata_qid ASC
    LIMIT :limit OFFSET :offset
  `;

  return { sql, params, page, pageSize };
}

export async function listAttractions(input: {
  q?: string;
  filter?: AttractionFilter;
  page?: number;
  pageSize?: number;
}) {
  const { sql, params, page, pageSize } = buildAttractionListQuery(input);
  const [rows] = await pool.query<RowDataPacket[]>(sql, params);
  return { page, pageSize, items: rows };
}

export async function getAttraction(qid: string, includeRejected = false) {
  const [attrRows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM attractions WHERE wikidata_qid = :qid`,
    { qid },
  );
  if (!attrRows[0]) throw new AppError(404, 'NOT_FOUND', 'attraction not found');

  const statusClause = includeRejected
    ? `status IN ('pending','confirmed','rejected')`
    : `status IN ('pending','confirmed')`;

  const [images] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM attraction_images WHERE wikidata_qid = :qid AND ${statusClause}
     ORDER BY FIELD(status,'pending','confirmed','rejected'), id DESC`,
    { qid },
  );

  return { attraction: attrRows[0], images };
}
```

`src/routes/attractions.ts`（本任务只挂 GET；POST 上传在 Task 6）：

```ts
import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { getAttraction, listAttractions, type AttractionFilter } from '../services/attractions.js';

export const attractionsRouter = Router();

attractionsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = String(req.query.filter || 'all') as AttractionFilter;
    if (!['all', 'pending', 'confirmed', 'none'].includes(filter)) {
      throw new AppError(400, 'VALIDATION', 'invalid filter');
    }
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 50);
    const data = await listAttractions({
      q: req.query.q ? String(req.query.q) : undefined,
      filter,
      page,
      pageSize,
    });
    res.json(data);
  }),
);

attractionsRouter.get(
  '/:qid',
  asyncHandler(async (req, res) => {
    const includeRejected = String(req.query.includeRejected || '') === '1';
    const data = await getAttraction(req.params.qid, includeRejected);
    res.json(data);
  }),
);
```

`src/app.ts` 注册：`app.use('/api/attractions', attractionsRouter);`

- [ ] **Step 4: 跑测试**

Run: `npx vitest run tests/attractions-service.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/attractions.ts src/routes/attractions.ts src/app.ts tests/attractions-service.test.ts
git commit -m "feat: add attractions list and detail APIs"
```

---

### Task 6: 图片上传、确认、拒绝

**Files:**
- Create: `src/services/images.ts`
- Create: `src/routes/images.ts`
- Modify: `src/routes/attractions.ts`
- Modify: `src/app.ts`
- Create: `tests/images-validation.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/images-validation.test.ts
import { describe, it, expect } from 'vitest';
import { parseImageMeta, assertAllowedMime } from '../src/services/images.js';
import { AppError } from '../src/errors.js';

describe('parseImageMeta', () => {
  it('rejects missing required fields', () => {
    expect(() => parseImageMeta({})).toThrow(AppError);
  });

  it('parses booleans', () => {
    const meta = parseImageMeta({
      source_platform: 'self',
      author: 'me',
      license: 'CC0',
      commercial_ok: 'true',
      attribution_required: 'false',
    });
    expect(meta.commercial_ok).toBe(true);
    expect(meta.attribution_required).toBe(false);
  });
});

describe('assertAllowedMime', () => {
  it('rejects gif', () => {
    expect(() => assertAllowedMime('image/gif')).toThrow(AppError);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/images-validation.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/services/images.ts`:

```ts
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../db.js';
import { config } from '../config.js';
import { AppError } from '../errors.js';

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

  assertAllowedMime(opts.file.mimetype);
  const ext = extForMime(opts.file.mimetype);
  const rel = path.join(opts.qid, `${randomUUID()}.${ext}`);
  const absDir = path.resolve(config.uploadDir, opts.qid);
  await fs.mkdir(absDir, { recursive: true });
  const abs = path.resolve(config.uploadDir, rel);
  await fs.writeFile(abs, opts.file.buffer);

  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO attraction_images
      (wikidata_qid, file_path, mime, bytes, source_platform, author, license,
       source_url, commercial_ok, attribution_required, notes, status)
     VALUES
      (:qid, :file_path, :mime, :bytes, :source_platform, :author, :license,
       :source_url, :commercial_ok, :attribution_required, :notes, 'pending')`,
    {
      qid: opts.qid,
      file_path: rel.replace(/\\/g, '/'),
      mime: opts.file.mimetype,
      bytes: opts.file.size,
      ...opts.meta,
    },
  );

  return { id: result.insertId, file_path: rel.replace(/\\/g, '/') };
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
```

在 `src/routes/attractions.ts` 增加上传：

```ts
import multer from 'multer';
import { optionalAuth } from '../middleware/auth.js';
import { parseImageMeta, savePendingImage } from '../services/images.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

attractionsRouter.post(
  '/:qid/images',
  optionalAuth,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new AppError(400, 'VALIDATION', 'file required');
    const meta = parseImageMeta(req.body || {});
    const saved = await savePendingImage({ qid: req.params.qid, file: req.file, meta });
    res.status(201).json(saved);
  }),
);
```

`src/routes/images.ts`:

```ts
import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { optionalAuth } from '../middleware/auth.js';
import { setImageStatus } from '../services/images.js';

export const imagesRouter = Router();

imagesRouter.post(
  '/:id/confirm',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    await setImageStatus(id, 'confirmed');
    res.json({ ok: true });
  }),
);

imagesRouter.post(
  '/:id/reject',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) throw new AppError(400, 'VALIDATION', 'invalid id');
    await setImageStatus(id, 'rejected');
    res.json({ ok: true });
  }),
);
```

`src/app.ts`：`app.use('/api/images', imagesRouter);`

- [ ] **Step 4: 跑测试**

Run: `npx vitest run tests/images-validation.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/images.ts src/routes/images.ts src/routes/attractions.ts src/app.ts tests/images-validation.test.ts
git commit -m "feat: add image upload confirm and reject"
```

---

### Task 7: Lookup API

**Files:**
- Create: `src/services/lookup.ts`
- Create: `src/routes/lookup.ts`
- Modify: `src/app.ts`
- Create: `tests/lookup.test.ts`

- [ ] **Step 1: 写失败测试（匹配优先级纯函数）**

```ts
// tests/lookup.test.ts
import { describe, it, expect } from 'vitest';
import { rankAttractionMatches } from '../src/services/lookup.js';

const rows = [
  { wikidata_qid: 'Q1', name_zh: '故宫博物院', name_en: 'Palace Museum' },
  { wikidata_qid: 'Q2', name_zh: '故宫', name_en: 'Forbidden City' },
  { wikidata_qid: 'Q3', name_zh: '天安门', name_en: 'Forbidden something' },
];

describe('rankAttractionMatches', () => {
  it('prefers exact zh then exact en then fuzzy', () => {
    expect(rankAttractionMatches(rows, '故宫').map((r) => r.wikidata_qid)).toEqual(['Q2', 'Q1']);
    expect(rankAttractionMatches(rows, 'Forbidden City').map((r) => r.wikidata_qid)).toEqual(['Q2']);
  });

  it('caps at 5', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      wikidata_qid: `Q${i}`,
      name_zh: `测试点${i}`,
      name_en: `Test ${i}`,
    }));
    expect(rankAttractionMatches(many, '测试').length).toBe(5);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/lookup.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/services/lookup.ts`:

```ts
import type { RowDataPacket } from 'mysql2';
import { pool } from '../db.js';

export type AttractionNameRow = {
  wikidata_qid: string;
  name_zh: string | null;
  name_en: string | null;
};

export function rankAttractionMatches(rows: AttractionNameRow[], name: string): AttractionNameRow[] {
  const q = name.trim();
  if (!q) return [];
  const exactZh = rows.filter((r) => r.name_zh === q);
  const exactEn = rows.filter((r) => r.name_en === q && !exactZh.some((e) => e.wikidata_qid === r.wikidata_qid));
  const used = new Set([...exactZh, ...exactEn].map((r) => r.wikidata_qid));
  const fuzzy = rows.filter((r) => {
    if (used.has(r.wikidata_qid)) return false;
    return Boolean(
      (r.name_zh && r.name_zh.includes(q)) ||
        (r.name_en && r.name_en.toLowerCase().includes(q.toLowerCase())),
    );
  });
  return [...exactZh, ...exactEn, ...fuzzy].slice(0, 5);
}

export async function lookupByName(name: string) {
  const q = name.trim();
  if (!q) return { results: [] as unknown[] };

  const [candidates] = await pool.query<RowDataPacket[]>(
    `SELECT wikidata_qid, name_zh, name_en FROM attractions
     WHERE name_zh = :q OR name_en = :q OR name_zh LIKE :like OR name_en LIKE :like
     LIMIT 50`,
    { q, like: `%${q}%` },
  );

  const ranked = rankAttractionMatches(candidates as AttractionNameRow[], q);
  const results = [];

  for (const a of ranked) {
    const [images] = await pool.query<RowDataPacket[]>(
      `SELECT id, file_path, license, author, attribution_required, commercial_ok
       FROM attraction_images
       WHERE wikidata_qid = :qid AND status = 'confirmed'
       ORDER BY id ASC
       LIMIT 10`,
      { qid: a.wikidata_qid },
    );
    results.push({
      wikidata_qid: a.wikidata_qid,
      name_zh: a.name_zh,
      name_en: a.name_en,
      images: images.map((img) => ({
        id: img.id,
        url: `/uploads/${img.file_path}`,
        license: img.license,
        author: img.author,
        attribution_required: Boolean(img.attribution_required),
        commercial_ok: Boolean(img.commercial_ok),
      })),
    });
  }

  return { results };
}
```

`src/routes/lookup.ts`:

```ts
import { Router } from 'express';
import { asyncHandler, AppError } from '../errors.js';
import { lookupByName } from '../services/lookup.js';

export const lookupRouter = Router();

lookupRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    if (req.query.name == null || String(req.query.name).trim() === '') {
      throw new AppError(400, 'VALIDATION', 'name required');
    }
    const data = await lookupByName(String(req.query.name));
    res.json(data);
  }),
);
```

`src/app.ts`：`app.use('/api/v1/lookup', lookupRouter);`

- [ ] **Step 4: 跑测试**

Run: `npx vitest run tests/lookup.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/services/lookup.ts src/routes/lookup.ts src/app.ts tests/lookup.test.ts
git commit -m "feat: add public name lookup API"
```

---

### Task 8: 导入 tour_common_attractions.xlsx

**Files:**
- Create: `scripts/import-attractions.ts`
- Create: `src/import/mapAttractionRow.ts`
- Create: `tests/map-attraction-row.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// tests/map-attraction-row.test.ts
import { describe, it, expect } from 'vitest';
import { mapAttractionRow } from '../src/import/mapAttractionRow.js';

describe('mapAttractionRow', () => {
  it('maps core fields and packs meta_json', () => {
    const row = {
      wikidata_qid: 'Q80290',
      name_zh: '故宫',
      name_en: 'Forbidden City',
      countries_zh: '中华人民共和国',
      type_zh: '宫殿',
      type_group: 'core',
      lat: 39.9,
      lon: 116.3,
      is_world_heritage: 'yes',
      unesco_id: '439',
      tour_score: 175,
      source: 'Wikidata+UNESCO',
      visitors_per_year: 19300000,
    };
    const mapped = mapAttractionRow(row);
    expect(mapped.wikidata_qid).toBe('Q80290');
    expect(mapped.is_world_heritage).toBe(1);
    expect(mapped.meta_json).toContain('visitors_per_year');
  });

  it('skips rows without qid', () => {
    expect(mapAttractionRow({ name_zh: 'x' })).toBeNull();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/map-attraction-row.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/import/mapAttractionRow.ts`:

```ts
const CORE = new Set([
  'wikidata_qid', 'name_zh', 'name_en', 'countries_zh', 'type_zh', 'type_group',
  'lat', 'lon', 'is_world_heritage', 'unesco_id', 'tour_score',
]);

export function mapAttractionRow(row: Record<string, unknown>) {
  const qid = String(row.wikidata_qid || '').trim();
  if (!qid) return null;

  const heritage = String(row.is_world_heritage || '').toLowerCase();
  const meta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!CORE.has(k)) meta[k] = v;
  }

  return {
    wikidata_qid: qid,
    name_zh: row.name_zh == null ? null : String(row.name_zh),
    name_en: row.name_en == null ? null : String(row.name_en),
    countries_zh: row.countries_zh == null ? null : String(row.countries_zh),
    type_zh: row.type_zh == null ? null : String(row.type_zh),
    type_group: row.type_group == null ? null : String(row.type_group),
    lat: row.lat == null || row.lat === '' ? null : Number(row.lat),
    lon: row.lon == null || row.lon === '' ? null : Number(row.lon),
    is_world_heritage: heritage === 'yes' || heritage === '1' || heritage === 'true' ? 1 : 0,
    unesco_id: row.unesco_id == null || row.unesco_id === '' ? null : String(row.unesco_id),
    tour_score: row.tour_score == null || row.tour_score === '' ? null : Number(row.tour_score),
    meta_json: JSON.stringify(meta),
  };
}
```

`scripts/import-attractions.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { pool } from '../src/db.js';
import { mapAttractionRow } from '../src/import/mapAttractionRow.js';

const DEFAULT_PATH = path.resolve('docs/data/tour_common_attractions.xlsx');

async function main() {
  const file = process.argv[2] || DEFAULT_PATH;
  if (!fs.existsSync(file)) throw new Error(`missing file: ${file}`);
  const wb = XLSX.readFile(file);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  let upserted = 0;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const raw of rows) {
      const m = mapAttractionRow(raw);
      if (!m) continue;
      await conn.query(
        `INSERT INTO attractions (
           wikidata_qid, name_zh, name_en, countries_zh, type_zh, type_group,
           lat, lon, is_world_heritage, unesco_id, tour_score, meta_json
         ) VALUES (
           :wikidata_qid, :name_zh, :name_en, :countries_zh, :type_zh, :type_group,
           :lat, :lon, :is_world_heritage, :unesco_id, :tour_score, CAST(:meta_json AS JSON)
         )
         ON DUPLICATE KEY UPDATE
           name_zh=VALUES(name_zh), name_en=VALUES(name_en),
           countries_zh=VALUES(countries_zh), type_zh=VALUES(type_zh),
           type_group=VALUES(type_group), lat=VALUES(lat), lon=VALUES(lon),
           is_world_heritage=VALUES(is_world_heritage), unesco_id=VALUES(unesco_id),
           tour_score=VALUES(tour_score), meta_json=VALUES(meta_json)`,
        m,
      );
      upserted += 1;
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
    await pool.end();
  }
  console.log(`import ok: ${upserted} rows from ${file}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 4: 跑测试并导入**

Run:

```bash
npx vitest run tests/map-attraction-row.test.ts
npm run import:attractions
```

Expected: 测试 PASS；`import ok: 11125 rows...`

- [ ] **Step 5: Commit**

```bash
git add src/import/mapAttractionRow.ts scripts/import-attractions.ts tests/map-attraction-row.test.ts
git commit -m "feat: import tour_common_attractions into MySQL"
```

---

### Task 9: 管理前端（紧凑纸质风）

**Files:**
- Create: `public/index.html`
- Create: `public/styles.css`
- Create: `public/app.js`

参考 token（来自 `/root/mk2html/DESIGN.md`）：

- ink `#111111`，paper `#f2efe8`，crimson `#b00020`，sheet `#ffffff`
- 字体：`Barlow Condensed, PingFang SC, Microsoft YaHei, sans-serif`
- 直角、紧凑间距（6–12px）、小字号

- [ ] **Step 1: 写 `public/index.html` 骨架**

包含：顶栏（标题 + `#health`）、搜索框、filter select、列表 `#list`、详情 `#detail`（元数据、已确认网格、待审区、上传表单）。上传表单字段：`file`、`source_platform`、`author`、`license`、`commercial_ok`、`attribution_required`、`source_url`、`notes`。

- [ ] **Step 2: 写 `public/styles.css`**

使用上述色板与紧凑布局：左右分栏（窄屏上下堆叠）；列表行高紧凑；主按钮深红直角。

- [ ] **Step 3: 写 `public/app.js`**

行为：

1. 启动时 `GET /api/health`，显示 mysql/oss 状态
2. `loadList()` → `GET /api/attractions?q=&filter=&page=`
3. 点击行 → `GET /api/attractions/:qid`，渲染确认图与 pending 图
4. pending 上「确认/拒绝」→ `POST /api/images/:id/confirm|reject` 后刷新详情与列表计数
5. 上传：`FormData` → `POST /api/attractions/:qid/images`；必填未齐则 `alert` 且不提交

URL 展示用 `/uploads/${file_path}`。

- [ ] **Step 4: 手动冒烟**

Run:

```bash
npm run dev
```

浏览器打开 `http://127.0.0.1:1016/`，搜索一个已导入景点名，确认列表与详情可开。

- [ ] **Step 5: Commit**

```bash
git add public/index.html public/styles.css public/app.js
git commit -m "feat: add compact admin UI for review workflow"
```

---

### Task 10: 端到端冒烟测试与 README

**Files:**
- Create: `tests/e2e-api.test.ts`
- Create: `README.md`
- Modify: `package.json`（如需 `vitest` 配置）

- [ ] **Step 1: 写 API 冒烟（依赖真实 DB；用临时 qid 前缀清理）**

逻辑要点：

1. 插入测试景点 `QTEST_E2E`
2. `POST /api/attractions/QTEST_E2E/images` 缺字段 → 400
3. 带合规字段上传 1x1 png buffer → 201
4. lookup 名称在 confirm 前 `images` 为空数组（景点可出现或不出现皆可，但 confirmed 图必须为空）
5. confirm 后 lookup 命中 url
6. reject 另一张图后 lookup 不可见该 id
7. `afterAll` 删除测试行与文件

若环境无 DB，用 `describe.skipIf(!process.env.MYSQL_HOST)`。

- [ ] **Step 2: 跑全量测试**

Run: `npm test`
Expected: 全部 PASS（或 DB 相关 skip 有明确原因）

- [ ] **Step 3: 写 README.md**

内容必须包含：

```bash
cp .env.example .env   # 填入 RDS；可选填 OSS
npm install
npm run migrate
npm run import:attractions
npm run dev
```

以及 API 摘要、上传限制、本期非目标。

- [ ] **Step 4: Commit**

```bash
git add tests/e2e-api.test.ts README.md package.json
git commit -m "test: add e2e API smoke and project README"
```

---

## Spec Coverage Checklist

| Spec 项 | Task |
|---------|------|
| Express + 静态页 + MySQL | 1–2, 9 |
| attractions / attraction_images schema | 3 |
| xlsx 导入 | 8 |
| 列表搜索过滤分页 | 5, 9 |
| 上传 + 合规字段 + pending | 6, 9 |
| confirm / reject | 6, 9 |
| 本地 uploads 静态服务 | 2, 6 |
| lookup API 优先级与上限 | 7 |
| health + OSS probe | 4 |
| auth 钩子预留 | 4, 6 |
| 错误码 400/404/413/415/500 | 2, 6 |
| 测试：导入映射、校验、lookup、health、e2e | 1,4,5,6,7,8,10 |
| 不做 Pexels/正式 OSS 写入/登录 | 全计划未包含 |

---

## Self-Review Notes

- 无 TBD/TODO 占位；任务含完整关键代码与命令
- `optionalAuth`、lookup 响应字段、filter 枚举与 spec 一致
- 确认图数量用 SQL 聚合，未引入易漂移的缓存列
- 前端 Task 9 以结构/行为清单为主（HTML/CSS 较长）；实现时按 token 直接落地，勿改交互合同
