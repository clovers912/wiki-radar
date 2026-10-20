// KnowledgeService(3단계) — 테스트 사본의 임시 복사본과 임시 데이터 폴더에서만.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { KnowledgeSummary, QueueItem } from '../../src/shared/types';
import { KnowledgeService } from '../../src/main/knowledge';
import { QueueStore } from '../../src/main/queue';

const FIXTURE = path.resolve(__dirname, '../fixtures/wiki');
const TODAY = '2026-09-23';
const temps: string[] = [];

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of temps.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function setup(dataDir = temp('wiki-radar-data-'), queueFactory?: () => QueueStore) {
  const wikiRoot = temp('wiki-radar-kw-');
  fs.cpSync(FIXTURE, wikiRoot, { recursive: true });
  const sent: KnowledgeSummary[] = [];
  const queued: QueueItem[][] = [];
  const queueStore = new QueueStore(dataDir);
  const make = () =>
    new KnowledgeService({
      wikiRoot,
      dataDir,
      getToday: () => TODAY,
      onChange: (s) => sent.push(s),
      queue: queueFactory ?? (() => queueStore),
      onQueue: (items) => queued.push(items),
    });
  const k = make();
  k.rebuild();
  return { k, wikiRoot, dataDir, sent, make, queueStore, queued };
}

const append = (root: string, rel: string, text: string) => fs.appendFileSync(path.join(root, ...rel.split('/')), text, 'utf8');

describe('KnowledgeService — 변경 피드', () => {
  it('첫 실행은 지금 전부를 읽음으로 기록하고 변경 0', () => {
    const { k, dataDir, sent } = setup();
    expect(k.summary().changes).toBe(0);
    expect(k.feed().firstRun).toBe(true);
    expect(k.feed().recentLog.length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(dataDir, 'seen.json'))).toBe(true);
    expect(sent.at(-1)!.pageCount).toBe(12);
  });

  it('다음 실행에서 바뀐 문서가 변경으로 잡힌다', () => {
    const { wikiRoot, dataDir, make } = setup();
    append(wikiRoot, 'wiki/entities/서진화학.md', '\n추가 줄\n');
    const k2 = make();
    k2.rebuild();
    expect(k2.feed().firstRun).toBe(false);
    expect(k2.summary().changes).toBe(1);
    expect(k2.feed().changes[0]).toMatchObject({ path: 'wiki/entities/서진화학.md', state: 'changed' });
    void dataDir;
  });

  it('같은 실행 안에서도 재색인하면 잡힌다', () => {
    const { k, wikiRoot } = setup();
    append(wikiRoot, 'wiki/entities/서진화학.md', '\n추가 줄\n');
    k.rebuild();
    expect(k.summary().changes).toBe(1);
  });

  it('미리보기로 열면 읽음', () => {
    const { k, wikiRoot, sent } = setup();
    append(wikiRoot, 'wiki/entities/서진화학.md', '\n추가 줄\n');
    k.rebuild();
    const before = sent.length;
    expect(k.page('wiki/entities/서진화학.md')?.title).toBe('서진화학');
    expect(k.summary().changes).toBe(0);
    expect(sent.length).toBe(before + 1);
  });

  it('맥락 화면처럼 사람이 고르지 않은 미리보기는 읽음으로 치지 않는다', () => {
    const { k, wikiRoot } = setup();
    append(wikiRoot, 'wiki/entities/서진화학.md', '\n추가 줄\n');
    k.rebuild();
    expect(k.page('wiki/entities/서진화학.md', { markSeen: false })?.title).toBe('서진화학');
    expect(k.summary().changes).toBe(1);
  });

  it('markSeen·markAllSeen, 지운 문서는 기록에서 뺀다', () => {
    const { k, wikiRoot } = setup();
    append(wikiRoot, 'wiki/entities/서진화학.md', '\n추가\n');
    append(wikiRoot, 'wiki/entities/해온정밀.md', '\n추가\n');
    fs.rmSync(path.join(wikiRoot, 'wiki', 'entities', '동원산업.md'));
    k.rebuild();
    expect(k.summary().changes).toBe(3);
    expect(k.markSeen(['wiki/entities/서진화학.md']).changes).toBe(2);
    expect(k.markSeen(['wiki/entities/동원산업.md']).changes).toBe(1);
    expect(k.markAllSeen().changes).toBe(0);
  });

  it('seen.json 이 깨졌으면 보존하고 경고, 기준선부터 다시', () => {
    const dataDir = temp('wiki-radar-data-');
    fs.writeFileSync(path.join(dataDir, 'seen.json'), '{깨짐', 'utf8');
    const { k } = setup(dataDir);
    expect(k.summary().warnings.some((w) => w.includes('seen.json'))).toBe(true);
    expect(k.summary().changes).toBe(0);
    expect(fs.readdirSync(dataDir).some((f) => f.startsWith('seen.json.broken-'))).toBe(true);
  });

  it('log.md 가 없어도 동작한다', () => {
    const { k, wikiRoot } = setup();
    fs.rmSync(path.join(wikiRoot, 'log.md'));
    k.rebuild();
    expect(k.feed().recentLog).toEqual([]);
    expect(k.summary().pageCount).toBe(11);
  });
});

describe('KnowledgeService — 위키가 늦게 생길 때', () => {
  it('위키 폴더가 없던 첫 실행은 기준선·보관을 확정하지 않고, 폴더가 생긴 뒤에 한다', () => {
    const dataDir = temp('wiki-radar-data-');
    const wikiRoot = path.join(temp('wiki-radar-late-'), 'WIKI');
    const k = new KnowledgeService({ wikiRoot, dataDir, getToday: () => TODAY, onChange: () => undefined });
    k.rebuild();
    expect(fs.existsSync(path.join(dataDir, 'seen.json'))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'pending.json'))).toBe(false);

    fs.cpSync(FIXTURE, wikiRoot, { recursive: true });
    k.rebuild();
    expect(k.summary().changes).toBe(0);
    expect(k.feed().firstRun).toBe(true);
    expect(k.pending().find((p) => p.date === '2026-08-01')?.status).toBe('archived');
    expect(k.summary().pending).toBe(2);
  });
});

describe('KnowledgeService — 판단 대기함', () => {
  it('첫 실행에 30일보다 오래된 항목은 보관, 열린 것 먼저 날짜 역순', () => {
    const { k } = setup();
    const list = k.pending();
    expect(list.map((p) => [p.date, p.status])).toEqual([
      ['2026-09-22', 'open'],
      ['2026-09-10', 'open'],
      ['2026-08-01', 'archived'],
    ]);
    expect(k.summary().pending).toBe(2);
  });

  it('보관 표시는 첫 실행에만 — 다음 실행에 새로 생긴 오래된 항목은 열린 채', () => {
    const { wikiRoot, make } = setup();
    fs.appendFileSync(path.join(wikiRoot, 'log.md'), '\n## [2026-07-01] 정리 | 더 옛날\n\n- 판단 필요: 아주 옛 일\n', 'utf8');
    const k2 = make();
    k2.rebuild();
    expect(k2.pending().find((p) => p.date === '2026-07-01')?.status).toBe('open');
  });

  it('결정하면 decided 로 기록하고 반영 대기열에 decision 항목을 넣는다', () => {
    const { k, queueStore, queued, make } = setup();
    const id = k.pending()[0].id;
    const list = k.decidePending(id, '  단가는 계약서 기준  ');
    const decided = list.find((p) => p.id === id)!;
    expect(decided.status).toBe('decided');
    expect(decided.decision).toBe('단가는 계약서 기준');
    expect(k.summary().pending).toBe(1);
    const [item] = queueStore.list();
    expect(item).toMatchObject({ kind: 'decision', title: '- ⚠️ 단가 기준은 소유자 판단 필요', note: '단가는 계약서 기준' });
    expect(item.context).toBe(
      '## [2026-09-22] 반영 | 한결케미칼 통영공장 인벤토리\n- ⚠️ 단가 기준은 소유자 판단 필요\n  견적서 기준과 계약서 기준이 서로 다르다.',
    );
    expect(queued).toHaveLength(1);
    // 다음 실행에도 남는다
    const k2 = make();
    k2.rebuild();
    expect(k2.pending().find((p) => p.id === id)?.status).toBe('decided');
  });

  it('대기열에 넣지 못하면 결정 기록을 되돌리고 오류', () => {
    const { k } = setup(undefined, () => {
      throw new Error('대기열 고장');
    });
    const id = k.pending()[0].id;
    expect(() => k.decidePending(id, '결정')).toThrow(/대기열 고장/);
    expect(k.pending().find((p) => p.id === id)?.status).toBe('open');
    expect(k.summary().pending).toBe(2);
  });

  it('무시하면 ignored', () => {
    const { k } = setup();
    const id = k.pending()[1].id;
    expect(k.ignorePending(id).find((p) => p.id === id)?.status).toBe('ignored');
    expect(k.summary().pending).toBe(1);
  });

  it('없는 ID·빈 결정은 오류', () => {
    const { k } = setup();
    expect(() => k.decidePending('2026-01-01-0000000000', '결정')).toThrow();
    expect(() => k.decidePending(k.pending()[0].id, '   ')).toThrow();
  });

  it('pending.json 이 깨졌으면 보존하고 경고', () => {
    const dataDir = temp('wiki-radar-data-');
    fs.writeFileSync(path.join(dataDir, 'pending.json'), '[]', 'utf8');
    const { k } = setup(dataDir);
    expect(k.summary().warnings.some((w) => w.includes('pending.json'))).toBe(true);
    expect(k.pending()).toHaveLength(3);
  });
});
