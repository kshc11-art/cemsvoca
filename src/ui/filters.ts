// 표현장의 필터: 값 하나하나의 세 상태(포함, 뺌, 해제)와 켠 것의 이름, 이름표 하나를 지운 필터.
import type { Deck, Facets, Filter, Sort, Upload } from '../engine/index.ts';
import { attrName, fullName } from './attrs.ts';
import { courseName, DIR, examName, GROUP, KIND_NAME, STATUS } from './format.ts';

export type { Sort };
export const SORTS: Record<Sort, string> = { due: '기한', recent: '최근', alpha: '가나다', added: '넣은 날', missRate: '틀린 비율', hitRate: '맞힌 비율', reps: '복습 횟수', random: '무작위' };

type ListKey = 'status' | 'kind' | 'dir' | 'course' | 'packs' | 'level' | 'exam' | 'group' | 'tags';
type FlagKey = 'star' | 'noted' | 'lost' | 'dup' | 'wrong' | 'passed' | 'off';
/** 켜고 끄는 값 하나 */
export type Atom = { [K in ListKey]: { key: K; v: NonNullable<Filter[K]>[number] } }[ListKey] | { key: 'attrs'; name: string; v: string } | { key: FlagKey } | { key: 'recent'; v: 'met' | 'missed' } | { key: 'added'; v: 'today' | '7' | '30' };
export type FilterChip = { key: string; label: string; /** 뺀 조건 */ isOut: boolean; /** 배우는 글자의 이름표(대화와 글의 제목) */ isLearn?: boolean; without: Filter };

const LISTS: ListKey[] = ['group', 'status', 'kind', 'tags', 'dir', 'course', 'packs', 'level', 'exam'];
const FLAGS: Record<FlagKey, string> = { lost: '놓친 표현', star: '북마크', noted: '메모', wrong: '오답노트', dup: '같은 단어', passed: '넘긴 말', off: '숨긴 말' };
const RECENT = { met: '만남 7일', missed: '틀림 7일' };
const ADDED = { today: '오늘 넣음', 7: '7일 안에 넣음', 30: '30일 안에 넣음' };

/** 비어 있는 그룹은 지워서 같은 필터가 하나의 모양을 갖게 한다 */
export function tidy(f: Filter): Filter {
  const isEmpty = (v: unknown): boolean => v === undefined || v === false || v === '' || (typeof v === 'object' && v !== null && !Object.keys(v).length);
  const { attrs, not, ...rest } = f;
  const values = Object.fromEntries(Object.entries(attrs ?? {}).filter(([, v]) => v.length));
  return Object.fromEntries(Object.entries({ ...rest, attrs: values, not: not && tidy(not), ...(isEmpty(values) && isEmpty(not?.attrs) && { sure: false }) }).filter(([, v]) => !isEmpty(v))) as Filter;
}

const has = (f: Filter, a: Atom): boolean => {
  if (a.key === 'attrs') return f.attrs?.[a.name]?.includes(a.v) ?? false;
  if (!('v' in a)) return f[a.key] === true;
  if (a.key === 'recent' || a.key === 'added') return f[a.key] === a.v;
  return ((f[a.key] ?? []) as unknown[]).includes(a.v);
};
function put(f: Filter, a: Atom, isOn: boolean): Filter {
  const next = (list: unknown[] = []) => (isOn ? [...list.filter((x) => x !== (a as { v: unknown }).v), (a as { v: unknown }).v] : list.filter((x) => x !== (a as { v: unknown }).v));
  if (a.key === 'attrs') return { ...f, attrs: { ...f.attrs, [a.name]: next(f.attrs?.[a.name]) as string[] } };
  if (!('v' in a)) return { ...f, [a.key]: isOn };
  if (a.key === 'recent' || a.key === 'added') return { ...f, [a.key]: isOn ? a.v : undefined };
  return { ...f, [a.key]: next(f[a.key]) };
}
export const stateOf = (f: Filter, a: Atom): 'in' | 'out' | null => (has(f, a) ? 'in' : has(f.not ?? {}, a) ? 'out' : null);
/** 포함 → 뺌 → 해제. 숨긴 말만은 뺄 것이 없다(없으면 원래 나오지 않는다) */
export function turn(f: Filter, a: Atom): Filter {
  const now = stateOf(f, a);
  const { sure } = f;
  const next = now === null ? put(f, a, true) : now === 'out' ? without(f, a) : { ...put(f, a, false), ...(a.key !== 'off' && { not: { ...put(f.not ?? {}, a, true), sure } }) };
  return tidy(next);
}
const without = (f: Filter, a: Atom): Filter => tidy({ ...put(f, a, false), ...(f.not && { not: put(f.not, a, false) }) });

/** 켜진 값 모두: 포함한 것이 앞, 뺀 것이 뒤 */
export function atomsOf(f: Filter): Atom[] {
  return [
    ...LISTS.flatMap((key) => ((f[key] ?? []) as unknown[]).map((v) => ({ key, v }) as Atom)),
    ...Object.entries(f.attrs ?? {}).flatMap(([name, values]) => values.map((v): Atom => ({ key: 'attrs', name, v }))),
    ...(Object.keys(FLAGS) as FlagKey[]).flatMap((key): Atom[] => (f[key] ? [{ key }] : [])),
    ...(f.recent ? [{ key: 'recent', v: f.recent } as Atom] : []), ...(f.added ? [{ key: 'added', v: f.added } as Atom] : []),
  ];
}
function nameOf(a: Atom, facets: Facets, uploads: Upload[]): string {
  switch (a.key) {
    case 'status': return STATUS[a.v];
    case 'kind': return KIND_NAME[a.v];
    case 'group': return GROUP[a.v];
    case 'tags': return a.v === 'none' ? '태그 없음' : a.v;
    case 'dir': return DIR[a.v];
    case 'course': return courseName(a.v);
    case 'packs': return facets.packs.find((p) => p.id === a.v)?.title ?? a.v;
    case 'level': return `수준 ${a.v}`;
    case 'exam': return examName(a.v);
    case 'attrs': return a.v === 'none' ? `${attrName(a.name, uploads)} 미지정` : fullName(a.name, a.v);
    case 'recent': return RECENT[a.v];
    case 'added': return ADDED[a.v];
    default: return FLAGS[a.key];
  }
}

export function chipsOf(f: Filter, facets: Facets, uploads: Upload[] = [], decks: Deck[] = []): FilterChip[] {
  const chips = (from: Filter, isOut: boolean) => atomsOf(from).map((a): FilterChip => ({ key: `${isOut}:${JSON.stringify(a)}`, label: nameOf(a, facets, uploads), isOut, ...((a.key === 'packs' || (a.key === 'tags' && a.v !== 'none')) && { isLearn: true }), without: without(f, a) }));
  return [
    ...(f.deck ? [{ key: 'deck', label: decks.find((d) => d.id === f.deck)?.name ?? '지운 덱', isOut: false, isLearn: true, without: tidy({ ...f, deck: undefined }) }] : []),
    ...chips(f, false),
    ...(f.sure ? [{ key: 'sure', label: '확인된 값만', isOut: false, without: tidy({ ...f, sure: false, ...(f.not && { not: { ...f.not, sure: false } }) }) }] : []),
    ...chips(f.not ?? {}, true),
  ];
}

/** 검색어를 뺀 필터가 비었는지 */
export const isPlain = ({ q: _q, ...rest }: Filter): boolean => Object.keys(tidy(rest)).length === 0;

export const sameFilter = (a: Filter, b: Filter): boolean => JSON.stringify(sorted(tidy(a))) === JSON.stringify(sorted(tidy(b)));
const sorted = (x: unknown): unknown => (Array.isArray(x) ? [...x].sort() : typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : x);
