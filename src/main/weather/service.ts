// 날씨 서비스 — Open-Meteo(키 없음)에 서울 고정 좌표만 보낸다. fetch 는 주입. 캐시는 앱 데이터의 JSON 한 개.
import fs from 'node:fs';
import { writeJsonAtomic } from '../queue';
import type { WeatherNow } from '../../shared/greeting';

/** 설계 §5.2 의 주소 그대로 — 서울 좌표 외에는 아무것도 싣지 않는다 */
export const WEATHER_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FSeoul&forecast_days=1';

/** 캐시가 이보다 오래되면 화면에 쓰지 않는다 */
export const WEATHER_STALE_MS = 3 * 60 * 60 * 1000;

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function first(v: unknown): unknown {
  return Array.isArray(v) ? v[0] : undefined;
}

/** Open-Meteo 응답 → WeatherNow. 모양이 틀리면 null */
export function parseWeather(json: unknown, now: Date): WeatherNow | null {
  if (typeof json !== 'object' || json === null) return null;
  const o = json as { current?: Record<string, unknown>; daily?: Record<string, unknown> };
  if (typeof o.current !== 'object' || o.current === null || typeof o.daily !== 'object' || o.daily === null) return null;
  const temp = num(o.current.temperature_2m);
  const code = num(o.current.weather_code);
  const max = num(first(o.daily.temperature_2m_max));
  const min = num(first(o.daily.temperature_2m_min));
  if (temp === null || code === null || max === null || min === null) return null;
  const rainProb = num(first(o.daily.precipitation_probability_max)) ?? 0;
  return { temp: Math.round(temp), code, max: Math.round(max), min: Math.round(min), rainProb: Math.round(rainProb), fetchedAt: now.toISOString() };
}

function isWeatherNow(x: unknown): x is WeatherNow {
  if (typeof x !== 'object' || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    ['temp', 'code', 'max', 'min', 'rainProb'].every((k) => typeof o[k] === 'number' && Number.isFinite(o[k])) &&
    typeof o.fetchedAt === 'string'
  );
}

export interface WeatherServiceDeps {
  fetchText(url: string): Promise<string>;
  cacheFile: string;
  now(): Date;
  onChange(): void;
}

export class WeatherService {
  private cache: WeatherNow | null = null;

  constructor(private readonly deps: WeatherServiceDeps) {
    try {
      const raw = JSON.parse(fs.readFileSync(deps.cacheFile, 'utf8')) as unknown;
      if (isWeatherNow(raw)) this.cache = raw;
    } catch {
      this.cache = null; // 없거나 깨진 캐시
    }
  }

  /** 지금 쓸 수 있는 날씨 — 없거나 3시간보다 오래됐으면 null(날씨 칸만 숨긴다) */
  current(): WeatherNow | null {
    if (!this.cache) return null;
    const age = this.deps.now().getTime() - Date.parse(this.cache.fetchedAt);
    return Number.isFinite(age) && age <= WEATHER_STALE_MS ? this.cache : null;
  }

  /** 실패해도 마지막 캐시를 지우지 않는다 */
  async refresh(): Promise<void> {
    try {
      const text = await this.deps.fetchText(WEATHER_URL);
      const parsed = parseWeather(JSON.parse(text) as unknown, this.deps.now());
      if (!parsed) return;
      this.cache = parsed;
      try {
        writeJsonAtomic(this.deps.cacheFile, parsed);
      } catch {
        // 캐시를 못 써도 메모리 값으로 계속 간다
      }
      this.deps.onChange();
    } catch {
      // 네트워크·JSON 오류 — 마지막 캐시 유지
    }
  }
}
