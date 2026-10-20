// 3단계 e2e: 맥락 리콜 · 변경 피드 · 판단 대기함 · 검색·미리보기(docs/stage3-contract.md).
// 테스트 사본의 임시 복사본 + 빈 데이터 폴더 + 가짜 활성 창(WIKI_RADAR_FAKE_WINDOW)으로 빌드된 앱을 띄운다.
// 실제 활성 창을 읽지 않고, 창 제목이 데이터 폴더·로그에 남지 않는지도 본다. 먼저 `npm run package`.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { FIXTURE_WIKI, closeApp, launchSandboxApp, treeDigest, watchLogs, windowByMode, type AppLogs, type WikiSandbox } from './app';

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

test.describe('3단계 — 인지', () => {
  let app: ElectronApplication;
  let sandbox: WikiSandbox;
  let logs: AppLogs;
  let sidebar: Page;
  const fixtureBefore = treeDigest(FIXTURE_WIKI);

  test.beforeAll(async () => {
    ({ app, sandbox } = await launchSandboxApp({ today: TODAY, fakeWindow: FAKE_WINDOW }));
    logs = watchLogs(app);
    sidebar = await windowByMode(app, 'sidebar');
  });

  test.afterAll(async () => {
    if (app) await closeApp(app);
    // 원본 테스트 사본은 바이트 단위로 그대로
    expect(treeDigest(FIXTURE_WIKI)).toEqual(fixtureBefore);
  });

  test('사이드바 "지금 작업" 패널에 앱·업체·열린 할 일', async () => {
    const panel = sidebar.getByTestId('context-panel');
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect(panel).toContainText('Excel');
    await expect(panel).toContainText('한결케미칼');
    await expect(panel).toContainText('열린 할 일');
  });

  test('첫 실행: 변경 0 · 판단 2(30일 넘은 항목은 보관)', async () => {
    await expect(sidebar.getByTestId('sb-status-feed')).toHaveAttribute('data-count', '0');
    await expect(sidebar.getByTestId('sb-status-pending')).toHaveAttribute('data-count', '2');
  });

  test('사본 문서를 고치면 변경 1, 변경 화면에 그 문서', async () => {
    fs.appendFileSync(sandbox.file('wiki/entities/서진화학.md'), '\n- e2e 로 덧붙인 줄\n', 'utf8');
    await expect(sidebar.getByTestId('sb-status-feed')).toHaveAttribute('data-count', '1', { timeout: 15_000 });
    await sidebar.getByTestId('sb-status-feed').click();
    const full = await windowByMode(app, 'full');
    await expect(full.getByTestId('full')).toHaveAttribute('data-page', 'feed');
    await expect(full.getByTestId('feed-list')).toContainText('서진화학');
  });

  test('판단을 결정하면 판단 1, 반영 대기 +1', async () => {
    const full = await windowByMode(app, 'full');
    const queueBefore = Number(await full.getByTestId('nav-queue').getAttribute('data-count'));
    await full.getByTestId('nav-pending').click();
    await expect(full.getByTestId('pending-detail')).toBeVisible();
    await full.getByTestId('pending-decision').fill('단가는 계약서 기준');
    await full.getByTestId('btn-decide').click();
    await expect(full.getByTestId('nav-pending')).toHaveAttribute('data-count', '1');
    await expect(full.getByTestId('nav-queue')).toHaveAttribute('data-count', String(queueBefore + 1));
    const queue = sandbox.readData<{ kind: string; note: string }[]>('queue.json') ?? [];
    expect(queue.some((q) => q.kind === 'decision' && q.note === '단가는 계약서 기준')).toBe(true);
  });

  test('검색 → 미리보기(Dataview 안내, 외부 링크는 링크가 아니다)', async () => {
    const full = await windowByMode(app, 'full');
    await full.getByTestId('nav-search').click();
    await full.getByTestId('search-input').fill('파이프라인');
    await full.getByTestId('search-results').locator('.hit-title', { hasText: '파이프라인 분석(3분기)' }).click();
    const preview = full.getByTestId('page-preview');
    await expect(preview).toContainText('자동 목록(Dataview) — Obsidian에서 보기');
    await expect(preview.locator('a[href^="http"]')).toHaveCount(0);
    // 위키링크로 다른 문서로 옮겨 간다
    await preview.locator('a.wikilink', { hasText: '서진' }).click();
    await expect(full.getByTestId('page-preview')).toHaveAttribute('data-path', 'wiki/entities/서진화학.md');
  });

  test('맥락 화면', async () => {
    const full = await windowByMode(app, 'full');
    await full.getByTestId('nav-context').click();
    await expect(full.getByTestId('context-view')).toContainText('한결케미칼');
    await expect(full.getByTestId('context-view')).toContainText('열린 할 일');
  });

  test('창 제목은 데이터 폴더·main 로그에 남지 않는다', async () => {
    for (const { file, text } of allFileTexts(sandbox.data)) {
      expect(text.includes(WINDOW_TITLE), file).toBe(false);
    }
    expect(logs.main.filter((l) => l.includes(WINDOW_TITLE))).toEqual([]);
    expect(logs.rendererErrors).toEqual([]);
  });
});
