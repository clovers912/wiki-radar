import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newsUrl } from '../../src/shared/news';
import { parseRss } from '../../src/main/news/rss';
import { NewsService, nextNewsHop } from '../../src/main/news/service';

let tmp: string;
let cacheFile: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'news-'));
  cacheFile = path.join(tmp, 'news.json');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const item = (title: string, link: string, pub: string, source = '한국경제'): string =>
  `<item><title><![CDATA[${title} - ${source}]]></title><link>${link}</link><pubDate>${pub}</pubDate><source url="https://x">${source}</source></item>`;
const feed = (...items: string[]): string => `<?xml version="1.0"?><rss><channel><title>t</title>${items.join('')}</channel></rss>`;
const L = (n: string): string => `https://news.google.com/rss/articles/${n}`;

describe('newsUrl', () => {
  it('키워드를 인코딩', () => {
    expect(newsUrl('생성형 AI')).toBe('https://news.google.com/rss/search?q=%EC%83%9D%EC%84%B1%ED%98%95%20AI&hl=ko&gl=KR&ceid=KR:ko');
  });
});

describe('parseRss', () => {
  it('CDATA·엔티티·태그·언론사 꼬리', () => {
    const xml = feed(
      `<item><title><![CDATA[A &amp; <b>B</b> - 한국경제]]></title><link>${L('1')}</link><pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate><source>한국경제</source></item>`,
    );
    const [e] = parseRss(xml);
    expect(e).toEqual({ title: 'A & B', link: L('1'), source: '한국경제', published: '2026-12-01T09:00:00.000Z' });
  });
  it('script 가 든 제목은 태그를 벗긴 글자', () => {
    const xml = feed(
      `<item><title>&lt;script&gt;alert(1)&lt;/script&gt;안녕</title><link>${L('2')}</link><pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate></item>`,
    );
    const [e] = parseRss(xml);
    expect(e!.title).not.toContain('<');
    expect(e!.title).toContain('안녕');
  });
  it('source 가 없으면 꼬리에서 얻는다 · 날짜·링크 없는 항목은 건너뜀', () => {
    const xml = feed(
      `<item><title>제목 - 매일경제</title><link>${L('3')}</link><pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate></item>`,
      `<item><title>날짜없음</title><link>${L('4')}</link></item>`,
    );
    const r = parseRss(xml);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ title: '제목', source: '매일경제' });
  });
});

describe('nextNewsHop', () => {
  it('https + news.google.com 만', () => {
    const cur = 'https://news.google.com/rss/search?q=a';
    expect(nextNewsHop(cur, 'http://evil')).toBeNull();
    expect(nextNewsHop(cur, 'http://news.google.com/x')).toBeNull();
    expect(nextNewsHop(cur, 'https://evil.com/x')).toBeNull();
    expect(nextNewsHop(cur, null)).toBeNull();
    expect(nextNewsHop(cur, '/rss/x')).toBe('https://news.google.com/rss/x');
    expect(nextNewsHop(cur, 'https://news.google.com/rss/y')).toBe('https://news.google.com/rss/y');
  });
});

describe('NewsService', () => {
  const NOW = new Date('2026-12-02T10:00:00Z');
  const make = (keywords: string[], fetchText: (u: string) => Promise<string>): NewsService =>
    new NewsService({ keywords: () => keywords, fetchText, cacheFile, now: () => NOW, onChange: () => undefined });

  it('같은 제목은 한 번 · 최신순', async () => {
    const svc = make(['a', 'b'], async (u) =>
      u.includes('q=a')
        ? feed(item('같은 제목', L('1'), 'Tue, 01 Dec 2026 08:00:00 GMT'), item('오래된', L('2'), 'Mon, 30 Nov 2026 08:00:00 GMT'))
        : feed(item('같은 제목', L('1b'), 'Tue, 01 Dec 2026 08:00:00 GMT'), item('최신', L('3'), 'Tue, 01 Dec 2026 09:30:00 GMT')),
    );
    await svc.refresh();
    const v = svc.view();
    expect(v.items.map((i) => i.title)).toEqual(['최신', '같은 제목', '오래된']);
    expect(v.problem).toBeUndefined();
    expect(v.noKeywords).toBe(false);
    expect(v.fetchedAt).toBe(NOW.toISOString());
    expect(v.items[0]!.id).toMatch(/^[0-9a-f]{16}$/);
  });
  it('30건 상한', async () => {
    const items = Array.from({ length: 40 }, (_, i) =>
      item(`기사 ${i}`, L(String(i)), new Date(Date.UTC(2026, 11, 1, 0, i)).toUTCString()),
    );
    const svc = make(['a'], async () => feed(...items));
    await svc.refresh();
    expect(svc.view().items).toHaveLength(30);
  });
  it('한 키워드 실패 → 나머지로 갱신 + problem', async () => {
    const svc = make(['a', 'b'], async (u) => {
      if (u.includes('q=b')) throw new Error('boom');
      return feed(item('하나', L('1'), 'Tue, 01 Dec 2026 08:00:00 GMT'));
    });
    await svc.refresh();
    const v = svc.view();
    expect(v.items).toHaveLength(1);
    expect(v.problem).toBe('뉴스를 못 받았습니다');
  });
  it('모두 실패 → 캐시 유지 + problem', async () => {
    let fail = false;
    const svc = make(['a'], async () => {
      if (fail) throw new Error('x');
      return feed(item('하나', L('1'), 'Tue, 01 Dec 2026 08:00:00 GMT'));
    });
    await svc.refresh();
    fail = true;
    await svc.refresh();
    const v = svc.view();
    expect(v.items).toHaveLength(1);
    expect(v.problem).toBe('뉴스를 못 받았습니다');
  });
  it('키워드 0개 → noKeywords · 요청 0회', async () => {
    let calls = 0;
    const svc = make([], async () => {
      calls++;
      return '';
    });
    await svc.refresh();
    expect(calls).toBe(0);
    expect(svc.view()).toEqual({ items: [], noKeywords: true });
  });
  it('linkOf — https 이고 news.google.com 일 때만', async () => {
    const svc = make(['a'], async () =>
      feed(
        item('좋은', 'https://news.google.com/rss/articles/ok', 'Tue, 01 Dec 2026 09:00:00 GMT'),
        item('http', 'http://news.google.com/rss/articles/h', 'Tue, 01 Dec 2026 08:00:00 GMT'),
        item('남의 호스트', 'https://evil.example/x', 'Tue, 01 Dec 2026 07:00:00 GMT'),
      ),
    );
    await svc.refresh();
    const byTitle = (t: string): string => svc.view().items.find((i) => i.title === t)!.id;
    expect(svc.linkOf(byTitle('좋은'))).toBe('https://news.google.com/rss/articles/ok');
    expect(svc.linkOf(byTitle('http'))).toBeNull();
    expect(svc.linkOf(byTitle('남의 호스트'))).toBeNull();
    expect(svc.linkOf('없는id')).toBeNull();
  });
  it('캐시 파일에서 다시 띄워도 view 가 같다', async () => {
    const fetchText = async (): Promise<string> => feed(item('하나', L('1'), 'Tue, 01 Dec 2026 08:00:00 GMT'));
    const a = make(['a'], fetchText);
    await a.refresh();
    const b = make(['a'], async () => {
      throw new Error('offline');
    });
    expect(b.view()).toEqual(a.view());
    expect(b.linkOf(a.view().items[0]!.id)).toBe(L('1'));
  });
});
