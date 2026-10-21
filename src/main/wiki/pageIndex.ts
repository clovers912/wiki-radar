// 볼트 문서 색인(3단계 명세 §1). electron 을 import 하지 않는 순수 모듈이다.
// 경로는 '/' 로 정규화한 볼트 기준 상대경로. 같은 파일명이 여럿이면 wiki/ 아래 것이 이긴다.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PageKind } from '../../shared/types';
import { scalarToString, splitFrontmatter } from './frontmatter';
import {
  READ_RETRY_DELAYS_MS,
  RetryBudget,
  TRANSIENT_READ_ERRORS,
  compareCodeUnits,
  errCode,
  sleepSync,
  splitLines,
  stripBom,
  walkMarkdown,
} from './fsutil';
import { READ_RETRY_BUDGET_MS } from './snapshot';

export interface PageFrontmatter {
  type?: string;
  domain?: string;
  tags: string[];
  updated?: string;
  aliases: string[];
}

export interface IndexedPage {
  path: string;
  title: string;
  kind: PageKind;
  fm: PageFrontmatter;
  /** frontmatter 를 뗀 본문 */
  body: string;
  /** 본문의 나가는 위키링크 대상 이름(중복 없음, 나온 순서) */
  links: string[];
  /** 원문 바이트의 sha1 hex */
  hash: string;
  mtimeMs: number;
}

export interface PageIndex {
  pages: Map<string, IndexedPage>;
  /** 읽지 못한 파일·폴더 */
  errors: string[];
}

export function kindOf(rel: string): PageKind {
  if (rel.startsWith('wiki/entities/')) return 'entity';
  if (rel.startsWith('wiki/topics/')) return 'topic';
  if (rel.startsWith('wiki/analysis/')) return 'analysis';
  if (rel.startsWith('_private/')) return 'private';
  return 'other';
}

/** [[대상|별칭]]·[[대상#절]]·표 안 [[대상\|별칭]]·![[첨부]] 에서 대상 이름만 뽑는다. */
export function parseWikiLinks(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/!?\[\[([^\]\n]+?)\]\]/g)) {
    let target = m[1];
    const bar = target.indexOf('|');
    if (bar >= 0) target = target.slice(0, bar).replace(/\\$/, '');
    const hash = target.indexOf('#');
    if (hash >= 0) target = target.slice(0, hash);
    target = target.trim();
    if (target === '' || seen.has(target)) continue;
    seen.add(target);
    out.push(target);
  }
  return out;
}

function readBytes(abs: string, budget: RetryBudget): Buffer {
  for (let attempt = 0; ; attempt++) {
    try {
      return fs.readFileSync(abs);
    } catch (err) {
      if (attempt >= READ_RETRY_DELAYS_MS.length || !TRANSIENT_READ_ERRORS.has(errCode(err))) throw err;
      const wait = READ_RETRY_DELAYS_MS[attempt];
      if (!budget.take(wait)) throw err;
      sleepSync(wait);
    }
  }
}

function stringList(v: unknown): string[] {
  const items = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  const out: string[] = [];
  for (const item of items) {
    const s = scalarToString(item)?.trim();
    if (s) out.push(s);
  }
  return out;
}

function readFrontmatter(data: Record<string, unknown> | null): PageFrontmatter {
  const fm: PageFrontmatter = { tags: [], aliases: [] };
  if (!data) return fm;
  const type = scalarToString(data.type);
  if (type) fm.type = type;
  const domain = stringList(data.domain);
  if (domain.length) fm.domain = domain.join(', ');
  fm.tags = stringList(data.tags);
  const updated = scalarToString(data.updated);
  if (updated) fm.updated = updated.slice(0, 10);
  fm.aliases = stringList(data.aliases);
  return fm;
}

function titleOf(bodyLines: string[], rel: string): string {
  for (const line of bodyLines) {
    if (line.startsWith('# ')) {
      const t = line.slice(2).trim();
      if (t) return t;
    }
  }
  return path.posix.basename(rel).replace(/\.md$/i, '');
}

export function buildPageIndex(root: string): PageIndex {
  const walk = walkMarkdown(root);
  const errors = [...walk.errors];
  const pages = new Map<string, IndexedPage>();
  const budget = new RetryBudget(READ_RETRY_BUDGET_MS);
  for (const rel of walk.files) {
    const abs = path.join(root, ...rel.split('/'));
    let bytes: Buffer;
    let mtimeMs: number;
    try {
      bytes = readBytes(abs, budget);
      mtimeMs = fs.statSync(abs).mtimeMs;
    } catch (err) {
      errors.push(`문서를 읽지 못함: ${rel} (${errCode(err)})`);
      continue;
    }
    const lines = splitLines(stripBom(bytes.toString('utf8')));
    const fm = splitFrontmatter(lines);
    const body = fm.bodyLines.join('\n');
    pages.set(rel, {
      path: rel,
      title: titleOf(fm.bodyLines, rel),
      kind: kindOf(rel),
      fm: readFrontmatter(fm.data),
      body,
      links: parseWikiLinks(body),
      hash: createHash('sha1').update(bytes).digest('hex'),
      mtimeMs,
    });
  }
  return { pages, errors };
}

// ---- 링크 풀이 --------------------------------------------------------------

interface NameMaps {
  byName: Map<string, string>;
  byPath: Map<string, string>;
}

const nameMaps = new WeakMap<PageIndex, NameMaps>();

function nameKey(s: string): string {
  return s.normalize('NFC').toLowerCase();
}

/** 동명 문서 중 이길 쪽: wiki/ 아래 → 경로 코드 단위 순 앞쪽 */
function prefer(a: string, b: string): string {
  const aw = a.startsWith('wiki/');
  const bw = b.startsWith('wiki/');
  if (aw !== bw) return aw ? a : b;
  return compareCodeUnits(a, b) <= 0 ? a : b;
}

function mapsOf(index: PageIndex): NameMaps {
  let maps = nameMaps.get(index);
  if (maps) return maps;
  maps = { byName: new Map(), byPath: new Map() };
  for (const rel of index.pages.keys()) {
    const noExt = rel.replace(/\.md$/i, '');
    maps.byPath.set(nameKey(noExt), rel);
    const name = nameKey(path.posix.basename(noExt));
    const prev = maps.byName.get(name);
    maps.byName.set(name, prev === undefined ? rel : prefer(prev, rel));
  }
  nameMaps.set(index, maps);
  return maps;
}

/** 위키링크 대상(이름·이름.md·경로·#절 포함)을 색인의 상대경로로. 없으면 null */
export function resolveLink(index: PageIndex, target: string): string | null {
  let t = target;
  const hash = t.indexOf('#');
  if (hash >= 0) t = t.slice(0, hash);
  t = t.replace(/\\/g, '/').trim().replace(/\.md$/i, '');
  if (t === '') return null;
  const maps = mapsOf(index);
  const key = nameKey(t);
  if (key.includes('/')) {
    const byPath = maps.byPath.get(key.replace(/^\/+/, ''));
    if (byPath) return byPath;
  }
  return maps.byName.get(path.posix.basename(key)) ?? null;
}
