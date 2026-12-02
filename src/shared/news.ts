// 뉴스 띠의 공유 타입·주소 — node 모듈을 쓰지 않는다(렌더러도 가져다 쓴다).

export interface NewsItem {
  /** sha256(link) 앞 16자 — 렌더러는 링크 대신 이 id 만 안다 */
  id: string;
  title: string;
  source: string;
  /** ISO */
  published: string;
}

export interface NewsView {
  items: NewsItem[];
  fetchedAt?: string;
  problem?: string;
  noKeywords: boolean;
}

export const NEWS_HOST = 'news.google.com';
export const NEWS_MAX_ITEMS = 30;
export const NEWS_MAX_KEYWORDS = 10;
export const NEWS_KEYWORD_MAX_LEN = 30;
export const NEWS_PROBLEM = '뉴스를 못 받았습니다';

/** 키워드 하나의 구글 뉴스 RSS 주소 */
export function newsUrl(keyword: string): string {
  return `https://${NEWS_HOST}/rss/search?q=${encodeURIComponent(keyword)}&hl=ko&gl=KR&ceid=KR:ko`;
}
