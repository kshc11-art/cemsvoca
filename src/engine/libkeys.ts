// 자료실의 열쇠, ID, 토막, 예문 속 기본형 찾기(자료실과 덱 계획 1.6, 1.8, 3장)
import type { AttrBy, LibEntry } from './libraryTypes.ts';
import type { Group, Lang, Range } from './types.ts';

/** 확인된 값의 출처(계획 1.2) */
export const SURE: readonly AttrBy[] = ['source', 'calc', 'user'];
export const isSure = (by: AttrBy | undefined): boolean => by !== undefined && SURE.includes(by);

export const isZh = (lang: Lang): boolean => lang.startsWith('zh');

/** 기본형의 열쇠: 영어는 소문자와 공백 하나, 중국어는 NFC의 글자 그대로. 끝의 뜻 번호(bank1, 行¹)는 뗀다 */
export function libKey(lang: Lang, lemma: string): string {
  const t = lemma.normalize('NFC').trim().replace(/[\u00b9\u00b2\u00b3\u2070-\u2079]+$/u, '').trim();
  if (isZh(lang)) return t.replace(/\s+/g, '');
  return t.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').replace(/(?<=[a-z])\d+$/, '');
}

/** 기본형 끝에 붙은 뜻 번호. 없으면 undefined */
export function senseIn(lemma: string): number | undefined {
  const t = lemma.normalize('NFC').trim();
  const sup = /[\u00b9\u00b2\u00b3\u2070-\u2079]+$/u.exec(t)?.[0];
  if (sup) return Number([...sup].map((ch) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(ch)).join(''));
  const n = /(?<=[A-Za-z])(\d+)$/.exec(t)?.[1];
  return n ? Number(n) : undefined;
}

/** 갈래: w 낱말, p 여러 낱말 표현(구동사, 숙어, 표현, 연어), g 문형 */
export type LibClass = 'w' | 'p' | 'g';

/** `<언어>:<열쇠>:u<갈래><뜻 번호>`. 정리 도구와 엑셀 가져오기가 같은 규칙을 쓴다 */
export function libId(lang: Lang, cls: LibClass, key: string, sense: number): string {
  return `${isZh(lang) ? 'zh' : lang}:${key}:u${cls}${sense}`;
}

/** 성조와 띄어쓰기를 뺀 병음. 같은 글자의 다른 말을 가린다 */
export function tonelessRead(read: string | undefined): string {
  return (read ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-zü]/g, '');
}

const WORD = /[A-Za-z]+(?:['\u2019-][A-Za-z]+)*/g;

/** 영어 낱말의 활용 꼬리: -s, -es, -ed, -d, -ing, -ies, -ied, e 탈락, 겹자음 */
export function enForms(word: string): Set<string> {
  const w = word.toLowerCase();
  const out = new Set([w, `${w}s`, `${w}es`, `${w}ed`, `${w}d`, `${w}ing`]);
  if (w.endsWith('e')) for (const tail of ['ing', 'ed']) out.add(w.slice(0, -1) + tail);
  if (/[^aeiou]y$/.test(w)) for (const tail of ['ies', 'ied']) out.add(w.slice(0, -1) + tail);
  if (/[^aeiou][aeiou][^aeiouwxy]$/.test(w)) for (const tail of ['ing', 'ed']) out.add(w + w.at(-1) + tail);
  return out;
}

type Tok = { text: string; at: number };
const tokens = (text: string): Tok[] => [...text.matchAll(WORD)].map((m) => ({ text: m[0].toLowerCase().replace(/\u2019/g, "'"), at: m.index }));

/**
 * 예문 속 기본형의 자리. 영어는 낱말 경계를 지키고 활용 꼬리를 허용하며, 여러 낱말 표현은 첫 낱말만 활용을 허용한다.
 * 중국어는 글자 그대로. 못 찾으면 null
 */
export function findForm(lang: Lang, lemma: string, text: string): Range[] | null {
  const key = libKey(lang, lemma);
  if (!key) return null;
  if (isZh(lang)) {
    const at = text.normalize('NFC').indexOf(key);
    return at < 0 ? null : [[at, at + key.length]];
  }
  // 글자 아닌 것이 든 기본형(24/7, 9-to-5)은 낱말로 나누지 않고 그대로 찾는다
  if (/[^a-z' -]/.test(key)) return exact(key, text);
  const want = key.split(' ').flatMap((part) => tokens(part).map((t) => t.text));
  if (!want.length) return exact(key, text);
  const toks = tokens(text);
  const first = enForms(want[0]!);
  const last = want.length > 1 ? enForms(want.at(-1)!) : first;
  for (let i = 0; i + want.length <= toks.length; i++) {
    if (!first.has(toks[i]!.text)) continue;
    const rest = want.slice(1).every((w, j) => (j === want.length - 2 ? last.has(toks[i + 1 + j]!.text) : toks[i + 1 + j]!.text === w));
    if (!rest) continue;
    const end = toks[i + want.length - 1]!;
    return [[toks[i]!.at, end.at + end.text.length]];
  }
  return null;
}

/** 기본형 그대로의 자리(대소문자 구분 없음). 앞뒤가 글자나 숫자면 다른 말의 일부다 */
function exact(key: string, text: string): Range[] | null {
  const low = text.toLowerCase().replace(/[\u2018\u2019]/g, "'");
  const edge = /[\p{L}\p{N}]/u;
  for (let at = low.indexOf(key); at >= 0; at = low.indexOf(key, at + 1)) {
    const before = at > 0 ? low[at - 1]! : ' ';
    const after = low[at + key.length] ?? ' ';
    if (!edge.test(before) && !edge.test(after)) return [[at, at + key.length]];
  }
  return null;
}

/** 틀 문장을 찾는 데 쓰는 틀: 기본형의 자리를 빈자리로 바꾼 문장(계획 1.6). 기본형이 없으면 null */
export function frameOf(lang: Lang, lemma: string, text: string): string | null {
  const r = findForm(lang, lemma, text)?.[0];
  if (!r) return null;
  const blank = `${text.slice(0, r[0])}\u0000${text.slice(r[1])}`;
  return blank.toLowerCase().replace(/[^a-z\u0000\p{Script=Han}]+/gu, ' ').trim();
}

const HAN = /\p{Script=Han}/gu;

/** 덱에 쓸 수 있는 예문인지(계획 1.5, 1.6): 영어는 4낱말 이상, 중국어는 한자 5자 이상, 기본형이 들어 있음 */
export function usableExample(lang: Lang, lemma: string, text: string): 'ok' | 'placeholder-example' | 'fragment-example' | 'example-without-word' {
  if (/TEMPLATE/.test(text)) return 'placeholder-example';
  if (isZh(lang) ? (text.match(HAN)?.length ?? 0) < 5 : tokens(text).length <= 3) return 'fragment-example';
  return findForm(lang, lemma, text) ? 'ok' : 'example-without-word';
}

/**
 * 덱의 조건 검색에 쓰는 토막(계획 3장): 언어, 종류, 속성마다 `<이름>:<값>`, 확인된 값이면 `<이름>!:<값>`도,
 * 쓸 예문이 있으면 `use:deck`. colBy는 값마다의 출처가 없을 때 쓰는 열의 출처
 */
/**
 * 빈도의 네 단계(0.11.0): 1 아주 흔함, 2 흔함, 3 보통, 4 드묾. 행의 z(말뭉치 빈도)에서 앱이 계산한다(파일은 그대로다). 경계는 언어마다 z가 있는 행을 넷으로 고르게 가르는 값이다
 * [측정: 영어 Zipf의 사분위 3.26, 3.77, 4.24(6,121행), 중국어 대만 말뭉치 빈도의 사분위 4, 12, 41(8,719행)]. z가 없는 행(영어의 둘째 뜻과 표현)에는 값이 없다.
 * 속성 freq로 조건, 덱의 조건과 순서, 고치기의 분류에 쓰이고 사용자가 고칠 수 있다(Mark.attrs.freq).
 * 행의 토막(tags)에는 넣지 않는다: 파일의 토막은 파일을 검사할 때 다시 계산해 견주므로(checkLibFile) 이미 받은 파일이 틀린 파일이 된다. 덱의 조건 `attrs.freq`는 저장 층이 행의 z로 가린다
 */
export const FREQ: Record<Lang, [number, number, number]> = { en: [4.25, 3.75, 3.25], 'zh-TW': [40, 12, 4] };
export const FREQ_NAMES: Record<string, string> = { 1: '아주 흔함', 2: '흔함', 3: '보통', 4: '드묾' };
export function freqOf(lang: Lang, z: number | undefined): '1' | '2' | '3' | '4' | undefined {
  if (z === undefined || !Number.isFinite(z)) return undefined;
  const [a, b, c] = FREQ[lang];
  return z >= a ? '1' : z >= b ? '2' : z >= c ? '3' : '4';
}

export function tagsOf(e: Pick<LibEntry, 'lang' | 'kind' | 'attrs' | 'by' | 'ex' | 'sense'>, colBy: Record<string, AttrBy> = {}, extra: string[] = []): string[] {
  const out = [`lang:${e.lang}`, `kind:${e.kind}`];
  for (const [name, value] of Object.entries(e.attrs).sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (const v of value.split('|')) {
      out.push(`${name}:${v}`);
      if (isSure(e.by?.[name] ?? colBy[name])) out.push(`${name}!:${v}`);
    }
  }
  if (e.ex.some((x) => !x.bad)) out.push('use:deck');
  return [...new Set([...out, ...extra])];
}

type TagQuery = { lang: Lang; sheet?: string[]; kind?: string[]; attrs?: Record<string, string[]>; not?: string[]; sure?: boolean };

/**
 * 토막이 덱의 조건에 맞는지. 그룹 안은 '또는', 그룹 사이는 '그리고'. 저장 층의 members와 엔진의 표현장이 함께 쓴다.
 * 덱에는 쓸 예문이 있는 행만 들어가므로 `use:deck`은 부르는 쪽이 따로 본다
 */
export function matchTags(tags: string[], q: TagQuery): boolean {
  const has = new Set(tags);
  const any = (name: string, values: string[] | undefined) => !values?.length || values.some((v) => has.has(`${name}:${v}`));
  if (!has.has(`lang:${q.lang}`) || !any('kind', q.kind) || !any('sheet', q.sheet)) return false;
  if ((q.not ?? []).some((t) => has.has(t))) return false;
  return Object.entries(q.attrs ?? {}).every(([name, values]) => any(q.sure ? `${name}!` : name, values));
}

/**
 * 단어, 구동사, 표현(0.9.0). 구동사는 시트의 이름으로(`sheet:phrasalverb`), `sheet:word`는 단어, 그 밖은 종류로 가른다(word면 단어, 아니면 표현):
 * 중국어 파일의 시트는 급수의 이름(`sheet:hsk`)이고 사용자가 올린 엑셀의 시트도 이름이 제각각이다. 대화·글·사전에서 온 것도 종류로 가른다.
 * 올라온 항목은 행의 tags와 kind를 그대로 들므로(promote) 행과 항목의 구분이 같다. 행이 없어져도 항목의 것으로 가른다
 */
export function groupOf(x: { kind: string; tags?: string[] }): Group {
  const sheet = (x.tags ?? []).find((t) => t.startsWith('sheet:'))?.slice(6);
  if (sheet !== undefined && /phrasal/i.test(sheet)) return 'phrasal';
  return sheet === 'word' || x.kind === 'word' ? 'word' : 'expr';
}
