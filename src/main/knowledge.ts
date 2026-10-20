// 3단계 지식 상태 — 문서 색인·log.md·읽음 기록·판단 상태를 들고 있다가 위키가 바뀌면(스냅샷과 같은 시점) 다시 만들어
// 요약을 방송한다. 계약: docs/stage3-contract.md §1·§3·§4. 위키에는 쓰지 않는다(데이터 폴더의 seen.json·pending.json 과
// 판단을 결정했을 때의 반영 대기열만 쓴다).
import fs from 'node:fs';
import path from 'node:path';
import type { FeedState, KnowledgeSummary, PageView, PendingItem, QueueItem, SearchHit } from '../shared/types';
import { MAX_NOTE_LENGTH } from './config';
import type { QueueStore } from './queue';
import { PendingStore, SeenStore, type PendingRecord } from './store';
import { addDays } from './wiki/calendar';
import { computeFeed, isFeedTarget } from './wiki/feed';
import { errCode, readTextFile, toPosix } from './wiki/fsutil';
import { parseLogEntries, type LogEntry } from './wiki/logParse';
import { extractPending } from './wiki/pending';
import { buildPageIndex, resolveLink, type IndexedPage, type PageIndex } from './wiki/pageIndex';
import { searchPages } from './wiki/search';

const LOG = '[wiki-radar]';
export const LOG_FILE = 'log.md';
/** 판단 대기함 첫 실행에서 이보다 오래된 항목은 보관(archived)으로 둔다(명세 §4) */
export const PENDING_ARCHIVE_DAYS = 30;
/** 결정을 반영 대기열에 넣을 때 제목 길이 */
const DECISION_TITLE_LENGTH = 200;

export interface KnowledgeServiceOptions {
  wikiRoot: string;
  /** seen.json·pending.json 을 두는 데이터 폴더 */
  dataDir: string;
  getToday: () => string;
  /** 다시 만들거나 읽음·판단 기록이 바뀔 때마다 */
  onChange: (summary: KnowledgeSummary) => void;
  /** 판단을 결정하면 넣을 반영 대기열(2단계) */
  queue?: () => QueueStore;
  /** 대기열이 바뀌었을 때(결정으로 항목을 넣은 뒤) */
  onQueue?: (items: QueueItem[]) => void;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class KnowledgeService {
  private idx: PageIndex = { pages: new Map(), errors: [] };
  protected log: LogEntry[] = [];
  private warnings: string[] = [];
  private seenStore: SeenStore | null = null;
  /** 읽음 기록을 열지 못한 이유(열 때마다 다시 시도한다) */
  private seenError: string | null = null;
  /** 이번 실행이 읽음 기록을 처음 만들었는가 */
  private baselined = false;
  private feedState: FeedState = { firstRun: false, changes: [], recentLog: [] };
  private pendingStore: PendingStore | null = null;
  private pendingError: string | null = null;
  private pendingItems: PendingItem[] = [];
  private contextEnabled = false;

  constructor(protected readonly opts: KnowledgeServiceOptions) {}

  /** 색인을 다시 만들고 요약을 알린다. 실패해도 예외를 던지지 않는다(이전 색인을 그대로 둔다). */
  rebuild(): void {
    const warnings: string[] = [];
    let indexed = false;
    try {
      if (!fs.existsSync(this.opts.wikiRoot)) throw new Error(`위키 폴더를 찾을 수 없습니다: ${this.opts.wikiRoot}`);
      this.idx = buildPageIndex(this.opts.wikiRoot);
      warnings.push(...this.idx.errors);
      indexed = true;
    } catch (err) {
      const message = `문서 색인을 만들지 못했습니다: ${describeError(err)}`;
      console.warn(`${LOG} ${message}`);
      warnings.push(message);
    }
    const log = this.readLog(warnings);
    this.log = log.entries;
    // 색인이나 log.md 를 못 읽은 채로 첫 실행의 기준선·보관을 확정하지 않는다 — 위키 폴더가 나중에 생기는 경우(감시기가
    // 기다렸다 붙는다) 빈 기준선이 굳으면 그때 모든 문서가 "새 문서", 오래된 판단이 전부 "열림"이 된다. 다음 재색인에 다시 연다.
    if (indexed && log.ok) {
      this.openSeen();
      this.openPending();
    }
    this.warnings = warnings;
    this.recomputeFeed();
    this.recomputePending();
    this.notify();
  }

  /** log.md 항목. 없으면(ENOENT) 빈 목록이고 ok, 그 밖의 읽기 실패는 ok 가 아니다 */
  private readLog(warnings: string[]): { entries: LogEntry[]; ok: boolean } {
    try {
      return { entries: parseLogEntries(readTextFile(path.join(this.opts.wikiRoot, LOG_FILE))), ok: true };
    } catch (err) {
      if (errCode(err) === 'ENOENT') return { entries: [], ok: true };
      warnings.push(`${LOG_FILE} 을(를) 읽지 못했습니다 (${errCode(err)})`);
      return { entries: [], ok: false };
    }
  }

  /**
   * 읽음 기록을 연다(성공할 때까지 재색인마다 다시 시도). 첫 실행이면 지금 대상 문서 전부를 기준선으로 기록한다 —
   * 기준선을 쓰지 못하면 저장소를 닫아 다음에 다시 시도한다
   */
  private openSeen(): void {
    if (this.seenStore) return;
    try {
      this.seenStore = new SeenStore(this.opts.dataDir);
      this.seenError = null;
    } catch (err) {
      this.seenError = `읽음 기록을 열지 못해 변경 피드가 꺼져 있습니다: ${describeError(err)}`;
      return;
    }
    if (this.seenStore.firstRun) {
      try {
        this.seenStore.set(this.currentHashes());
        this.baselined = true;
      } catch (err) {
        this.seenError = `읽음 기록을 저장하지 못했습니다: ${describeError(err)}`;
        this.seenStore = null;
      }
    }
  }

  private currentHashes(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of this.idx.pages.values()) if (isFeedTarget(p.path)) out[p.path] = p.hash;
    return out;
  }

  private recomputeFeed(): void {
    // 읽음 기록이 없으면 "전부 새 문서"가 아니라 변경 없음으로 둔다(경고로 알린다)
    const seen = this.seenStore && !this.seenError ? this.seenStore.get() : this.currentHashes();
    this.feedState = { ...computeFeed(this.idx, seen, this.log, this.opts.getToday()), firstRun: this.baselined };
  }

  /** 판단 상태 기록을 연다(성공할 때까지 재색인마다 다시 시도). 첫 실행이면 30일보다 오래된 항목을 보관으로 기록한다 */
  private openPending(): void {
    if (this.pendingStore) return;
    try {
      this.pendingStore = new PendingStore(this.opts.dataDir);
      this.pendingError = null;
    } catch (err) {
      this.pendingError = `판단 상태 기록을 열지 못해 판단 대기함이 꺼져 있습니다: ${describeError(err)}`;
      return;
    }
    if (!this.pendingStore.firstRun) return;
    const before = addDays(this.opts.getToday(), -PENDING_ARCHIVE_DAYS);
    const at = new Date().toISOString();
    const archived: Record<string, PendingRecord> = {};
    for (const item of extractPending(this.log)) {
      if (item.date < before) archived[item.id] = { status: 'archived', at };
    }
    try {
      // 보관할 것이 없어도 파일을 만든다 — 다음 실행이 다시 "첫 실행"이 되지 않게
      this.pendingStore.putMany(archived);
    } catch (err) {
      this.pendingError = `판단 상태를 저장하지 못했습니다: ${describeError(err)}`;
      this.pendingStore = null;
    }
  }

  private recomputePending(): void {
    const records = this.pendingStore?.get() ?? {};
    const items: PendingItem[] = extractPending(this.log).map((item) => {
      const rec = records[item.id];
      const out: PendingItem = { ...item, status: rec?.status ?? 'open' };
      if (rec?.decision) out.decision = rec.decision;
      if (rec?.at) out.at = rec.at;
      return out;
    });
    // 열린 것 먼저, 그 안에서 날짜 역순(같은 날은 log.md 순서)
    this.pendingItems = items
      .map((item, i) => ({ item, i }))
      .sort((a, b) => {
        const ao = a.item.status === 'open' ? 0 : 1;
        const bo = b.item.status === 'open' ? 0 : 1;
        if (ao !== bo) return ao - bo;
        if (a.item.date !== b.item.date) return a.item.date < b.item.date ? 1 : -1;
        return a.i - b.i;
      })
      .map((x) => x.item);
  }

  index(): PageIndex {
    return this.idx;
  }

  /** 활성 창을 읽을 수 있는가(맥락 리콜 켜짐) — index.ts 가 창 읽기를 준비한 뒤 알린다 */
  setContextEnabled(enabled: boolean): void {
    if (this.contextEnabled === enabled) return;
    this.contextEnabled = enabled;
    this.notify();
  }

  pending(): PendingItem[] {
    return this.pendingItems.map((p) => ({ ...p, context: [...p.context] }));
  }

  private requirePendingItem(id: string): { store: PendingStore; item: PendingItem } {
    if (!this.pendingStore || this.pendingError) throw new Error(this.pendingError ?? '판단 상태 기록을 열지 못했습니다');
    const item = this.pendingItems.find((p) => p.id === id);
    if (!item) throw new Error('판단 항목을 찾지 못했습니다(그사이 log.md 가 바뀌었을 수 있습니다). 목록을 다시 확인하세요');
    return { store: this.pendingStore, item };
  }

  /**
   * 결정을 기록하고 반영 대기열에 decision 항목을 넣는다. 대기열에 넣지 못하면 결정 기록을 되돌리고 오류
   * (결정이 대기열 없이 사라지지 않게).
   */
  decidePending(id: string, decision: string): PendingItem[] {
    const text = decision.replace(/\r\n?/g, '\n').trim();
    if (text === '') throw new Error('결정 내용을 적어 주세요');
    if (text.length > MAX_NOTE_LENGTH) throw new Error(`결정 내용은 ${MAX_NOTE_LENGTH}자까지 쓸 수 있습니다`);
    const { store, item } = this.requirePendingItem(id);
    const prev = store.get()[id];
    store.put(id, { status: 'decided', decision: text, at: new Date().toISOString() });
    try {
      if (!this.opts.queue) throw new Error('반영 대기열을 쓸 수 없습니다');
      const queue = this.opts.queue();
      const head = item.logKind ? `${item.logKind} | ${item.logTitle}` : item.logTitle;
      queue.add({
        kind: 'decision',
        title: item.text.split('\n')[0].slice(0, DECISION_TITLE_LENGTH),
        note: text,
        context: `## [${item.date}] ${head}\n${item.text}`,
      });
      this.opts.onQueue?.(queue.list());
    } catch (err) {
      try {
        if (prev) store.put(id, prev);
        else store.delete(id);
      } catch (undoErr) {
        console.warn(`${LOG} 판단 기록을 되돌리지 못함:`, describeError(undoErr));
      }
      this.recomputePending();
      throw new Error(`반영 대기열에 넣지 못해 결정을 저장하지 않았습니다: ${describeError(err)}`);
    }
    this.recomputePending();
    this.notify();
    return this.pending();
  }

  ignorePending(id: string): PendingItem[] {
    const { store } = this.requirePendingItem(id);
    store.put(id, { status: 'ignored', at: new Date().toISOString() });
    this.recomputePending();
    this.notify();
    return this.pending();
  }

  feed(): FeedState {
    return this.feedState;
  }

  /** 색인의 문서. 경로 표기(역슬래시·대소문자)가 달라도 찾는다. 없으면 undefined */
  protected find(relPath: string): IndexedPage | undefined {
    const rel = toPosix(relPath).replace(/^(\.\/)+/, '');
    const exact = this.idx.pages.get(rel);
    if (exact) return exact;
    const key = rel.normalize('NFC').toLowerCase();
    for (const page of this.idx.pages.values()) {
      if (page.path.normalize('NFC').toLowerCase() === key) return page;
    }
    return undefined;
  }

  /**
   * 미리보기용 문서. 색인에 없으면 null. 열면 읽음으로 기록한다(명세 §3) — 맥락 화면처럼 사람이 고르지 않고 저절로 띄운
   * 미리보기는 markSeen:false 로 불러 변경 피드에서 사라지지 않게 한다
   */
  page(relPath: string, opts: { markSeen?: boolean } = {}): PageView | null {
    const page = this.find(relPath);
    if (!page) return null;
    const mark = opts.markSeen !== false;
    if (mark && isFeedTarget(page.path) && this.seenStore && this.seenStore.get()[page.path] !== page.hash) {
      try {
        this.seenStore.set({ [page.path]: page.hash });
        this.recomputeFeed();
        this.notify();
      } catch (err) {
        console.warn(`${LOG} 읽음을 기록하지 못함:`, describeError(err));
      }
    }
    const links: Record<string, string | null> = {};
    for (const target of page.links) links[target] = resolveLink(this.idx, target);
    return {
      path: page.path,
      title: page.title,
      kind: page.kind,
      fm: { ...page.fm, tags: [...page.fm.tags], aliases: [...page.fm.aliases] },
      body: page.body,
      links,
      mtime: new Date(page.mtimeMs).toISOString(),
    };
  }

  search(query: string): SearchHit[] {
    return searchPages(this.idx, query);
  }

  /** 문서들을 읽음으로. 색인에 없는 경로(지운 문서)는 기록에서 뺀다. 쓰지 못하면 예외 */
  markSeen(relPaths: string[]): KnowledgeSummary {
    const store = this.requireSeen();
    const set: Record<string, string> = {};
    const gone: string[] = [];
    for (const rel of relPaths) {
      const page = this.find(rel);
      if (page) set[page.path] = page.hash;
      else gone.push(toPosix(rel));
    }
    if (Object.keys(set).length) store.set(set);
    if (gone.length) store.remove(gone);
    this.recomputeFeed();
    this.notify();
    return this.summary();
  }

  markAllSeen(): KnowledgeSummary {
    return this.markSeen(this.feedState.changes.map((c) => c.path));
  }

  private requireSeen(): SeenStore {
    if (!this.seenStore || this.seenError) throw new Error(this.seenError ?? '읽음 기록을 열지 못했습니다');
    return this.seenStore;
  }

  summary(): KnowledgeSummary {
    const warnings = [...this.warnings];
    if (this.seenStore?.warning) warnings.push(this.seenStore.warning);
    if (this.seenError) warnings.push(this.seenError);
    if (this.pendingStore?.warning) warnings.push(this.pendingStore.warning);
    if (this.pendingError) warnings.push(this.pendingError);
    return {
      pageCount: this.idx.pages.size,
      changes: this.feedState.changes.length,
      pending: this.pendingItems.filter((p) => p.status === 'open').length,
      contextEnabled: this.contextEnabled,
      warnings,
    };
  }

  protected notify(): void {
    try {
      this.opts.onChange(this.summary());
    } catch (err) {
      console.warn(`${LOG} 지식 요약 방송 오류:`, describeError(err));
    }
  }
}
