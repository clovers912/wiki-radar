// 대시보드(포크) IPC — 주간 할 일 · 대시보드 설정 · 업무딸깍 · 스터디 · 인사/날씨 · 뉴스.
// 인자는 여기서 모두 검사한다. renderer 는 경로를 보내지 않는다(툴은 id, 스터디는 파일 이름, 뉴스는 id).
// electron 을 import 하지 않는다 — 대화상자·열기·실행은 deps 로 받는다(시험이 가짜를 넣는다).
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { CALENDAR_KINDS, type CalendarKind } from '../../shared/calendar';
import {
  TOOLS_MAX,
  TOOL_NAME_MAX,
  greetingNameProblem,
  newsKeywordsProblem,
  type DashboardSettings,
} from '../../shared/dashboard';
import type { GreetingView } from '../../shared/greeting';
import type { NewsView } from '../../shared/news';
import { STUDY_FILE_RE, type StudyView } from '../../shared/study';
import { weekOf, weeklyTextProblem, type WeeklyLineRef, type WeeklyView } from '../../shared/weekly';
import type { DashboardStore } from './store';
import { launchSpecOf, toolPathProblem, type LaunchSpec } from './tools';
import type { WeeklyService } from '../weekly/service';
import type { StudyService } from '../study/service';
import type { NewsService } from '../news/service';
import type { WeatherService } from '../weather/service';
import { DASHBOARD_IPC } from '../../shared/dashboardIpc';

export { DASHBOARD_IPC, DASHBOARD_EVENT_KINDS, type DashboardEventKind } from '../../shared/dashboardIpc';


export interface DashboardIpcDeps {
  weekly: Pick<WeeklyService, 'view' | 'add' | 'setDone' | 'edit' | 'remove' | 'carry' | 'hideCarry'>;
  store: Pick<DashboardStore, 'get' | 'update'>;
  study: Pick<StudyService, 'view' | 'resolve'>;
  news: Pick<NewsService, 'view' | 'linkOf'>;
  weather: Pick<WeatherService, 'current'>;
  /** 앱을 띄울 때 그날 첫 실행이었나 */
  firstToday: () => boolean;
  launch: (spec: LaunchSpec) => Promise<void>;
  openPath: (p: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  /** 툴 파일 고르기 대화상자. 취소면 null */
  pickToolFile: () => Promise<string | null>;
  /** 스터디 폴더 고르기 대화상자. 취소면 null */
  pickFolder: () => Promise<string | null>;
  /** 설정이 바뀐 뒤(뉴스 키워드 → 다시 받기, 스터디 폴더 → 다시 감시, 방송) */
  afterSettings: (changed: keyof DashboardSettings) => void;
  /** 주간 파일을 쓴 뒤 방송 */
  afterWeekly: () => void;
  /** 파일이 있나(툴 실행 전) — 시험이 덮어쓴다 */
  exists?: (p: string) => boolean;
  /** 주간 파일을 쓰면 안 되는 이유(위키 「없음」 · 위키 폴더 없음). 쓸 수 있으면 null */
  weeklyWriteBlock?: () => string | null;
}

type Register = (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => void;

const bad = (what: string): Error => new Error(`잘못된 요청입니다: ${what}`);

function requireMonday(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('주');
  let ok = false;
  try {
    ok = weekOf(v).monday === v;
  } catch {
    ok = false;
  }
  if (!ok) throw bad('주');
  return v;
}

function requireRef(v: unknown): WeeklyLineRef {
  const r = v as Partial<WeeklyLineRef> | null;
  if (!r || typeof r !== 'object' || !Number.isInteger(r.line) || (r.line as number) < 0 || (r.line as number) > 9999) throw bad('줄');
  if (typeof r.text !== 'string' || r.text.length > 400) throw bad('줄');
  return { line: r.line as number, text: r.text };
}

function requireText(v: unknown): string {
  const p = weeklyTextProblem(v);
  if (p) throw new Error(p);
  return (v as string).trim();
}

function requireToolId(store: DashboardIpcDeps['store'], v: unknown): string {
  if (typeof v !== 'string' || !store.get().tools.some((t) => t.id === v)) throw bad('툴');
  return v;
}

function toolNameProblem(v: unknown): string | null {
  if (typeof v !== 'string') return '툴 이름이 글자가 아닙니다';
  const t = v.trim();
  if (t.length === 0) return '툴 이름을 넣으세요';
  if (t.length > TOOL_NAME_MAX) return `툴 이름은 ${TOOL_NAME_MAX}자까지입니다`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(t)) return '툴 이름에 쓸 수 없는 글자가 있습니다';
  return null;
}

export function registerDashboardIpc(handle: Register, d: DashboardIpcDeps): void {
  const C = DASHBOARD_IPC;
  const exists = d.exists ?? ((p: string) => fs.existsSync(p));
  const wrote = (v: WeeklyView): WeeklyView => {
    d.afterWeekly();
    return v;
  };
  /** 쓰는 핸들러 앞 문지기 — 위키가 없으면 빈 볼트 골격을 만들지 않게 */
  const canWrite = (): void => {
    const why = d.weeklyWriteBlock?.() ?? null;
    if (why) throw new Error(why);
  };

  // ---- 주간 할 일
  handle(C.getWeekly, (_e, monday): WeeklyView => d.weekly.view(requireMonday(monday)));
  handle(C.weeklyAdd, (_e, monday, text): WeeklyView => (canWrite(), wrote(d.weekly.add(requireMonday(monday), requireText(text)))));
  handle(C.weeklySetDone, (_e, monday, ref, done): WeeklyView => {
    if (typeof done !== 'boolean') throw bad('완료 여부');
    canWrite();
    return wrote(d.weekly.setDone(requireMonday(monday), requireRef(ref), done));
  });
  handle(C.weeklyEdit, (_e, monday, ref, text): WeeklyView => (canWrite(), wrote(d.weekly.edit(requireMonday(monday), requireRef(ref), requireText(text)))));
  handle(C.weeklyRemove, (_e, monday, ref): WeeklyView => (canWrite(), wrote(d.weekly.remove(requireMonday(monday), requireRef(ref)))));
  handle(C.weeklyCarry, (_e, monday, refs): WeeklyView => {
    if (!Array.isArray(refs) || refs.length < 1 || refs.length > 50) throw bad('가져올 줄');
    canWrite();
    return wrote(d.weekly.carry(requireMonday(monday), refs.map(requireRef)));
  });
  handle(C.weeklyHideCarry, (_e, monday): WeeklyView => wrote(d.weekly.hideCarry(requireMonday(monday))));

  // ---- 대시보드 설정
  const save = (patch: Partial<DashboardSettings>, changed: keyof DashboardSettings): DashboardSettings => {
    const out = d.store.update(patch);
    d.afterSettings(changed);
    return out;
  };
  handle(C.getDashboard, (): DashboardSettings => d.store.get());
  handle(C.setGreetingName, (_e, name): DashboardSettings => {
    const trimmed = typeof name === 'string' ? name.trim() : name;
    const p = greetingNameProblem(trimmed);
    if (p) throw new Error(p);
    return save({ greetingName: trimmed as string }, 'greetingName');
  });
  handle(C.setNewsKeywords, (_e, list): DashboardSettings => {
    const p = newsKeywordsProblem(list);
    if (p) throw new Error(p);
    return save({ newsKeywords: (list as string[]).map((k) => k.trim()) }, 'newsKeywords');
  });
  handle(C.chooseStudyDir, async (): Promise<DashboardSettings> => {
    const dir = await d.pickFolder();
    if (!dir) return d.store.get();
    return save({ studyDir: dir }, 'studyDir');
  });
  handle(C.setCalendarShow, (_e, kind, on): DashboardSettings => {
    if (typeof kind !== 'string' || !(CALENDAR_KINDS as readonly string[]).includes(kind)) throw bad('달력 종류');
    if (typeof on !== 'boolean') throw bad('켜짐');
    const show = { ...d.store.get().show, [kind as CalendarKind]: on };
    return save({ show }, 'show');
  });

  // ---- 업무딸깍
  handle(C.runTool, async (_e, id): Promise<void> => {
    const tool = d.store.get().tools.find((t) => t.id === requireToolId(d.store, id));
    if (!tool) throw bad('툴');
    const spec = launchSpecOf(tool.path);
    if (!spec || toolPathProblem(tool.path)) throw new Error('실행할 수 없는 툴입니다');
    if (!exists(tool.path)) throw new Error('툴을 찾을 수 없습니다');
    await d.launch(spec);
  });
  handle(C.addTool, async (): Promise<DashboardSettings> => {
    const cur = d.store.get();
    if (cur.tools.length >= TOOLS_MAX) throw new Error(`툴은 ${TOOLS_MAX}개까지 등록할 수 있습니다`);
    const p = await d.pickToolFile();
    if (!p) return cur;
    const problem = toolPathProblem(p);
    if (problem) throw new Error(problem);
    const name = path.win32.basename(p, path.win32.extname(p)).slice(0, TOOL_NAME_MAX) || '툴';
    return save({ tools: [...cur.tools, { id: randomUUID(), name, path: p }] }, 'tools');
  });
  handle(C.renameTool, (_e, id, name): DashboardSettings => {
    const tid = requireToolId(d.store, id);
    const p = toolNameProblem(name);
    if (p) throw new Error(p);
    const tools = d.store.get().tools.map((t) => (t.id === tid ? { ...t, name: (name as string).trim() } : t));
    return save({ tools }, 'tools');
  });
  handle(C.removeTool, (_e, id): DashboardSettings => {
    const tid = requireToolId(d.store, id);
    return save({ tools: d.store.get().tools.filter((t) => t.id !== tid) }, 'tools');
  });
  handle(C.moveTool, (_e, id, dir): DashboardSettings => {
    const tid = requireToolId(d.store, id);
    if (dir !== -1 && dir !== 1) throw bad('옮길 방향');
    const tools = [...d.store.get().tools];
    const i = tools.findIndex((t) => t.id === tid);
    const j = i + dir;
    if (j < 0 || j >= tools.length) return d.store.get();
    [tools[i], tools[j]] = [tools[j], tools[i]];
    return save({ tools }, 'tools');
  });

  // ---- 스터디
  handle(C.getStudy, (): StudyView => d.study.view());
  handle(C.openStudy, async (_e, file): Promise<void> => {
    if (typeof file !== 'string' || !STUDY_FILE_RE.test(file)) throw bad('브리핑 파일');
    const abs = d.study.resolve(file);
    if (!abs) throw new Error('브리핑 파일을 찾을 수 없습니다');
    await d.openPath(abs);
  });

  // ---- 인사 · 뉴스
  handle(C.getGreeting, (): GreetingView => ({ firstToday: d.firstToday(), weather: d.weather.current() }));
  handle(C.getNews, (): NewsView => d.news.view());
  handle(C.openNews, async (_e, id): Promise<void> => {
    if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) throw bad('기사');
    const link = d.news.linkOf(id);
    if (!link || !link.startsWith('https://')) throw new Error('열 수 없는 기사입니다');
    await d.openExternal(link);
  });
}
