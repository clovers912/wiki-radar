// 색인 검색(3단계 명세 §5) — 테스트 사본만 읽는다.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPageIndex } from '../../src/main/wiki/pageIndex';
import { searchPages } from '../../src/main/wiki/search';

const idx = buildPageIndex(path.resolve(__dirname, '../fixtures/wiki'));

describe('searchPages', () => {
  it('빈 질의는 결과 없음', () => {
    expect(searchPages(idx, '')).toEqual([]);
    expect(searchPages(idx, '   ')).toEqual([]);
  });

  it('제목 일치가 본문 일치보다 앞', () => {
    const hits = searchPages(idx, '한결');
    expect(hits.length).toBeGreaterThan(1);
    expect(hits[0].titleMatch).toBe(true);
    expect(hits[0].path).toBe('wiki/entities/한결케미칼.md');
    const firstBody = hits.findIndex((h) => !h.titleMatch);
    expect(hits.slice(firstBody).every((h) => !h.titleMatch)).toBe(true);
  });

  it('대소문자를 가리지 않는다', () => {
    expect(searchPages(idx, 'cms')).toEqual(searchPages(idx, 'CMS'));
    expect(searchPages(idx, 'cms').length).toBeGreaterThan(0);
  });

  it('본문 일치 조각은 앞뒤 40자, 줄바꿈은 공백, 잘린 쪽에 …', () => {
    const hit = searchPages(idx, '재계약').find((h) => h.path === 'wiki/analysis/영업 파이프라인 분석.md')!;
    expect(hit.titleMatch).toBe(false);
    expect(hit.snippet).toContain('재계약');
    expect(hit.snippet).not.toMatch(/[\r\n]/);
    expect(hit.snippet.startsWith('…')).toBe(true);
    // 앞 40자 + 질의 + 뒤 최대 40자 + 말줄임표
    expect(hit.snippet.length).toBeLessThanOrEqual(1 + 40 + '재계약'.length + 40 + 1);
  });

  it('제목만 일치하면 조각은 본문 앞부분', () => {
    const hit = searchPages(idx, '동원산업').find((h) => h.path === 'wiki/entities/동원산업.md')!;
    expect(hit.titleMatch).toBe(true);
    expect(hit.snippet).toContain('신규 고객 후보');
  });

  it('정규식 특수문자도 문자열 그대로 비교한다', () => {
    for (const q of ['[농축협]', '.*', 'C++', '(주)']) {
      expect(() => searchPages(idx, q)).not.toThrow();
      const literal = [...idx.pages.values()]
        .filter((p) => p.title.toLowerCase().includes(q.toLowerCase()) || p.body.toLowerCase().includes(q.toLowerCase()))
        .map((p) => p.path)
        .sort();
      expect(searchPages(idx, q).map((h) => h.path).sort(), q).toEqual(literal);
    }
    // 정규식으로 해석했다면 '.*' 는 모든 문서에 맞았다
    expect(searchPages(idx, '.*').length).toBeLessThan(idx.pages.size);
    expect(searchPages(idx, '[농축협]')).toEqual([]);
  });

  it('limit 개까지만', () => {
    expect(searchPages(idx, '다', 2)).toHaveLength(2);
  });
});
