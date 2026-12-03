# OSS Storage & Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store attraction images in Aliyun OSS (internal write, public read), serve compressed previews via `x-oss-process`, and migrate existing local files.

**Architecture:** Sync put on upload via shared OSS client; `file_path` remains the object key; `src/oss/urls.ts` builds public/preview/thumb URLs; delete removes DB row then OSS object; one-shot migrate script uploads local `uploads/` leftovers.

**Tech Stack:** TypeScript, Express, ali-oss, mysql2, vitest

## Global Constraints

- Write via `OSS_ENDPOINT` (internal); read via `OSS_PUBLIC_ENDPOINT`
- Upload fails hard if OSS not fully configured (no silent local-only)
- After successful put, do not keep local primary copy
- Preview: OSS process; lookup returns original public URL only
- Confirm workflow unchanged (status only)

## File map

| File | Role |
|------|------|
| `src/oss/urls.ts` | `publicUrl` / `previewUrl` / `thumbUrl` / `attachImageUrls` |
| `src/oss/client.ts` | Shared OSS client, `putObject`, `deleteObject` |
| `src/oss/probe.ts` | Reuse client; warn if public endpoint missing |
| `src/config.ts` | `isOssPublicConfigured` helper |
| `src/services/images.ts` | put to OSS then INSERT; delete OSS after DB |
| `src/services/attractions.ts` | Attach urls on getAttraction images |
| `src/services/lookup.ts` | Public original URL |
| `public/app.js` | Use `thumb_url` / `preview_url` / `url` |
| `scripts/migrate-local-to-oss.ts` | Backfill local → OSS |
| `tests/oss-urls.test.ts`, `tests/images-oss.test.ts` | Unit tests |
| `README.md`, `package.json` | Docs + `migrate:oss` script |

---

### Task 1: OSS URL helpers

**Files:**
- Create: `src/oss/urls.ts`
- Test: `tests/oss-urls.test.ts`

**Interfaces:**
- Produces: `publicUrl(key: string): string`, `previewUrl(key: string, width?: number): string`, `thumbUrl(key: string): string`, `attachImageUrls(row): row & { url, preview_url, thumb_url }`

- [ ] **Step 1: Write failing tests** in `tests/oss-urls.test.ts` for virtual-host and absolute-base public URL, preview process query, attachImageUrls fields

- [ ] **Step 2: Implement `src/oss/urls.ts`**

```ts
import { config } from '../config.js';

export function publicUrl(key: string): string {
  const k = String(key || '').replace(/^\/+/, '');
  const ep = (config.oss.publicEndpoint || '').trim();
  if (!ep) throw new Error('OSS_PUBLIC_ENDPOINT not configured');
  if (/^https?:\/\//i.test(ep)) {
    return `${ep.replace(/\/+$/, '')}/${k}`;
  }
  return `https://${config.oss.bucket}.${ep.replace(/\/+$/, '')}/${k}`;
}

export function previewUrl(key: string, width = 1280): string {
  return `${publicUrl(key)}?x-oss-process=${encodeURIComponent(`image/resize,w_${width}/format,webp`)}`;
}

export function thumbUrl(key: string): string {
  return previewUrl(key, 240);
}

export function attachImageUrls<T extends { file_path: string }>(img: T) {
  return {
    ...img,
    url: publicUrl(img.file_path),
    preview_url: previewUrl(img.file_path, 1280),
    thumb_url: thumbUrl(img.file_path),
  };
}
```

Note: use raw query `x-oss-process=image/resize,w_1280/format,webp` (do not over-encode slashes if OSS expects unencoded process string — prefer unencoded process value as Aliyun docs show).

- [ ] **Step 3: Run** `npx vitest run tests/oss-urls.test.ts` — PASS

- [ ] **Step 4: Commit** `feat: add OSS public and preview URL helpers`

---

### Task 2: Shared OSS client

**Files:**
- Create: `src/oss/client.ts`
- Modify: `src/oss/probe.ts`, `src/config.ts`
- Test: extend probe/health or light unit that `isOssConfigured` + public check

**Interfaces:**
- Produces: `getOssClient()`, `putObject(key, buffer, mime)`, `deleteObject(key)`, `isOssReadyForWrite(): boolean`, `isOssReadyForRead(): boolean`

- [ ] **Step 1: Add** `isOssPublicConfigured()` in config; `isOssReadyForWrite = isOssConfigured`; read needs public endpoint too

- [ ] **Step 2: Implement client** wrapping ali-oss with internal endpoint (same options as probe)

- [ ] **Step 3: Refactor probe** to use `getOssClient()`; if write ok but public missing, message notes public warn

- [ ] **Step 4: Commit** `feat: add shared OSS client for put/delete`

---

### Task 3: Upload & delete via OSS

**Files:**
- Modify: `src/services/images.ts`
- Test: `tests/images-oss.test.ts` (mock client)

**Interfaces:**
- Consumes: `putObject`, `deleteObject`, `isOssReadyForWrite`
- Produces: `savePendingImage` puts then INSERT; `deleteImage` DELETE row then OSS delete

- [ ] **Step 1: Failing tests** — mock putObject; success path calls put with key; failure throws AppError 502 and no INSERT; deleteImage calls deleteObject

- [ ] **Step 2: Rewrite savePendingImage** — require OSS ready; key = `{qid}/{uuid}.{ext}`; `putObject`; INSERT; never write local primary file

- [ ] **Step 3: Rewrite deleteImage** — DELETE DB; `deleteObject` ignore not found

- [ ] **Step 4: Tests pass; commit** `feat: store and delete attraction images on OSS`

---

### Task 4: API URLs (detail + lookup)

**Files:**
- Modify: `src/services/attractions.ts` `getAttraction`
- Modify: `src/services/lookup.ts`
- Test: update `tests/lookup.test.ts` / e2e expectations if they assert `/uploads/`

- [ ] **Step 1: Map images through `attachImageUrls` in getAttraction**

- [ ] **Step 2: lookup url = `publicUrl(file_path)`**

- [ ] **Step 3: Fix tests; commit** `feat: return OSS urls from detail and lookup`

---

### Task 5: Admin UI preview

**Files:**
- Modify: `public/app.js`

- [ ] **Step 1: Replace `imgUrl(file_path)` usage** — thumbs → `thumb_url` fallback `preview_url` / legacy `/uploads/`; hero → `preview_url`; add「原图」link to `url`

- [ ] **Step 2: Manual sanity** (or skip if no browser): commit `feat: admin uses OSS thumb and preview urls`

---

### Task 6: Migrate script + README

**Files:**
- Create: `scripts/migrate-local-to-oss.ts`
- Modify: `package.json`, `README.md`

- [ ] **Step 1: Script** loops images, put if local exists, delete local, print counts

- [ ] **Step 2: `migrate:oss` script; README OSS write/read/preview/migrate notes

- [ ] **Step 3: Commit** `feat: add local-to-OSS migration script`

---

### Task 7: Full verify

- [ ] **Step 1:** `npm test && npm run typecheck`

- [ ] **Step 2:** If `.env` has OSS, `npm run migrate:oss` and spot-check health
