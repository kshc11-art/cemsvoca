// 표현장의 필터: 켠 것의 이름과, 이름표 하나를 지운 필터.
import type { Facets, Filter } from '../engine/index.ts';
import { courseName, DIR, examName, KIND_NAME, STATUS } from './format.ts';

export type Sort = 'due' | 'recent';
export type FilterChip = { key: string; label: string; /** 배우는 글자의 이름표(묶음 제목) */ isLearn?: boolean; without: Filter };

type ListKey = 'status' | 'kind' | 'dir' | 'course' | 'packs' | 'level' | 'exam';

/** 비어 있는 그룹은 지워서 같은 필터가 하나의 모양을 갖게 한다 */
export function tidy(f: Filter): Filter {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== false && v !== '' && !(Array.isArray(v) && !v.length))) as Filter;
}

export function toggle<K extends ListKey>(f: Filter, key: K, value: NonNullable<Filter[K]>[number]): Filter {
  const list = (f[key] ?? []) as unknown[];
  return tidy({ ...f, [key]: list.includes(value) ? list.filter((x) => x !== value) : [...list, value] });
}

export function chipsOf(f: Filter, facets: Facets): FilterChip[] {
  const out: FilterChip[] = [];
  const add = <K extends ListKey>(key: K, name: (value: NonNullable<Filter[K]>[number]) => string, isLearn = false) => {
    for (const value of (f[key] ?? []) as NonNullable<Filter[K]>[number][]) out.push({ key: `${key}:${value}`, label: name(value), isLearn, without: toggle(f, key, value) });
  };
  add('status', (v) => STATUS[v]);
  add('kind', (v) => KIND_NAME[v]);
  add('dir', (v) => DIR[v]);
  add('course', courseName);
  add('packs', (id) => facets.packs.find((p) => p.id === id)?.title ?? id, true);
  add('level', (v) => `수준 ${v}`);
  add('exam', examName);
  if (f.star) out.push({ key: 'star', label: '북마크', without: tidy({ ...f, star: false }) });
  if (f.noted) out.push({ key: 'noted', label: '메모', without: tidy({ ...f, noted: false }) });
  if (f.recent) out.push({ key: 'recent', label: f.recent === 'met' ? '만남 7일' : '틀림 7일', without: tidy({ ...f, recent: undefined }) });
  return out;
}

/** 검색어를 뺀 필터가 비었는지 */
export const isPlain = ({ q: _q, ...rest }: Filter): boolean => Object.keys(tidy(rest)).length === 0;

export const sameFilter = (a: Filter, b: Filter): boolean => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (f: Filter) => Object.entries(tidy(f)).sort(([a], [b]) => (a < b ? -1 : 1));
