import type { CardKey, Mark, Pack, PackProgress, Stage } from './types.ts';

/** 엔진이 스스로 만든 상태에서 꺼내는 값. 없으면 상태가 깨진 것이다 */
export function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('엔진 상태가 맞지 않음');
  return v;
}

export const cardKey = (k: CardKey): string => `${k.itemId}|${k.dir}`;
export const keyOf = (itemId: string, dir: CardKey['dir']): string => `${itemId}|${dir}`;
/** 북마크나 메모가 있는 항목 */
export const notedIn = (marks: Mark[]): string[] => marks.filter((m) => m.star || m.note).map((m) => m.itemId);
export const lineRef = (packId: string, lineId: string): string => `${packId}/${lineId}`;

/** 과정: 언어와 묶음 종류의 조합 */
export const courseOf = (p: Pick<Pack, 'lang' | 'kind'>): string => `${p.lang}.${p.kind}`;

export function newProgress(packId: string): PackProgress {
  return { packId, status: 'new', step: 'D1', days: 0, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {} };
}

const LABEL = { D1: '처음 듣기', D2: '줄 보기', D3: '줄 따라 말하기', D4: '다시 듣기', D5: '이어 따라 말하기', R1: '역할 말하기', R2: '역할 말하기', NOW: '새 상황', READ: '읽기', CHUNK: '끊어 읽기' };

export function stepLabel(step: PackProgress['step']): string | null {
  return step === 'END' ? null : LABEL[step];
}

export function stageLabel(stage: Stage, pack: Pack): string {
  if (stage.sec === 'text') return LABEL[stage.kind];
  if (stage.kind === 'role') return LABEL.R1;
  if (stage.kind === 'again') return '다시 읽기';
  const t = (pack.tryouts ?? []).find((x) => x.id === stage.tryout);
  return t && t.when !== 'now' ? '지연 확인' : LABEL.NOW;
}

/** 같은 키는 마지막 값만 남긴다 */
export function lastByKey<T>(list: T[], key: (x: T) => string): T[] {
  const m = new Map<string, T>();
  for (const x of list) m.set(key(x), x);
  return [...m.values()];
}
