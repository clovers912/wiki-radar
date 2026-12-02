// 주간 할 일 서비스 — `_private/mgmt/주간/YYYY-MM-N주.md` 를 읽고 고친다.
// - 레이더가 다루는 줄은 `- [ ] ` / `- [x] ` 로 시작하는 줄뿐이다. 나머지 줄은 바이트 그대로 둔다
//   (줄은 `\n` 으로만 자르고, 줄 끝 `\r`·BOM 은 그 줄에 붙은 채로 둔다).
// - 쓰기 전에 이전 내용을 `_todo-sync/backup/<stamp>/<rel>` 에 백업하고, 쓰기 직전에 다시 읽어 읽었을 때와 다르면
//   (옵시디언이 그 사이 저장한 것) 쓰지 않는다. 실패·충돌은 던지지 않고 `problem` 이 붙은 최신 view 로 돌려준다.
import fs from 'node:fs';
import path from 'node:path';
import {
  WEEKLY_CARRY_LOOKBACK,
  carriedSuffix,
  parseWeekly,
  shiftWeek,
  splitCheckLine,
  weekOf,
  weeklyHeader,
  weeklyTextProblem,
  type WeekRef,
  type WeeklyItem,
  type WeeklyLineRef,
  type WeeklyView,
} from '../../shared/weekly';
import { writeFileAtomic } from '../queue';
import { BACKUP_ROOT, backupStamp } from '../wiki/writeback';

export interface WeeklyDeps {
  vaultRoot: string;
  /** `<dataDir>/weekly-state.json` — 「이번 주엔 안 함」 */
  stateFile: string;
  today(): string;
  now(): Date;
  /** 시험용 — 읽은 뒤 쓰기 직전 확인 전에 불린다 */
  beforeWriteHook?: () => void;
}

const CHANGED = '주간 파일이 바뀌어 다시 읽었습니다';
const LINE_LOST = '주간 파일이 바뀌어 그 줄을 찾지 못했습니다 — 다시 읽었습니다';
const CARRY_MARK_FAILED = '지난주 파일에 넘김 표시를 남기지 못했습니다';

/** 변환 함수가 줄 수 없는 경우 */
class Refuse extends Error {}

const NOT_UTF8 = '주간 파일이 UTF-8 이 아니라 고치지 않았습니다 — 옵시디언에서 UTF-8 로 다시 저장하세요';
const OUTSIDE = '주간 파일이 위키 폴더 밖(링크)을 가리켜 쓰지 않았습니다';

type Transform = (lines: string[] | null) => string[];

function splitLines(text: string): string[] {
  return text.split('\n');
}

/** 읽기: 없으면 null */
function readOrNull(file: string): Buffer | null {
  try {
    return fs.readFileSync(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

function sameBuf(a: Buffer | null, b: Buffer | null): boolean {
  if (a === null || b === null) return a === b;
  return a.equals(b);
}

export class WeeklyService {
  constructor(private readonly deps: WeeklyDeps) {}

  // ---- 읽기
  view(monday: string, problem?: string): WeeklyView {
    const week = this.weekFor(monday);
    let text: string | null = null;
    let readProblem: string | undefined;
    try {
      const buf = readOrNull(this.abs(week));
      text = buf === null ? null : buf.toString('utf8');
    } catch (err) {
      readProblem = `주간 파일을 읽지 못했습니다${codeOf(err)}`;
    }
    const v: WeeklyView = {
      week,
      items: text === null ? [] : parseWeekly(text),
      exists: text !== null,
      carry: this.carryFor(week),
    };
    const p = problem ?? readProblem;
    if (p) v.problem = p;
    return v;
  }

  // ---- 쓰기
  add(monday: string, text: string): WeeklyView {
    const week = this.weekFor(monday);
    const t = this.checkText(text);
    return this.finish(monday, this.writeWeek(week, (lines) => insertAfterLastCheck(lines, week, [t])));
  }

  setDone(monday: string, ref: WeeklyLineRef, done: boolean): WeeklyView {
    const week = this.weekFor(monday);
    return this.finish(
      monday,
      this.writeWeek(week, (lines) => {
        const at = findLine(lines, ref, (it) => it.done !== done);
        if (at === null) throw new Refuse(LINE_LOST);
        const p = splitCheckLine(lines![at])!;
        const out = lines!.slice();
        out[at] = p.head + (done ? 'x' : ' ') + p.mid + p.rest + p.cr;
        return out;
      }),
    );
  }

  edit(monday: string, ref: WeeklyLineRef, text: string): WeeklyView {
    const week = this.weekFor(monday);
    const t = this.checkText(text);
    return this.finish(
      monday,
      this.writeWeek(week, (lines) => {
        const at = findLine(lines, ref);
        if (at === null) throw new Refuse(LINE_LOST);
        const p = splitCheckLine(lines![at])!;
        const out = lines!.slice();
        out[at] = p.head + p.mark + p.mid + t + (p.carriedTo ? carriedSuffix(p.carriedTo) : '') + p.cr;
        return out;
      }),
    );
  }

  remove(monday: string, ref: WeeklyLineRef): WeeklyView {
    const week = this.weekFor(monday);
    return this.finish(
      monday,
      this.writeWeek(week, (lines) => {
        const at = findLine(lines, ref);
        if (at === null) throw new Refuse(LINE_LOST);
        const out = lines!.slice();
        out.splice(at, 1);
        return out;
      }),
    );
  }

  /** 지난주(carry.from) 줄들을 이번 주로 — 이번 주 파일을 먼저 쓰고, 그다음 지난주 줄 끝에 넘김 표시 */
  carry(monday: string, refs: WeeklyLineRef[]): WeeklyView {
    const week = this.weekFor(monday);
    const from = this.findPrevious(week);
    if (!from || !Array.isArray(refs) || refs.length === 0) return this.view(monday, LINE_LOST);

    // 지난주 줄을 모두 찾아 문구를 확정한다(하나라도 못 찾으면 아무것도 쓰지 않는다)
    let fromLines: string[];
    try {
      const buf = readOrNull(this.abs(from));
      if (buf === null) return this.view(monday, LINE_LOST);
      fromLines = splitLines(buf.toString('utf8'));
    } catch (err) {
      return this.view(monday, `지난주 파일을 읽지 못했습니다${codeOf(err)}`);
    }
    const picked: { at: number; text: string }[] = [];
    for (const r of refs) {
      const at = findLine(fromLines, r, (it) => !it.done && !it.carriedTo);
      if (at === null || picked.some((p) => p.at === at)) return this.view(monday, LINE_LOST);
      picked.push({ at, text: splitCheckLine(fromLines[at])!.text });
    }

    const first = this.writeWeek(week, (lines) => insertBeforeFirstCheck(lines, week, picked.map((p) => p.text)));
    if (first) return this.view(monday, first);

    const second = this.writeWeek(from, (lines) => {
      const out = lines!.slice();
      // 이번 주 쓰기 사이에 지난주 파일이 바뀌었을 수 있어 문구로 다시 찾는다
      for (const p of picked) {
        const at = findLine(out, { line: p.at, text: p.text }, (it) => !it.done && !it.carriedTo);
        if (at === null) throw new Refuse(CARRY_MARK_FAILED);
        const q = splitCheckLine(out[at])!;
        out[at] = q.head + q.mark + q.mid + q.rest + carriedSuffix(week.label) + q.cr;
      }
      return out;
    });
    return this.view(monday, second ? CARRY_MARK_FAILED : undefined);
  }

  /** 그 주 동안 「지난주 못 끝낸 것」 알림만 숨긴다(앱 데이터, 위키는 안 건드림) */
  hideCarry(monday: string): WeeklyView {
    const week = this.weekFor(monday);
    try {
      writeFileAtomic(this.deps.stateFile, Buffer.from(JSON.stringify({ hiddenWeek: week.id }), 'utf8'));
    } catch (err) {
      return this.view(monday, `설정을 저장하지 못했습니다${codeOf(err)}`);
    }
    return this.view(monday);
  }

  // ---- 내부
  private weekFor(monday: string): WeekRef {
    const w = weekOf(monday); // 날짜가 아니면 던진다
    if (w.monday !== monday) throw new Error(`월요일이 아닙니다: ${monday}`);
    return w;
  }

  private checkText(text: unknown): string {
    const p = weeklyTextProblem(text);
    if (p) throw new Error(p);
    return (text as string).trim();
  }

  private abs(week: WeekRef): string {
    return path.join(this.deps.vaultRoot, ...week.rel.split('/'));
  }

  private finish(monday: string, problem: string | null): WeeklyView {
    return this.view(monday, problem ?? undefined);
  }

  /** 변환을 적용해 쓴다. 쓰지 못했으면 사용자에게 보일 문장, 썼으면 null */
  private writeWeek(week: WeekRef, transform: Transform): string | null {
    const target = this.abs(week);
    try {
      this.refuseOutsideVault(target);
      const old = readOrNull(target);
      // UTF-8 이 아닌 바이트(CP949 저장 등)가 있으면 다시 인코딩하면서 다른 줄이 바뀐다 — 쓰지 않는다
      if (old !== null && !Buffer.from(old.toString('utf8'), 'utf8').equals(old)) throw new Refuse(NOT_UTF8);
      const oldLines = old === null ? null : splitLines(old.toString('utf8'));
      const outLines = transform(oldLines);
      const next = Buffer.from(outLines.join('\n'), 'utf8');
      if (old !== null && old.equals(next)) return null;

      if (old !== null) this.backup(week, old);
      this.deps.beforeWriteHook?.();
      // 쓰기 직전 다시 확인 — 읽은 뒤 누가(옵시디언 저장 등) 바꿨으면 쓰지 않는다
      if (!sameBuf(old, readOrNull(target))) return CHANGED;
      writeFileAtomic(target, next);
      return null;
    } catch (err) {
      if (err instanceof Refuse) return err.message;
      return `주간 파일을 쓰지 못했습니다${codeOf(err)}`;
    }
  }

  /** 주간 파일·그 위 폴더가 링크(정션·심볼릭)라 볼트 밖을 가리키면 거부한다 — wiki/writeback 과 같은 원칙 */
  private refuseOutsideVault(target: string): void {
    try {
      if (fs.lstatSync(target).isSymbolicLink()) throw new Refuse(OUTSIDE);
    } catch (err) {
      if (err instanceof Refuse) throw err;
      // 아직 없는 파일은 괜찮다
    }
    let dir = path.dirname(target);
    while (!fs.existsSync(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir);
    const realVault = fs.realpathSync.native(this.deps.vaultRoot);
    const realDir = fs.realpathSync.native(dir);
    const rel = path.relative(realVault.toLowerCase(), realDir.toLowerCase());
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Refuse(OUTSIDE);
  }

  private backup(week: WeekRef, old: Buffer): void {
    const base = path.join(this.deps.vaultRoot, ...BACKUP_ROOT.split('/'), backupStamp(this.deps.now()));
    let dir = base;
    for (let n = 2; fs.existsSync(dir); n++) dir = `${base}-${n}`;
    const dst = path.join(dir, ...week.rel.split('/'));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, old);
  }

  /** 이번 주 바로 앞부터 최대 8주 거슬러 첫 번째로 있는 주간 파일 */
  private findPrevious(week: WeekRef): WeekRef | null {
    for (let n = 1; n <= WEEKLY_CARRY_LOOKBACK; n++) {
      const w = weekOf(shiftWeek(week.monday, -n));
      try {
        if (fs.statSync(this.abs(w)).isFile()) return w;
      } catch {
        // 없는 주는 건너뛴다
      }
    }
    return null;
  }

  private hiddenWeek(): string | undefined {
    try {
      const h = (JSON.parse(fs.readFileSync(this.deps.stateFile, 'utf8')) as { hiddenWeek?: unknown }).hiddenWeek;
      return typeof h === 'string' ? h : undefined;
    } catch {
      return undefined;
    }
  }

  private carryFor(week: WeekRef): WeeklyView['carry'] {
    if (weekOf(this.deps.today()).monday !== week.monday) return null; // 이번 주만
    if (this.hiddenWeek() === week.id) return null;
    const from = this.findPrevious(week);
    if (!from) return null;
    let text: string;
    try {
      text = fs.readFileSync(this.abs(from), 'utf8');
    } catch {
      return null;
    }
    const items = parseWeekly(text).filter((it) => !it.done && !it.carriedTo);
    return items.length > 0 ? { from, items } : null;
  }
}

function codeOf(err: unknown): string {
  const code = err && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? ` (${code})` : '';
}

/** ref 가 가리키는 체크 줄의 번호. 그 번호의 줄이 같은 문구면 그것, 아니면 같은 문구 줄이 하나뿐일 때 그것 */
function findLine(
  lines: string[] | null,
  ref: WeeklyLineRef,
  accept: (it: WeeklyItem) => boolean = () => true,
): number | null {
  if (!lines) return null;
  const items = parseWeekly(lines.join('\n'));
  const atRef = items.find((it) => it.line === ref.line && it.text === ref.text);
  if (atRef) return atRef.line;
  const same = items.filter((it) => it.text === ref.text && accept(it));
  return same.length === 1 ? same[0].line : null;
}

/** 파일 줄 목록이 CRLF 를 쓰는가 */
function usesCrlf(lines: string[]): boolean {
  return lines.some((l, i) => i < lines.length - 1 && l.endsWith('\r'));
}

function newLine(text: string, crlf: boolean): string {
  return `- [ ] ${text}${crlf ? '\r' : ''}`;
}

/** 새 파일 내용: 머리 + 빈 줄 + 항목들 */
function freshFile(week: WeekRef, texts: string[]): string[] {
  return [weeklyHeader(week), '', ...texts.map((t) => newLine(t, false)), ''];
}

/** 마지막 체크 줄 바로 뒤에 붙인다. 체크 줄이 없으면 파일 끝에 */
function insertAfterLastCheck(lines: string[] | null, week: WeekRef, texts: string[]): string[] {
  if (lines === null) return freshFile(week, texts);
  const crlf = usesCrlf(lines);
  const add = texts.map((t) => newLine(t, crlf));
  let last = -1;
  lines.forEach((l, i) => {
    if (splitCheckLine(l)) last = i;
  });
  const out = lines.slice();
  if (last >= 0) {
    out.splice(last + 1, 0, ...add);
    return out;
  }
  return appendAtEnd(out, add);
}

/** 첫 체크 줄 앞에 넣는다. 체크 줄이 없으면 파일 끝에 */
function insertBeforeFirstCheck(lines: string[] | null, week: WeekRef, texts: string[]): string[] {
  if (lines === null) return freshFile(week, texts);
  const crlf = usesCrlf(lines);
  const add = texts.map((t) => newLine(t, crlf));
  const first = lines.findIndex((l) => splitCheckLine(l) !== null);
  const out = lines.slice();
  if (first >= 0) {
    if (first === 0 && out[0].startsWith('\uFEFF') && add.length) {
      out[0] = out[0].slice(1);
      add[0] = `\uFEFF${add[0]}`;
    }
    out.splice(first, 0, ...add);
    return out;
  }
  return appendAtEnd(out, add);
}

/** 끝 줄바꿈 앞에 붙이고 끝 줄바꿈을 보장한다 */
function appendAtEnd(lines: string[], add: string[]): string[] {
  const out = lines.slice();
  if (out.length > 0 && out[out.length - 1] === '') out.pop(); // 끝 줄바꿈 뒤의 빈 조각
  out.push(...add, '');
  return out;
}
