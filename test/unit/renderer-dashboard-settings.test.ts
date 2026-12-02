import { describe, expect, it } from 'vitest';
import { addKeyword, removeKeyword, toolPathLabel } from '../../src/renderer/lib/dashboardSettings';

describe('대시보드 설정 계산', () => {
  it('키워드 추가: 공백 제거 · 빈 값 · 겹침 · 10개 · 30자', () => {
    expect(addKeyword(['AI'], '  교육 ').list).toEqual(['AI', '교육']);
    expect(addKeyword([], '   ').problem).toMatch(/적어/);
    expect(addKeyword(['AI'], 'ai').problem).toMatch(/겹칩/);
    const ten = Array.from({ length: 10 }, (_, i) => `k${i}`);
    expect(addKeyword(ten, 'x').problem).toMatch(/최대 10/);
    expect(addKeyword([], 'a'.repeat(31)).problem).toMatch(/30자/);
  });
  it('키워드 삭제와 경로 표시', () => {
    expect(removeKeyword(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
    expect(toolPathLabel('D:\\윤영욱\\00_AILAB\\웹실행.bat')).toBe('00_AILAB\\웹실행.bat');
    expect(toolPathLabel('x.bat')).toBe('x.bat');
  });
});
