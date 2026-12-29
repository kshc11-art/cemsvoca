// 새 덱의 제안과 이름, 덱의 조건을 읽는 말.
import type { Deck, DeckQuery, Lang, Upload } from '../engine/index.ts';
import { attrName, fullName, valueName, type Counts } from './attrs.ts';
import { langName } from './format.ts';

export type Preset = { key: string; label: string; query: Pick<DeckQuery, 'kind' | 'attrs'>; sort: string[] };

/** 값의 정해진 순서대로. 파일이 순서를 주지 않으면 이름순 */
function valuesOf(name: string, counts: Counts, uploads: Upload[]): string[] {
  const order = uploads.flatMap((u) => u.attrs?.[name]?.values ?? []);
  const at = (v: string) => (order.includes(v) ? order.indexOf(v) : order.length);
  return Object.keys(counts[name] ?? {}).sort((a, b) => at(a) - at(b) || a.localeCompare(b, 'ko', { numeric: true }));
}

/** 첫 제안: 영어는 표현, 중국어는 자주 쓰는 단어 */
export function presetsOf(lang: Lang, counts: Counts, uploads: Upload[]): Preset[] {
  const isZh = lang.startsWith('zh');
  const [top] = valuesOf('priority', counts, uploads);
  const byPriority = top ? ['priority'] : ['file'];
  const expr: Preset[] = counts.kind?.expr ? [{ key: 'expr', label: '표현', query: { kind: ['expr'] }, sort: isZh ? byPriority : ['file'] }] : [];
  const common: Preset[] = top ? [{ key: 'common', label: '자주 쓰는 단어', query: { kind: ['word'], attrs: { priority: [top] } }, sort: ['priority'] }] : [];
  const exams = (isZh ? ['tocfl', 'hsk'] : []).filter((name) => counts[name])
    .map((name): Preset => ({ key: name, label: `${attrName(name, uploads)} 단어`, query: { attrs: { [name]: valuesOf(name, counts, uploads) } }, sort: [name] }));
  const lists = valuesOf('list', counts, uploads).map((v): Preset => ({ key: `list:${v}`, label: v, query: { attrs: { list: [v] } }, sort: byPriority }));
  const all: Preset = { key: 'all', label: '전체', query: {}, sort: byPriority };
  return [...(isZh ? [...common, ...exams, ...expr] : [...expr, ...common]), ...lists, all];
}

/** 조건을 직접 바꾼 덱의 이름: 표현의 종류, 목록, 급수, 단어나 표현 가운데 먼저 있는 것 */
export function queryLabel({ kind, sheet, attrs = {} }: Pick<DeckQuery, 'kind' | 'sheet' | 'attrs'>, uploads: Upload[]): string {
  if (sheet?.length) return sheet.map((v) => valueName('sheet', v)).join('·');
  if (attrs.list?.length === 1) return attrs.list[0]!;
  const exam = ['tocfl', 'hsk'].find((name) => attrs[name]?.length);
  if (exam && kind?.join() !== 'expr') return `${attrName(exam, uploads)} 단어`;
  return valueName('kind', kind?.length === 1 ? kind[0]! : 'word');
}

export const deckName = (lang: Lang, label: string): string => `${langName(lang)} ${label}`;

const SORT: Record<string, string> = { priority: '우선순위순', file: '파일순', random: '무작위' };
/** 고를 수 있는 순서: 우선순위, 그 언어의 급수, 파일 */
export function sortsOf(lang: Lang, counts: Counts, sort: string[]): { value: string; label: string }[] {
  const [now] = sort;
  const level = now && !(now in SORT) ? now : (lang.startsWith('zh') ? ['tocfl', 'hsk'] : ['cefr']).find((name) => counts[name]);
  return [...(counts.priority ? ['priority'] : []), ...(level ? [level] : []), 'file', 'random'].map((value) => ({ value, label: SORT[value] ?? `${attrName(value)}순` }));
}

/** 덱의 조건 한 줄: 몇 달 후에 보아도 무엇을 담은 덱인지 알 수 있게 */
export function queryText({ query, sort, picked }: Pick<Deck, 'query' | 'sort' | 'picked'>, uploads: Upload[]): string {
  if (!query) return '';
  const list = (name: string, values: string[]) => {
    const order = uploads.flatMap((u) => u.attrs?.[name]?.values ?? []);
    // 그 급수의 값을 모두 담으면 이름만
    if (values.length > 2 && order.length > 0 && order.every((v) => values.includes(v))) return `${attrName(name, uploads)} 전체`;
    return values.map((v) => fullName(name, v)).join(', ');
  };
  const parts = [
    ...(query.kind?.length ? [list('kind', query.kind)] : []), ...(query.sheet?.length ? [list('sheet', query.sheet)] : []),
    ...Object.entries(query.attrs ?? {}).filter(([, v]) => v.length).map(([name, v]) => list(name, v)),
    ...(query.tags?.length ? [`태그 ${query.tags.join(', ')}`] : []),
  ];
  const [first = 'file'] = sort ?? [];
  return [parts.length ? parts.join(' · ') : '전체', ...(query.sure ? ['확인된 값만'] : []), picked ? `무작위 ${picked.length}개` : SORT[first] ?? `${attrName(first, uploads)}순`].join(' · ');
}
