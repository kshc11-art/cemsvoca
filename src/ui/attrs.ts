// 속성(급수, 우선순위, 격식 등)의 화면 이름과 값의 순서. 필터, 덱의 조건, 자세히, 답 화면이 함께 쓴다.
import type { AttrBy, AttrValue, Snapshot, Upload } from '../engine/index.ts';
import { FREQ_NAMES, isSure } from '../engine/index.ts';
import { TOCFL } from './format.ts';

const NAMES: Record<string, string> = {
  cefr: 'CEFR', hsk: 'HSK', tocfl: 'TOCFL', tbcl: 'TBCL', priority: '우선순위', list: '목록', register: '격식', topic: '주제',
  formality: '격식 정도', freq: '빈도', toefl: 'TOEFL 관련도', medium: '매체', currency: '시대성', pos: '품사', category: '분류', function: '기능', style: '문체',
  sheet: '표현 종류', kind: '종류',
};
/** 필터와 조건에서 먼저 보이는 순서. 여기에 없는 것은 그 뒤에 이름순으로 */
const ORDER = ['kind', 'sheet', 'priority', 'freq', 'cefr', 'tocfl', 'hsk', 'list', 'tbcl'];
/** 근거 목록이 없는 추정뿐이라 맨 뒤 */
const LAST = ['formality', 'register', 'topic'];
const rankOf = (name: string): number => (LAST.includes(name) ? ORDER.length + 1 + LAST.indexOf(name) : place(ORDER, name));
const EXAMS = new Set(['cefr', 'hsk', 'tocfl', 'tbcl']);
const KINDS: Record<string, string> = { word: '단어', expr: '표현', pattern: '문형' };
const SHEETS: Record<string, string> = { word: '단어', expression: '표현', idiom: '숙어', phrasalverb: '구동사', collocation: '연어', pattern: '문형' };
/** 여러 단어 표현의 종류. 영어의 자료에만 있다. 중국어의 표현은 한 종류다 */
const PHRASES = ['expression', 'idiom', 'phrasalverb', 'collocation'];
/** 보이는 그룹의 값은 이만큼까지. 더 많으면 켜고 끄기로 다룰 수 없다 */
const VALUES_MAX = 12;
/** 처음에 보이는 그룹의 수 */
export const GROUPS_FIRST = 8;

export type Counts = Record<string, Record<string, { all: number; sure: number }>>;
export type AttrGroup = { name: string; label: string; values: { v: string; label: string; all: number; sure: number }[] };

export const attrName = (name: string, uploads: Upload[] = []): string => uploads.find((u) => u.attrs?.[name])?.attrs?.[name]?.label ?? NAMES[name] ?? name;

/** 그룹 이름이 옆에 있을 때의 값 */
export function valueName(name: string, v: string): string {
  if (name === 'tocfl') return TOCFL[v] ?? v;
  if (name === 'freq') return FREQ_NAMES[v] ?? v;
  if (name === 'sheet') return SHEETS[v] ?? v;
  if (name === 'kind') return KINDS[v] ?? v;
  return v;
}
/** 값만 보일 때의 이름: 급수는 시험 이름과 함께 */
export const fullName = (name: string, v: string): string => (EXAMS.has(name) ? `${NAMES[name]} ${valueName(name, v)}` : valueName(name, v));

const place = (list: string[], v: string) => (list.includes(v) ? list.indexOf(v) : list.length);

/** 켜고 끌 수 있는 속성 그룹. 값이 너무 많은 것과, 종류가 하나뿐인 것은 뺀다. 켠 값(chosen)은 맞는 것이 없어도 끌 수 있게 남긴다 */
export function groupsOf(all: Counts, uploads: Upload[], chosen: Record<string, string[] | undefined> = {}): AttrGroup[] {
  const counts: Counts = { ...all, ...(all.sheet && { sheet: Object.fromEntries(Object.entries(all.sheet).filter(([v]) => PHRASES.includes(v))) }) };
  for (const [name, values = []] of Object.entries(chosen)) for (const v of values) if (v !== 'none' && !counts[name]?.[v]) counts[name] = { ...counts[name], [v]: { all: 0, sure: 0 } };
  const least = (name: string) => (name === 'kind' || (name === 'sheet' && !chosen.sheet?.length) ? 2 : 1);
  return Object.entries(counts).filter(([name, values]) => Object.keys(values).length >= least(name) && Object.keys(values).length <= VALUES_MAX)
    .sort(([a], [b]) => rankOf(a) - rankOf(b) || attrName(a, uploads).localeCompare(attrName(b, uploads), 'ko'))
    .map(([name, values]) => {
      const order = name === 'sheet' ? Object.keys(SHEETS) : name === 'kind' ? Object.keys(KINDS) : uploads.flatMap((u) => u.attrs?.[name]?.values ?? []);
      return {
        name, label: attrName(name, uploads),
        values: Object.entries(values).sort(([a], [b]) => place(order, a) - place(order, b) || a.localeCompare(b, 'ko', { numeric: true })).map(([v, n]) => ({ v, label: valueName(name, v), ...n })),
      };
    });
}

export type AttrPart = { name: string; text: string; isGuess: boolean; from: string };

/** 값이 어디에서 왔는지. 자세히에서 값을 누르면 나온다 */
function sourceOf(name: string, { by }: AttrValue, uploads: Upload[]): string {
  const src = uploads.find((u) => u.attrs?.[name]?.src)?.attrs?.[name]?.src;
  const from: Record<AttrBy, string> = { source: src ?? '공개 목록', calc: src ? `계산값 · ${src}` : '계산값', user: '직접 수정', guess: '추정 · 근거 목록 없음', ai: 'AI 추정' };
  return from[by];
}

export function partsOf(attrs: Record<string, AttrValue>, uploads: Upload[]): AttrPart[] {
  return Object.entries(attrs).filter(([name]) => name !== 'pos').sort(([a], [b]) => rankOf(a) - rankOf(b))
    .flatMap(([name, a]) => a.v.split('|').map((v) => ({ name, text: fullName(name, v), isGuess: !isSure(a.by), from: `${attrName(name, uploads)} · ${sourceOf(name, a, uploads)}` })));
}

const PLAIN_REGISTER = new Set(['중립', 'Neutral', 'neutral']);

/** 답 화면에는 중립이 아닌 격식만 보인다 */
export const registerParts = (attrs: Record<string, AttrValue>): AttrPart[] => partsOf(attrs, []).filter(({ name, text }) => name === 'register' && !PLAIN_REGISTER.has(text));

/** 단어 확인의 한 줄: 급수, 시험 목록, 중립이 아닌 격식 */
export const answerParts = (attrs: Record<string, AttrValue>, uploads: Upload[]): AttrPart[] =>
  [...partsOf(attrs, uploads).filter(({ name }) => ['cefr', 'hsk', 'tocfl', 'list'].includes(name)), ...registerParts(attrs)];

export const isAiSentence = (s: Snapshot, ref: string): boolean => s.variants.find((v) => v.id === ref)?.origin === 'ai';
