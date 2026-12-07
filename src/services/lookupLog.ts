import fs from 'fs/promises';
import path from 'path';
import { MatchStatus } from './nameSearch.js';

export type LookupLogEntry = {
  ts: string;
  name: string;
  name_norm: string;
  match_status: MatchStatus;
  result_count: number;
  qids: string[];
  duration_ms: number;
  [k: string]: unknown;
};

function padSeq(n: number): string {
  return String(n).padStart(3, '0');
}

function utcStamp(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export class LookupLogWriter {
  dir: string;
  maxBytes: number;
  now: () => Date;

  constructor(opts: { dir: string; maxBytes: number; now?: () => Date }) {
    this.dir = opts.dir;
    this.maxBytes = opts.maxBytes;
    this.now = opts.now ?? (() => new Date());
  }

  async append(entry: LookupLogEntry): Promise<void> {
    const line = JSON.stringify(entry) + '\n';
    const bytes = Buffer.byteLength(line, 'utf8');
    try {
      // ensure directory exists
      await fs.mkdir(this.dir, { recursive: true });
      const filePath = await this.resolveFilePath(bytes);
      await fs.appendFile(filePath, line, 'utf8');
    } catch (err) {
      // best-effort: log and swallow any errors
      // eslint-disable-next-line no-console
      console.error('[lookup-log] write failed', err);
    }
  }

  private async resolveFilePath(incomingBytes: number): Promise<string> {
    const stamp = utcStamp(this.now());
    const prefix = `lookup-${stamp}-`;
    let names: string[] = [];
    try {
      names = (await fs.readdir(this.dir)).filter(
        (n) => n.startsWith(prefix) && n.endsWith('.jsonl'),
      );
    } catch {
      // if readdir fails, treat as empty
      names = [];
    }
    let maxSeq = 0;
    for (const name of names) {
      const m = /^lookup-\d{8}-(\d+)\.jsonl$/.exec(name);
      if (!m) continue;
      maxSeq = Math.max(maxSeq, Number.parseInt(m[1], 10));
    }
    const seq = maxSeq > 0 ? maxSeq : 1;
    const current = path.join(this.dir, `${prefix}${padSeq(seq)}.jsonl`);
    if (maxSeq === 0) return current;
    try {
      const st = await fs.stat(current);
      if (st.size + incomingBytes > this.maxBytes) {
        return path.join(this.dir, `${prefix}${padSeq(seq + 1)}.jsonl`);
      }
    } catch {
      return current;
    }
    return current;
  }
}

