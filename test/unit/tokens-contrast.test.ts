import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../src/renderer/styles/tokens.css'), 'utf8');

function token(name: string): string {
  const m = new RegExp(`--${name}:\s*([^;]+);`).exec(css);
  if (!m) throw new Error(`토큰 없음: --${name}`);
  return m[1].trim();
}

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [x, y] = [lum(token(a)), lum(token(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('코지 토큰 대비', () => {
  it('color-scheme 은 light', () => {
    expect(css).toMatch(/color-scheme:\s*light/);
  });
  it('--font 첫 글꼴이 Pretendard', () => {
    expect(token('font').split(',')[0].replace(/['"]/g, '').trim()).toBe('Pretendard');
  });
  it.each([
    ['bg', 'ink'],
    ['surface', 'ink'],
    ['surface', 'ink-2'],
    ['mint', 'mint-ink'],
    ['peach', 'peach-ink'],
    ['butter', 'butter-ink'],
    ['lav', 'lav-ink'],
    ['sky', 'sky-ink'],
    ['rose', 'rose-ink'],
  ])('%s / %s >= 4.5', (bg, fg) => {
    expect(ratio(bg, fg)).toBeGreaterThanOrEqual(4.5);
  });
  it('surface / ink-3 >= 3', () => {
    expect(ratio('surface', 'ink-3')).toBeGreaterThanOrEqual(3);
  });
  it('본문에 쓰이는 흐린 글(text-3)은 카드·바탕 위에서 4.5 이상', () => {
    expect(ratio('surface', 'text-3')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('bg', 'text-3')).toBeGreaterThanOrEqual(4.5);
  });
});
