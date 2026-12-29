// 말 하나의 칸: 무엇을 고칠 수 있고, 어디에 적히고, 어떤 값이 있는지. 고치는 화면은 이 표를 그리기만 한다. 고치는 규칙과 저장은 엔진(fixes.ts)이 정한다.
import type { AttrValue, Item, Mark, Snapshot, Upload } from '../engine/index.ts';
import { attrsOf, FREQ_NAMES, groupOf } from '../engine/index.ts';
import { attrName, valueName } from './attrs.ts';
import { itemLang } from './format.ts';

/** lemma 단어(직접 만든 말만), ko 뜻, read 읽기, pos 품사, tw 대만에서 쓰는지, x.<칸> 풀이의 칸(Item.extra), a.<속성> 분류의 칸(Mark.attrs) */
export type CellId = 'lemma' | 'ko' | 'read' | 'pos' | 'tw' | `x.${string}` | `a.${string}`;
/** text: 줄 위에 적는 글. list: 조각을 더하고 뺀다. error: 틀린 꼴과 맞는 꼴. one, many: 값을 선택(many는 여럿). read: 성조 */
export type Cell = { id: CellId; name: string; kind: 'text' | 'list' | 'error' | 'one' | 'many' | 'read'; /** 그 말의 언어로 적는 칸 */ isWord?: boolean; values?: { v: string; name: string }[] };

/** 풀이의 칸의 이름 */
const EXTRA_NAMES: Record<string, string> = { usage: '쓰임', koAlt: '다른 번역', origin: '유래', measure: '양사', colloc: '함께 쓰는 말', syn: '비슷한 말', ant: '반대말', tw: '대만에서 쓰는 말', simp: '간체', readCN: '중국 발음', koSuggest: '사전의 뜻', formal: '격식의 짝', en: '영어 풀이', literal: '글자 그대로', similar: '비슷한 표현', function: '기능', separable: '분리', transparency: '뜻 짐작', topic2: '세부 주제', error: '흔한 오류' };
const list = (id: `x.${string}`): Cell => ({ id, name: EXTRA_NAMES[id.slice(2)]!, kind: 'list', isWord: true });
const text = (id: `x.${string}`, isWord = false): Cell => ({ id, name: EXTRA_NAMES[id.slice(2)]!, kind: 'text', ...(isWord && { isWord }) });
const LEMMA: Cell = { id: 'lemma', name: '단어', kind: 'text', isWord: true };
const KO: Cell = { id: 'ko', name: '뜻', kind: 'text' };
/** 고친 것의 목록에서 부르는 칸의 이름 */
export const cellName = (id: string, uploads: Upload[]): string | undefined => (id.startsWith('a.') ? attrName(id.slice(2), uploads) : id.startsWith('x.') ? EXTRA_NAMES[id.slice(2)] : undefined);
const plain = (...values: string[]) => values.map((v) => ({ v, name: v }));

/** 옛 앱의 세부 분류. 낱말 파일의 값은 영어 이름이다 */
const TOPICS: Record<string, string> = {
  Life: '생명', Physical: '물리', Earth: '지구', Applied: '응용', Psychology: '심리', Culture: '문화', Economy: '경제', Politics: '정치', History: '역사', Literature: '문학', Visual: '시각', Performing: '공연', Ideas: '사상',
  Core: '핵심', Research: '연구', Argument: '논증', Body: '신체', Objects: '사물', Nature: '자연', Living: '생활', Work: '직장', Commerce: '상거래', Travel: '여행', Health: '건강', Relationships: '관계', Leisure: '여가',
};
/** 자료가 값의 목록을 주지 않을 때 */
const VALUES: Record<string, string[]> = {
  cefr: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], priority: ['P1', 'P2', 'P3'], hsk: ['1', '2', '3', '4', '5', '6', '7-9'], tocfl: ['N1', 'N2', 'L1', 'L2', 'L3', 'L4', 'L5'], tbcl: ['1', '2', '3', '4', '5', '6', '7'],
  list: ['TOEFL 목록', '학술 목록'], topic: ['일반', '일상', '사회', '과학', '예술'], register: ['격식', '중립', '비격식', '속어'], currency: ['지금', '구식', '옛말'], medium: ['말', '글', '둘 다'], freq: Object.keys(FREQ_NAMES), category: ['일반', '학술', '일상'],
};
const POS = { en: ['명사', '동사', '형용사', '부사', '전치사', '접속사', '대명사', '감탄사'], zh: ['명사', '동사', '형용사', '부사', '양사', '조사', '전치사', '접속사', '대명사', '수사', '감탄사', '성어'] };

/** 줄로 보이는 칸(위에서부터)과 표의 칸. 채워진 것만 줄과 표에 서고, 나머지는 이름만 맨 끝에 모인다 */
export function cellsOf(item: Item, uploads: Upload[], isRenamed = false): { lines: Cell[]; table: Cell[] } {
  const attr = (name: string): Cell => {
    // 자료의 목록은 그 자료에 있는 값뿐이라 선택할 값이 빠질 수 있다: 정해진 값에 더한다
    const given = [...new Set([...(VALUES[name] ?? []), ...uploads.flatMap((u) => u.attrs?.[name]?.values ?? [])])];
    return { id: `a.${name}`, name: attrName(name, uploads), kind: name === 'list' ? 'many' : 'one', values: given.map((v) => ({ v, name: valueName(name, v).replace(/ 목록$/, '') })) };
  };
  const pos = (lang: 'en' | 'zh'): Cell => ({ id: 'pos', name: '품사', kind: 'many', values: plain(...POS[lang]) });
  /** 직접 만든 말만 기본형을 고친다 */
  const own = isRenamed ? [LEMMA] : [];
  const note = [text('x.usage'), text('x.koAlt'), text('x.origin')];
  if (itemLang(item) !== 'en') return {
    lines: [...own, KO, { id: 'read', name: '읽기', kind: 'read' }, list('x.measure'), list('x.colloc'), list('x.syn'), list('x.ant'), text('x.tw', true), text('x.simp', true), text('x.readCN'), ...note, text('x.koSuggest')],
    table: [attr('tocfl'), attr('hsk'), attr('priority'), attr('freq'), pos('zh'), attr('tbcl'), { id: 'tw', name: '대만', kind: 'one', values: [{ v: '', name: '씀' }, { v: 'other', name: '안 씀' }] }, attr('register'), attr('currency'), attr('medium')],
  };
  const group = groupOf(item);
  const kinds: Cell[] = group === 'phrasal'
    ? [{ id: 'x.separable', name: EXTRA_NAMES.separable!, kind: 'one', values: plain('가능', '불가', '둘 다') }, { id: 'x.transparency', name: EXTRA_NAMES.transparency!, kind: 'one', values: [{ v: '투명', name: '됨' }, { v: '반투명', name: '반쯤' }, { v: '불투명', name: '안 됨' }] }, attr('category')]
    : group === 'word' ? [{ id: 'x.topic2', name: EXTRA_NAMES.topic2!, kind: 'many', values: Object.entries(TOPICS).map(([v, name]) => ({ v, name })) }] : [];
  const formal = list('x.formal');
  const [error, en, literal, similar] = [{ id: 'x.error', name: EXTRA_NAMES.error!, kind: 'error', isWord: true } as Cell, text('x.en', true), text('x.literal', true), list('x.similar')];
  const [colloc, syn, ant] = [list('x.colloc'), list('x.syn'), list('x.ant')];
  // 빈 칸의 이름도 이 차례다: 그 종류의 말에서 자주 채우는 것부터
  const lines = [...own, KO, ...(group === 'word' ? [colloc, syn, ant, error, en, ...note, formal, similar, literal, text('x.function')] : group === 'phrasal' ? [formal, colloc, error, en, ...note, syn, ant, similar, literal, text('x.function')] : [literal, similar, error, en, text('x.function'), ...note, colloc, syn, ant, formal])];
  return { lines, table: [attr('cefr'), attr('priority'), attr('freq'), ...kinds.filter((c) => c.id !== 'x.topic2'), pos('en'), attr('register'), attr('topic'), ...kinds.filter((c) => c.id === 'x.topic2'), attr('list'), attr('currency'), attr('medium')] };
}

const attrIn = (attrs: Record<string, AttrValue> | undefined, name: string): string => attrs?.[name]?.v ?? '';

/** 지금의 값(고친 것을 입힌 것) */
export function valueOf(item: Item, mark: Mark | undefined, id: CellId): string {
  if (id === 'lemma') return item.lemma;
  if (id === 'ko') return item.ko;
  if (id === 'read') return item.read ?? '';
  if (id === 'pos') return item.pos ?? '';
  if (id === 'tw') return mark?.attrs?.tw?.by === 'user' ? 'other' : '';
  return id.startsWith('x.') ? item.extra?.[id.slice(2)] ?? '' : attrIn(attrsOf(item, mark), id.slice(2));
}

/** 자료의 값. 직접 만든 말에는 자료가 없으므로 지금 저장된 값이다 */
export function sourceOf(item: Item, mark: Mark | undefined, id: CellId): string {
  if (item.by === 'user') return valueOf(item, mark, id);
  const fix = mark?.fix;
  if (id === 'ko' || id === 'read' || id === 'pos') return fix?.[id]?.old ?? valueOf(item, mark, id);
  if (id === 'tw') return '';
  return id.startsWith('x.') ? fix?.extra?.[id.slice(2)]?.old ?? valueOf(item, mark, id) : attrIn(attrsOf(item, undefined), id.slice(2));
}

/** 추정이라 물음표를 붙일 값인지는 속성이 안다 */
export const attrAt = (item: Item, mark: Mark | undefined, id: CellId): AttrValue | undefined => (id.startsWith('a.') ? attrsOf(item, mark)[id.slice(2)] : undefined);

// ── 조각 ──

export const piecesIn = (value: string): string[] => value.split(/[,，、;；]/).map((t) => t.trim()).filter(Boolean);
export const joinPieces = (pieces: string[]): string => pieces.join(', ');
/** 여럿을 선택하는 칸의 이음표: 속성은 '|', 품사와 세부 주제는 쉼표 */
export const manyIn = (id: CellId, value: string): string[] => (id.startsWith('a.') ? value.split('|') : value.split(',')).map((t) => t.trim()).filter(Boolean);
export const joinMany = (id: CellId, values: string[]): string => values.join(id.startsWith('a.') ? '|' : ', ');

/** 흔한 오류의 칸: `*틀린 꼴 (X)`와 그 뒤의 `= 맞는 꼴`. 그렇게 읽히지 않으면 적힌 글 그대로 고친다 */
export function errorIn(value: string): { wrong: string; right: string } | null {
  const m = /^\*\s*([^()*]+?)\s*\(X\)(?:\s*(?:=|→|->)\s*([^()*=→]+))?$/.exec(value);
  return m ? { wrong: m[1]!, right: m[2]?.trim() ?? '' } : value ? null : { wrong: '', right: '' };
}
export const joinError = ({ wrong, right }: { wrong: string; right: string }): string => (wrong.trim() ? `*${wrong.trim()} (X)${right.trim() ? ` = ${right.trim()}` : ''}` : '');

/** 말의 항목과 표시 */
export const markOf = (s: Snapshot, id: string): Mark | undefined => s.marks.find((m) => m.itemId === id);
