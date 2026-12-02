# 코지 대시보드 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 앱의 보이는 이름을 「클로버」로 바꾸고, 풀스크린 첫 화면을 코지 대시보드(인사·뉴스 띠 · 달력 + 주간 할 일 · 메일 현황 · 스터디 롤링 · 일정 밀도 그래프)로 바꾸고, 위키 메뉴를 숨기고, 업무딸깍(툴 실행)을 붙이고, 앱 전체를 코지·클로버 디자인으로 바꾼다.

**Architecture:** 파일·프로세스·네트워크는 전부 main 의 새 모듈(`src/main/weekly|dashboard|study|news/`)이 맡고, electron 을 import 하지 않는 순수 부분은 vitest 로 시험한다. renderer 는 `window.radar` 의 새 IPC 만 부르고, 공유 타입·상수·순수 함수는 `src/shared/{weekly,dashboard,study,news}.ts` 에 둔다. 포크 전용이라 대시보드 기능은 기존 `CALENDAR_ENABLED` 뒤에, 메뉴 숨김은 새 `WIKI_MENU_ENABLED` 뒤에 둔다.

**Tech Stack:** Electron 44 + Forge(Vite) · React 19 · TypeScript 6.x · vitest · Playwright(`_electron`) · `pretendard` npm 패키지(woff2, OFL).

**Spec:** `docs/superpowers/specs/2026-12-02-weekly-todo-design.md` (이하 「설계」) · 승인된 디자인 킷 `docs/design/cozy-kit.html` (색·크기 값의 정본)

## Global Constraints

- 작업 브랜치 `dashboard`(main 에서). 커밋은 태스크마다, 푸시·병합은 소유자 지시 때만.
- TypeScript 6.x 고정(7 금지) · 네이티브 모듈 금지(새 의존성은 `pretendard` 하나뿐 — 순수 woff2/CSS).
- renderer 격리 유지: 새 기능은 main IPC + 인자 검사. renderer 는 파일 경로를 보내 실행·열기를 시키지 않는다(툴은 id, 스터디는 파일 이름, 뉴스는 id).
- 위키 쓰기(DESIGN §5): 쓰기 전 내용 재확인 → 바뀌었으면 쓰지 않고 알림, 덮어쓰기 전 `_todo-sync/backup/<stamp>/<rel>` 백업, `writeFileAtomic`. 쓰는 곳은 기존 + **`_private/mgmt/주간/` 폴더 하나**.
- 주간 파일: `_private/mgmt/주간/YYYY-MM-N주.md`, 한 주 = 월~일, 이름 「M월 N주차」, 달은 **목요일이 속한 달**, N = `ceil(목요일 일자 / 7)`. 다루는 줄은 줄 머리 `- [ ] ` / `- [x] `(대문자 X 도 완료로 읽음)뿐, 나머지 줄은 바이트 그대로 보존. 넘긴 표시는 줄 끝 ` (→ M월 N주차)`.
- 주간 할 일 문구: 앞뒤 공백 제거 후 1~200자, 줄바꿈·제어문자 없음.
- 지난주 찾기: 이번 주 바로 앞부터 **최대 8주** 거슬러 첫 번째로 있는 주간 파일.
- 인사: 설계 §5.2 의 문구표 그대로(시간대 7칸 · 「다시 왔네요」 · 날·철 줄 우선순위 · 날씨 한마디 우선순위 · 클로버 한마디 30개). 이름 기본 「영욱」은 **첫 실행 때 설정에 넣는 값**(코드 상수 `FORK_SEED` 에만).
- 날씨: Open-Meteo GET 하나(설계 §5.2 의 주소 그대로 — 서울 고정 좌표만), 60분 캐시, 10초 · 256 KiB 상한, https · `api.open-meteo.com` 만, 리다이렉트 따라가지 않음. 실패하면 날씨 칸만 숨김.
- 이름: 보이는 이름은 모두 「클로버」(설계 §5.9-2). 패키지·실행 파일·AUMID·데이터 폴더 이름은 그대로 `wiki-radar`.
- 뉴스: `https://news.google.com/rss/search?q=<encodeURIComponent(키워드)>&hl=ko&gl=KR&ceid=KR:ko` GET 만, 기본 키워드 「HRD」「기업교육」「이러닝」「생성형 AI」, 키워드 최대 10개 · 각 30자, 60분마다 갱신, 8초마다 넘김(마우스 올리면 멈춤), 요청 10초 · 응답 2 MiB 상한, https 만 · 리다이렉트 매 hop 재검사(news.google.com 만), 화면에 최대 30건.
- 스터디: 기본 폴더 `D:\윤영욱\다운로드\윤영욱2\00_AILAB\05_개인\STUDY\AI논문브리핑\briefings`(첫 실행 시드), 파일 이름 정규식 `^\d{4}-W\d{2}\.html$` 만, 최근 5개, 6초마다 넘김, 파일 2 MiB 상한, HTML 은 텍스트만 뽑는다.
- 업무딸깍: 시드 「관리업무 상황판」→`D:\윤영욱\다운로드\윤영욱2\00_AILAB\웹실행.bat`, 「점검 실행」→`D:\윤영욱\다운로드\윤영욱2\00_AILAB\점검실행.bat`. 허용 확장자 `.bat .cmd .exe .lnk .ps1`, 툴 최대 20개, 이름 1~40자, 없는 파일이면 「툴을 찾을 수 없습니다」, 작업 폴더 = 툴 파일의 폴더, 끝을 기다리지 않는다.
- 업무/개인: 업무 ■(둥근 네모) · 개인 ●(동그라미) 모양 + 색, 그래프 개인 칸은 빗금, 켜고 끄기 상태는 앱 데이터에 기억, 그래프는 켠 쪽만 센다, 사이드바·`달력.md` 는 영향 없음.
- 디자인(킷 값 그대로): `--bg #f7f1e6` `--surface #fffaf2` `--surface-2 #f1e8da` `--line #e6dac8` `--ink #3f3530` `--ink-2 #6e6058` `--ink-3 #8f8177` · 민트 `#cfe8dc`/`#2f6b56`(업무) · 피치 `#f8d9c8`/`#9a4a2c`(개인) · 버터 `#f6e6b4`/`#7a5d12`(오늘) · 라벤더 `#e2dcf0`/`#574a86`(스터디) · 하늘 `#d6e6f2`/`#2f5878`(뉴스·메일) · 로즈 `#f3cfcf`/`#9b2f35`(경고) · 클로버 `#7cc19b`/`#4f9a73` · 모서리 20/14/10px · 글꼴 Pretendard 400·600·700. 본문 대비 ≥4.5:1, 누르는 곳 ≥44px, 글자 ≥12px, 이모지 금지, 창 폭 1200px 미만이면 오른쪽 열을 달력 아래로.
- UI 문구·주석은 한국어, 식별자는 영어. 날짜는 로컬 `YYYY-MM-DD`.
- 공개판 동작 불변: 플래그를 끄면(`CALENDAR_ENABLED=false`, `WIKI_MENU_ENABLED=true`) 지금 화면 그대로.

## Review Focus

1. 레이더가 주간 파일을 읽은 뒤 옵시디언이 같은 파일을 저장 — 레이더는 쓰지 않고 「주간 파일이 바뀌어 다시 읽었습니다」를 보이고, 옵시디언 내용이 그대로 남아야 한다 (Task 2).
2. 옵시디언이 만든 CRLF·BOM·들여쓴 하위 체크·메모 줄이 섞인 주간 파일 — 레이더가 한 줄을 고쳐도 나머지 바이트는 그대로 (Task 2).
3. 해를 걸치는 주 — 2025-12-29(월)~2026-01-04 는 목요일 2026-01-01 이라 「1월 1주차」·`2026-01-1주.md`, 2026-12-28~2027-01-03 은 「12월 5주차」·`2026-12-5주.md` (Task 1).
4. 숨긴 위키 기능이 뒤에서 쌓임 — `WIKI_MENU_ENABLED=false` 면 처리 결과 저장과 메일 [위키에 반영]이 반영 대기열에 아무것도 넣지 않아야 한다 (Task 6).
5. 뉴스 RSS 제목에 `<script>`·`&amp;`·CDATA, `<link>` 가 http/다른 호스트 — 제목은 글자로만, 그런 기사는 열기 거부 (Task 10).

---

### Task 0: 보이는 이름 「클로버」

**Files:**
- Modify: `index.html`(`<title>`), `src/renderer/main.tsx`(`document.title` — 「클로버」 · 「클로버 사이드바」), `src/renderer/views/FullView.tsx`(브랜드 · 제목 막대), `src/renderer/views/Sidebar.tsx`(종료 단추 라벨), `MailInSettings.tsx`(「클로버가 …」), `NotifySettings.tsx`(「클로버 끝내기」), `src/main/index.ts`(두 창 `title` · 로그 문구), `src/main/shell/state.ts`(트레이 풍선), `src/main/updater.ts`(알림 제목), `src/main/settings/info.ts`(「클로버 진단 정보」), `src/main/settings/export.ts`(오류 문구), 그 문구를 단언하던 시험
- 바꾸지 않음: `package.json` `name`/`productName`, `forge.config.ts` `name`/`executableName`, `setAppUserModelId('wiki-radar')`, 데이터 폴더, 설정 내보내기 `kind` 값

- [ ] **Step 1:** 시험의 기대 문구를 「클로버」로 → `npm run check` FAIL
- [ ] **Step 2:** 보이는 문구를 바꾼다(조사는 「클로버가」 · 「클로버를」)
- [ ] **Step 3:** `npm run check` PASS
- [ ] **Step 4:** 커밋 `이름: 보이는 이름을 「클로버」로`

### Task 1: 주 계산 · 주간 파일 해석 (shared, 순수)

**Files:**
- Create: `src/shared/weekly.ts`
- Test: `test/unit/weekly-shared.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const WEEKLY_DIR = '_private/mgmt/주간';
  export const WEEKLY_TEXT_MAX = 200;
  export const WEEKLY_CARRY_LOOKBACK = 8;
  export interface WeekRef { id: string /* 'YYYY-MM-N' */; label: string /* '12월 2주차' */; monday: string; sunday: string; rel: string /* WEEKLY_DIR + '/YYYY-MM-N주.md' */ }
  export function weekOf(ymd: string): WeekRef;            // 그 날이 속한 주
  export function shiftWeek(monday: string, n: number): string; // 월요일 ± n주
  export interface WeeklyItem { line: number /* 0-기준 파일 줄 번호 */; text: string /* 표시 문구(넘김 표시 제외) */; done: boolean; carriedTo?: string /* '12월 3주차' */ }
  export interface WeeklyLineRef { line: number; text: string }
  export interface WeeklyView { week: WeekRef; items: WeeklyItem[]; exists: boolean; carry: { from: WeekRef; items: WeeklyItem[] } | null; problem?: string }
  export function parseWeekly(text: string): WeeklyItem[];
  export function weeklyTextProblem(raw: unknown): string | null; // 통과면 null
  export function weeklyHeader(week: WeekRef): string;    // '# 12월 2주차 (2026-12-07 ~ 2026-12-13)'
  ```

- [ ] **Step 1: 실패하는 시험** — `weekOf`: `'2026-12-02'` → `{id:'2026-12-1', label:'12월 1주차', monday:'2026-11-30', sunday:'2026-12-06', rel:'_private/mgmt/주간/2026-12-1주.md'}`; `'2026-12-10'` → `id '2026-12-2'`, `label '12월 2주차'`; `'2026-01-03'`(토) → `monday '2025-12-29'`, `label '1월 1주차'`, `rel …/2026-01-1주.md`; `'2026-12-31'` → `label '12월 5주차'`, `rel …/2026-12-5주.md`; 일요일 `'2026-12-06'` → monday `'2026-11-30'`. `shiftWeek('2026-11-30', -1) === '2026-11-23'`. `parseWeekly` 에 `'# h\r\n\r\n- [ ] 가\r\n- [x] 나\r\n  - [ ] 하위\r\n메모\r\n- [X] 다\r\n- [ ] 라 (→ 12월 3주차)'` → 4개: `{line:2,text:'가',done:false}`, `{line:3,text:'나',done:true}`, `{line:6,text:'다',done:true}`, `{line:7,text:'라',done:false,carriedTo:'12월 3주차'}`(들여쓴 줄·메모 제외). BOM 이 있는 첫 줄이 체크 줄이어도 읽는다. `weeklyTextProblem('  a  ')===null`, `''`·`'a\nb'`·`'\u0007'`·201자 → 한국어 문장, 숫자 → 문장. `weeklyHeader(weekOf('2026-12-07')) === '# 12월 2주차 (2026-12-07 ~ 2026-12-13)'`.
- [ ] **Step 2:** `npx vitest run test/unit/weekly-shared.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3: 구현** `src/shared/weekly.ts`. 날짜 계산은 `Date.UTC` 로(로컬 UTC 변환 함정 피함). 체크 줄 정규식 `^- \[( |x|X)\] (.*)$`(BOM 제거 후), 넘김 표시 `/ \(→ (\d{1,2}월 \d주차)\)$/`.
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** `git commit -m "주간 할 일: 주 계산 · 주간 파일 해석"`

### Task 2: 주간 파일 서비스 (main)

**Files:**
- Create: `src/main/weekly/service.ts`
- Test: `test/unit/weekly-service.test.ts`

**Interfaces:**
- Consumes: Task 1 전부 · `writeFileAtomic`(`src/main/queue.ts`) · `BACKUP_ROOT`, `backupStamp`(`src/main/wiki/writeback.ts`) · `writeJsonAtomic`.
- Produces:
  ```ts
  export interface WeeklyDeps { vaultRoot: string; stateFile: string /* <dataDir>/weekly-state.json */; today(): string; now(): Date; beforeWriteHook?: () => void /* 시험용 */ }
  export class WeeklyService {
    constructor(deps: WeeklyDeps);
    view(monday: string): WeeklyView;
    add(monday: string, text: string): WeeklyView;
    setDone(monday: string, ref: WeeklyLineRef, done: boolean): WeeklyView;
    edit(monday: string, ref: WeeklyLineRef, text: string): WeeklyView;
    remove(monday: string, ref: WeeklyLineRef): WeeklyView;
    carry(monday: string, refs: WeeklyLineRef[]): WeeklyView; // 지난주(carry.from) 줄들 → 이번 주
    hideCarry(monday: string): WeeklyView;
  }
  ```
  쓰기 실패·충돌은 던지지 않고 `problem` 을 채운 최신 view 를 돌려준다(화면이 다시 읽은 내용을 보이게).

- [ ] **Step 1: 실패하는 시험**(임시 폴더 볼트, `today` 고정 `'2026-12-10'`):
  - 파일이 없을 때 `view('2026-12-07')` → `exists:false, items:[]`; `add('2026-12-07','원고 확정')` → 파일 생성, 내용 `'# 12월 2주차 (2026-12-07 ~ 2026-12-13)\n\n- [ ] 원고 확정\n'`.
  - `add` 는 **마지막 체크 줄 바로 뒤**에 붙인다(메모 줄 사이에 끼지 않음); 파일 줄바꿈이 CRLF 면 CRLF 로 쓴다; 나머지 바이트 불변.
  - `setDone(…, {line, text}, true)` → 그 줄만 `- [x] ` 로; 줄 번호가 밀렸어도 같은 문구·같은 상태 줄이 **하나뿐이면** 그 줄을 고친다; 둘 이상이거나 없으면 쓰지 않고 `problem: '주간 파일이 바뀌어 그 줄을 찾지 못했습니다 — 다시 읽었습니다'`.
  - `edit` 는 문구만 바꾸고 넘김 표시는 보존; `remove` 는 그 줄만 지운다.
  - 기존 파일을 덮어쓰기 전에 `_todo-sync/backup/<stamp>/_private/mgmt/주간/2026-12-2주.md` 에 이전 내용이 있다.
  - `beforeWriteHook` 에서 파일을 바꾸면 쓰지 않고 `problem: '주간 파일이 바뀌어 다시 읽었습니다'`, 파일은 훅이 쓴 내용 그대로 (Review Focus 1).
  - CRLF·BOM·들여쓴 하위 체크·메모가 섞인 파일에서 `setDone` 한 번 → 대상 줄 외 바이트 동일 (Review Focus 2).
  - carry: `2026-11-30` 주 파일에 미완료 `가`·`나`, 완료 `다`, 이미 넘긴 `라 (→ 12월 1주차)` → `view('2026-12-07')`(이번 주) 의 `carry.items` 는 `가`·`나`. 2주 비운 뒤(`2026-11-16` 파일만 있음)도 찾는다; 9주 전 파일은 찾지 않는다. 이번 주가 아닌 주의 view 는 `carry:null`.
  - `carry('2026-12-07', [가])` → 이번 주 파일 **첫 체크 줄 앞**에 `- [ ] 가`, 지난주 `- [ ] 가 (→ 12월 2주차)`; 이후 view 의 carry 는 `나` 하나.
  - `hideCarry('2026-12-07')` → 그 주 동안 `carry:null`(상태 파일 `{"hiddenWeek":"2026-12-2"}`), 위키 파일 불변; 다음 주가 되면 다시 보인다.
  - 문구 검사 실패(`weeklyTextProblem`)는 `throw new Error(문장)`.
  - 시험 하나는 `buildSnapshot`(`src/main/wiki/snapshot.ts`)을 같은 볼트로 돌려 주간 파일의 체크 줄이 `tasks` 에 **잡히지 않음**을 고정한다(설계 §5.3).
- [ ] **Step 2:** `npx vitest run test/unit/weekly-service.test.ts` → FAIL
- [ ] **Step 3: 구현** — 백업·재확인·원자 쓰기 흐름은 `src/main/calendar/mirror.ts::writeMirror` 와 같다(읽은 Buffer 와 쓰기 직전 Buffer 비교). 경로는 항상 `weekOf(monday).rel` 로 만들고 `monday` 가 월요일인지(`weekOf(monday).monday === monday`) 검사해 아니면 던진다. carry 는 이번 주 파일을 먼저 쓰고 지난주 파일을 쓴다; 두 번째가 실패하면 `problem: '지난주 파일에 넘김 표시를 남기지 못했습니다'`.
- [ ] **Step 4:** → PASS
- [ ] **Step 5:** `git commit -m "주간 할 일: 주간 파일 서비스(백업 · 충돌 감지 · 지난주 가져오기)"`

### Task 3: 주간 할 일 IPC · preload

**Files:**
- Modify: `src/shared/ipc.ts`(IPC 이름), `src/shared/types.ts`(`RadarAPI`), `src/preload/index.ts`, `src/main/ipc.ts`(`IpcDeps.weekly?` + 핸들러), `src/main/index.ts`(서비스 생성 · 위키 감시 `onSettled` 에서 `broadcastWeekly()`)
- Test: `test/unit/weekly-ipc.test.ts`

**Interfaces:**
- Consumes: Task 2 `WeeklyService`.
- Produces: IPC `getWeekly`·`weeklyAdd`·`weeklySetDone`·`weeklyEdit`·`weeklyRemove`·`weeklyCarry`·`weeklyHideCarry`(채널 `radar:<이름>`)·이벤트 `weeklyChanged`. `RadarAPI`:
  ```ts
  getWeekly(monday: string): Promise<WeeklyView>;
  weeklyAdd(monday: string, text: string): Promise<WeeklyView>;
  weeklySetDone(monday: string, ref: WeeklyLineRef, done: boolean): Promise<WeeklyView>;
  weeklyEdit(monday: string, ref: WeeklyLineRef, text: string): Promise<WeeklyView>;
  weeklyRemove(monday: string, ref: WeeklyLineRef): Promise<WeeklyView>;
  weeklyCarry(monday: string, refs: WeeklyLineRef[]): Promise<WeeklyView>;
  weeklyHideCarry(monday: string): Promise<WeeklyView>;
  onWeeklyChanged(cb: () => void): () => void;
  ```
  `export function broadcastWeekly(): void` (ipc.ts, `broadcastCalendar` 와 같은 꼴).

- [ ] **Step 1: 실패하는 시험** — 기존 IPC 시험(`test/unit/mail-wiki-ipc.test.ts`)의 가짜 `ipcMain` 방식으로: `monday` 가 날짜가 아니거나 월요일이 아니면 「잘못된 요청입니다: 주」; `ref` 가 `{line: 정수 0~9999, text: 문자열 ≤ 400}` 이 아니면 「잘못된 요청입니다: 줄」; `refs` 배열 길이 1~50; `done` 이 불리언이 아니면 거부; 정상 인자는 서비스로 그대로 간다. `deps.weekly` 가 없으면 핸들러를 등록하지 않는다.
- [ ] **Step 2:** `npx vitest run test/unit/weekly-ipc.test.ts` → FAIL
- [ ] **Step 3: 구현** — `CALENDAR_ENABLED` 일 때만 `index.ts` 가 `new WeeklyService({vaultRoot: config.wikiRoot, stateFile: path.join(dataDir,'weekly-state.json'), today, now})` 를 만들어 deps 에 넣는다. 위키 감시 `onSettled` 에서 `broadcastWeekly()`.
- [ ] **Step 4:** 위 시험 + `npm run check` → PASS
- [ ] **Step 5:** `git commit -m "주간 할 일: IPC · preload"`

### Task 4: 대시보드 설정 저장소 · 시드 · 설정 칸

**Files:**
- Create: `src/shared/dashboard.ts`, `src/main/dashboard/store.ts`, `src/renderer/views/full/settings/DashboardSettings.tsx`, `src/renderer/hooks/useDashboard.ts`
- Modify: `src/shared/ipc.ts`(설정 칸 `'dashboard'` 추가 + IPC 이름), `src/shared/types.ts`, `src/preload/index.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `src/renderer/views/full/SettingsView.tsx`
- Test: `test/unit/dashboard-store.test.ts`

**Interfaces:**
- Produces (`src/shared/dashboard.ts`):
  ```ts
  export interface ToolEntry { id: string; name: string; path: string }
  export interface DashboardSettings { greetingName: string; newsKeywords: string[]; studyDir: string; tools: ToolEntry[]; show: Record<CalendarKind, boolean> }
  export const GREETING_NAME_MAX = 20, NEWS_KEYWORDS_MAX = 10, NEWS_KEYWORD_LEN = 30, TOOLS_MAX = 20, TOOL_NAME_MAX = 40;
  export const TOOL_EXTS = ['.bat', '.cmd', '.exe', '.lnk', '.ps1'] as const;
  export function newsKeywordsProblem(raw: unknown): string | null;
  ```
  `src/main/dashboard/store.ts`: `export const FORK_SEED: DashboardSettings` (Global Constraints 의 시드 값, `show` 둘 다 true) · `export class DashboardStore { constructor(file: string, seed: DashboardSettings); get(): DashboardSettings; update(patch: Partial<DashboardSettings>): DashboardSettings; markLaunch(today: string): boolean /* 그날 첫 실행이면 true */ }` — `index.ts` 가 앱을 띄울 때 한 번 부르고 결과를 `firstToday` 로 들고 있다 — 파일(`<dataDir>/dashboard.json`)이 없으면 시드를 써 넣는다(이후 시드는 다시 안 씀), 깨진 파일은 옆으로 치우고(`setAsideBroken`) 시드로.
  IPC/`RadarAPI`: `getDashboard(): Promise<DashboardSettings>` · `setGreetingName(name: string)` · `setNewsKeywords(list: string[])` · `chooseStudyDir()` (main 이 폴더 대화상자) · `setCalendarShow(kind: CalendarKind, on: boolean)` · `onDashboardChanged(cb)` — 바꾸는 것은 모두 `Promise<DashboardSettings>`.

- [ ] **Step 1: 실패하는 시험** — `newsKeywordsProblem` : 11개·31자·빈 문자열·중복(대소문자 무시) → 문장, 10개 30자 → null. store: 처음 `get()` 이 `FORK_SEED` 와 같고 파일이 생긴다; `markLaunch('2026-12-10')` 첫 호출 → `true`, 같은 날 두 번째 → `false`, 다음 날 → `true`(마지막 실행 날짜는 같은 파일의 `lastLaunch`, 설정 화면엔 안 보임); `update({greetingName:'철수'})` 뒤 새 store 로 읽어도 `'철수'`; 깨진 JSON → 시드 + 원본은 `.broken-*` 로 남음; 시드 뒤 사용자가 tools 를 비우면 다시 채우지 않는다.
- [ ] **Step 2:** `npx vitest run test/unit/dashboard-store.test.ts` → FAIL
- [ ] **Step 3: 구현** — IPC 인자 검사: 이름 1~20자·제어문자 없음, 키워드 `newsKeywordsProblem`, kind 는 `CALENDAR_KINDS`, on 은 불리언. 설정 화면에 `CALENDAR_ENABLED` 일 때만 「대시보드」 칸: 인사 이름 입력 + 저장(이 태스크), 뉴스·스터디·업무딸깍 절은 해당 태스크가 덧붙인다(자리만 두지 말 것 — 붙일 때 만든다).
- [ ] **Step 4:** → PASS, `npm run check` PASS
- [ ] **Step 5:** `git commit -m "대시보드: 설정 저장소 · 첫 실행 시드 · 설정 칸"`

### Task 5: 대시보드 달력 — 주 선택 · 두 번 누르기 · 켜고 끄기 · 주간 할 일 패널

**Files:**
- Create: `src/renderer/views/full/calendar/WeeklyPanel.tsx`, `src/renderer/hooks/useWeekly.ts`
- Modify: `src/renderer/views/full/calendar/CalendarPage.tsx`, `src/renderer/views/full/calendar/MonthGrid.tsx`, `src/main/calendar/add.ts`, `src/shared/calendar.ts`(`googleAddUrl` 빈 제목), `src/renderer/styles/calendar.css`
- Test: `test/unit/calendar-add.test.ts`(수정), `test/unit/renderer-weekly.test.ts`, `test/e2e/dashboard.spec.ts`(신규)

**Interfaces:**
- Consumes: Task 3 IPC, Task 4 `getDashboard`·`setCalendarShow`.
- Produces: `checkAddInput(title, date)` 가 빈 제목을 허용(`{title:'', date}`); `googleAddUrl({title:'', date})` 는 `text=` 를 빈 값으로. renderer 순수 함수 `orderWeekly(items: WeeklyItem[]): WeeklyItem[]`(미완료 먼저, 묶음 안 파일 순서), `filterShown(events: CalEvent[], show: Record<CalendarKind,boolean>): CalEvent[]` (`src/renderer/lib/weekly.ts`).

- [ ] **Step 1: 실패하는 시험** — `checkAddInput('', '2026-12-10')` → `{title:'',date:'2026-12-10'}` (기존 「빈 제목 거부」 시험을 이것으로 바꾼다), `checkAddInput(5,'2026-12-10')`·잘못된 날짜 → null. `orderWeekly` 순서, `filterShown` 이 끈 kind 를 뺀다. e2e(`test/e2e/dashboard.spec.ts`, 사본 위키 복사본 + `WIKI_RADAR_TODAY=2026-12-10`): 첫 화면 오른쪽 열 머리 「12월 2주차 · 12/7~12/13」; 「+ 할 일 추가」에 「원고 확정」 입력·Enter → 체크 줄이 보이고 볼트 복사본에 `_private/mgmt/주간/2026-12-2주.md` 가 생김; 체크 → 완료 묶음으로 내려감; 12-16 칸 한 번 클릭 → 머리 「12월 3주차」+「이번 주로」 단추, 그 주 줄에 `is-selweek`; 「업무」 토글 끔 → `[data-kind=work]` 칩 0개, 앱을 다시 띄워도 꺼진 채; 「할 일」 화면 목록에 「원고 확정」이 없다.
- [ ] **Step 2:** 단위 시험 → FAIL
- [ ] **Step 3: 구현** — 날짜 칸 `onClick` = 주 선택, `onDoubleClick` 과 마우스를 올리면 보이는 「+」(44px 누름 영역) = `addToCalendar('', date)`. 범례를 `<button aria-pressed>` 토글 두 개로(업무 ■ · 개인 ●). 주간 패널은 킷 `.todo` 그대로: 머리, 지난주 띠(「지난주 못 끝낸 것 N개」 [고르기] → 체크칸 목록 기본 해제 + [가져오기] [이번 주엔 안 함]), 미완료/완료(흐리게·취소선, 넘긴 줄은 「→ 12월 3주차」 표시), 줄 두 번 누르기 = 고치기(Enter 저장 · Esc 취소), 옆 지우기 단추, 「+ 할 일 추가」 입력. `problem` 은 패널 위 한 줄. 화면이 받은 `WeeklyView` 를 그대로 그리고, `onWeeklyChanged` 가 오면 다시 읽는다.
- [ ] **Step 4:** `npm run check` PASS · `npm run package` 후 `npx playwright test test/e2e/dashboard.spec.ts` PASS · 기존 `test/e2e/calendar.spec.ts` PASS
- [ ] **Step 5:** `git commit -m "대시보드: 주간 할 일 패널 · 주 선택 · 두 번 누르기 · 업무/개인 켜고 끄기"`

### Task 6: 메뉴 정리 플래그 · 「대시보드」 이름

**Files:**
- Modify: `src/shared/fork.ts`(`export const WIKI_MENU_ENABLED = false;`), `src/renderer/views/FullView.tsx`, `src/renderer/views/Sidebar.tsx`, `src/renderer/views/full/ResultForm.tsx`, 메일 읽기 화면의 [위키에 반영] 단추(`src/renderer/views/full/mail/MailReader.tsx`·`MailWikiForm.tsx`), `src/main/ipc.ts`(대기열에 넣는 핸들러 문지기), 깨지는 e2e(`test/e2e/*.spec.ts`)
- Test: `test/unit/fork-menu.test.ts`, e2e `dashboard.spec.ts` 추가 케이스

**Interfaces:**
- Produces: `export function requireWikiMenuEnabled(enabled = WIKI_MENU_ENABLED): void`(fork.ts, 꺼져 있으면 `throw new Error('위키 반영은 쓰지 않습니다(이 PC 설정)')`) — 반영 대기열에 넣는 main 핸들러(처리 결과 저장의 `reflect` 경로, 메일 [위키에 반영])가 부른다.

- [ ] **Step 1: 실패하는 시험** — 단위: `requireWikiMenuEnabled(false)` 던짐, `(true)` 통과; 처리 결과 저장 IPC 에 `reflect:true` 를 보내도 플래그가 꺼져 있으면 대기열 길이 0 (Review Focus 4). e2e: 내비에 `nav-calendar`(글자 「대시보드」)·`nav-tasks`·`nav-mail`·`nav-tools` 만 보이고 `nav-search`·`nav-changes`·`nav-pending`·`nav-context`·`nav-queue` 없음, `Ctrl+K` 눌러도 화면 그대로, 사이드바에 변경·판단·반영 상태 항목과 「지금 작업」 패널 없음, 처리 결과 입력에 `form-reflect` 없음.
- [ ] **Step 2:** → FAIL
- [ ] **Step 3: 구현** — 숨기기만(코드·핸들러 유지). 내비 「달력」 글자를 「대시보드」로(`data-testid` 는 `nav-calendar` 유지). 숨긴 화면을 기대하던 기존 e2e 는 `WIKI_MENU_ENABLED` 로 갈라 건너뛴다(삭제 금지).
- [ ] **Step 4:** `npm run check` PASS · `npm run package` · `npm run e2e:only` — 실패 목록이 착수 전(main 기준 알려진 실패) 과 같거나 줄어야 한다
- [ ] **Step 5:** `git commit -m "메뉴 정리: 위키 메뉴 숨김 플래그 · 달력 → 대시보드"`

### Task 7: 업무딸깍

**Files:**
- Create: `src/main/dashboard/tools.ts`, `src/renderer/views/full/ToolsPage.tsx`
- Modify: `src/main/ipc.ts`, `src/main/index.ts`, `src/shared/ipc.ts`, `src/shared/types.ts`, `src/preload/index.ts`, `src/renderer/views/FullView.tsx`(내비 `nav-tools` · 페이지 `'tools'`), `DashboardSettings.tsx`(업무딸깍 절)
- Test: `test/unit/dashboard-tools.test.ts`

**Interfaces:**
- Consumes: Task 4 `DashboardStore`, `ToolEntry`, `TOOL_EXTS`.
- Produces:
  ```ts
  export type LaunchSpec = { kind: 'spawn'; command: string; args: string[]; cwd: string } | { kind: 'open'; path: string };
  export function launchSpecOf(toolPath: string): LaunchSpec | null; // 허용 확장자가 아니면 null
  export function toolPathProblem(p: unknown): string | null;
  ```
  `.exe` → spawn 자신; `.bat`·`.cmd` → spawn `cmd.exe` `['/d','/c', path]`; `.ps1` → spawn `powershell.exe` `['-NoProfile','-File', path]`(실행 정책은 건드리지 않는다); `.lnk` → open. cwd = `path.dirname`. spawn 은 `{detached:true, stdio:'ignore', windowsHide:false}` + `unref()`.
  IPC/`RadarAPI`: `runTool(id)` · `addTool()`(main 파일 대화상자, 이름 기본 = 확장자 뺀 파일 이름) · `renameTool(id, name)` · `removeTool(id)` · `moveTool(id, dir: -1 | 1)` — 바꾸는 것은 `Promise<DashboardSettings>`, `runTool` 은 `Promise<void>`.

- [ ] **Step 1: 실패하는 시험** — `launchSpecOf('D:\\a b\\웹실행.bat')` → `{kind:'spawn', command:'cmd.exe', args:['/d','/c','D:\\a b\\웹실행.bat'], cwd:'D:\\a b'}`; `.PS1` 대문자도 허용; `.js`·`.vbs`·확장자 없음 → null. `toolPathProblem`: 상대경로·제어문자·1024자 초과·허용 밖 확장자 → 문장. `runTool` 핸들러: 모르는 id → 「잘못된 요청입니다: 툴」, 등록된 파일이 없으면 「툴을 찾을 수 없습니다」, 정상이면 주입한 가짜 `spawn` 이 위 spec 으로 한 번 불린다(renderer 가 경로를 보낼 길이 없음을 인자 검사로 고정: `runTool('C:\\x.bat')` → 모르는 id).
- [ ] **Step 2:** → FAIL
- [ ] **Step 3: 구현** — 툴 화면은 킷 「업무딸깍」 카드(이름 · 폴더\파일 이름 · [실행]). 실행 실패는 카드 아래 한 줄. 툴이 없으면 「설정 › 대시보드에서 툴을 추가하세요」 + 단추. 설정 절: [추가] · 이름 고치기 · ↑↓ · 삭제(확인 대화상자).
- [ ] **Step 4:** → PASS, `npm run check` PASS
- [ ] **Step 5:** `git commit -m "업무딸깍: 등록한 툴만 실행 · 설정에서 추가/이름/순서/삭제"`

### Task 8: 스터디 브리핑 카드

**Files:**
- Create: `src/shared/study.ts`, `src/main/study/service.ts`, `src/renderer/views/full/calendar/StudyCard.tsx`
- Modify: IPC 세 곳(`src/shared/ipc.ts`·`types.ts`·`preload`), `src/main/ipc.ts`, `src/main/index.ts`(폴더 감시 · 방송), `DashboardSettings.tsx`(스터디 폴더 절)
- Test: `test/unit/study-service.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface StudyItem { file: string /* '2026-W49.html' */; week: string /* 'W49' */; monday: string /* ISO 주의 월요일 */; title: string; todo: string[] /* 최대 3 */ }
  export interface StudyView { items: StudyItem[]; problem?: string }
  export const STUDY_FILE_RE = /^\d{4}-W\d{2}\.html$/;
  export function parseBriefing(html: string): { title: string; todo: string[] };
  export function isoWeekMonday(year: number, week: number): string;
  export class StudyService { constructor(deps: { dir(): string; onChange(): void }); view(): StudyView; resolve(file: string): string | null /* 폴더 안 실제 경로 */; watch(): void; close(): void }
  ```
  IPC: `getStudy(): Promise<StudyView>` · `openStudy(file: string): Promise<void>`(`STUDY_FILE_RE` + `resolve` 통과 때만 `shell.openPath`) · `onStudyChanged`.

- [ ] **Step 1: 실패하는 시험** — 폴더에 `2026-W45.html`~`2026-W50.html` + `2026-W49-test.html` + `2026-W49-edutest.html` + `notes.txt` → 최근 5개 `W50…W46`(test·edutest·txt 제외). `parseBriefing('<h1>주간 트렌드&middot;AI <b>논문</b></h1><h2>이번 주 해볼 것</h2><ul><li>a</li><li>b &amp; c</li><li>d</li><li>e</li></ul><h2>트렌드</h2>')` → `{title:'주간 트렌드·AI 논문', todo:['a','b & c','d']}`; 절이 없으면 `todo:[]`; `<script>` 내용은 버림. `isoWeekMonday(2026,49)==='2026-11-30'`, `(2026,1)==='2025-12-29'`. 폴더 없음 → `problem:'스터디 폴더를 찾을 수 없습니다 — 설정'`. 2 MiB 넘는 파일은 건너뛴다. `resolve('../x.html')`·`resolve('2026-W49-test.html')` → null.
- [ ] **Step 2:** → FAIL
- [ ] **Step 3: 구현** — 감시는 폴더 하나 `fs.watch`(비재귀), 300ms 묶어 `onChange`. 카드는 킷 `.study`: 「W49 · 11/30」·제목·해볼 것 3줄, 6초 넘김(올리면 멈춤, `prefers-reduced-motion` 이면 넘기지 않음), 점 단추로 고르기(점 자체는 작아도 누름 영역 44px), 누르면 `openStudy`.
- [ ] **Step 4:** → PASS
- [ ] **Step 5:** `git commit -m "대시보드: 스터디 브리핑 롤링 카드"`

### Task 9: 일정 밀도 그래프 · 대시보드 배치

**Files:**
- Create: `src/renderer/lib/density.ts`, `src/renderer/views/full/calendar/DensityChart.tsx`
- Modify: `CalendarPage.tsx`(배치: 위 띠 자리 · 달력 + 오른쪽 열(주간 위 · 메일 아래) · 아래 스터디 | 그래프), `calendar.css`
- Test: `test/unit/density.test.ts`

**Interfaces:**
- Consumes: Task 5 `filterShown`, 선택 주 setter.
- Produces: `export interface WeekCount { monday: string; work: number; personal: number }` · `export function weekDensity(month: string, events: CalEvent[]): WeekCount[]` (그 달 화면의 주마다; 여러 날 일정은 걸친 주마다 1; 공휴일은 일정이 아니므로 안 셈).

- [ ] **Step 1: 실패하는 시험** — 킷 예시 일정(12-4 업무, 12-6 개인, 12-10 업무, 12-11 업무·개인, 12-18 업무, 12-19 개인, 12-24 업무, 12-26 개인, 12-31 업무)으로 `weekDensity('2026-12', …)` → `[{monday:'2026-11-30',work:1,personal:1},{…'2026-12-07',2,1},{…'2026-12-14',1,1},{…'2026-12-21',1,1},{…'2026-12-28',1,0}]`; 12-20~12-22 걸친 업무 일정 하나 → 3주·4주에 각각 +1; 끈 kind 는 호출 전 `filterShown` 으로 빠진다(그래프가 켠 쪽만).
- [ ] **Step 2:** → FAIL
- [ ] **Step 3: 구현** — 막대 높이는 **그 달 최대값** 기준 비율(최소 2%), 숫자는 막대 위 합계, 업무 칸 민트 + `#2f6b56` 테두리, 개인 칸 피치 + `#9a4a2c` 테두리 + 빗금, 값이 0인 칸은 그리지 않음, 범례 「■ 업무 ● 개인」, 막대 누르면 그 주 선택. 배치는 킷 그대로(1200px 미만이면 오른쪽 열이 달력 아래로, 아래 두 카드는 좁으면 세로로).
- [ ] **Step 4:** → PASS · `npm run package` · `npx playwright test test/e2e/dashboard.spec.ts test/e2e/calendar.spec.ts` PASS
- [ ] **Step 5:** `git commit -m "대시보드: 이번 달 일정 밀도 그래프 · 배치"`

### Task 10: 인사(시간대 · 날·철 · 날씨 · 클로버 한마디) · 뉴스 띠

**Files:**
- Create: `src/shared/news.ts`, `src/shared/greeting.ts`, `src/main/news/rss.ts`, `src/main/news/service.ts`, `src/main/weather/service.ts`, `src/renderer/views/full/calendar/HelloBand.tsx`
- Modify: IPC 세 곳 · `src/main/ipc.ts` · `src/main/index.ts`(fetch 주입 · 60분 타이머 · 키워드 바뀌면 바로 갱신) · `src/main/requestPolicy.ts`(머리말에 예외 한 줄) · `DESIGN.md` §5(바깥 요청 예외 두 개 — 뉴스·날씨 · 쓰기 폴더 `_private/mgmt/주간/`) · `DashboardSettings.tsx`(뉴스 키워드 절)
- Test: `test/unit/news.test.ts`, `test/unit/greeting.test.ts`, `test/unit/weather.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // src/shared/greeting.ts
  export interface WeatherNow { temp: number; code: number /* WMO */; max: number; min: number; rainProb: number; fetchedAt: string }
  export interface GreetingView { firstToday: boolean; weather: WeatherNow | null }
  export function greetingLine(hour: number, name: string, firstToday: boolean): string;
  export function dayLine(today: string, name: string, holidays: readonly { date: string; name: string }[]): string | null;
  export function weatherLabel(code: number): string; // '맑음'·'구름 조금'·'흐림'·'안개'·'비'·'눈'·'소나기'·'뇌우'
  export function weatherNudge(w: WeatherNow): string | null;
  export function cloverLine(today: string): string; // CLOVER_LINES[날짜 해시 % 30]
  export const CLOVER_LINES: readonly string[]; // 30개, 직접 쓴 문장
  // src/main/weather/service.ts
  export const WEATHER_URL: string; // 설계 §5.2 주소 그대로
  export function parseWeather(json: unknown, now: Date): WeatherNow | null;
  export class WeatherService { constructor(deps: { fetchText(url: string): Promise<string>; cacheFile: string; now(): Date; onChange(): void }); current(): WeatherNow | null; refresh(): Promise<void> }
  // src/shared/news.ts 이하
  export interface NewsItem { id: string /* sha256(link) 앞 16자 */; title: string; source: string; published: string /* ISO */ }
  export interface NewsView { items: NewsItem[]; fetchedAt?: string; problem?: string; noKeywords: boolean }
  export function newsUrl(keyword: string): string;
  export function parseRss(xml: string): Array<{ title: string; link: string; source: string; published: string }>;
  export function nextNewsHop(current: string, location: string | null): string | null; // https + news.google.com 만
  export class NewsService { constructor(deps: { keywords(): string[]; fetchText(url: string): Promise<string>; cacheFile: string; now(): Date; onChange(): void }); view(): NewsView; refresh(): Promise<void>; linkOf(id: string): string | null }
  ```
  IPC: `getGreeting(): Promise<GreetingView>` · `onGreetingChanged` · `getNews(): Promise<NewsView>` · `openNews(id: string): Promise<void>`(`linkOf` 가 https 일 때만 `openExternal`) · `onNewsChanged`.

- [ ] **Step 1: 실패하는 시험** — 인사: `greetingLine(3,'영욱',true)==='늦은 밤이에요, 영욱~ 무리하지 마요'`, `(5)`→`'좋은 아침이에요, 영욱~'`, `(9)`·`(10)`→`'굿모닝! 영욱~'`, `(11)`→`'점심은 챙겨 먹었어요, 영욱?'`, `(14)`→`'좋은 오후예요, 영욱~'`, `(17)`→`'오늘도 수고했어요, 영욱~'`, `(20)`·`(23)`→`'편안한 저녁 보내요, 영욱~'`, `(10,'영욱',false)`→`'다시 왔네요, 영욱~'`. `dayLine`: `'2026-12-25'`+공휴일 `{date:'2026-12-25',name:'기독탄신일'}` → `'기독탄신일이에요, 푹 쉬어요'`; `'2026-12-23'` 같은 표 → `'곧 기독탄신일이에요'`; `'2026-12-28'`(월, 공휴일 없음) → `'올해도 고생 많았어요'`(연말이 요일보다 앞); `'2027-01-04'` → `'새해 복 많이 받아요'`; `'2026-12-07'`(월) → `'이번 주도 천천히 가 봐요'`; `'2026-12-11'`(금) → `'한 주 버틴 영욱, 최고예요'`; `'2026-12-12'`(토) → `'쉬는 날엔 푹 쉬어요'`; `'2026-12-09'`(수) → null. `weatherNudge`: 눈(code 71)+강수 90 → `'눈 와요, 미끄럼 조심'`(눈이 비보다 앞); code 3 + rainProb 50 → `'우산 챙겨요'`; min -1 → `'따뜻하게 입어요'`; max 31 → `'더위 조심해요'`; code 0 → `'맑아요, 잠깐 바람 쐬어요'`; code 3, 비 10%, 5~12° → null. `CLOVER_LINES.length===30`, `cloverLine` 같은 날 같은 값 · 연속 30일 중 서로 다른 값 ≥ 20. 날씨: `WEATHER_URL` 이 설계 주소와 글자 하나까지 같다; `parseWeather`(Open-Meteo 응답 표본) → `{temp, code, max, min, rainProb}`; 모양이 틀리면 null; 서비스는 실패해도 마지막 캐시 유지, 캐시가 3시간보다 오래되면 `current()` null. 뉴스: `newsUrl('생성형 AI') === 'https://news.google.com/rss/search?q=%EC%83%9D%EC%84%B1%ED%98%95%20AI&hl=ko&gl=KR&ceid=KR:ko'`. `parseRss`: `<title><![CDATA[A &amp; <b>B</b> - 한국경제]]></title>`·`<source>한국경제</source>` → 제목 `'A & B'`(끝 「 - 언론사」 제거, 태그는 글자로만 남기지 않고 벗김), `<script>` 들어간 제목 → 태그 벗긴 글자; `pubDate` → ISO. 서비스: 키워드 두 개에서 같은 제목 → 한 번, 최신순, 30건 상한; 한 키워드 실패 → 나머지로 갱신 + `problem:'뉴스를 못 받았습니다'`(모두 실패면 캐시 유지); 키워드 0개 → `noKeywords:true`, 요청 0회; `linkOf` 는 `http://`·다른 호스트 링크면 null (Review Focus 5); 캐시 파일에서 다시 띄워도 view 가 같다. `nextNewsHop('https://news.google.com/rss/…','http://evil')` → null, `'/rss/x'` → `https://news.google.com/rss/x`.
- [ ] **Step 2:** → FAIL
- [ ] **Step 3: 구현** — main fetch 는 `fetchCalendarText`(index.ts) 와 같은 꼴: `redirect:'manual'`, hop 마다 `nextNewsHop`, 10초 `AbortSignal.timeout`, 응답을 2 MiB 까지만 읽음, 요청 머리에 이름·메일 없음(User-Agent 기본). XML 은 가벼운 정규식 파서(네이티브 금지). 날씨 fetch 는 `redirect:'error'` · 10초 · 256 KiB, 60분 타이머. 띠는 킷 `.hello`: 세잎 클로버 + `greetingLine(현재 시, 이름, firstToday)` + 작은 줄(`dayLine`, 없으면 날짜) + 날씨 칩(「서울 3° · 흐림」 + `weatherNudge`) + 뉴스 알약(언론 태그 · 제목 · 「N시간 전」 · ›), 8초 넘김·올리면 멈춤, 누르면 `openNews(id)`, 문제는 작게, 키워드 없으면 「설정에서 뉴스 키워드를 넣으세요」. 띠 아래 작은 글씨로 `cloverLine(today)`. 시간대 문구는 매 분 다시 계산.
- [ ] **Step 4:** → PASS, `npm run check` PASS
- [ ] **Step 5:** `git commit -m "대시보드: 인사(시간대·날·철·날씨·클로버 한마디) · 뉴스 띠"`

### Task 11: 코지 토큰 · Pretendard · 전 화면 적용

**Files:**
- Modify: `package.json`(`pretendard` 추가), `src/renderer/main.tsx`(IBM Plex import 4줄 → Pretendard 400·600·700 woff2 CSS), `src/renderer/styles/tokens.css`(Global Constraints 값; 기존 변수 이름은 유지하고 값을 바꾼 뒤 새 이름 추가), `src/renderer/styles/*.css`(어두운 테마 전제 값 치환), `src/main/index.ts`(창 `backgroundColor`·제목 막대 색)
- Test: `test/unit/tokens-contrast.test.ts`

**Interfaces:**
- Produces: `tokens.css` 의 `:root` 에 킷 이름 그대로 `--bg --surface --surface-2 --line --ink --ink-2 --ink-3 --mint --mint-ink --peach --peach-ink --butter --butter-ink --lav --lav-ink --sky --sky-ink --rose --rose-ink --clover --clover-deep --r-lg:20px --r-md:14px --r-sm:10px`, `--font: 'Pretendard', 'Malgun Gothic', sans-serif`, `color-scheme: light`.

- [ ] **Step 1: 실패하는 시험** — `tokens.css` 를 읽어 변수 값을 뽑고(정규식), 킷과 같은 짝 10개(바탕·본문 / 카드·본문 / 카드·보조 / 민트 / 피치 / 버터 / 라벤더 / 하늘 / 로즈 ≥ 4.5, 카드·흐린 ≥ 3)의 대비를 WCAG 식으로 계산해 단언. `--font` 첫 글꼴이 `'Pretendard'`.
- [ ] **Step 2:** → FAIL
- [ ] **Step 3: 구현** — `npm install pretendard`(소유자 승인된 유일한 새 의존성). 화면마다 킷 모양으로: 카드 `--surface` + 20px, 내비 민트 바탕, 단추 알약, 체크칸 클로버, 글자 ≥12px, 누름 영역 44px, `:focus-visible` 클로버 테두리. 사이드바·설정·메일·할 일까지. 이모지 금지 그대로.
- [ ] **Step 4:** → PASS · `npm run package` · `node scripts/shot.mjs --today 2026-12-10 --views sidebar,full,calendar,settings --out test-results/cozy` 로 찍어 화면마다 눈으로 확인(어두운 바탕 잔재·옅은 글씨 없음)
- [ ] **Step 5:** `git commit -m "코지 디자인: 토큰 · Pretendard · 전 화면 적용"`

### Task 12: 클로버 아이콘 · 규칙 문서 · 최종 검증

**Files:**
- Modify: `scripts/make-icon.ps1`(세잎클로버 — 킷 `#leaf` 경로 3장(-60°·60°·180°) + 줄기, 크림 둥근 바탕, 16~256 다중 크기), `assets/icon.ico`·`assets/icon.png`(다시 생성), `forge.config.ts`·`src/main/index.ts`(이미 아이콘을 쓰도록 되어 있음 — 미커밋 변경을 이 태스크에서 함께 커밋), `src/renderer/components/Icons.tsx`(클로버·업무딸깍·스터디·그래프·뉴스 선 아이콘), `CLAUDE.md` 규칙 7(「A 관제 스코프 시안」→「코지 · 클로버 — 설계 2026-12-02 §5.9 · `docs/design/cozy-kit.html`」), `DESIGN.md` §9(확정 디자인 · 글꼴 Pretendard), `scripts/shot.mjs`(`--views dashboard,tools` 추가)
- Test: `test/unit/shell-icons.test.ts`(아이콘 파일 존재·크기 목록), 전체 시험

- [ ] **Step 1:** 아이콘 스크립트 실행 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/make-icon.ps1 -OutDir assets` (이 PC 개발 스크립트 실행용, 앱 동작과 무관) → `assets/icon.ico` 안에 16·24·32·48·64·128·256 이 있는지 시험으로 확인
- [ ] **Step 2:** 문서 갱신(위 세 곳)
- [ ] **Step 3:** `npm run check` 전부 PASS · `npm run package` · `npm run e2e:only` 실패 목록이 착수 전 알려진 실패(main 기준) 이하 · `npm run test:mail` PASS
- [ ] **Step 4:** `node scripts/shot.mjs --today 2026-12-10 --views dashboard,tools,sidebar,settings --out test-results/final` — 대시보드·업무딸깍·사이드바·설정 사진을 소유자에게 보일 것으로 남김
- [ ] **Step 5:** `git commit -m "클로버 아이콘 · 디자인 규칙 문서 갱신 · 스크린샷"`
