// 3단계(포크) e2e: 맥락 리콜 · 판단 대기함 · 볼트 raw/mail 메일함(docs/stage3-contract.md §2·§4, 포크 통합 2026-10-21).
// 우리 위키 사본(test/fixtures/wiki-stage3)의 임시 복사본 + 빈 데이터 폴더 + 가짜 활성 창(WIKI_RADAR_FAKE_WINDOW)으로 빌드된 앱을 띄운다.
// 메일은 위키 사본의 raw/mail 에 그대로 둔다(IMAP 수집기가 볼트에 쌓는 모양). 실제 활성 창을 읽지 않고,
// 창 제목이 데이터 폴더·로그에 남지 않는지도 본다. 먼저 `npm run package`.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import {
  FIXTURE_WIKI_STAGE3,
  closeApp,
  createWikiSandbox,
  launchSandboxApp,
  treeDigest,
  watchLogs,
  windowByMode,
  type AppLogs,
  type WikiSandbox,
} from './app';
import { WIKI_MENU_ENABLED } from '../../src/shared/fork';

test.skip(!WIKI_MENU_ENABLED, '위키 메뉴·반영 대기열은 숨긴 판(src/shared/fork.ts WIKI_MENU_ENABLED)');

const TODAY = '2026-09-23';
const WINDOW_TITLE = '한결케미칼 견적.xlsx';
const FAKE_WINDOW = `EXCEL.EXE|${WINDOW_TITLE} - Excel`;

/** 폴더 안 모든 파일의 내용(하위 폴더 포함) */
function allFileTexts(dir: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  const walk = (abs: string) => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const p = path.join(abs, e.name);
      if (e.isDirectory()) walk(p);
      else out.push({ file: p, text: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}

test.describe.configure({ mode: 'serial' });

test.describe('3단계(포크) — 맥락·판단·볼트 메일', () => {
  let app: ElectronApplication;
  let sandbox: WikiSandbox;
  let logs: AppLogs;
  let sidebar: Page;
  const fixtureBefore = treeDigest(FIXTURE_WIKI_STAGE3);
  let rawBefore: Record<string, string>;

  test.beforeAll(async () => {
    sandbox = createWikiSandbox('wiki-radar-e2e-s3-', { fixture: FIXTURE_WIKI_STAGE3, mailInWiki: true });
    rawBefore = treeDigest(path.join(sandbox.wiki, 'raw'));
    ({ app } = await launchSandboxApp({ today: TODAY, sandbox, env: { WIKI_RADAR_FAKE_WINDOW: FAKE_WINDOW } }));
    logs = watchLogs(app);
    sidebar = await windowByMode(app, 'sidebar');
  });

  test.afterAll(async () => {
    if (app) await closeApp(app);
    // 원본 테스트 사본은 바이트 단위로 그대로
    expect(treeDigest(FIXTURE_WIKI_STAGE3)).toEqual(fixtureBefore);
  });

  test('사이드바 "지금 작업" 패널에 앱·업체·열린 할 일', async () => {
    const panel = sidebar.getByTestId('context-panel');
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect(panel).toContainText('Excel');
    await expect(panel).toContainText('한결케미칼');
    await expect(panel).toContainText('열린 할 일');
  });

  test('첫 실행: 판단 2(30일 넘은 항목은 보관)', async () => {
    await expect(sidebar.getByTestId('sb-status-pending')).toHaveAttribute('data-count', '2', { timeout: 15_000 });
  });

  test('판단을 결정하면 판단 1, 반영 대기 +1', async () => {
    await sidebar.getByTestId('sb-status-pending').click();
    const full = await windowByMode(app, 'full');
    await expect(full.getByTestId('full')).toHaveAttribute('data-page', 'pending');
    const queueBefore = Number(await full.getByTestId('nav-queue').getAttribute('data-count'));
    await expect(full.getByTestId('pending-detail')).toBeVisible();
    await full.getByTestId('pending-decision').fill('단가는 계약서 기준');
    await full.getByTestId('btn-decide').click();
    await expect(full.getByTestId('nav-pending')).toHaveAttribute('data-count', '1');
    await expect(full.getByTestId('nav-queue')).toHaveAttribute('data-count', String(queueBefore + 1));
    const queue = sandbox.readData<{ kind: string; note: string }[]>('queue.json') ?? [];
    expect(queue.some((q) => q.kind === 'decision' && q.note === '단가는 계약서 기준')).toBe(true);
  });

  test('맥락 화면: 관련 문서·열린 할 일·미리보기', async () => {
    const full = await windowByMode(app, 'full');
    await full.getByTestId('nav-context').click();
    const view = full.getByTestId('context-view');
    await expect(view).toContainText('한결케미칼');
    await expect(view).toContainText('열린 할 일');
    await expect(view.locator('.cv-preview')).toContainText('한결케미칼', { timeout: 15_000 });
  });

  test('볼트 raw/mail 의 메일이 메일함에 보이고, raw/ 는 그대로', async () => {
    const full = await windowByMode(app, 'full');
    await full.getByTestId('nav-mail').click();
    await expect(full.getByTestId('mail-thread-row').filter({ hasText: '통영공장 CMS 인벤토리' })).toHaveCount(1, { timeout: 30_000 });
    expect(treeDigest(path.join(sandbox.wiki, 'raw'))).toEqual(rawBefore);
  });

  test('창 제목은 데이터 폴더·main 로그에 남지 않는다', async () => {
    for (const { file, text } of allFileTexts(sandbox.data)) {
      expect(text.includes(WINDOW_TITLE), file).toBe(false);
    }
    expect(logs.main.filter((l) => l.includes(WINDOW_TITLE))).toEqual([]);
    expect(logs.rendererErrors).toEqual([]);
  });
});
