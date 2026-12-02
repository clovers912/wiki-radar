// 뉴스 서비스 — 키워드마다 구글 뉴스 RSS 를 받아 중복 제목을 빼고 최신순으로 모은다.
// fetch 는 주입(fetchText)이라 이 파일은 인터넷을 모른다. 캐시는 앱 데이터의 JSON 한 개.
import fs from 'node:fs';
import { writeJsonAtomic } from '../queue';
import {
  NEWS_HOST,
  NEWS_MAX_ITEMS,
  NEWS_PROBLEM,
  newsUrl,
  type NewsItem,
  type NewsView,
} from '../../shared/news';
import { newsId, parseRss } from './rss';

export { parseRss, newsId } from './rss';

/**
 * 리다이렉트 한 번의 다음 주소 — https + news.google.com 만 허락한다. 아니면 null(요청 중단).
 * location 이 상대 경로면 current 기준으로 푼다.
 */
export function nextNewsHop(current: string, location: string | null): string | null {
  if (!location) return null;
  try {
    const u = new URL(location, current);
    if (u.protocol !== 'https:' || u.hostname !== NEWS_HOST || u.port !== '' || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

interface CachedItem extends NewsItem {
  link: string;
}
interface CacheFile {
  items: CachedItem[];
  fetchedAt: string;
}

export interface NewsServiceDeps {
  keywords(): string[];
  fetchText(url: string): Promise<string>;
  cacheFile: string;
  now(): Date;
  onChange(): void;
}

function titleKey(t: string): string {
  return t.toLowerCase().replace(/\s+/g, ' ');
}

function isCachedItem(x: unknown): x is CachedItem {
  if (typeof x !== 'object' || x === null) return false;
  const o = x as Record<string, unknown>;
  return ['id', 'title', 'source', 'published', 'link'].every((k) => typeof o[k] === 'string');
}

export class NewsService {
  private cache: CacheFile | null = null;
  private problem: string | undefined;

  constructor(private readonly deps: NewsServiceDeps) {
    this.cache = this.load();
  }

  private load(): CacheFile | null {
    try {
      const raw = JSON.parse(fs.readFileSync(this.deps.cacheFile, 'utf8')) as unknown;
      if (typeof raw !== 'object' || raw === null) return null;
      const o = raw as Record<string, unknown>;
      if (!Array.isArray(o.items) || typeof o.fetchedAt !== 'string') return null;
      return { items: o.items.filter(isCachedItem), fetchedAt: o.fetchedAt };
    } catch {
      return null; // 없거나 깨진 캐시 — 다음 갱신이 새로 만든다
    }
  }

  view(): NewsView {
    if (this.deps.keywords().length === 0) return { items: [], noKeywords: true };
    const view: NewsView = {
      items: (this.cache?.items ?? []).map(({ id, title, source, published }) => ({ id, title, source, published })),
      noKeywords: false,
    };
    if (this.cache) view.fetchedAt = this.cache.fetchedAt;
    if (this.problem) view.problem = this.problem;
    return view;
  }

  /** 열기용 링크 — https 이고 news.google.com 일 때만. 아니면 null */
  linkOf(id: string): string | null {
    const hit = this.cache?.items.find((i) => i.id === id);
    if (!hit) return null;
    try {
      const u = new URL(hit.link);
      return u.protocol === 'https:' && u.hostname === NEWS_HOST ? u.href : null;
    } catch {
      return null;
    }
  }

  /** 갱신 세대 — 키워드를 바꿔 새로 받는 사이 늦게 끝난 옛 갱신이 캐시를 덮지 않게 */
  private generation = 0;

  async refresh(): Promise<void> {
    const mine = ++this.generation;
    const keywords = this.deps.keywords();
    if (keywords.length === 0) {
      this.problem = undefined;
      this.deps.onChange();
      return;
    }
    const results = await Promise.all(
      keywords.map(async (kw) => {
        try {
          const text = await this.deps.fetchText(newsUrl(kw));
          if (!/<channel[\s>]|<item[\s>]/i.test(text)) return null; // RSS 가 아닌 응답
          return parseRss(text);
        } catch {
          return null;
        }
      }),
    );
    if (mine !== this.generation) return; // 더 새 갱신이 있다
    const okLists = results.filter((r): r is NonNullable<typeof r> => r !== null);
    if (okLists.length === 0) {
      this.problem = NEWS_PROBLEM; // 모두 실패 — 캐시는 그대로
      this.deps.onChange();
      return;
    }
    const seen = new Set<string>();
    const merged: CachedItem[] = [];
    for (const e of okLists.flat().sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : 0))) {
      const key = titleKey(e.title);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ id: newsId(e.link), title: e.title, source: e.source, published: e.published, link: e.link });
      if (merged.length >= NEWS_MAX_ITEMS) break;
    }
    this.cache = { items: merged, fetchedAt: this.deps.now().toISOString() };
    this.problem = okLists.length < keywords.length ? NEWS_PROBLEM : undefined;
    try {
      writeJsonAtomic(this.deps.cacheFile, this.cache);
    } catch {
      // 캐시를 못 써도 화면은 메모리 값으로 계속 간다
    }
    this.deps.onChange();
  }
}
