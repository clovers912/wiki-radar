// 맥락 매칭(3단계 명세 §2) — 창 제목 정리 · 매칭 사전 · 점수. 테스트 사본만 읽는다.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMatchTerms, cleanWindowTitle, matchContext, type MatchTerm } from '../../src/main/wiki/contextMatch';
import { parseLinkRaw } from '../../src/main/wiki/mappings';
import { buildPageIndex, type PageIndex } from '../../src/main/wiki/pageIndex';

const ROOT = path.resolve(__dirname, '../fixtures/wiki-stage3');
const idx = buildPageIndex(ROOT);
const maps = parseLinkRaw(fs.readFileSync(path.join(ROOT, '_raw-link/link_raw.py'), 'utf8'));
const terms = buildMatchTerms(idx, maps);
const match = (exe: string, title: string) => matchContext(terms, idx, cleanWindowTitle(exe, title));

describe('cleanWindowTitle', () => {
  it('Excel 꼬리를 뗀다', () => {
    expect(cleanWindowTitle('EXCEL.EXE', '한결케미칼 견적.xlsx - Excel')).toEqual({ app: 'Excel', title: '한결케미칼 견적.xlsx' });
  });

  it('Chrome·Edge(프로필 조각 포함)', () => {
    expect(cleanWindowTitle('chrome.exe', '메일 - Google Chrome')).toEqual({ app: 'Chrome', title: '메일' });
    expect(cleanWindowTitle('msedge.exe', '검색 - 개인 - Microsoft\u200b Edge')).toEqual({ app: 'Edge', title: '검색' });
    expect(cleanWindowTitle('msedge.exe', '검색 - Microsoft Edge').title).toBe('검색');
  });

  it('Obsidian 은 문서명을 뽑는다', () => {
    expect(cleanWindowTitle('Obsidian.exe', '서진화학 - WIKI - Obsidian v1.8.10')).toEqual({
      app: 'Obsidian',
      title: '서진화학',
      obsidianDoc: '서진화학',
    });
    expect(cleanWindowTitle('Obsidian.exe', 'WIKI - Obsidian v1.8.10').obsidianDoc).toBeUndefined();
  });

  it('Word·PowerPoint·VS Code·탐색기, 모르는 앱은 실행 파일 이름', () => {
    expect(cleanWindowTitle('WINWORD.EXE', '보고서.docx - Word')).toEqual({ app: 'Word', title: '보고서.docx' });
    expect(cleanWindowTitle('POWERPNT.EXE', '발표.pptx - PowerPoint').title).toBe('발표.pptx');
    expect(cleanWindowTitle('Code.exe', 'a.ts - wiki-radar - Visual Studio Code')).toEqual({ app: 'VS Code', title: 'a.ts - wiki-radar' });
    expect(cleanWindowTitle('explorer.exe', '한결케미칼').app).toBe('탐색기');
    expect(cleanWindowTitle('foo.exe', 'x').app).toBe('foo');
    expect(cleanWindowTitle('C:\\Program Files\\Foo\\Bar.exe', 'x').app).toBe('Bar');
  });
});

describe('buildMatchTerms', () => {
  const has = (text: string, rel: string, source?: MatchTerm['source']) =>
    terms.some((t) => t.text === text && t.path === rel && (!source || t.source === source));

  it('엔티티 제목 전부', () => {
    for (const name of ['한결케미칼', '서진화학', '해온정밀', '동원산업']) expect(has(name, `wiki/entities/${name}.md`, 'title')).toBe(true);
  });

  it('토픽·분석 제목은 4글자 이상만', () => {
    expect(has('CMS 인벤토리 사용량 집계', 'wiki/topics/dev/CMS 인벤토리 사용량 집계.md', 'title')).toBe(true);
    expect(has('파이프라인 분석(3분기)', 'wiki/analysis/영업 파이프라인 분석.md', 'title')).toBe(true);
  });

  it('aliases', () => {
    expect(has('동원', 'wiki/entities/동원산업.md', 'alias')).toBe(true);
    expect(has('DW', 'wiki/entities/동원산업.md', 'alias')).toBe(true);
  });

  it('link_raw.py 의 FOLDER_PAGE·CUST_PAGE 키 → 값 문서(없는 문서는 뺀다)', () => {
    expect(has('해온', 'wiki/entities/해온정밀.md', 'mapping')).toBe(true);
    // '한결'은 한결케미칼의 별칭으로 이미 들어가 있어 한 번만(같은 문서·같은 글자는 겹쳐 넣지 않는다)
    expect(terms.filter((t) => t.text === '한결' && t.path === 'wiki/entities/한결케미칼.md')).toHaveLength(1);
    expect(terms.some((t) => t.text === '경영지원')).toBe(false);
  });

  it('개인 문서는 사전에 넣지 않는다', () => {
    expect(terms.some((t) => t.kind === 'private')).toBe(false);
  });
});

describe('matchContext', () => {
  it('업체 이름이 든 파일 → 그 엔티티가 1위(공백이 끼어도)', () => {
    expect(match('EXCEL.EXE', '한결케미칼 견적.xlsx - Excel')[0]).toMatchObject({ path: 'wiki/entities/한결케미칼.md', kind: 'entity', title: '한결케미칼' });
    expect(match('EXCEL.EXE', '한결 케미칼 견적.xlsx - Excel')[0].path).toBe('wiki/entities/한결케미칼.md');
  });

  it('2글자 이하는 낱말 경계에서만', () => {
    expect(match('EXCEL.EXE', 'DW_견적.xlsx - Excel')[0]?.path).toBe('wiki/entities/동원산업.md');
    expect(match('EXCEL.EXE', 'ADWORK.xlsx - Excel')).toEqual([]);
  });

  it('이유 문구', () => {
    expect(match('EXCEL.EXE', '한결케미칼 견적.xlsx - Excel')[0].reason).toBe('제목 "한결케미칼"');
    expect(match('EXCEL.EXE', 'DW_견적.xlsx - Excel')[0].reason).toBe('별칭 "DW"');
  });

  it('같은 길이면 엔티티가 토픽보다 위', () => {
    const empty: PageIndex = { pages: new Map(), errors: [] };
    const t: MatchTerm[] = [
      { text: '알파베타', path: 'wiki/topics/알파베타.md', kind: 'topic', source: 'title' },
      { text: '감마델타', path: 'wiki/entities/감마델타.md', kind: 'entity', source: 'title' },
    ];
    const docs = matchContext(t, empty, { app: 'Excel', title: '알파베타 감마델타' });
    expect(docs.map((d) => d.path)).toEqual(['wiki/entities/감마델타.md', 'wiki/topics/알파베타.md']);
    expect(docs[1].title).toBe('알파베타');
  });

  it('Obsidian 에서 연 문서가 다른 긴 일치보다 위', () => {
    const docs = matchContext(terms, idx, { app: 'Obsidian', title: 'CMS 인벤토리 사용량 집계 동원산업', obsidianDoc: '동원산업' });
    expect(docs[0]).toMatchObject({ path: 'wiki/entities/동원산업.md', reason: 'Obsidian 문서' });
    expect(docs.map((d) => d.path)).toContain('wiki/topics/dev/CMS 인벤토리 사용량 집계.md');
  });

  it('Obsidian 에서 연 개인 문서도 1위로', () => {
    const docs = matchContext(terms, idx, { app: 'Obsidian', title: '내 할 일', obsidianDoc: '내 할 일' });
    expect(docs[0]).toMatchObject({ path: '_private/mgmt/내 할 일.md', kind: 'private' });
  });

  it('최대 3개, 같은 문서는 한 번', () => {
    const docs = match('EXCEL.EXE', '한결케미칼 한결 서진화학 해온정밀 동원산업 비교.xlsx - Excel');
    expect(docs).toHaveLength(3);
    expect(new Set(docs.map((d) => d.path)).size).toBe(3);
  });

  it('특수문자가 든 제목도 예외 없이', () => {
    expect(() => match('EXCEL.EXE', '[농축협] C++ (주).* 보고서 - Excel')).not.toThrow();
    expect(match('EXCEL.EXE', '[농축협] C++ (주).* 보고서 - Excel')).toEqual([]);
  });

  it('일치가 없으면 빈 목록', () => {
    expect(match('chrome.exe', '날씨 - Google Chrome')).toEqual([]);
  });
});
