import { describe, expect, it } from 'vitest';
import {
  CLOVER_LINES,
  cloverLine,
  dayLine,
  greetingLine,
  weatherLabel,
  weatherNudge,
  type WeatherNow,
} from '../../src/shared/greeting';

const N = '영욱';

describe('greetingLine', () => {
  it('시간대 7칸', () => {
    expect(greetingLine(3, N, true)).toBe('늦은 밤이에요, 영욱~ 무리하지 마요');
    expect(greetingLine(5, N, true)).toBe('좋은 아침이에요, 영욱~');
    expect(greetingLine(9, N, true)).toBe('굿모닝! 영욱~');
    expect(greetingLine(10, N, true)).toBe('굿모닝! 영욱~');
    expect(greetingLine(11, N, true)).toBe('점심은 챙겨 먹었어요, 영욱?');
    expect(greetingLine(14, N, true)).toBe('좋은 오후예요, 영욱~');
    expect(greetingLine(17, N, true)).toBe('오늘도 수고했어요, 영욱~');
    expect(greetingLine(20, N, true)).toBe('편안한 저녁 보내요, 영욱~');
    expect(greetingLine(23, N, true)).toBe('편안한 저녁 보내요, 영욱~');
  });
  it('하루 첫 실행이 아니면 다시 왔네요', () => {
    expect(greetingLine(10, N, false)).toBe('다시 왔네요, 영욱~');
  });
});

describe('dayLine', () => {
  const hol = [{ date: '2026-12-25', name: '기독탄신일' }];
  it('공휴일 당일 > 3일 안', () => {
    expect(dayLine('2026-12-25', N, hol)).toBe('기독탄신일이에요, 푹 쉬어요');
    expect(dayLine('2026-12-23', N, hol)).toBe('곧 기독탄신일이에요');
  });
  it('연말·새해가 요일보다 앞', () => {
    expect(dayLine('2026-12-28', N, hol)).toBe('올해도 고생 많았어요');
    expect(dayLine('2027-01-04', N, [])).toBe('새해 복 많이 받아요');
  });
  it('요일', () => {
    expect(dayLine('2026-12-07', N, [])).toBe('이번 주도 천천히 가 봐요');
    expect(dayLine('2026-12-11', N, [])).toBe('한 주 버틴 영욱, 최고예요');
    expect(dayLine('2026-12-12', N, [])).toBe('쉬는 날엔 푹 쉬어요');
    expect(dayLine('2026-12-13', N, [])).toBe('쉬는 날엔 푹 쉬어요');
    expect(dayLine('2026-12-09', N, [])).toBeNull();
  });
  it('잘못된 날짜는 null', () => {
    expect(dayLine('abc', N, [])).toBeNull();
  });
});

describe('weatherLabel', () => {
  it('WMO 코드', () => {
    expect(weatherLabel(0)).toBe('맑음');
    expect(weatherLabel(1)).toBe('구름 조금');
    expect(weatherLabel(2)).toBe('구름 조금');
    expect(weatherLabel(3)).toBe('흐림');
    expect(weatherLabel(45)).toBe('안개');
    expect(weatherLabel(48)).toBe('안개');
    expect(weatherLabel(51)).toBe('비');
    expect(weatherLabel(67)).toBe('비');
    expect(weatherLabel(80)).toBe('소나기');
    expect(weatherLabel(82)).toBe('소나기');
    expect(weatherLabel(71)).toBe('눈');
    expect(weatherLabel(77)).toBe('눈');
    expect(weatherLabel(85)).toBe('눈');
    expect(weatherLabel(86)).toBe('눈');
    expect(weatherLabel(95)).toBe('뇌우');
    expect(weatherLabel(99)).toBe('뇌우');
  });
});

describe('weatherNudge', () => {
  const w = (p: Partial<WeatherNow>): WeatherNow => ({ temp: 8, code: 3, max: 12, min: 5, rainProb: 10, fetchedAt: '', ...p });
  it('우선순위', () => {
    expect(weatherNudge(w({ code: 71, rainProb: 90 }))).toBe('눈 와요, 미끄럼 조심');
    expect(weatherNudge(w({ code: 3, rainProb: 50 }))).toBe('우산 챙겨요');
    expect(weatherNudge(w({ code: 61 }))).toBe('우산 챙겨요');
    expect(weatherNudge(w({ min: -1 }))).toBe('따뜻하게 입어요');
    expect(weatherNudge(w({ max: 31 }))).toBe('더위 조심해요');
    expect(weatherNudge(w({ code: 0 }))).toBe('맑아요, 잠깐 바람 쐬어요');
  });
  it('해당 없으면 null', () => {
    expect(weatherNudge(w({}))).toBeNull();
  });
});

describe('cloverLine', () => {
  it('30개 · 비어 있지 않고 이모지 없음 · 서로 다름', () => {
    expect(CLOVER_LINES.length).toBe(30);
    expect(new Set(CLOVER_LINES).size).toBe(30);
    for (const l of CLOVER_LINES) {
      expect(l.length).toBeGreaterThan(8);
      expect(l.length).toBeLessThanOrEqual(40);
      expect(/\p{Extended_Pictographic}/u.test(l)).toBe(false);
    }
  });
  it('같은 날은 같은 값, 연속 30일은 20가지 이상', () => {
    expect(cloverLine('2026-12-10')).toBe(cloverLine('2026-12-10'));
    const set = new Set<string>();
    for (let d = 1; d <= 30; d++) set.add(cloverLine(`2026-11-${String(d).padStart(2, '0')}`));
    expect(set.size).toBeGreaterThanOrEqual(20);
  });
});
