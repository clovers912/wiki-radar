// 맥락 리콜(3단계 명세 §2) — 안정된 활성 창을 받아 관련 문서·업체·열린 할 일을 고르고 방송한다.
// electron 을 import 하지 않는다(시험용으로 스냅샷은 current() 만 있으면 된다).
// 🔴 창 제목은 메모리에만 둔다 — 파일·로그(console.*)·seen.json·pending.json 어디에도 남기지 않는다.
import path from 'node:path';
import type { ContextInfo, Snapshot } from '../shared/types';
import type { WindowSample } from './activeWindow';
import type { KnowledgeService } from './knowledge';
import { buildMatchTerms, cleanWindowTitle, matchContext, type MatchTerm } from './wiki/contextMatch';
import { readTextFile } from './wiki/fsutil';
import { emptyMappings, parseLinkRaw, type LinkMappings } from './wiki/mappings';
import type { PageIndex } from './wiki/pageIndex';
import { WIKI_PATHS } from './wiki/snapshot';

export interface ContextServiceOptions {
  knowledge: Pick<KnowledgeService, 'index'>;
  snapshots: { current(): Snapshot };
  wikiRoot: string;
  onChange: (c: ContextInfo | null) => void;
}

export class ContextService {
  private sample: WindowSample | null = null;
  private info: ContextInfo | null = null;
  private terms: MatchTerm[] = [];
  private maps: LinkMappings = emptyMappings();
  /** 사전을 만든 색인(색인이 바뀌면 다시 만든다) */
  private termsFor: PageIndex | null = null;

  constructor(private readonly opts: ContextServiceOptions) {}

  current(): ContextInfo | null {
    return this.info;
  }

  /** 안정된 활성 창(contextWatcher 가 부른다) */
  setWindow(s: WindowSample): void {
    this.sample = s;
    this.compute();
  }

  /** 재색인 뒤: 매핑 표를 다시 읽고 사전을 새로 만든 뒤 지금 창으로 다시 고른다 */
  recompute(): void {
    this.termsFor = null;
    this.compute();
  }

  private ensureTerms(): void {
    const index = this.opts.knowledge.index();
    if (this.termsFor === index) return;
    try {
      this.maps = parseLinkRaw(readTextFile(path.join(this.opts.wikiRoot, ...WIKI_PATHS.linkRaw.split('/'))));
    } catch {
      this.maps = emptyMappings(); // 매핑 파일이 없으면 이름·별칭만으로 고른다
    }
    this.terms = buildMatchTerms(index, this.maps);
    this.termsFor = index;
  }

  /** 할 일의 업체 값(엔티티 이름 또는 메일함·VOC 이름)이 이 엔티티를 가리키는가 */
  private sameCompany(value: string | undefined, entity: string): boolean {
    if (!value) return false;
    return value === entity || this.maps.folderPage.get(value) === entity || this.maps.custPage.get(value) === entity;
  }

  private compute(): void {
    let next: ContextInfo | null = null;
    if (this.sample) {
      this.ensureTerms();
      const index = this.opts.knowledge.index();
      const clean = cleanWindowTitle(this.sample.exe, this.sample.title);
      const docs = matchContext(this.terms, index, clean);
      if (docs.length > 0) {
        next = { app: clean.app, title: clean.title, docs, openTaskIds: [] };
        const top = docs[0];
        if (top.kind === 'entity') {
          const company = path.posix.basename(top.path).replace(/\.md$/i, '');
          next.company = company;
          try {
            next.openTaskIds = this.opts.snapshots
              .current()
              .tasks.filter((t) => this.sameCompany(t.company, company))
              .map((t) => t.id);
          } catch {
            // 스냅샷을 만들지 못하면 할 일 수만 비운다
          }
        }
      }
    }
    if (JSON.stringify(next) === JSON.stringify(this.info)) return;
    this.info = next;
    try {
      this.opts.onChange(next);
    } catch {
      // 방송 오류로 감시가 멈추지 않게(내용은 로그에 남기지 않는다)
    }
  }
}
