// 백업 파일의 형식과 검사(설계서 6.7). 저장소를 읽고 쓰는 일은 store.ts가 한다.
import type { StoreName } from './db.ts';
import { DB_VERSION } from './db.ts';

const FORMAT = 'cems-backup-1';
const CONTENT = ['packs', 'items', 'variants', 'library'] as const satisfies StoreName[];
const STATE = ['cards', 'progress', 'days', 'checks', 'flags', 'marks', 'decks', 'uploads', 'running'] as const satisfies StoreName[];
/** 이 자리가 생기기 전에 만든 백업에는 없다 */
const LATER = ['library', 'decks', 'uploads', 'running'] as const;

/** 저장소마다의 줄. 대기열(aijobs)과 열쇠(settings의 'secrets' 줄, settings.ai.key)는 들어 있지 않다 */
export type Rows = Record<(typeof CONTENT)[number] | (typeof STATE)[number] | 'log', object[]> & { settings: Record<string, unknown> };

/** checksum: 내용이 바뀌었거나 잘림. newer: 더 새 앱이 만든 백업. broken: 검사값은 맞지만 있어야 할 것이 없음 */
export type BackupError = 'not-json' | 'format' | 'newer' | 'checksum' | 'broken';

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const pick = <K extends keyof Rows>(rows: Rows, names: readonly K[]) => Object.fromEntries(names.map((name) => [name, rows[name]]));

export async function pack(rows: Rows, app: string, at: Date): Promise<string> {
  const parts = {
    content: JSON.stringify(pick(rows, CONTENT)),
    state: JSON.stringify(pick(rows, STATE)),
    log: JSON.stringify(rows.log),
    settings: JSON.stringify(rows.settings),
  };
  const head = JSON.stringify({ format: FORMAT, exportedAt: at.toISOString(), app, db: DB_VERSION }).slice(1, -1);
  const body = Object.entries(parts).map(([name, json]) => `"${name}":${json}`).join(',');
  return `{${head},${body},"sha256":"${await sha256(Object.values(parts).join(''))}"}`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isRows = (value: unknown): value is object[] => Array.isArray(value) && value.every(isObject);

export async function unpack(text: string): Promise<{ rows: Rows; exportedAt: string } | BackupError> {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return 'not-json';
  }
  if (!isObject(file) || file.format !== FORMAT || typeof file.db !== 'number') return 'format';
  if (file.db > DB_VERSION) return 'newer';
  const { content, state, log, settings } = file;
  // JSON은 읽었다가 다시 써도 같은 글자가 된다. 파일을 보기 좋게 고쳐 저장해도 검사값이 맞는다.
  const sum = await sha256([content, state, log, settings].map((part) => JSON.stringify(part)).join(''));
  if (file.sha256 !== sum) return 'checksum';
  if (!isObject(content) || !isObject(state) || !isObject(settings)) return 'broken';
  const rows = { ...pick(content as Rows, CONTENT), ...pick(state as Rows, STATE), log, settings } as Rows;
  for (const name of LATER) rows[name] ??= [];
  if (![...CONTENT, ...STATE, 'log' as const].every((name) => isRows(rows[name]))) return 'broken';
  return { rows, exportedAt: String(file.exportedAt) };
}
