import type { Clock } from './types.ts';

export const DAY_MS = 86_400_000;
const BOUNDARY_MS = 4 * 3_600_000;

/** 학습일 번호: 기기 현지 시각 04시에 바뀌는 날의 1970.1.1.부터의 일수 */
export function studyDay(c: Clock): number {
  return Math.floor((c.ms + c.tz * 60_000 - BOUNDARY_MS) / DAY_MS);
}

export function dateOf(day: number): { y: number; m: number; d: number } {
  const t = new Date(day * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function ymd(day: number): number {
  const { y, m, d } = dateOf(day);
  return y * 10000 + m * 100 + d;
}

export function dayOfYmd(n: number): number {
  return Math.floor(Date.UTC(Math.floor(n / 10000), (Math.floor(n / 100) % 100) - 1, n % 100) / DAY_MS);
}

/** 라이브러리에 넘기는 시각: 학습일의 정오(8장) */
export function noon(day: number): Date {
  return new Date(day * DAY_MS + DAY_MS / 2);
}
