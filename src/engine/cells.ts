// 고침의 칸(0.11.0): 품사와 풀이의 칸(Fix.pos, Fix.extra), 분류의 칸(Mark.attrs). 칸 하나의 고침을 적고(put) 새 자료와 견주는(settle) 규칙은 뜻·읽기와 같다
import type { AttrValue } from './libraryTypes.ts';
import type { Fix, Fixed, FixPatch, Mark } from './types.ts';

/** 고침 하나와 자료의 값(없으면 undefined)을 견준다: 같아졌으면 지우고, 다르게 바뀌었으면 old를 바꾸고 changed, 없으면 gone */
export function settle(f: Fixed | undefined, src: string | undefined): Fixed | undefined {
  if (!f) return undefined;
  const { changed: _c, gone: _g, ...plain } = f;
  if (src === undefined) return f.gone ? f : { ...plain, ...(f.changed ? { changed: true as const } : {}), gone: true };
  if (src === f.v) return undefined;
  if (src !== f.old) return { ...plain, old: src, changed: true };
  return f.gone ? { ...plain, ...(f.changed ? { changed: true as const } : {}) } : f;
}

/**
 * 칸 하나를 고친다: 자료의 값으로 고치면 고침이 없어진다. old는 처음의 자료 값 그대로다.
 * 같은 값을 다시 넣으면('내 것 그대로') 원본이 바뀌었다는 표시만 걷힌다. 자료에서 없어졌다는 표시는 사실이므로 남는다
 */
export function put(f: Fixed | undefined, cur: string, v: string | undefined, at: number): { fix: Fixed | undefined; value: string } {
  if (v === undefined) return { fix: f, value: cur };
  const old = f?.old ?? cur;
  if (v === old) return { fix: undefined, value: old };
  const gone = f?.gone ? { gone: true as const } : {};
  return { fix: f && v === f.v ? { v, old, at: f.at, ...gone } : { v, old, at, ...gone }, value: v };
}

type Cells = { pos?: string; extra?: Record<string, string> };

/**
 * 풀이의 칸으로 고칠 수 있는 이름: 두 낱말 파일의 extra에 있는 칸 모두다 [측정 2026.12.29.: 영어 en, syn, ant, colloc, topic2, error, usage, similar, function, koAlt, literal, formal,
 * separable, transparency, origin. 중국어 simp, syn, ant, colloc, measure, readCN, tw, koSuggest]. 모르는 이름은 말없이 버리지 않고 던진다(cellName)
 */
export const CELLS = ['en', 'koAlt', 'koSuggest', 'syn', 'similar', 'ant', 'colloc', 'formal', 'error', 'usage', 'literal', 'function', 'separable', 'transparency', 'origin', 'topic2', 'measure', 'tw', 'simp', 'readCN'];
const cellName = (k: string): string => { if (!CELLS.includes(k)) throw new Error(`모르는 칸: ${k}`); return k; };

/** 품사와 풀이의 칸에 고침을 입힌 것. 바뀌는 것이 없으면 받은 것 그대로 */
export function withCells<T extends Cells>(x: T, fix: Fix | undefined): T {
  if (!fix?.pos && !fix?.extra) return x;
  const extra = { ...x.extra };
  for (const [k, f] of Object.entries(fix.extra ?? {})) { if (f.v === '') delete extra[k]; else extra[k] = f.v; }
  const { pos: _p, extra: _e, ...rest } = x;
  const pos = fix.pos ? fix.pos.v : x.pos;
  const next = { ...rest, ...(pos ? { pos } : {}), ...(Object.keys(extra).length ? { extra } : {}) } as T;
  return JSON.stringify(next) === JSON.stringify(x) ? x : next;
}

/**
 * 품사와 풀이의 칸을 고친다(cur는 고침을 입힌 지금의 값). 받은 칸만 바꾸고, 자료의 값으로 돌아간 칸의 고침은 없어진다.
 * set: 받은 칸마다 이제 서야 할 값(빈 글이면 그 칸이 없다). 고침이 없어진 칸은 자료의 값이다
 */
export function putCells(fix: Fix | undefined, cur: Cells, patch: FixPatch, at: number): { fix: Pick<Fix, 'pos' | 'extra'>; set: (x: Cells) => Cells } {
  const pos = put(fix?.pos, cur.pos ?? '', patch.pos?.trim(), at);
  const extra: Record<string, Fixed> = { ...fix?.extra };
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(patch.extra ?? {})) {
    const r = put(fix?.extra?.[cellName(k)], cur.extra?.[k] ?? '', v.trim().slice(0, 2000), at);
    if (r.fix) extra[k] = r.fix; else delete extra[k];
    values[k] = r.value;
  }
  const set = (x: Cells): Cells => {
    const next = { ...x.extra };
    for (const [k, v] of Object.entries(values)) { if (v) next[k] = v; else delete next[k]; }
    const { pos: _p, extra: _e, ...rest } = x;
    const p = patch.pos === undefined ? x.pos : pos.value;
    return { ...rest, ...(p ? { pos: p } : {}), ...(Object.keys(next).length ? { extra: next } : {}) };
  };
  return { fix: { ...(pos.fix ? { pos: pos.fix } : {}), ...(Object.keys(extra).length ? { extra } : {}) }, set };
}

/** 새 자료(src, 없어졌으면 undefined)와 견준 품사와 풀이의 칸의 고침 */
export function settleCells(fix: Fix, src: Cells | undefined): Pick<Fix, 'pos' | 'extra'> {
  const pos = settle(fix.pos, src ? src.pos ?? '' : undefined);
  const extra = Object.fromEntries(Object.entries(fix.extra ?? {}).flatMap(([k, f]) => { const x = settle(f, src ? src.extra?.[k] ?? '' : undefined); return x ? [[k, x] as const] : []; }));
  return { ...(pos ? { pos } : {}), ...(Object.keys(extra).length ? { extra } : {}) };
}

/** 직접 만든 말은 원본이 없다: 칸을 그대로 바꾼다(고침을 적지 않는다) */
export function directCells<T extends Cells>(x: T, patch: FixPatch): T {
  const extra = { ...x.extra };
  for (const [k, v] of Object.entries(patch.extra ?? {})) { cellName(k); if (v.trim()) extra[k] = v.trim().slice(0, 2000); else delete extra[k]; }
  const { pos: _p, extra: _e, ...rest } = x;
  const pos = patch.pos !== undefined ? patch.pos.trim() : x.pos;
  return { ...rest, ...(pos ? { pos } : {}), ...(Object.keys(extra).length ? { extra } : {}) } as T;
}

/** 분류의 칸: 사용자의 값을 적거나(출처 'user') 빈 글이면 거둔다. '대만에서 쓰지 않는 말'(tw)은 fixItem이 따로 한다 */
export function withAttrs(mark: Mark, patch: Record<string, string> | undefined): Mark {
  if (!patch) return mark;
  const attrs: Record<string, AttrValue> = { ...mark.attrs };
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'tw') continue;
    if (v.trim()) attrs[k] = { v: v.trim(), by: 'user' };
    else if (attrs[k]?.by === 'user') delete attrs[k];
  }
  const { attrs: _a, ...rest } = mark;
  return Object.keys(attrs).length ? { ...rest, attrs } : rest;
}
