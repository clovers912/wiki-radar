import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WEATHER_URL, WeatherService, parseWeather } from '../../src/main/weather/service';

const SAMPLE = {
  current: { time: '2026-12-02T10:00', temperature_2m: 2.6, weather_code: 3 },
  daily: { time: ['2026-12-02'], temperature_2m_max: [5.4], temperature_2m_min: [-1.2], precipitation_probability_max: [30] },
};
const NOW = new Date('2026-12-02T01:00:00Z');

let tmp: string;
let cacheFile: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'weather-'));
  cacheFile = path.join(tmp, 'weather.json');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('WEATHER_URL', () => {
  it('설계 주소와 글자 하나까지 같다', () => {
    expect(WEATHER_URL).toBe(
      'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FSeoul&forecast_days=1',
    );
  });
});

describe('parseWeather', () => {
  it('응답 표본 → WeatherNow', () => {
    expect(parseWeather(SAMPLE, NOW)).toEqual({ temp: 3, code: 3, max: 5, min: -1, rainProb: 30, fetchedAt: NOW.toISOString() });
  });
  it('모양이 틀리면 null', () => {
    expect(parseWeather(null, NOW)).toBeNull();
    expect(parseWeather({}, NOW)).toBeNull();
    expect(parseWeather({ current: {}, daily: {} }, NOW)).toBeNull();
    expect(parseWeather({ ...SAMPLE, current: { temperature_2m: 'x', weather_code: 3 } }, NOW)).toBeNull();
  });
});

describe('WeatherService', () => {
  let nowMs = NOW.getTime();
  beforeEach(() => {
    nowMs = NOW.getTime();
  });
  const make = (fetchText: (u: string) => Promise<string>, changes: { n: number } = { n: 0 }): WeatherService =>
    new WeatherService({ fetchText, cacheFile, now: () => new Date(nowMs), onChange: () => void changes.n++ });

  it('받으면 current 와 onChange', async () => {
    const ch = { n: 0 };
    let url = '';
    const svc = make(async (u) => {
      url = u;
      return JSON.stringify(SAMPLE);
    }, ch);
    expect(svc.current()).toBeNull();
    await svc.refresh();
    expect(url).toBe(WEATHER_URL);
    expect(svc.current()?.temp).toBe(3);
    expect(ch.n).toBe(1);
  });
  it('실패해도 마지막 캐시 유지', async () => {
    let fail = false;
    const svc = make(async () => {
      if (fail) throw new Error('x');
      return JSON.stringify(SAMPLE);
    });
    await svc.refresh();
    fail = true;
    await svc.refresh();
    expect(svc.current()?.temp).toBe(3);
    const bad = make(async () => 'not json');
    await bad.refresh();
    expect(bad.current()?.temp).toBe(3); // 캐시 파일에서 읽음
  });
  it('3시간보다 오래된 캐시는 current 가 null', async () => {
    const svc = make(async () => JSON.stringify(SAMPLE));
    await svc.refresh();
    nowMs += 3 * 3600_000;
    expect(svc.current()).not.toBeNull();
    nowMs += 1;
    expect(svc.current()).toBeNull();
  });
  it('깨진 캐시 파일은 무시', () => {
    fs.writeFileSync(cacheFile, '{oops');
    expect(make(async () => '').current()).toBeNull();
  });
});
