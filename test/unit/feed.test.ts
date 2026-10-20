// 변경 피드(3단계 명세 §3) — 해시 비교 + 최근 14일 log 항목.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeFeed, isFeedTarget } from '../../src/main/wiki/feed';
import { parseLogEntries } from '../../src/main/wiki/logParse';
import { buildPageIndex } from '../../src/main/wiki/pageIndex';

const ROOT = path.resolve(__dirname, '../fixtures/wiki');
const idx = buildPageIndex(ROOT);
const log = parseLogEntries(fs.readFileSync(path.join(ROOT, 'log.md'), 'utf8'));
const TODAY = '2026-09-23';

function currentHashes(): Record<string, string> {
  const seen: Record<string, string> = {};
  for (const p of idx.pages.values()) if (isFeedTarget(p.path)) seen[p.path] = p.hash;
  return seen;
}

describe('isFeedTarget', () => {
  it('wiki/·_private/ 아래 .md 만', () => {
    expect(isFeedTarget('wiki/entities/a.md')).toBe(true);
    expect(isFeedTarget('_private/mgmt/a.md')).toBe(true);
    expect(isFeedTarget('index.md')).toBe(false);
    expect(isFeedTarget('log.md')).toBe(false);
    expect(isFeedTarget('notes/a.md')).toBe(false);
    expect(isFeedTarget('wiki/a.txt')).toBe(false);
  });
});

describe('computeFeed', () => {
  it('읽음 기록이 없으면 대상 문서가 전부 new', () => {
    const feed = computeFeed(idx, {}, log, TODAY);
    const targets = [...idx.pages.keys()].filter(isFeedTarget).sort();
    expect(feed.changes.map((c) => c.path).sort()).toEqual(targets);
    expect(feed.changes.every((c) => c.state === 'new')).toBe(true);
    expect(feed.firstRun).toBe(false);
  });

  it('전부 읽었으면 변경 없음, 최근 기록은 14일 안의 것만 날짜 역순', () => {
    const feed = computeFeed(idx, currentHashes(), log, TODAY);
    expect(feed.changes).toEqual([]);
    expect(feed.recentLog.map((l) => l.date)).toEqual(['2026-09-22', '2026-09-21', '2026-09-10']);
    expect(feed.recentLog.every((l) => l.date >= '2026-09-09')).toBe(true);
    expect(feed.recentLog[0].links).toContain('한결케미칼');
  });

  it('바뀐 문서에는 그 문서를 언급한 가장 최근 log 항목을 붙인다', () => {
    const seen = currentHashes();
    seen['wiki/entities/한결케미칼.md'] = 'x'.repeat(40);
    const feed = computeFeed(idx, seen, log, TODAY);
    expect(feed.changes).toHaveLength(1);
    const c = feed.changes[0];
    expect(c).toMatchObject({ path: 'wiki/entities/한결케미칼.md', title: '한결케미칼', kind: 'entity', state: 'changed' });
    expect(c.log?.title).toBe('한결케미칼 통영공장 인벤토리');
    expect(c.log?.date).toBe('2026-09-22');
    expect(c.log!.excerpt.length).toBeLessThanOrEqual(200);
    expect(c.log!.excerpt).toContain('통영공장');
  });

  it('별칭 링크([[서진화학|서진]])로도 묶는다', () => {
    const seen = currentHashes();
    seen['wiki/entities/서진화학.md'] = 'x'.repeat(40);
    const c = computeFeed(idx, seen, log, TODAY).changes[0];
    expect(c.log?.title).toBe('영업 파이프라인');
  });

  it('언급한 log 항목이 없으면 log 없음', () => {
    const seen = currentHashes();
    seen['wiki/entities/동원산업.md'] = 'x'.repeat(40);
    expect(computeFeed(idx, seen, log, TODAY).changes[0].log).toBeUndefined();
  });

  it('읽음 기록에만 있는 대상 경로는 deleted', () => {
    const seen = { ...currentHashes(), 'wiki/entities/사라진.md': 'x'.repeat(40) };
    const feed = computeFeed(idx, seen, log, TODAY);
    expect(feed.changes).toEqual([
      { path: 'wiki/entities/사라진.md', title: '사라진', kind: 'entity', state: 'deleted' },
    ]);
  });

  it('index.md·log.md 는 변경에 들어가지 않는다', () => {
    const feed = computeFeed(idx, { 'index.md': 'x', 'log.md': 'y' }, log, TODAY);
    expect(feed.changes.map((c) => c.path)).not.toContain('index.md');
    expect(feed.changes.map((c) => c.path)).not.toContain('log.md');
  });

  it('변경 목록 순서: 상태(바뀜·새로·삭제) → 경로', () => {
    const seen: Record<string, string> = { ...currentHashes(), 'wiki/entities/사라진.md': 'x' };
    seen['wiki/entities/한결케미칼.md'] = 'x';
    delete seen['wiki/entities/동원산업.md'];
    const feed = computeFeed(idx, seen, log, TODAY);
    expect(feed.changes.map((c) => c.state)).toEqual(['changed', 'new', 'deleted']);
  });
});
