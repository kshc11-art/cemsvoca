// 이 기기에만 두는 것(localStorage): 적던 글, 보던 자리. 기록이 아니라 편의이므로 백업에 넣지 않고, 저장이 막힌 기기에서는 없는 것과 같다.
const box = () => { try { return globalThis.localStorage as Storage | undefined; } catch { return undefined; } };

export function recall<T>(key: string): T | null {
  try { return JSON.parse(box()?.getItem(key) ?? 'null') as T | null; } catch { return null; }
}
/** null이면 지운다 */
export function remember(key: string, value: unknown): void {
  try { if (value === null) box()?.removeItem(key); else box()?.setItem(key, JSON.stringify(value)); } catch { /* 저장이 막힌 기기 */ }
}

// ── 시트에서 적던 것: 저장하지 않고 닫아도 같은 것을 다시 열면 이어진다 ──

const SHEETS = 'cems.sheets';
const SHEETS_KEPT = 20;
type Sheets = Record<string, { at: number; value: unknown }>;
const sheets = (): Sheets => { const all = recall<Sheets>(SHEETS); return all && typeof all === 'object' && !Array.isArray(all) ? all : {}; };

export function sheetDraft<T>(key: string): T | null { return (sheets()[key]?.value ?? null) as T | null; }
/** null이면 잊는다. 오래된 것부터 스무 개만 남긴다 */
export function keepSheet(key: string, value: unknown, now = Date.now()): void {
  const { [key]: _old, ...rest } = sheets();
  const next = value === null ? rest : { ...rest, [key]: { at: now, value } };
  const kept = Object.entries(next).sort(([, a], [, b]) => b.at - a.at).slice(0, SHEETS_KEPT);
  remember(SHEETS, kept.length ? Object.fromEntries(kept) : null);
}

// ── 최근 오류 ── 원인을 찾을 때 설정에서 복사한다. 단어와 뜻은 적지 않고, 열쇠처럼 보이는 글자는 가린다
const ERRORS = 'cems.errors';
const KEPT_ERRORS = 15;
export const recentErrors = (): string[] => recall<string[]>(ERRORS) ?? [];
export function noteError(error: unknown): void {
  const { message, stack } = error instanceof Error ? error : { message: String(error), stack: '' };
  const where = (stack ?? '').split('\n').filter((l) => /:\d+:\d+/.test(l)).slice(0, 3).map((l) => l.trim().replace(/https?:\/\/[^\s)]*\//g, '')).join(' < ');
  const line = `${new Date().toISOString()} ${message.slice(0, 200)} ${where}`.replace(/\b(github_pat_|gh[a-z]_)\w+/g, '$1…').trim();
  remember(ERRORS, [...recentErrors(), line].slice(-KEPT_ERRORS));
}
