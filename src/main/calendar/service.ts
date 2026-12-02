// 달력 서비스 — 구글 캘린더 비공개 iCal 주소 두 개를 받아 <cacheDir>/<kind>.ics 에 두고, 범위로 해석해 돌려준다.
// - 바깥 요청은 두 주소로의 GET 하나뿐(fetchText 는 main 이 주입). 아무것도 올려 보내지 않는다.
// - 주소는 SecretStore 에만 둔다. 로그 · 오류 문장 · 상태 · IPC 응답에 주소를 싣지 않는다(문장은 고정 문구 + 짧은 코드뿐).
// - 받기에 실패하거나 달력이 아니면 캐시를 덮지 않는다 — 이전 일정이 그대로 보인다.
import fs from 'node:fs';
import path from 'node:path';
import { CALENDAR_KINDS, type CalendarKind, type CalendarRange, type CalendarSourceStatus, type CalendarView } from '../../shared/calendar';
import type { Holiday, SecretKey } from '../../shared/types';
import { writeFileAtomic } from '../queue';
import { addDays } from '../wiki/calendar';
import { parseIcs } from './ics';

const MAX_URL_LENGTH = 2048;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const FETCH_PROBLEM = '달력을 받지 못했습니다';
const NOT_ICS = '달력 형식이 아닙니다';

const SECRET_OF: Record<CalendarKind, SecretKey> = { work: 'calendar.work', personal: 'calendar.personal' };

export interface CalendarDeps {
  secrets: { get(k: SecretKey): string | undefined; set(k: SecretKey, v: string): unknown; clear(k: SecretKey): unknown };
  /** 상태 코드 200 이 아니면 던진다 */
  fetchText(url: string): Promise<string>;
  /** <데이터 폴더>/calendar */
  cacheDir: string;
  now(): Date;
  /** config.holidays */
  holidays: Holiday[];
  onChange?(): void;
  /** 받기를 마칠 때마다(성공·실패 무관) — 위키 사본 갱신용. 던져도 받기는 영향받지 않는다 */
  afterRefresh?(): void;
}

/** 주소 검사. 문제가 있으면 한국어 문장(주소는 넣지 않는다), 없으면 null */
export function checkCalendarUrl(url: unknown, allowLoopbackHttp = false): string | null {
  if (typeof url !== 'string' || url === '') return '달력 주소를 넣으세요';
  if (url.length > MAX_URL_LENGTH) return `달력 주소가 너무 깁니다(${MAX_URL_LENGTH}자까지)`;
  if (CONTROL_RE.test(url)) return '달력 주소에 쓸 수 없는 글자(줄바꿈·제어 문자)가 있습니다';
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return '달력 주소 형식이 아닙니다';
  }
  if (u.protocol === 'https:') return null;
  if (allowLoopbackHttp && u.protocol === 'http:' && LOOPBACK_HOSTS.has(u.hostname)) return null;
  return '달력 주소는 https:// 로 시작해야 합니다';
}

/** 리다이렉트 한 걸음 검사 — 다음 주소(문자열) 또는 null(막음). 주소 규칙은 checkCalendarUrl 과 같다 */
export function nextCalendarHop(current: string, location: string | null, allowLoopbackHttp = false): string | null {
  if (!location) return null;
  let next: string;
  try {
    next = new URL(location, current).toString();
  } catch {
    return null;
  }
  return checkCalendarUrl(next, allowLoopbackHttp) === null ? next : null;
}

const pad = (n: number): string => String(n).padStart(2, '0');
function localIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 오류에서 주소가 섞일 수 있는 message 는 버리고, 짧은 대문자 코드만 */
function safeCode(err: unknown): string {
  const code = err && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,39}$/.test(code) ? code : '';
}

interface Mem { fetchedAt?: string; problem?: string }

export class CalendarService {
  private readonly mem: Record<CalendarKind, Mem> = { work: {}, personal: {} };
  private running: Promise<void> | null = null;
  private mirrorProblem: string | undefined;

  constructor(private readonly deps: CalendarDeps) {}

  private cacheFile(kind: CalendarKind): string {
    return path.join(this.deps.cacheDir, `${kind}.ics`);
  }

  status(): Record<CalendarKind, CalendarSourceStatus> {
    const out = {} as Record<CalendarKind, CalendarSourceStatus>;
    for (const kind of CALENDAR_KINDS) {
      if (!this.deps.secrets.get(SECRET_OF[kind])) {
        out[kind] = { set: false };
        continue;
      }
      const s: CalendarSourceStatus = { set: true };
      let fetchedAt = this.mem[kind].fetchedAt;
      if (!fetchedAt) {
        try {
          fetchedAt = localIso(fs.statSync(this.cacheFile(kind)).mtime); // 앱을 다시 켠 뒤에도 캐시 시각을 보인다
        } catch {
          // 캐시 없음
        }
      }
      if (fetchedAt) s.fetchedAt = fetchedAt;
      if (this.mem[kind].problem) s.problem = this.mem[kind].problem;
      out[kind] = s;
    }
    return out;
  }

  view(range: CalendarRange): CalendarView {
    const events: CalendarView['events'] = [];
    const status = this.status();
    for (const kind of CALENDAR_KINDS) {
      if (!status[kind].set) continue;
      let text: string;
      try {
        text = fs.readFileSync(this.cacheFile(kind), 'utf8');
      } catch {
        continue; // 아직 받은 적 없음
      }
      try {
        events.push(...parseIcs(text, kind, range));
      } catch {
        status[kind] = { ...status[kind], problem: status[kind].problem ?? NOT_ICS };
      }
    }
    const holidays = this.deps.holidays.filter((h) => h.date >= range.from && h.date <= range.to);
    return this.mirrorProblem ? { events, status, holidays, mirrorProblem: this.mirrorProblem } : { events, status, holidays };
  }

  /** 위키 사본(달력.md) 쓰기의 문제 — 없으면 undefined. 바뀌면 화면에 알린다 */
  setMirrorProblem(problem: string | undefined): void {
    if (this.mirrorProblem === problem) return;
    this.mirrorProblem = problem;
    this.deps.onChange?.();
  }

  /** 두 주소를 받는다. 동시에 두 번 돌지 않는다 */
  refresh(): Promise<void> {
    if (!this.running) {
      this.running = this.doRefresh().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async doRefresh(): Promise<void> {
    let changed = false;
    for (const kind of CALENDAR_KINDS) {
      const url = this.deps.secrets.get(SECRET_OF[kind]);
      if (!url) continue;
      if (await this.fetchOne(kind, url)) changed = true;
    }
    if (changed) this.deps.onChange?.();
    this.runAfterRefresh();
  }

  private runAfterRefresh(): void {
    try {
      this.deps.afterRefresh?.();
    } catch (err) {
      console.warn('[wiki-radar] 달력 사본 갱신 오류:', err instanceof Error ? err.message : String(err));
    }
  }

  /** 상태가 바뀌었으면 참 */
  private async fetchOne(kind: CalendarKind, url: string): Promise<boolean> {
    const before = JSON.stringify(this.mem[kind]);
    let text: string | null = null;
    let failure: unknown;
    try {
      text = await this.deps.fetchText(url);
    } catch (err) {
      failure = err;
    }
    // 받는 사이 주소가 바뀌었거나 지워졌으면 이 결과는 버린다(옛 주소의 내용이 새 상태를 덮지 않게)
    if (this.deps.secrets.get(SECRET_OF[kind]) !== url) return false;
    if (failure !== undefined) {
      const err = failure;
      const code = safeCode(err);
      this.mem[kind].problem = FETCH_PROBLEM + (code ? ` (${code})` : '');
      console.warn(`[wiki-radar] 달력(${kind})을 받지 못함${code ? ` (${code})` : ''}`);
    }
    if (text !== null) {
      try {
        const today = this.deps.now();
        const ymd = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
        parseIcs(text, kind, { from: ymd, to: addDays(ymd, 1) }); // 달력인지만 본다(로그인 쪽지 HTML 등을 거른다)
        writeFileAtomic(this.cacheFile(kind), Buffer.from(text, 'utf8'));
        this.mem[kind] = { fetchedAt: localIso(this.deps.now()) };
      } catch (err) {
        const notIcs = err instanceof Error && err.message === NOT_ICS;
        this.mem[kind].problem = notIcs ? `${FETCH_PROBLEM} — ${NOT_ICS}` : `${FETCH_PROBLEM} (캐시를 쓰지 못함)`;
        console.warn(`[wiki-radar] 달력(${kind}) ${notIcs ? NOT_ICS : '캐시를 쓰지 못함'}`);
      }
    }
    return JSON.stringify(this.mem[kind]) !== before;
  }

  /** 주소를 저장하고(null 이면 지우고 캐시도 지운다) 다시 받는다. 값 검사는 호출 쪽(IPC) */
  async setUrl(kind: CalendarKind, url: string | null): Promise<CalendarView['status']> {
    if (url === null) {
      this.deps.secrets.clear(SECRET_OF[kind]);
      this.mem[kind] = {};
      try {
        fs.rmSync(this.cacheFile(kind), { force: true });
      } catch {
        // 못 지워도 주소가 없으면 view 가 읽지 않는다
      }
      this.deps.onChange?.();
      this.runAfterRefresh(); // 지운 쪽 일정이 사본에 남지 않게
      return this.status();
    }
    this.deps.secrets.set(SECRET_OF[kind], url);
    this.mem[kind] = {};
    try {
      fs.rmSync(this.cacheFile(kind), { force: true }); // 이전 주소의 일정이 새 주소 것처럼 남지 않게
    } catch {
      // 못 지우면 새로 받은 것이 덮는다
    }
    // 돌고 있는 받기는 옛 주소를 받는 중일 수 있다 — 끝나길 기다린 뒤(결과는 버려진다) 새 주소로 다시 받는다
    if (this.running) await this.running.catch(() => undefined);
    await this.refresh();
    return this.status();
  }
}

