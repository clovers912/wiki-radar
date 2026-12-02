// 메일 현황(내 몫 · 회신 대기) — 수집기가 쓴 mine.json + 열린 할 일의 「회신:」 줄을 한 목록으로. 설계 §5.6.
// electron 을 import 하지 않는다. mine.json 은 읽기만 하고, 「확인함」 상태는 앱 소유 파일(mine-dismissed.json)에 따로 둔다.
import fs from 'node:fs';
import path from 'node:path';
import { MINE_DISMISS_KEY_MAX, MINE_OVERDUE_KEEP_DAYS, MINE_RECENT_DAYS, MINE_STALE_HOURS, type MineItem } from '../../shared/calendar';
import type { Task } from '../../shared/types';
import { writeJsonAtomic } from '../queue';
import { addDays, isValidYmd } from '../wiki/calendar';

/** 수집기 mine.json 한 항목(tools/mail-collector 계약 §10.8) */
export interface MineJsonItem {
  key: string;
  kind: 'request' | 'brief';
  mail: string;
  subject: string;
  from: string;
  date: string;
  due?: string;
  text?: string;
  word?: string;
  replied: boolean;
}

/** 수집기 data_dir() 와 같은 규칙 */
export function mineDataDir(env: NodeJS.ProcessEnv, testDataDir?: string): string {
  const e = (env.WIKI_RADAR_MAIL_DATA ?? '').trim();
  if (e) return e;
  // 시험 모드: 실제 사용자 폴더(%LOCALAPPDATA%)를 읽지 않고 앱 데이터 폴더 밑 빈 폴더로
  if (testDataDir !== undefined) return path.join(testDataDir, 'mail-data');
  const base = env.LOCALAPPDATA || path.join(env.USERPROFILE || env.HOME || '', 'AppData', 'Local');
  return path.join(base, 'wiki-radar-mail');
}

const str = (v: unknown): v is string => typeof v === 'string';

/** 형식이 맞는 항목만 남긴다(틀린 항목은 버림) */
export function parseMineItem(raw: unknown): MineJsonItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!str(r.key) || !(r.key.startsWith('req:') || r.key.startsWith('brief:')) || r.key.length > MINE_DISMISS_KEY_MAX) return null;
  if (r.kind !== 'request' && r.kind !== 'brief') return null;
  if (!str(r.subject) || !str(r.mail) || !isValidYmd(r.date)) return null;
  if (r.due !== undefined && !isValidYmd(r.due)) return null;
  return {
    key: r.key,
    kind: r.kind,
    mail: r.mail,
    subject: r.subject,
    from: str(r.from) ? r.from : '',
    date: r.date,
    ...(r.due !== undefined ? { due: r.due as string } : {}),
    ...(str(r.text) ? { text: r.text } : {}),
    ...(str(r.word) ? { word: r.word } : {}),
    replied: r.replied === true,
  };
}

/** dismiss 인자 검사 — 문자열 · 300자 이하 · req:/brief: 로 시작 */
export function checkDismissKey(key: unknown): string | null {
  if (!str(key) || key.length === 0 || key.length > MINE_DISMISS_KEY_MAX) return null;
  return key.startsWith('req:') || key.startsWith('brief:') ? key : null;
}

/** 확인함 저장 항목: key + '@' + 기한(없으면 빈 문자열) */
export function dismissEntry(key: string, due?: string): string {
  return `${key}@${due ?? ''}`;
}

function within(o: { due?: string; date: string }, today: string): boolean {
  if (o.due) return today <= addDays(o.due, MINE_OVERDUE_KEEP_DAYS);
  return o.date >= addDays(today, -MINE_RECENT_DAYS);
}

export function selectMine(o: { mine: MineJsonItem[]; tasks: Task[]; dismissed: ReadonlySet<string>; today: string }): MineItem[] {
  const out: MineItem[] = [];
  for (const m of o.mine) {
    // 확인함은 key@기한 단위 — 같은 항목이 새 기한으로 돌아오면 다시 보인다. 예전 형식(기한 없는 key)은 기한과 무관하게 숨김
    if (o.dismissed.has(m.key) || o.dismissed.has(dismissEntry(m.key, m.due))) continue;
    if (m.kind === 'request' && m.replied) continue;
    if (!within(m, o.today)) continue;
    out.push({
      key: m.key,
      kind: m.kind,
      subject: m.subject,
      ...(m.from ? { from: m.from } : {}),
      date: m.date,
      ...(m.due ? { due: m.due } : {}),
      ...(m.kind === 'brief' && m.text ? { text: m.text } : {}),
      mail: m.mail,
      overdue: !!m.due && m.due < o.today,
    });
  }
  const since = addDays(o.today, -MINE_RECENT_DAYS);
  for (const t of o.tasks) {
    if (t.status === 'done' || t.status === 'notmine') continue;
    if (!t.mail || !t.title.startsWith('회신:') || !t.opened || t.opened < since) continue;
    out.push({
      key: `reply:${t.id}`,
      kind: 'reply',
      subject: t.title.replace(/^회신:\s*/, ''),
      date: t.opened,
      ...(t.due ? { due: t.due } : {}),
      mail: t.mail,
      overdue: !!t.due && t.due < o.today,
    });
  }
  const dueKey = (i: MineItem): string => i.due ?? '9999-99-99';
  out.sort((a, b) => Number(b.overdue) - Number(a.overdue) || dueKey(a).localeCompare(dueKey(b)) || b.date.localeCompare(a.date));
  return out;
}

export interface MineServiceDeps {
  collectorDir: string;
  stateFile: string;
  tasks(): Task[];
  today(): string;
  now?(): Date;
  /** 메일 경로·ID → 메일함 키(모르면 없음) */
  mailKeyOf?(ref: string): string | undefined;
}

export class MineService {
  constructor(private readonly d: MineServiceDeps) {}

  private readMine(): { items: MineJsonItem[]; generated?: string } {
    let doc: unknown;
    try {
      doc = JSON.parse(fs.readFileSync(path.join(this.d.collectorDir, 'mine.json'), 'utf8'));
    } catch {
      return { items: [] };
    }
    const r = doc as { items?: unknown; generated?: unknown } | null;
    const items = r && Array.isArray(r.items) ? r.items.map(parseMineItem).filter((x): x is MineJsonItem => x !== null) : [];
    return { items, ...(r && str(r.generated) ? { generated: r.generated } : {}) };
  }

  private readDismissed(): Set<string> {
    try {
      const doc = JSON.parse(fs.readFileSync(this.d.stateFile, 'utf8')) as { keys?: unknown };
      return new Set(Array.isArray(doc.keys) ? doc.keys.filter(str) : []);
    } catch {
      return new Set();
    }
  }

  list(): MineItem[] {
    const items = selectMine({ mine: this.readMine().items, tasks: this.safeTasks(), dismissed: this.readDismissed(), today: this.d.today() });
    const keyOf = this.d.mailKeyOf;
    if (!keyOf) return items;
    return items.map((i) => {
      const k = i.mail ? keyOf(i.mail) : undefined;
      return k ? { ...i, mailKey: k } : i;
    });
  }

  private safeTasks(): Task[] {
    try {
      return this.d.tasks();
    } catch {
      return [];
    }
  }

  dismiss(key: string): MineItem[] {
    const ok = checkDismissKey(key);
    if (!ok) throw new Error('잘못된 요청입니다: 확인함 키');
    const keys = this.readDismissed();
    const due = this.readMine().items.find((m) => m.key === ok)?.due;
    keys.add(dismissEntry(ok, due));
    writeJsonAtomic(this.d.stateFile, { version: 1, keys: [...keys] });
    return this.list();
  }

  /** mine.json 이 있는데 생성 시각이 24시간을 넘었는가(파일이 없으면 false) */
  stale(): boolean {
    const g = this.readMine().generated;
    if (!g) return false;
    const t = new Date(g).getTime();
    if (Number.isNaN(t)) return false;
    return (this.d.now?.() ?? new Date()).getTime() - t > MINE_STALE_HOURS * 3_600_000;
  }
}
