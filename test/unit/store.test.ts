// 3단계 데이터 파일(seen.json·pending.json) — 임시 폴더에서만.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PendingStore, SeenStore, loadJsonObject } from '../../src/main/store';

const temps: string[] = [];
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiki-radar-store-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('loadJsonObject', () => {
  it('없는 파일은 빈 값, existed false', () => {
    const r = loadJsonObject(path.join(tempDir(), 'x.json'), () => ({}));
    expect(r).toEqual({ value: {}, existed: false });
  });

  it('배열이면 깨진 것으로 본다', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'x.json'), '[1]', 'utf8');
    const r = loadJsonObject(path.join(dir, 'x.json'), () => ({}));
    expect(r.existed).toBe(false);
    expect(r.warning).toBeTruthy();
  });
});

describe('SeenStore', () => {
  it('파일이 없으면 첫 실행', () => {
    const s = new SeenStore(tempDir());
    expect(s.firstRun).toBe(true);
    expect(s.get()).toEqual({});
  });

  it('기록하면 다음 실행에 남는다', () => {
    const dir = tempDir();
    const a = new SeenStore(dir);
    a.set({ 'wiki/a.md': 'h1', 'wiki/b.md': 'h2' });
    a.remove(['wiki/b.md']);
    const b = new SeenStore(dir);
    expect(b.firstRun).toBe(false);
    expect(b.get()).toEqual({ 'wiki/a.md': 'h1' });
  });

  it('문자열이 아닌 값은 버린다', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'seen.json'), JSON.stringify({ 'wiki/a.md': 'h', 'wiki/b.md': 3 }), 'utf8');
    expect(new SeenStore(dir).get()).toEqual({ 'wiki/a.md': 'h' });
  });

  it('깨진 파일은 옆으로 옮겨 보존하고 첫 실행처럼 시작한다', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'seen.json'), '{깨짐', 'utf8');
    let s: SeenStore | undefined;
    expect(() => {
      s = new SeenStore(dir);
    }).not.toThrow();
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('seen.json.broken-'));
    expect(kept).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, kept[0]), 'utf8')).toBe('{깨짐');
    expect(s!.warning).toBeTruthy();
    expect(s!.firstRun).toBe(true);
    expect(s!.get()).toEqual({});
  });
});

describe('PendingStore', () => {
  it('파일이 없으면 첫 실행', () => {
    const s = new PendingStore(tempDir());
    expect(s.firstRun).toBe(true);
    expect(s.get()).toEqual({});
  });

  it('기록·지우기가 다음 실행에 남는다', () => {
    const dir = tempDir();
    const a = new PendingStore(dir);
    a.put('2026-09-22-aaaaaaaaaa', { status: 'decided', decision: '계약서 기준', at: '2026-09-23T00:00:00.000Z' });
    a.put('2026-09-21-bbbbbbbbbb', { status: 'ignored', at: '2026-09-23T00:00:00.000Z' });
    a.delete('2026-09-21-bbbbbbbbbb');
    const b = new PendingStore(dir);
    expect(b.firstRun).toBe(false);
    expect(b.get()).toEqual({ '2026-09-22-aaaaaaaaaa': { status: 'decided', decision: '계약서 기준', at: '2026-09-23T00:00:00.000Z' } });
  });

  it('형식이 틀린 기록은 버린다', () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, 'pending.json'),
      JSON.stringify({ a: { status: 'open', at: 'x' }, b: { status: '이상함', at: 'x' }, c: 3 }),
      'utf8',
    );
    expect(Object.keys(new PendingStore(dir).get())).toEqual(['a']);
  });

  it('깨진 파일은 옆으로 옮겨 보존하고 첫 실행처럼 시작한다', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'pending.json'), 'not json', 'utf8');
    const s = new PendingStore(dir);
    expect(s.firstRun).toBe(true);
    expect(s.warning).toBeTruthy();
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('pending.json.broken-'));
    expect(kept).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, kept[0]), 'utf8')).toBe('not json');
  });
});
