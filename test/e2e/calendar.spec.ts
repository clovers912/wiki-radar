// 달력(포크 — 설계 §5.3) e2e: 시험 모드 앱 + 가짜 iCal 서버(127.0.0.1, test/fixtures/fake-ics-server.mjs).
// 설정 › 달력에 두 주소 저장 → 풀스크린 첫 화면이 달력, 오늘 2026-12-14 의 12-16 칸에 「[법정필수] 촬영」, 12-19 칸에 「+N」,
// 사이드바 다가오는 일정에 「[법정필수] 촬영」. 저장한 주소는 화면·데이터 폴더의 평문 파일·로그에 남지 않는다. 먼저 `npm run package`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { CALENDAR_ENABLED } from '../../src/shared/fork';
import { PROJECT_ROOT, closeApp, createWikiSandbox, launchSandboxApp, userDataDirOf, watchLogs, windowByMode, windowVisibility, type AppLogs, type WikiSandbox } from './app';

const TODAY = '2026-12-14';
const SHOOT = '[법정필수] 촬영';

interface FakeIcs {
  port: number;
  url(name: 'work' | 'personal'): string;
  requests: string[];
  close(): Promise<void>;
}

/** 폴더 안 모든 파일의 내용(하위 폴더 포함, 바이너리는 latin1 로 · 잠긴 파일은 빼고) */
function allFileTexts(dir: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  const walk = (abs: string) => {
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const p = path.join(abs, e.name);
      if (e.isDirectory()) walk(p);
      else {
        try {
          out.push({ file: p, text: fs.readFileSync(p, 'latin1') });
        } catch {
          // 떠 있는 Chromium 이 잠근 파일(쿠키·캐시 DB 등)은 건너뛴다
        }
      }
    }
  };
  walk(dir);
  return out;
}

test.describe.configure({ mode: 'serial' });
test.skip(!CALENDAR_ENABLED, '달력은 포크 전용(src/shared/fork.ts)');

test.describe('달력 — 한 달 화면 · 설정 · 사이드바', () => {
  let app: ElectronApplication;
  let sandbox: WikiSandbox;
  let logs: AppLogs;
  let sidebar: Page;
  let full: Page;
  let ics: FakeIcs;

  test.beforeAll(async () => {
    const mod = (await import(pathToFileURL(path.join(PROJECT_ROOT, 'test', 'fixtures', 'fake-ics-server.mjs')).href)) as {
      startFakeIcs(): Promise<FakeIcs>;
    };
    ics = await mod.startFakeIcs();
    ({ app, sandbox } = await launchSandboxApp({ today: TODAY }));
    logs = watchLogs(app);
    sidebar = await windowByMode(app, 'sidebar');
  });

  test.afterAll(async () => {
    if (app) await closeApp(app);
    if (ics) await ics.close();
  });

  test('풀스크린 첫 화면은 달력 — 주소가 없으면 설정 안내', async () => {
    await sidebar.getByTestId('btn-full').click();
    await expect.poll(() => windowVisibility(app)).toEqual({ sidebar: false, full: true });
    full = await windowByMode(app, 'full');
    await expect(full.getByTestId('full')).toHaveAttribute('data-page', 'calendar');
    await expect(full.getByTestId('nav-calendar')).toHaveAttribute('aria-current', 'page');
    await expect(full.getByTestId('calendar-page')).toHaveAttribute('data-month', '2026-12');
    await expect(full.locator('#cal-title')).toHaveText('2026년 12월');
    await expect(full.getByTestId('cal-empty')).toContainText('설정 › 달력에서 비공개 주소를 넣으세요');
    await expect(full.locator('[data-testid="cal-day"][data-today="true"]')).toHaveAttribute('data-date', TODAY);
  });

  test('설정 › 달력에 두 주소를 저장하면 「저장됨」만 보이고 주소는 다시 보이지 않는다', async () => {
    await full.getByTestId('cal-open-settings').click();
    await expect(full.getByTestId('settings-view')).toHaveAttribute('data-tab', 'calendar');
    const panel = full.getByTestId('settings-calendar');
    await expect(panel).toContainText('iCal 형식의 비공개 주소');
    for (const kind of ['work', 'personal'] as const) {
      const field = full.getByTestId(`cal-url-${kind}`);
      await expect(field).toHaveAttribute('data-saved', 'false');
      await field.getByTestId('cal-url-change').click();
      const input = field.getByTestId('cal-url-input');
      await expect(input).toHaveAttribute('type', 'password');
      await input.fill(ics.url(kind));
      await field.getByTestId('cal-url-save').click();
      await expect(field).toHaveAttribute('data-saved', 'true', { timeout: 15_000 });
      await expect(field.getByTestId('cal-url-input')).toHaveCount(0);
    }
    // https 가 아닌 주소(시험 모드의 루프백 밖)는 main 이 거절한다 — 문장에 주소가 실리지 않는다
    const work = full.getByTestId('cal-url-work');
    await work.getByTestId('cal-url-change').click();
    await work.getByTestId('cal-url-input').fill('http://example.com/secret-path.ics');
    await work.getByTestId('cal-url-save').click();
    await expect(work.getByTestId('cal-url-problem')).toContainText('https://');
    await expect(work.getByTestId('cal-url-problem')).not.toContainText('secret-path');
    // 칸마다 초안 — 업무 칸에 적어 둔 채 개인 칸을 열어도 업무 입력이 남는다
    const personal = full.getByTestId('cal-url-personal');
    await personal.getByTestId('cal-url-change').click();
    await expect(work.getByTestId('cal-url-input')).toHaveValue('http://example.com/secret-path.ics');
    await personal.getByTestId('cal-url-cancel').click();
    await work.getByTestId('cal-url-cancel').click();
    await expect(work).toHaveAttribute('data-saved', 'true');
    const text = await full.locator('body').innerText();
    expect(text).not.toContain(`127.0.0.1:${ics.port}`);
  });

  test('달력: 12-16 칸에 촬영, 12-19 칸에 +N — 누르면 그날 목록', async () => {
    await full.getByTestId('nav-calendar').click();
    await expect(full.getByTestId('full')).toHaveAttribute('data-page', 'calendar');
    await expect(full.getByTestId('cal-empty')).toHaveCount(0);
    const d16 = full.locator('[data-testid="cal-day"][data-date="2026-12-16"]');
    await expect(d16.getByTestId('cal-event').filter({ hasText: SHOOT })).toHaveCount(1, { timeout: 15_000 });
    await expect(d16.getByTestId('cal-event').filter({ hasText: SHOOT })).toHaveAttribute('data-kind', 'work');
    const d19 = full.locator('[data-testid="cal-day"][data-date="2026-12-19"]');
    await expect(d19.getByTestId('cal-event')).toHaveCount(3);
    await expect(d19.getByTestId('cal-more')).toHaveText('+3');
    await d19.getByTestId('cal-more').click();
    await expect(full.getByTestId('cal-dayopen')).toHaveAttribute('data-date', '2026-12-19');
    await expect(full.getByTestId('cal-dayopen').getByTestId('cal-event')).toHaveCount(6);
    // 여러 날 일정은 다음 달로 넘어가도 칸마다
    await full.getByTestId('cal-next').click();
    await expect(full.locator('#cal-title')).toHaveText('2027년 1월');
    // 펼친 그날 목록은 다른 달로 따라가지 않는다
    await expect(full.getByTestId('cal-dayopen')).toHaveCount(0);
    await expect(full.locator('[data-testid="cal-day"][data-date="2027-01-02"]').getByTestId('cal-event').filter({ hasText: '연말 마감 주간' })).toHaveCount(1);
    await full.getByTestId('cal-today').click();
    await expect(full.locator('#cal-title')).toHaveText('2026년 12월');
    expect(logs.rendererErrors).toEqual([]);
  });

  test('사이드바 다가오는 일정에 촬영', async () => {
    await full.getByTestId('btn-sidebar').click();
    await expect.poll(async () => (await windowVisibility(app)).sidebar).toBe(true);
    const box = sidebar.getByTestId('sb-upcoming');
    await expect(box.getByTestId('sb-upcoming-row').filter({ hasText: SHOOT })).toHaveCount(1, { timeout: 15_000 });
    await expect(box.getByTestId('sb-upcoming-row')).toHaveCount(5);
    await expect(box.getByTestId('sb-upcoming-row').first()).toContainText('12/16');
    // 누르면 풀스크린 달력
    await box.getByTestId('sb-upcoming-row').first().click();
    await expect.poll(() => windowVisibility(app)).toEqual({ sidebar: false, full: true });
    await expect(full.getByTestId('full')).toHaveAttribute('data-page', 'calendar');
  });

  test('주소는 데이터 폴더의 평문 파일 · 로그에 남지 않는다', async () => {
    const needle = `127.0.0.1:${ics.port}`;
    const dirs = [sandbox.data, userDataDirOf(app)].filter((d): d is string => !!d);
    const leaks = dirs.flatMap(allFileTexts).filter((f) => f.text.includes(needle)).map((f) => f.file);
    expect(leaks).toEqual([]);
    expect([...logs.main, ...logs.renderer].filter((l) => l.includes(needle))).toEqual([]);
    expect(ics.requests.filter((r) => r.startsWith('GET /work.ics')).length).toBeGreaterThan(0);
  });
});

test.describe('달력 — 메일 현황(내 몫 · 회신 대기)', () => {
  let mailData: string;
  let sandbox: WikiSandbox;
  let app: ElectronApplication | undefined;

  const mineJson = {
    version: 1,
    generated: '2020-01-01T00:00:00',
    items: [
      { key: 'req:aaa', kind: 'request', mail: 'raw/mail/x/2026-12-12_a.md', subject: '견적서 제출 요청', from: '김팀장', date: '2026-12-12', due: '2026-12-18', replied: false },
      { key: 'brief:DF-040', kind: 'brief', word: 'KGESA', mail: 'raw/mail/x/2026-12-13_b.md', subject: 'KGESA 데일리', from: '박', date: '2026-12-13', text: 'DF-040 검수 요청드립니다', replied: false },
      { key: 'req:old', kind: 'request', mail: 'raw/mail/x/old.md', subject: '아주 오래된 요청', from: '이', date: '2026-10-01', replied: false },
      { key: 'req:done', kind: 'request', mail: 'raw/mail/x/done.md', subject: '이미 회신한 요청', from: '이', date: '2026-12-12', replied: true },
    ],
  };

  const launch = async (): Promise<Page> => {
    ({ app } = await launchSandboxApp({ today: TODAY, sandbox, disposeOnClose: false, env: { WIKI_RADAR_MAIL_DATA: mailData } }));
    const sb = await windowByMode(app, 'sidebar');
    await sb.getByTestId('btn-full').click();
    const full = await windowByMode(app, 'full');
    await expect(full.getByTestId('full')).toHaveAttribute('data-page', 'calendar');
    return full;
  };

  test.beforeAll(() => {
    mailData = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-mine-e2e-'));
    fs.writeFileSync(path.join(mailData, 'mine.json'), JSON.stringify(mineJson), 'utf8');
    sandbox = createWikiSandbox();
  });

  test.afterAll(async () => {
    if (app) await closeApp(app);
    sandbox?.dispose();
    fs.rmSync(mailData, { recursive: true, force: true });
  });

  test('요청 1 · 브리핑 1만 보이고, 「확인함」 뒤 앱을 다시 띄워도 브리핑이 없다', async () => {
    let full = await launch();
    const panel = full.getByTestId('mine-panel');
    await expect(panel.getByTestId('mine-row')).toHaveCount(2, { timeout: 15_000 });
    await expect(panel.locator('[data-kind="request"]')).toContainText('견적서 제출 요청');
    await expect(panel.locator('[data-kind="request"]')).toContainText('기한 12/18');
    await expect(panel.locator('[data-kind="brief"]').getByTestId('mine-text')).toHaveText('DF-040 검수 요청드립니다');
    await expect(panel.getByTestId('mine-stale')).toContainText('하루 넘게');
    await panel.locator('[data-key="brief:DF-040"]').getByTestId('mine-ack').click();
    await expect(panel.getByTestId('mine-row')).toHaveCount(1);
    await expect(panel.locator('[data-kind="brief"]')).toHaveCount(0);
    await closeApp(app as ElectronApplication);
    app = undefined;

    full = await launch();
    await expect(full.getByTestId('mine-panel').getByTestId('mine-row')).toHaveCount(1, { timeout: 15_000 });
    await expect(full.getByTestId('mine-panel').locator('[data-kind="brief"]')).toHaveCount(0);
    // 수집기 원장은 앱이 건드리지 않는다
    expect(JSON.parse(fs.readFileSync(path.join(mailData, 'mine.json'), 'utf8'))).toEqual(mineJson);
  });
});
