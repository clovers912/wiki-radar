// 맥락 매칭(3단계 명세 §2) — 활성 창 제목을 정리하고, 위키 이름 사전과 부분 일치로 관련 문서를 고른다.
// electron 을 import 하지 않는 순수 모듈이다. 정규식을 만들지 않고 문자열 비교만 한다(제목의 [ ] ( ) . * + 가 그대로 글자).
// 창 제목은 여기서 어디에도 남기지 않는다(반환값으로만 돌려준다).
import path from 'node:path';
import type { ContextDoc, PageKind } from '../../shared/types';
import { compareCodeUnits } from './fsutil';
import type { LinkMappings } from './mappings';
import { resolveLink, type PageIndex } from './pageIndex';

export interface CleanTitle {
  app: string;
  title: string;
  /** Obsidian 창이면 열린 문서명 */
  obsidianDoc?: string;
}

export interface MatchTerm {
  text: string;
  path: string;
  kind: PageKind;
  source: 'title' | 'alias' | 'mapping';
}

/** 실행 파일 이름(소문자, .exe 없이) → 앱 이름과 제목 끝 꼬리 */
const APPS: Record<string, { app: string; tails: string[] }> = {
  excel: { app: 'Excel', tails: [' - Excel'] },
  winword: { app: 'Word', tails: [' - Word'] },
  powerpnt: { app: 'PowerPoint', tails: [' - PowerPoint'] },
  chrome: { app: 'Chrome', tails: [' - Google Chrome', ' - Chrome'] },
  msedge: { app: 'Edge', tails: [] },
  obsidian: { app: 'Obsidian', tails: [] },
  code: { app: 'VS Code', tails: [' - Visual Studio Code'] },
  idea64: { app: 'IntelliJ', tails: [' - IntelliJ IDEA'] },
  explorer: { app: '탐색기', tails: [] },
};

const SEP = ' - ';
const MIN_TOPIC_LENGTH = 4;
const SHORT_TERM_LENGTH = 2;
const MAX_DOCS = 3;
const KIND_BONUS: Record<PageKind, number> = { entity: 30, topic: 10, analysis: 5, private: 0, other: 0 };
const BOUNDARY_BONUS = 10;
const OBSIDIAN_BONUS = 100;
const BOUNDARY_CHARS = new Set(['_', '-', '(', ')', '[', ']', '.', ',']);

export function cleanWindowTitle(exeName: string, rawTitle: string): CleanTitle {
  const exe = path.win32.basename(exeName).replace(/\.exe$/i, '');
  const known = APPS[exe.toLowerCase()];
  const app = known?.app ?? exe;
  let title = rawTitle.trim();

  if (known?.app === 'Edge') {
    // '제목 - 프로필 - Microsoft Edge' (Edge 는 Microsoft 와 Edge 사이에 폭 없는 공백을 넣기도 한다)
    const parts = title.split(SEP);
    if (parts.length >= 2 && parts[parts.length - 1].startsWith('Microsoft')) {
      parts.pop();
      if (parts.length >= 2) parts.pop();
      title = parts.join(SEP);
    }
    return { app, title };
  }

  if (known?.app === 'Obsidian') {
    // '문서 - 볼트 - Obsidian v1.x' (문서가 없으면 '볼트 - Obsidian v1.x')
    const parts = title.split(SEP);
    if (parts.length >= 2 && parts[parts.length - 1].startsWith('Obsidian')) {
      if (parts.length >= 3) {
        const doc = parts.slice(0, -2).join(SEP).trim();
        return doc ? { app, title: doc, obsidianDoc: doc } : { app, title: doc };
      }
      return { app, title: parts[0] };
    }
    return { app, title };
  }

  for (const tail of known?.tails ?? []) {
    if (title.endsWith(tail)) {
      title = title.slice(0, -tail.length);
      break;
    }
  }
  return { app, title: title.trim() };
}

/** 비교용: 소문자 + 공백 제거 */
function norm(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/\s+/g, '');
}

export function buildMatchTerms(index: PageIndex, maps: LinkMappings): MatchTerm[] {
  const terms: MatchTerm[] = [];
  const add = (text: string, rel: string, kind: PageKind, source: MatchTerm['source']) => {
    if (norm(text) === '') return;
    if (terms.some((t) => t.text === text && t.path === rel)) return;
    terms.push({ text, path: rel, kind, source });
  };
  for (const page of index.pages.values()) {
    if (page.kind !== 'entity' && page.kind !== 'topic' && page.kind !== 'analysis') continue;
    const names = [page.title, path.posix.basename(page.path).replace(/\.md$/i, '')];
    for (const name of names) {
      if (page.kind === 'entity' || norm(name).length >= MIN_TOPIC_LENGTH) add(name, page.path, page.kind, 'title');
    }
    for (const alias of page.fm.aliases) add(alias, page.path, page.kind, 'alias');
  }
  for (const table of [maps.folderPage, maps.custPage]) {
    for (const [key, pageName] of table) {
      const rel = resolveLink(index, pageName);
      const page = rel ? index.pages.get(rel) : undefined;
      if (rel && page) add(key, rel, page.kind, 'mapping');
    }
  }
  return terms;
}

function isBoundary(s: string, i: number): boolean {
  if (i < 0 || i >= s.length) return true;
  const c = s[i];
  return BOUNDARY_CHARS.has(c) || /\s/.test(c);
}

/** lower 안에서 needle 이 앞뒤 경계로 끊긴 자리에 있는가 */
function onBoundary(lower: string, needle: string): boolean {
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + 1)) {
    if (isBoundary(lower, at - 1) && isBoundary(lower, at + needle.length)) return true;
  }
  return false;
}

const REASON: Record<MatchTerm['source'], string> = { title: '제목', alias: '별칭', mapping: '매핑' };

export function matchContext(terms: MatchTerm[], index: PageIndex, clean: CleanTitle): ContextDoc[] {
  const lower = clean.title.normalize('NFC').toLowerCase();
  const flat = norm(clean.title);
  const best = new Map<string, { score: number; doc: ContextDoc }>();
  const offer = (score: number, doc: ContextDoc) => {
    const prev = best.get(doc.path);
    if (!prev || score > prev.score) best.set(doc.path, { score, doc });
  };
  const titleOf = (rel: string) => index.pages.get(rel)?.title ?? path.posix.basename(rel).replace(/\.md$/i, '');

  if (flat !== '') {
    for (const term of terms) {
      const n = norm(term.text);
      if (n === '') continue;
      const needle = term.text.normalize('NFC').toLowerCase().trim();
      const boundary = onBoundary(lower, needle);
      const hit = n.length <= SHORT_TERM_LENGTH ? boundary : flat.includes(n);
      if (!hit) continue;
      offer(n.length + KIND_BONUS[term.kind] + (boundary ? BOUNDARY_BONUS : 0), {
        path: term.path,
        title: titleOf(term.path),
        kind: term.kind,
        reason: `${REASON[term.source]} "${term.text}"`,
      });
    }
  }

  if (clean.obsidianDoc) {
    const rel = resolveLink(index, clean.obsidianDoc);
    const page = rel ? index.pages.get(rel) : undefined;
    if (rel && page) {
      offer(OBSIDIAN_BONUS + norm(page.title).length + KIND_BONUS[page.kind] + BOUNDARY_BONUS, {
        path: rel,
        title: page.title,
        kind: page.kind,
        reason: 'Obsidian 문서',
      });
    }
  }

  return [...best.values()]
    .sort((a, b) => b.score - a.score || compareCodeUnits(a.doc.path, b.doc.path))
    .slice(0, MAX_DOCS)
    .map((x) => x.doc);
}
