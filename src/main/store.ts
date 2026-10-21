// 3단계 데이터 파일 — <데이터 폴더>/seen.json(읽음 기록)·pending.json(판단 상태). electron 을 import 하지 않는다. 계약: docs/stage3-contract.md §3·§4
//
// - 저장은 queue.ts 의 원자적 쓰기를 쓴다.
// - 깨진 파일(JSON 아님·객체가 아님)은 `<파일>.broken-<시각>` 으로 옮겨 보존하고 경고한 뒤 첫 실행처럼 시작한다.
//   읽을 수 없는 파일(잠김 등)은 덮어쓰지 않도록 예외를 던진다.
import path from 'node:path';
import type { PendingStatus } from '../shared/types';
import { setAsideBroken, writeJsonAtomic } from './queue';
import { errCode, readTextFile } from './wiki/fsutil';

export const SEEN_FILE = 'seen.json';
export const PENDING_FILE = 'pending.json';

export interface JsonObjectLoad<T> {
  value: T;
  /** 읽을 수 있는 파일이 있었는가(없거나 깨졌으면 false — 첫 실행으로 본다) */
  existed: boolean;
  warning?: string;
}

/** JSON 객체 파일을 읽는다. 없으면 empty(), 깨졌으면 옆으로 옮기고 empty() + 경고. 읽지 못하면 예외 */
export function loadJsonObject<T extends object>(filePath: string, empty: () => T): JsonObjectLoad<T> {
  const base = path.basename(filePath);
  let text: string;
  try {
    text = readTextFile(filePath);
  } catch (err) {
    if (errCode(err) === 'ENOENT') return { value: empty(), existed: false };
    throw new Error(`${base} 을(를) 읽지 못했습니다 (${errCode(err)}) — 덮어쓰지 않도록 멈춥니다`, { cause: err });
  }
  let data: unknown;
  let reason: string | null = null;
  try {
    data = JSON.parse(text);
  } catch (err) {
    reason = text.trim() === '' ? '빈 파일' : `JSON 이 아님: ${errCode(err)}`;
  }
  if (reason === null && (!data || typeof data !== 'object' || Array.isArray(data))) reason = '객체가 아님';
  if (reason !== null) {
    const moved = setAsideBroken(filePath, 'move');
    return {
      value: empty(),
      existed: false,
      warning:
        `${base} 이(가) 깨져 있어 처음부터 다시 기록합니다. ` +
        (moved ? `원래 파일은 ${path.basename(moved)} 로 옮겼습니다` : '원래 파일을 옮기지 못했습니다') +
        ` (원인: ${reason})`,
    };
  }
  return { value: data as T, existed: true };
}

/** 읽음 기록: 볼트 기준 상대경로 → 읽었을 때의 내용 해시 */
export class SeenStore {
  readonly firstRun: boolean;
  readonly warning?: string;
  private readonly file: string;
  private entries: Record<string, string> = {};

  constructor(dataDir: string) {
    this.file = path.join(dataDir, SEEN_FILE);
    const loaded = loadJsonObject<Record<string, unknown>>(this.file, () => ({}));
    for (const [k, v] of Object.entries(loaded.value)) {
      if (typeof v === 'string') this.entries[k] = v;
    }
    this.firstRun = !loaded.existed;
    if (loaded.warning) this.warning = loaded.warning;
  }

  get(): Record<string, string> {
    return { ...this.entries };
  }

  /** 기록을 더하거나 고친다. 쓰지 못하면 예외(메모리 기록도 그대로 둔다) */
  set(entries: Record<string, string>): void {
    this.save({ ...this.entries, ...entries });
  }

  remove(paths: string[]): void {
    const next = { ...this.entries };
    for (const p of paths) delete next[p];
    this.save(next);
  }

  private save(next: Record<string, string>): void {
    writeJsonAtomic(this.file, next);
    this.entries = next;
  }
}

export interface PendingRecord {
  status: PendingStatus;
  decision?: string;
  /** 기록한 시각(ISO) */
  at: string;
}

const PENDING_STATUSES: ReadonlySet<string> = new Set<PendingStatus>(['open', 'decided', 'ignored', 'archived']);

function toPendingRecord(raw: unknown): PendingRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.status !== 'string' || !PENDING_STATUSES.has(r.status)) return null;
  if (typeof r.at !== 'string') return null;
  const rec: PendingRecord = { status: r.status as PendingStatus, at: r.at };
  if (typeof r.decision === 'string' && r.decision !== '') rec.decision = r.decision;
  return rec;
}

/** 판단 상태 기록: 판단 ID → 상태 */
export class PendingStore {
  readonly firstRun: boolean;
  readonly warning?: string;
  private readonly file: string;
  private records: Record<string, PendingRecord> = {};

  constructor(dataDir: string) {
    this.file = path.join(dataDir, PENDING_FILE);
    const loaded = loadJsonObject<Record<string, unknown>>(this.file, () => ({}));
    for (const [id, raw] of Object.entries(loaded.value)) {
      const rec = toPendingRecord(raw);
      if (rec) this.records[id] = rec;
    }
    this.firstRun = !loaded.existed;
    if (loaded.warning) this.warning = loaded.warning;
  }

  get(): Record<string, PendingRecord> {
    const out: Record<string, PendingRecord> = {};
    for (const [id, rec] of Object.entries(this.records)) out[id] = { ...rec };
    return out;
  }

  /** 한 건을 기록한다. 쓰지 못하면 예외(메모리 기록도 그대로 둔다) */
  put(id: string, rec: PendingRecord): void {
    this.save({ ...this.records, [id]: { ...rec } });
  }

  /** 여러 건을 한 번에(첫 실행의 보관 표시) */
  putMany(recs: Record<string, PendingRecord>): void {
    this.save({ ...this.records, ...recs });
  }

  delete(id: string): void {
    const next = { ...this.records };
    delete next[id];
    this.save(next);
  }

  private save(next: Record<string, PendingRecord>): void {
    writeJsonAtomic(this.file, next);
    this.records = next;
  }
}
