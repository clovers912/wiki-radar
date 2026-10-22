// ContextService(3단계 명세 §2) — 창 표본 → 맥락. 테스트 사본(읽기만)과 임시 데이터 폴더만 쓴다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import holidaysJson from '../../config/holidays-kr.json';
import type { ContextInfo } from '../../src/shared/types';
import { ContextService } from '../../src/main/context';
import { KnowledgeService } from '../../src/main/knowledge';
import { buildSnapshot } from '../../src/main/wiki/snapshot';

const FIXTURE = path.resolve(__dirname, '../fixtures/wiki-stage3');
const TODAY = '2026-09-23';
const temps: string[] = [];

afterEach(() => {
  for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function setup() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-radar-ctx-'));
  temps.push(dataDir);
  const knowledge = new KnowledgeService({ wikiRoot: FIXTURE, dataDir, getToday: () => TODAY, onChange: () => undefined });
  knowledge.rebuild();
  const snapshot = buildSnapshot({ wikiRoot: FIXTURE, today: TODAY, holidays: holidaysJson.holidays });
  const sent: (ContextInfo | null)[] = [];
  const ctx = new ContextService({ knowledge, snapshots: { current: () => snapshot }, wikiRoot: FIXTURE, onChange: (c) => sent.push(c) });
  ctx.recompute();
  return { ctx, sent, snapshot };
}

const win = (exe: string, title: string) => ({ hwnd: '1', pid: 4242, exe, title });

describe('ContextService', () => {
  it('업체 파일을 보면 그 엔티티와 열린 할 일', () => {
    const { ctx, sent, snapshot } = setup();
    ctx.setWindow(win('C:\\Program Files\\Microsoft Office\\EXCEL.EXE', '한결케미칼 견적.xlsx - Excel'));
    const info = ctx.current()!;
    expect(info.app).toBe('Excel');
    expect(info.title).toBe('한결케미칼 견적.xlsx');
    expect(info.docs[0].path).toBe('wiki/entities/한결케미칼.md');
    expect(info.company).toBe('한결케미칼');
    const expected = snapshot.tasks.filter((t) => t.company === '한결케미칼').map((t) => t.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(info.openTaskIds).toEqual(expected);
    expect(sent.at(-1)).toEqual(info);
  });

  it('메일함 이름(매핑)으로 적힌 할 일도 그 업체로 묶는다', () => {
    const { ctx, snapshot } = setup();
    ctx.setWindow(win('EXCEL.EXE', '해온정밀 HR.xlsx - Excel'));
    const ids = snapshot.tasks.filter((t) => t.company === '해온정밀' || t.company === '해온').map((t) => t.id);
    expect(ctx.current()!.openTaskIds).toEqual(ids);
  });

  it('일치가 없으면 null 로 알린다', () => {
    const { ctx, sent } = setup();
    ctx.setWindow(win('EXCEL.EXE', '한결케미칼 견적.xlsx - Excel'));
    ctx.setWindow(win('chrome.exe', '날씨 - Google Chrome'));
    expect(ctx.current()).toBeNull();
    expect(sent.at(-1)).toBeNull();
  });

  it('같은 결과면 다시 알리지 않는다', () => {
    const { ctx, sent } = setup();
    ctx.setWindow(win('EXCEL.EXE', '한결케미칼 견적.xlsx - Excel'));
    const n = sent.length;
    ctx.recompute();
    expect(sent.length).toBe(n);
  });

  it('1위가 업체가 아니면 company·할 일 없음', () => {
    const { ctx } = setup();
    ctx.setWindow(win('Code.exe', 'CMS 인벤토리 사용량 집계.md - x - Visual Studio Code'));
    const info = ctx.current()!;
    expect(info.docs[0].kind).toBe('topic');
    expect(info.company).toBeUndefined();
    expect(info.openTaskIds).toEqual([]);
  });

  it('창 제목을 로그에 찍지 않는다', () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const { ctx } = setup();
    ctx.setWindow(win('EXCEL.EXE', '비밀 한결케미칼 견적.xlsx - Excel'));
    ctx.setWindow(win('EXCEL.EXE', '비밀 아무것도 아님.xlsx - Excel'));
    for (const spy of spies) {
      for (const call of spy.mock.calls) expect(call.map(String).join(' ')).not.toContain('비밀');
    }
  });
});
