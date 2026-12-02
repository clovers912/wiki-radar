// 코지 대시보드(포크 — 설계 2026-12-02) e2e: 시험 모드 앱 + 사본 위키 복사본, 오늘 2026-12-10(목).
// 주간 할 일 추가·완료(주간 파일이 생기고 할 일 화면엔 안 잡힘) · 날짜 한 번 누르기 = 주 고르기 · 업무/개인 켜고 끄기 기억 ·
// 위키 메뉴 숨김 · 인사 띠 · 업무딸깍 화면. 바깥(뉴스·날씨)에는 나가지 않는다(시험 모드 차단). 먼저 `npm run package`.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { CALENDAR_ENABLED, WIKI_MENU_ENABLED } from '../../src/shared/fork';
import { closeApp, launchSandboxApp, windowByMode, windowVisibility, type WikiSandbox } from './app';

const TODAY = '2026-12-10';
const WEEK_FILE = '_private/mgmt/주간/2026-12-2주.md';

test.describe.configure({ mode: 'serial' });
test.skip(!CALENDAR_ENABLED, '대시보드는 포크 전용(src/shared/fork.ts)');

test.describe('대시보드 — 주간 할 일 · 주 고르기 · 켜고 끄기 · 메뉴', () => {
  let app: ElectronApplication;
  let sandbox: WikiSandbox;
  let full: Page;

  test.beforeAll(async () => {
    ({ app, sandbox } = await launchSandboxApp({ today: TODAY }));
    const sidebar = await windowByMode(app, 'sidebar');
    await sidebar.getByTestId('btn-full').click();
    await expect.poll(() => windowVisibility(app)).toEqual({ sidebar: false, full: true });
    full = await windowByMode(app, 'full');
  });

  test.afterAll(async () => {
    if (app) await closeApp(app);
  });

  test('첫 화면은 대시보드 — 인사 띠 · 이번 주 패널', async () => {
    await expect(full.getByTestId('dashboard-page')).toBeVisible();
    await expect(full.getByTestId('nav-calendar')).toContainText('대시보드');
    await expect(full.getByTestId('hello-greeting')).toContainText('영욱');
    await expect(full.getByTestId('hello-clover')).not.toBeEmpty();
    await expect(full.getByTestId('weekly-panel')).toHaveAttribute('data-monday', '2026-12-07');
    await expect(full.locator('#weekly-title')).toContainText('12월 2주차');
  });

  test('글꼴: 인사 큰 글씨는 내장 주아체, 본문은 내장 Pretendard(맑은 고딕으로 떨어지지 않음)', async () => {
    const r = await full.evaluate(async () => {
      await document.fonts.ready;
      const big = document.querySelector('[data-testid="hello-greeting"]') as HTMLElement;
      const used = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family}:${f.weight}`);
      return {
        family: getComputedStyle(big).fontFamily,
        weight: getComputedStyle(big).fontWeight,
        jua: document.fonts.check(`400 24px Jua`, '좋은 오후예요'),
        bold: document.fonts.check(`700 22px Pretendard`, '좋은 오후예요'),
        regular: document.fonts.check(`400 14px Pretendard`, '이번 주'),
        used,
      };
    });
    expect(r.family).toMatch(/^"?Jua/);
    expect(r.jua).toBe(true);
    expect(r.used.some((u) => /^Jua:/i.test(u))).toBe(true);
    expect(r.bold).toBe(true);
    expect(r.regular).toBe(true);
    expect(r.used.some((u) => /Pretendard:(700|bold)/i.test(u))).toBe(true);
  });

  test('할 일 추가 → 주간 파일 생김 · 체크 → 완료 · 할 일 화면엔 없음', async () => {
    const input = full.getByTestId('weekly-add');
    await input.fill('원고 확정');
    await input.press('Enter');
    await expect(full.getByTestId('weekly-item')).toHaveCount(1);
    await expect(full.getByTestId('weekly-item')).toContainText('원고 확정');
    await expect.poll(() => (fs.existsSync(sandbox.file(WEEK_FILE)) ? fs.readFileSync(sandbox.file(WEEK_FILE), 'utf8') : '')).toContain('- [ ] 원고 확정');
    await full.getByTestId('weekly-item').locator('input[type="checkbox"]').check();
    await expect(full.getByTestId('weekly-item')).toHaveAttribute('data-done', 'true');
    await expect.poll(() => fs.readFileSync(sandbox.file(WEEK_FILE), 'utf8')).toContain('- [x] 원고 확정');
    await full.getByTestId('nav-tasks').click();
    await expect(full.getByTestId('full')).toHaveAttribute('data-page', 'tasks');
    await expect(full.getByText('원고 확정')).toHaveCount(0);
    await full.getByTestId('nav-calendar').click();
  });

  test('날짜 한 번 누르기 = 그 주 고르기 · 이번 주로', async () => {
    await full.locator('[data-testid="cal-day"][data-date="2026-12-16"]').click({ position: { x: 10, y: 60 } });
    await expect(full.getByTestId('weekly-panel')).toHaveAttribute('data-monday', '2026-12-14');
    await expect(full.locator('#weekly-title')).toContainText('12월 3주차');
    // 일요일부터인 달력에서도 고른 주는 월~일 칸(12/14~12/20)만 칠한다
    await expect(full.locator('[data-testid="cal-day"][data-selweek="true"]')).toHaveCount(7);
    await expect(full.locator('[data-testid="cal-day"][data-selweek="true"]').first()).toHaveAttribute('data-date', '2026-12-14');
    await expect(full.locator('[data-testid="cal-wd-first"], .cal-wd').first()).toHaveText('일');
    await full.getByTestId('weekly-this-week').click();
    await expect(full.getByTestId('weekly-panel')).toHaveAttribute('data-monday', '2026-12-07');
  });

  test('날짜 두 번 누르기 · 「+」 → 구글 캘린더 입력 화면(그 날짜, 제목 비움)', async () => {
    const log = path.join(sandbox.data, 'open-log.jsonl');
    const opened = (): string => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
    await full.locator('[data-testid="cal-day"][data-date="2026-12-22"]').dblclick({ position: { x: 10, y: 60 } });
    await expect.poll(opened).toContain('calendar.google.com/calendar/render?action=TEMPLATE&text=&dates=20261222/20261223');
    await expect(full.getByTestId('cal-error')).toHaveCount(0);
    await full.locator('[data-testid="cal-day"][data-date="2026-12-23"]').hover();
    await full.locator('[data-testid="cal-day"][data-date="2026-12-23"]').getByTestId('cal-add').click();
    await expect.poll(opened).toContain('dates=20261223/20261224');
  });

  test('업무 끄기 → 버튼 눌림 꺼짐 · 다시 켜기', async () => {
    const work = full.getByTestId('cal-toggle-work');
    await expect(work).toHaveAttribute('aria-pressed', 'true');
    await work.click();
    await expect(work).toHaveAttribute('aria-pressed', 'false');
    await expect(full.locator('[data-testid="cal-event"][data-kind="work"]')).toHaveCount(0);
    await work.click();
    await expect(work).toHaveAttribute('aria-pressed', 'true');
  });

  test('메뉴: 위키 묶음 · 반영 대기 숨김, 업무딸깍 있음', async () => {
    test.skip(WIKI_MENU_ENABLED, '위키 메뉴를 켠 판');
    for (const id of ['nav-search', 'nav-changes', 'nav-pending', 'nav-context', 'nav-queue']) {
      await expect(full.getByTestId(id)).toHaveCount(0);
    }
    await full.getByTestId('nav-tools').click();
    await expect(full.getByTestId('tools-page')).toBeVisible();
    // 시험 모드는 툴을 시드하지 않는다
    await expect(full.getByTestId('tools-empty')).toBeVisible();
  });
});
