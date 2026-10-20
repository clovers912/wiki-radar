// 미리보기 마크다운 렌더(3단계 명세 §5) — html:false, 외부 링크·이미지는 열거나 불러오지 않는다.
import { describe, expect, it } from 'vitest';
import { renderPageHtml } from '../../src/renderer/lib/markdown';

const links = { '한결케미칼': 'wiki/entities/한결케미칼.md', '없는문서': null };

describe('renderPageHtml', () => {
  it('위키링크는 그 문서로 가는 링크(별칭이 보인다)', () => {
    expect(renderPageHtml('[[한결케미칼|한결]]', links)).toContain(
      '<a class="wikilink" href="#" data-path="wiki/entities/한결케미칼.md">한결</a>',
    );
  });

  it('절이 붙은 위키링크도 같은 문서로', () => {
    expect(renderPageHtml('[[한결케미칼#할 일]]', links)).toContain('data-path="wiki/entities/한결케미칼.md">한결케미칼#할 일</a>');
  });

  it('표 안 \\| 별칭', () => {
    const html = renderPageHtml('| a |\n|---|\n| [[한결케미칼\\|한결]] |', links);
    expect(html).toContain('data-path="wiki/entities/한결케미칼.md">한결</a>');
  });

  it('없는 문서는 흐린 글자', () => {
    expect(renderPageHtml('[[없는문서]]', links)).toContain('<span class="wikilink is-missing">없는문서</span>');
  });

  it('외부 링크는 주소만 보이고 링크가 아니다', () => {
    const html = renderPageHtml('[예](https://example.com)', {});
    expect(html).not.toContain('<a');
    expect(html).toContain('https://example.com');
  });

  it('이미지는 불러오지 않는다', () => {
    const html = renderPageHtml('![x](https://e.com/a.png) ![[img.png]]', {});
    expect(html).not.toContain('<img');
    expect(html).toContain('[첨부: img.png]');
  });

  it('HTML 은 글자로', () => {
    expect(renderPageHtml('<script>alert(1)</script>', {})).not.toContain('<script');
  });

  it('위키링크 안의 HTML 도 글자로', () => {
    const html = renderPageHtml('[[<b>x</b>]]', {});
    expect(html).not.toContain('<b>');
  });

  it('Dataview 블록은 안내로 바꾼다', () => {
    const html = renderPageHtml('```dataview\nLIST\n```', {});
    expect(html).toContain('자동 목록(Dataview) — Obsidian에서 보기');
    expect(html).not.toContain('LIST');
  });

  it('다른 코드 블록은 그대로', () => {
    expect(renderPageHtml('```js\nlet a = 1;\n```', {})).toContain('let a = 1;');
  });
});
