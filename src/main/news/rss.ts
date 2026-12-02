// 가벼운 RSS 해석기(정규식 — 네이티브 모듈 금지). 제목의 HTML 은 태그를 벗겨 글자로만 쓴다.
import { createHash } from 'node:crypto';

export interface RssEntry {
  title: string;
  link: string;
  source: string;
  published: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g: string) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[g.toLowerCase()] ?? m;
  });
}

/** 태그 안의 글자 — CDATA 를 풀고, 엔티티를 풀고, 태그를 벗기고, 공백을 하나로 */
function textOf(raw: string): string {
  const unwrapped = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const decoded = decodeEntities(unwrapped);
  return decodeEntities(decoded.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function tag(block: string, name: string): string {
  const mt = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return mt ? mt[1]! : '';
}

export function parseRss(xml: string): RssEntry[] {
  const out: RssEntry[] = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const block = m[1]!;
    let title = textOf(tag(block, 'title'));
    let source = textOf(tag(block, 'source'));
    const link = textOf(tag(block, 'link'));
    const ms = Date.parse(textOf(tag(block, 'pubDate')));
    if (!title || !link || Number.isNaN(ms)) continue;
    // 끝의 「 - 언론사」 제거 (source 가 없으면 거기서 언론사를 얻는다)
    const cut = title.lastIndexOf(' - ');
    if (cut > 0) {
      const tail = title.slice(cut + 3).trim();
      if (source ? tail === source : tail.length > 0 && tail.length <= 30) {
        if (!source) source = tail;
        title = title.slice(0, cut).trim();
      }
    }
    if (!title) continue;
    out.push({ title, link, source, published: new Date(ms).toISOString() });
  }
  return out;
}

/** 기사 id — 링크의 sha256 앞 16자 */
export function newsId(link: string): string {
  return createHash('sha256').update(link).digest('hex').slice(0, 16);
}
