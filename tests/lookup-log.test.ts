import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { LookupLogWriter, type LookupLogEntry } from '../src/services/lookupLog.js';

const sample = (over: Partial<LookupLogEntry> = {}): LookupLogEntry => ({
  ts: '2026-12-07T06:00:00.000Z',
  name: 'Eiffel Tower',
  name_norm: 'eiffel tower',
  match_status: 'ok',
  result_count: 1,
  qids: ['Q243'],
  duration_ms: 3,
  ...over,
});

describe('LookupLogWriter', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lookup-log-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('appends a JSON line and creates the directory', async () => {
    const writer = new LookupLogWriter({ dir, maxBytes: 10_000_000, now: () => new Date('2026-12-07T06:00:00.000Z') });
    await writer.append(sample());
    const files = await fs.readdir(dir);
    expect(files).toEqual(['lookup-20261207-001.jsonl']);
    const body = await fs.readFile(path.join(dir, files[0]), 'utf8');
    const row = JSON.parse(body.trim());
    expect(row.match_status).toBe('ok');
    expect(row.qids).toEqual(['Q243']);
    expect(row.name_norm).toBe('eiffel tower');
  });

  it('rotates to next NNN when file would exceed maxBytes', async () => {
    const writer = new LookupLogWriter({ dir, maxBytes: 120, now: () => new Date('2026-12-07T06:00:00.000Z') });
    await writer.append(sample({ name: 'first-query-padding________' }));
    await writer.append(sample({ name: 'second-query-padding_______' }));
    const files = (await fs.readdir(dir)).sort();
    expect(files.length).toBeGreaterThanOrEqual(2);
    expect(files[0]).toBe('lookup-20261207-001.jsonl');
    expect(files[1]).toBe('lookup-20261207-002.jsonl');
  });

  it('swallows write errors (best-effort)', async () => {
    const writer = new LookupLogWriter({
      dir: path.join(dir, 'missing-parent-as-file'),
      maxBytes: 10_000,
      now: () => new Date('2026-12-07T06:00:00.000Z'),
    });
    await fs.writeFile(path.join(dir, 'missing-parent-as-file'), 'not-a-dir');
    await expect(writer.append(sample())).resolves.toBeUndefined();
  });
});

