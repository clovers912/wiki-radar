// 인사 띠의 문구 — 시간대 · 날·철 · 날씨 한마디 · 클로버 한마디. 순수 함수만(설계 2026-12-02 §5.2).

export interface WeatherNow {
  temp: number;
  /** WMO 날씨 코드 */
  code: number;
  max: number;
  min: number;
  rainProb: number;
  /** 받은 시각(ISO) */
  fetchedAt: string;
}

export interface GreetingView {
  firstToday: boolean;
  weather: WeatherNow | null;
}

/** 큰 줄 — 시간대별. 하루 첫 실행이 아니면 「다시 왔네요」 */
export function greetingLine(hour: number, name: string, firstToday: boolean): string {
  if (!firstToday) return `다시 왔네요, ${name}~`;
  if (hour < 5) return `늦은 밤이에요, ${name}~ 무리하지 마요`;
  if (hour < 9) return `좋은 아침이에요, ${name}~`;
  if (hour < 11) return `굿모닝! ${name}~`;
  if (hour < 14) return `점심은 챙겨 먹었어요, ${name}?`;
  if (hour < 17) return `좋은 오후예요, ${name}~`;
  if (hour < 20) return `오늘도 수고했어요, ${name}~`;
  return `편안한 저녁 보내요, ${name}~`;
}

function parseYmd(s: string): { y: number; m: number; d: number } | null {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return mt ? { y: Number(mt[1]), m: Number(mt[2]), d: Number(mt[3]) } : null;
}

/** 날짜를 일 단위 정수로(UTC 자정 기준 — 시간대 영향 없이 차이만 쓴다) */
function dayNumber(s: string): number | null {
  const p = parseYmd(s);
  return p ? Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86_400_000) : null;
}

/** 작은 줄 — 공휴일 > 3일 안 공휴일 > 연말 > 새해 > 요일. 해당 없으면 null(화면은 날짜만) */
export function dayLine(today: string, name: string, holidays: readonly { date: string; name: string }[]): string | null {
  const p = parseYmd(today);
  const n = dayNumber(today);
  if (!p || n === null) return null;
  const same = holidays.find((h) => h.date === today);
  if (same) return `${same.name}이에요, 푹 쉬어요`;
  let soon: { name: string; gap: number } | null = null;
  for (const h of holidays) {
    const hn = dayNumber(h.date);
    if (hn === null) continue;
    const gap = hn - n;
    if (gap >= 1 && gap <= 3 && (!soon || gap < soon.gap)) soon = { name: h.name, gap };
  }
  if (soon) return `곧 ${soon.name}이에요`;
  if (p.m === 12 && p.d >= 24) return '올해도 고생 많았어요';
  if (p.m === 1 && p.d <= 7) return '새해 복 많이 받아요';
  const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay(); // 0=일
  if (wd === 1) return '이번 주도 천천히 가 봐요';
  if (wd === 5) return `한 주 버틴 ${name}, 최고예요`;
  if (wd === 6 || wd === 0) return '쉬는 날엔 푹 쉬어요';
  return null;
}

function isSnow(code: number): boolean {
  return (code >= 71 && code <= 77) || code === 85 || code === 86;
}

function isRain(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);
}

/** WMO 날씨 코드 → 짧은 이름 */
export function weatherLabel(code: number): string {
  if (code === 0) return '맑음';
  if (code === 1 || code === 2) return '구름 조금';
  if (code === 3) return '흐림';
  if (code === 45 || code === 48) return '안개';
  if (code >= 80 && code <= 82) return '소나기';
  if (code >= 51 && code <= 67) return '비';
  if (isSnow(code)) return '눈';
  if (code >= 95 && code <= 99) return '뇌우';
  return '흐림';
}

/** 날씨 한마디 — 눈 > 비·강수확률 50% 이상 > 최저 0° 이하 > 최고 30° 이상 > 맑음 */
export function weatherNudge(w: WeatherNow): string | null {
  if (isSnow(w.code)) return '눈 와요, 미끄럼 조심';
  if (isRain(w.code) || w.rainProb >= 50) return '우산 챙겨요';
  if (w.min <= 0) return '따뜻하게 입어요';
  if (w.max >= 30) return '더위 조심해요';
  if (w.code === 0) return '맑아요, 잠깐 바람 쐬어요';
  return null;
}

/** 세잎클로버(꽃말 「행복」)에 붙이는 짧은 한마디 30개 */
export const CLOVER_LINES: readonly string[] = [
  '작은 행복은 늘 발밑에 피어 있어요',
  '오늘 하루도 따뜻한 쪽으로 걸어가요',
  '잘하려 하지 않아도 충분히 좋은 날이에요',
  '숨 한 번 고르면 마음도 한결 가벼워져요',
  '네 잎이 아니어도 세 잎이면 충분해요',
  '커피 한 모금의 여유도 행복이에요',
  '천천히 가도 길은 이어져 있어요',
  '오늘의 작은 일 하나가 내일을 포근하게 해요',
  '창밖을 잠깐 바라보는 것도 쉼이에요',
  '애쓴 만큼 스스로에게도 다정해요',
  '풀잎 사이로 햇살이 슬며시 들어와요',
  '지금 이 자리에도 행운이 앉아 있어요',
  '느긋한 마음이 하루를 부드럽게 해 줘요',
  '고마운 일 하나만 떠올려 봐요',
  '조금 서툴러도 괜찮은 하루예요',
  '따뜻한 차 한 잔처럼 천천히 풀어져요',
  '오늘도 잘 해내고 있다는 걸 알아요',
  '작은 웃음 하나가 하루를 환하게 밝혀요',
  '바쁜 날에도 마음 한쪽엔 봄을 두어요',
  '당신 곁에 좋은 일이 살금살금 다가와요',
  '쉬어 가는 시간도 하루의 소중한 한 칸이에요',
  '이슬 맺힌 풀잎처럼 맑게 시작해요',
  '오늘의 행복은 아주 사소한 곳에 숨어 있어요',
  '마음에 작은 초록 하나 심어 두어요',
  '서두르지 않아도 꽃은 제때 피어나요',
  '누군가에게 건네는 인사가 행복이 돼요',
  '포근한 바람이 어깨를 토닥여 줄 거예요',
  '오늘 잘 먹고 잘 쉬는 게 제일 큰일이에요',
  '하루가 끝나면 좋았던 순간만 하나 기억해요',
  '당신의 오늘에 행복이 살포시 내려앉아요',
];

/** 오늘의 한마디 — 날짜 번호에 7(30과 서로소)을 곱해 흩뜨린다. 같은 날은 같은 값, 30일 연속은 전부 다르다 */
export function cloverLine(today: string): string {
  const n = dayNumber(today) ?? 0;
  const len = CLOVER_LINES.length;
  return CLOVER_LINES[(((n * 7) % len) + len) % len]!;
}
