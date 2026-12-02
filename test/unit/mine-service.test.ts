// 메일 현황 — 보이는 규칙(설계 §5.6) · 확인함 영속 · mine.json 없음 · 인자 검사. 오늘 2026-12-14.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MineService, checkDismissKey, mineDataDir, parseMineItem } from '../../src/main/mine/service';
import type { Task } from '../../src/shared/types';

const TODAY = '2026-12-14';
const dirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-mine-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) fs.rmSync(dirs.pop() as string, { recursive: true, force: true });
});

function item(over: Record<string, unknown>): Record<string, unknown> {
  return { key: 'req:a', kind: 'request', mail: 'raw/mail/x.md', subject: '요청', from: '김', date: '2026-12-12', replied: false, ...over };
}
function setup(items: Record<string, unknown>[], tasks: Partial<Task>[] = [], generated = '2026-12-14T09:00:00') {
  const root = tmp();
  const collectorDir = path.join(root, 'mail');
  fs.mkdirSync(collectorDir);
  fs.writeFileSync(path.join(collectorDir, 'mine.json'), JSON.stringify({ version: 1, generated, items }));
  const stateFile = path.join(root, 'app', 'mine-dismissed.json');
  fs.mkdirSync(path.dirname(stateFile));
  const make = () => new MineService({ collectorDir, stateFile, tasks: () => tasks as Task[], today: () => TODAY, now: () => new Date(2026, 11, 14, 12, 0) });
  return { svc: make(), make, collectorDir };
}
const keys = (s: MineService) => s.list().map((i) => i.key);

describe('MineService', () => {
  it('replied request hidden', () => {
    const { svc } = setup([item({ key: 'req:a', replied: true }), item({ key: 'req:b' })]);
    expect(keys(svc)).toEqual(['req:b']);
  });
  it('overdue kept seven days', () => {
    const { svc } = setup([item({ key: 'req:in', due: '2026-12-07' }), item({ key: 'req:out', due: '2026-12-06' })]);
    expect(svc.list().map((i) => [i.key, i.overdue])).toEqual([['req:in', true]]);
  });
  it('no due uses mail date', () => {
    const { svc } = setup([item({ key: 'req:in', date: '2026-12-07' }), item({ key: 'req:out', date: '2026-12-06' })]);
    expect(keys(svc)).toEqual(['req:in']);
  });
  it('future due older mail', () => {
    const { svc } = setup([item({ date: '2026-11-20', due: '2026-12-20' })]);
    expect(svc.list()[0].overdue).toBe(false);
  });
  it('brief keeps text, request does not', () => {
    const { svc } = setup([item({ key: 'brief:DF-1', kind: 'brief', text: '원문 한 줄', due: '2026-12-15' }), item({ key: 'req:z', text: '본문' })]);
    const m = new Map(svc.list().map((i) => [i.key, i]));
    expect(m.get('brief:DF-1')?.text).toBe('원문 한 줄');
    expect(m.get('req:z')?.text).toBeUndefined();
  });
  it('dismiss persists', () => {
    const { svc, make } = setup([item({ key: 'brief:DF-040', kind: 'brief', text: 't' }), item({ key: 'req:keep' })]);
    expect(svc.dismiss('brief:DF-040').map((i) => i.key)).toEqual(['req:keep']);
    expect(keys(make())).toEqual(['req:keep']);
  });
  it('reply from tasks', () => {
    const { svc } = setup(
      [],
      [
        { id: 'c:1', title: '회신: 견적 문의', status: 'open', mail: 'raw/mail/a.md', opened: '2026-12-10' },
        { id: 'c:2', title: '회신: 오래됨', status: 'open', mail: 'raw/mail/b.md', opened: '2026-12-01' },
        { id: 'c:3', title: '회신: 끝남', status: 'done', mail: 'raw/mail/c.md', opened: '2026-12-10' },
        { id: 'c:4', title: '다른 일', status: 'open', mail: 'raw/mail/d.md', opened: '2026-12-10' },
      ],
    );
    expect(svc.list().map((i) => [i.key, i.kind, i.subject])).toEqual([['reply:c:1', 'reply', '견적 문의']]);
  });
  it('missing mine.json', () => {
    const { svc, collectorDir } = setup([], [{ id: 'c:1', title: '회신: x', status: 'open', mail: 'm', opened: '2026-12-13' }]);
    fs.rmSync(path.join(collectorDir, 'mine.json'));
    expect(keys(svc)).toEqual(['reply:c:1']);
    expect(svc.stale()).toBe(false);
  });
  it('drops malformed items and survives broken json', () => {
    const { svc, collectorDir } = setup([item({ key: 'req:ok' }), item({ key: 'bad:1' }), item({ date: 'x' }), 5 as never]);
    expect(keys(svc)).toEqual(['req:ok']);
    fs.writeFileSync(path.join(collectorDir, 'mine.json'), '{oops');
    expect(keys(svc)).toEqual([]);
  });
  it('sorts overdue first, then due, then newer date', () => {
    const { svc } = setup([
      item({ key: 'req:nodue', date: '2026-12-13' }),
      item({ key: 'req:later', due: '2026-12-20' }),
      item({ key: 'req:over', due: '2026-12-10' }),
      item({ key: 'req:soon', due: '2026-12-15' }),
    ]);
    expect(keys(svc)).toEqual(['req:over', 'req:soon', 'req:later', 'req:nodue']);
  });
  it('stale when generated over 24h', () => {
    expect(setup([], [], '2026-12-13T08:00:00').svc.stale()).toBe(true);
    expect(setup([], [], '2026-12-14T08:00:00').svc.stale()).toBe(false);
  });
  it('bad dismiss key', () => {
    expect(checkDismissKey('x'.repeat(301))).toBeNull();
    expect(checkDismissKey('other:1')).toBeNull();
    expect(checkDismissKey('reply:c:1')).toBeNull();
    expect(checkDismissKey('req:a')).toBe('req:a');
    expect(() => setup([]).svc.dismiss('other:1')).toThrow();
    expect(parseMineItem(null)).toBeNull();
  });
  it('dismissed item returns when its due changes, stays hidden when same', () => {
    const { svc, collectorDir, make } = setup([item({ key: 'req:d', due: '2026-12-20' })]);
    expect(svc.dismiss('req:d')).toEqual([]);
    expect(keys(make())).toEqual([]);
    fs.writeFileSync(path.join(collectorDir, 'mine.json'), JSON.stringify({ version: 1, generated: '2026-12-14T09:00:00', items: [item({ key: 'req:d', due: '2026-12-24' })] }));
    expect(keys(make())).toEqual(['req:d']);
    fs.writeFileSync(path.join(collectorDir, 'mine.json'), JSON.stringify({ version: 1, generated: '2026-12-14T09:00:00', items: [item({ key: 'req:d', due: '2026-12-20' })] }));
    expect(keys(make())).toEqual([]);
  });
  it('old plain dismissed key hides regardless of due', () => {
    const { collectorDir, make } = setup([item({ key: 'req:o', due: '2026-12-20' })]);
    void collectorDir;
    const s = make();
    fs.writeFileSync((s as unknown as { d: { stateFile: string } }).d.stateFile, JSON.stringify({ version: 1, keys: ['req:o'] }));
    expect(keys(s)).toEqual([]);
  });
  it('a 300-char key still parses', () => {
    const key = 'brief:' + 'k'.repeat(294);
    expect(parseMineItem(item({ key, kind: 'brief' }))?.key).toBe(key);
  });
  it('test mode defaults to a folder under data dir, not LOCALAPPDATA', () => {
    expect(mineDataDir({ LOCALAPPDATA: 'C:\L' }, 'D:\data')).toBe(path.join('D:\data', 'mail-data'));
    expect(mineDataDir({ WIKI_RADAR_MAIL_DATA: 'E:\m' }, 'D:\data')).toBe('E:\m');
  });
  it('mineDataDir follows collector rule', () => {
    expect(mineDataDir({ WIKI_RADAR_MAIL_DATA: 'D:\m' })).toBe('D:\m');
    expect(mineDataDir({ LOCALAPPDATA: 'C:\L' })).toBe(path.join('C:\L', 'wiki-radar-mail'));
  });
});
