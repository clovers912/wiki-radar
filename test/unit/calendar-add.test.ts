// 「달력에 올리기」 — 구글 입력 화면 주소(제목·날짜만) · 입력 검사 · IPC 경로
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => Promise<unknown>) => h.handlers.set(channel, fn),
    removeHandler: (channel: string) => h.handlers.delete(channel),
  },
  shell: { openExternal: async () => undefined },
}));

import holidaysJson from '../../config/holidays-kr.json';
import { googleAddUrl } from '../../src/shared/calendar';
import { checkAddInput } from '../../src/main/calendar/add';
import { IPC, type IpcReply } from '../../src/shared/ipc';
import { ReflectController, SnapshotService, registerIpc, type IpcDeps } from '../../src/main/ipc';
import { QueueStore } from '../../src/main/queue';
import { ReflectHistory } from '../../src/main/reflect';
import { VocSettingsStore } from '../../src/main/voc/settings';
import { MailSettingsStore, SentLog } from '../../src/main/mail/stores';

describe('googleAddUrl', () => {
  it('all-day url', () => {
    const u = new URL(googleAddUrl({ title: '보고서 제출', date: '2026-12-31' }));
    expect(u.origin + u.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(u.searchParams.get('action')).toBe('TEMPLATE');
    expect(u.searchParams.get('text')).toBe('보고서 제출');
    expect(u.searchParams.get('dates')).toBe('20261231/20270101');
    expect(u.searchParams.has('details')).toBe(false);
    expect([...u.searchParams.keys()].sort()).toEqual(['action', 'dates', 'text']);
  });

  it('title cleaned', () => {
    const a = new URL(googleAddUrl({ title: '첫줄\r\n둘째줄\n셋째', date: '2026-03-01' }));
    expect(a.searchParams.get('text')).toBe('첫줄 둘째줄 셋째');
    const b = new URL(googleAddUrl({ title: '가'.repeat(250), date: '2026-03-01' }));
    expect(b.searchParams.get('text')).toBe('가'.repeat(200));
    expect(b.searchParams.get('dates')).toBe('20260301/20260302');
  });
});

describe('checkAddInput', () => {
  it('빈 제목은 날짜만 여는 요청으로 받는다(대시보드 날짜 더블클릭·「+」)', () => {
    expect(checkAddInput('', '2026-12-31')).toEqual({ title: '', date: '2026-12-31' });
    expect(checkAddInput('   ', '2026-12-31')).toEqual({ title: '', date: '2026-12-31' });
    expect(checkAddInput('', 'nope')).toBeNull();
  });
  it('checkAddInput rejects', () => {
    expect(checkAddInput('제목', '2026-13-01')).toBeNull();
    expect(checkAddInput(5, '2026-12-31')).toBeNull();
    expect(checkAddInput('제목', 20261231)).toBeNull();
    expect(checkAddInput('제목', '2026-12-31')).toEqual({ title: '제목', date: '2026-12-31' });
  });
  it('checkAddInput shortens long titles by code points and drops lone surrogates', () => {
    expect(checkAddInput('가'.repeat(250), '2026-12-31')?.title).toBe('가'.repeat(200));
    const emoji = checkAddInput('😀'.repeat(250), '2026-12-31')?.title ?? '';
    expect(Array.from(emoji)).toHaveLength(200);
    expect(emoji.length).toBe(400);
    expect(checkAddInput('a\uD800b', '2026-12-31')?.title).toBe('ab');
    expect(checkAddInput('\uDC00', '2026-12-31')).toBeNull();
  });
});

describe('addToCalendar IPC', () => {
  let tmp: string;
  const opened: string[] = [];

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-caladd-'));
    const wikiRoot = path.join(tmp, 'wiki');
    fs.cpSync(path.resolve(__dirname, '../fixtures/wiki'), wikiRoot, { recursive: true });
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    h.handlers.clear();
    opened.length = 0;
    const snapshots = new SnapshotService({ wikiRoot, holidays: holidaysJson.holidays, getToday: () => '2026-09-23' });
    const queue = new QueueStore(path.join(tmp, 'data'));
    registerIpc({
      wikiRoot,
      snapshots,
      windows: { isAppContents: () => true, modeOf: () => 'full', isShown: () => true, setMode: () => undefined, togglePin: () => false, quit: () => undefined },
      getToday: () => '2026-09-23',
      refreshSnapshot: () => snapshots.refresh(),
      queue: () => queue,
      reflect: new ReflectController({
        wikiRoot,
        queue: () => queue,
        history: () => new ReflectHistory(path.join(tmp, 'data')),
        getClaudePath: () => ({ path: 'claude.exe', source: 'default', exists: false }),
      }),
      sentLog: () => new SentLog(path.join(tmp, 'data')),
      mailSettings: () => new MailSettingsStore(path.join(tmp, 'data')),
      getClaudePath: () => ({ path: 'claude.exe', source: 'default', exists: false }),
      env: { VITEST: '1' },
      voc: {} as unknown as IpcDeps['voc'],
      vocSettings: () => new VocSettingsStore(path.join(tmp, 'data')),
      openExternal: async (url: string) => {
        opened.push(url);
      },
    });
  });

  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  async function call(...args: unknown[]): Promise<IpcReply<void>> {
    const fn = h.handlers.get(IPC.addToCalendar);
    if (!fn) throw new Error('핸들러 없음');
    return (await fn({ sender: { id: 1 } }, ...args)) as IpcReply<void>;
  }

  it('addToCalendar opens google url', async () => {
    const r = await call('보고서 제출', '2026-12-31');
    expect(r.ok).toBe(true);
    expect(opened).toEqual([googleAddUrl({ title: '보고서 제출', date: '2026-12-31' })]);
  });

  it('addToCalendar refuses bad input without opening', async () => {
    expect((await call(5, '2026-12-31')).ok).toBe(false);
    expect((await call('제목', '2026-02-30')).ok).toBe(false);
    expect(opened).toEqual([]);
  });
});
