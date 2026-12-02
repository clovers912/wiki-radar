// 위키 사본 — 달력 일정을 `_private/mgmt/달력.md` 로 내려 둔다(스크립트가 다시 읽는 자동 생성 파일).
// - 위키에 쓰는 것은 이 파일 하나와 백업 폴더뿐이다. 쓰기 직전에 지금 내용의 해시를 확인하고, 앱이 마지막으로 쓴 것과
//   다르면(손으로 고친 흔적) 덮어쓰지 않는다. 덮어쓰기 전에는 이전 내용을 백업한다.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CALENDAR_LABEL, type CalEvent, type CalendarRange } from '../../shared/calendar';
import { writeFileAtomic } from '../queue';
import { BACKUP_ROOT, backupStamp } from '../wiki/writeback';

export const MIRROR_REL = '_private/mgmt/달력.md';
const EDITED = '달력.md 를 손으로 고친 흔적이 있어 덮어쓰지 않았습니다';
const GEN_RE = / · 생성 \S+/;

const pad = (n: number): string => String(n).padStart(2, '0');

/** 지난달 1일 ~ 석 달 뒤 말일 */
export function mirrorRange(today: string): CalendarRange {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1; // 0 기준
  const from = new Date(y, m - 1, 1);
  const to = new Date(y, m + 4, 0); // 석 달 뒤 달의 0일 = 그 전 달 말일
  const ymd = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { from: ymd(from), to: ymd(to) };
}

const oneLine = (s: string): string => s.replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim();

export function renderMirror(events: CalEvent[], range: CalendarRange, generatedAt: string): string {
  const sorted = [...events].sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      (a.time ?? '').localeCompare(b.time ?? '') ||
      a.title.localeCompare(b.title),
  );
  const lines = sorted.map((e) => {
    const date = e.end > e.start ? `${e.start}~${e.end}` : e.start;
    return `- ${date}${e.time ? ` ${e.time}` : ''} | ${CALENDAR_LABEL[e.kind]} | ${oneLine(e.title)}`;
  });
  return [
    '# 달력 (자동 생성)',
    '',
    `> 자동 생성 — 고치지 말 것. 정본은 구글 캘린더(업무 · 개인). 범위 ${range.from} ~ ${range.to} · 생성 ${generatedAt}`,
    '',
    ...lines,
    '',
  ].join('\n');
}

/** 「생성」 시각을 뺀 내용의 해시 */
function contentHash(text: string): string {
  const norm = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => (l.startsWith('> 자동 생성') ? l.replace(GEN_RE, '') : l))
    .join('\n');
  return createHash('sha256').update(norm, 'utf8').digest('hex');
}

function readState(stateFile: string): string | undefined {
  try {
    const h = (JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { hash?: unknown }).hash;
    return typeof h === 'string' ? h : undefined;
  } catch {
    return undefined;
  }
}

export function writeMirror(o: {
  vaultRoot: string;
  stateFile: string;
  text: string;
  now: Date;
  /** 시험용 — 읽은 뒤 쓰기 직전 확인 전에 불린다 */
  beforeWriteHook?: () => void;
}): { written: boolean; problem?: string } {
  const target = path.join(o.vaultRoot, ...MIRROR_REL.split('/'));
  const newHash = contentHash(o.text);
  const saveState = (): void => {
    try {
      writeFileAtomic(o.stateFile, Buffer.from(JSON.stringify({ hash: newHash }), 'utf8'));
    } catch {
      // 파일은 이미 맞다 — 상태는 다음 갱신에서 (파일 해시 == 새 해시) 로 복구된다
    }
  };
  try {
    let old: Buffer | null = null;
    try {
      old = fs.readFileSync(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    if (old !== null) {
      const cur = contentHash(old.toString('utf8'));
      if (cur === newHash) {
        if (readState(o.stateFile) !== newHash) saveState(); // 쓰기 중 끊긴 뒤의 복구
        return { written: false };
      }
      if (cur !== readState(o.stateFile)) return { written: false, problem: EDITED };
      const base = path.join(o.vaultRoot, ...BACKUP_ROOT.split('/'), backupStamp(o.now));
      let dir = base;
      for (let n = 2; fs.existsSync(dir); n++) dir = `${base}-${n}`;
      const dst = path.join(dir, ...MIRROR_REL.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, old);
    }
    o.beforeWriteHook?.();
    // 쓰기 직전 다시 확인 — 읽은 뒤 누가(옵시디언 저장 등) 바꿨으면 쓰지 않는다
    let again: Buffer | null = null;
    try {
      again = fs.readFileSync(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    if ((old === null) !== (again === null) || (old !== null && again !== null && !old.equals(again))) {
      return { written: false, problem: EDITED };
    }
    writeFileAtomic(target, Buffer.from(o.text, 'utf8'));
    saveState();
    return { written: true };
  } catch (err) {
    const code = err && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
    return { written: false, problem: `달력.md 를 쓰지 못했습니다${typeof code === 'string' ? ` (${code})` : ''}` };
  }
}
