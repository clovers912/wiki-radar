// 문서 미리보기 렌더(3단계 명세 §5). markdown-it 을 html:false 로 쓴다 — 문서 안의 HTML 은 글자로 보인다.
// 위키링크는 data-path 를 단 링크(화면이 클릭을 받아 그 문서로 이동), 외부 링크는 주소만 보이고 열지 않는다,
// 이미지는 불러오지 않는다, Dataview 블록은 안내 문장으로 바꾼다.
import MarkdownIt from 'markdown-it';

/** md.render 의 env. markdown-it 의 Env 는 아무 키나 받는 객체라 안에서 이 모양으로 읽는다 */
interface RenderEnv {
  links: Record<string, string | null>;
  hrefs: string[];
}

const envOf = (env: unknown): RenderEnv => env as RenderEnv;

const DATAVIEW_NOTE = '자동 목록(Dataview) — Obsidian에서 보기';

const md = new MarkdownIt({ html: false, linkify: false });
const escapeHtml = md.utils.escapeHtml;

type InlineRule = Parameters<typeof md.inline.ruler.before>[2];

/** [[대상|별칭]] · ![[첨부]] 를 위키링크 토큰으로 */
const wikilinkRule: InlineRule = (state, silent) => {
  const src = state.src;
  let pos = state.pos;
  const embed = src.charCodeAt(pos) === 0x21; /* ! */
  if (embed) pos++;
  if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
  const close = src.indexOf(']]', pos + 2);
  if (close < 0) return false;
  const inner = src.slice(pos + 2, close);
  if (inner.trim() === '' || inner.includes('\n') || inner.includes('[')) return false;
  if (!silent) {
    const bar = inner.indexOf('|');
    const ref = (bar >= 0 ? inner.slice(0, bar).replace(/\\$/, '') : inner).trim();
    const label = bar >= 0 ? inner.slice(bar + 1).trim() || ref : ref;
    const hash = ref.indexOf('#');
    const target = (hash >= 0 ? ref.slice(0, hash) : ref).trim();
    const token = state.push('wikilink', '', 0);
    token.meta = { target, label, embed };
  }
  state.pos = close + 2;
  return true;
};

md.inline.ruler.before('link', 'wikilink', wikilinkRule);

md.renderer.rules.wikilink = (tokens, idx, _options, env) => {
  const { target, label, embed } = tokens[idx].meta as { target: string; label: string; embed: boolean };
  if (embed) return `<span class="embed">[첨부: ${escapeHtml(target || label)}]</span>`;
  const relPath = envOf(env).links[target];
  if (!relPath) return `<span class="wikilink is-missing">${escapeHtml(label)}</span>`;
  return `<a class="wikilink" href="#" data-path="${escapeHtml(relPath)}">${escapeHtml(label)}</a>`;
};

md.renderer.rules.link_open = (tokens, idx, _options, env) => {
  envOf(env).hrefs.push(String(tokens[idx].attrGet('href') ?? ''));
  return '<span class="extlink">';
};

md.renderer.rules.link_close = (_tokens, _idx, _options, env) => {
  const href = envOf(env).hrefs.pop() ?? '';
  return href ? ` <span class="extlink-url">(${escapeHtml(href)})</span></span>` : '</span>';
};

md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const alt = self.renderInlineAsText(tokens[idx].children ?? [], options, env);
  return `<span class="embed">[이미지: ${escapeHtml(alt)}]</span>`;
};

const defaultFence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const lang = tokens[idx].info.trim().split(/\s+/)[0]?.toLowerCase();
  if (lang === 'dataview' || lang === 'dataviewjs') return `<p class="dataview-note">${DATAVIEW_NOTE}</p>\n`;
  return defaultFence(tokens, idx, options, env, self);
};

/** 본문 마크다운 → 미리보기 HTML. links 는 위키링크 대상 이름 → 상대경로(없으면 null) */
export function renderPageHtml(body: string, links: Record<string, string | null>): string {
  const env: RenderEnv = { links, hrefs: [] };
  return md.render(body, { ...env });
}
