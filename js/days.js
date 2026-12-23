// 날짜 계산 (순수 함수). 하루는 기기 현지 시간 새벽 4시에 바뀐다.
// 날짜는 'YYYY-MM-DD' 문자열(dayKey)로 다룬다.

export const DAY_START_HOUR = 4;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n) => String(n).padStart(2, '0');

/** Date → 하루 키. 새벽 4시 전이면 전날로 친다. */
export function dayKey(date, startHour = DAY_START_HOUR) {
  const d = new Date(date.getTime());
  if (d.getHours() < startHour) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isDayKey(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function toUTC(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(key, n) {
  const t = new Date(toUTC(key) + n * 86400000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** b - a (일 수) */
export function diffDays(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

export function formatDayKo(key) {
  const [, m, d] = key.split('-').map(Number);
  const w = new Date(toUTC(key)).getUTCDay();
  return `${m}월 ${d}일 (${WEEKDAYS[w]})`;
}
