// 공개 사전에서 뜻 찾기(DESIGN 4.6, 14장). 한국어기초사전을 영어 단어로 뒤집은 것이며 app/dict/의 조각 27개(첫 글자별 26개와 여러 단어 표현)다.
// 서비스 워커가 설치할 때 함께 저장하므로 통신 없이 된다. 저장소(IndexedDB)와 백업에는 넣지 않는다. 만드는 도구는 tools/dict.ts
import { lemmaKeys } from '../engine/index.ts';
import type { DictEntry, DictStore, Lang, LibEntry, LibraryStore } from '../engine/index.ts';

/** 열쇠 → '<품사><뜻>|<품사><뜻>…'. 파생형은 '><바탕말의 품사><바탕말>'. 품사는 한 글자: n v a d i x */
export type Shard = Record<string, string>;
export type DictOptions = {
  /** 조각 하나. 이름은 첫 글자, PHRASES, BANDS */
  load: (name: string) => Promise<Shard>;
  /** 이 열쇠의 단어가 자료실에 있는가. 있으면 바탕말로 어림하지 않는다 */
  inLibrary: (keys: string[]) => Promise<{ key: string; ko: string; pos?: string }[]>;
};
export const PHRASES = 'phrases';
/** 영어 단어가 얼마나 흔한가. '1'과 '2'에 빈칸으로 이은 단어들. 빈도가 다른 이용 조건(CC BY-SA 4.0)의 자료라 사전과 섞지 않고 따로 둔다 */
export const BANDS = 'bands';
/** 들고 있는 글자 조각의 수. 표현과 흔한 정도는 늘 들고 있다 */
const KEEP = 3;

export function createDict({ load, inLibrary }: DictOptions): DictStore & { /** 여러 말을 한 번에: 묶음 하나가 말 하나의 열쇠다 */ dictAll(groups: string[][]): Promise<DictEntry[]> } {
  const held = new Map<string, Promise<Shard>>();
  /** 여러 말을 찾는 동안에는 조각을 버리지 않는다. 버리면 같은 조각을 말마다 다시 읽는다 */
  let many = 0;
  const trim = () => { if (!many) for (const old of [...held.keys()].filter((n) => n.length === 1).slice(0, -KEEP)) held.delete(old); };
  function shard(name: string): Promise<Shard> {
    const kept = held.get(name) ?? load(name);
    held.delete(name);
    held.set(name, kept); // 방금 쓴 것이 맨 뒤
    kept.catch(() => held.delete(name));
    trim();
    return kept;
  }
  /** 있는 열쇠 → 값 */
  async function rows(keys: string[]): Promise<Map<string, string>> {
    const by = new Map<string, string[]>();
    for (const key of keys) {
      const name = key.includes(' ') ? PHRASES : key[0]!;
      if (name === PHRASES || /^[a-z]$/.test(name)) by.set(name, [...(by.get(name) ?? []), key]);
    }
    const found = await Promise.all([...by].map(async ([name, list]) => {
      const part = await shard(name);
      return list.flatMap((key): [string, string][] => (Object.hasOwn(part, key) ? [[key, part[key]!]] : []));
    }));
    return new Map(found.flat());
  }

  let bands: { from: Shard; common: Map<string, number> } | null = null;
  async function bandOf(key: string): Promise<number> {
    const from = await shard(BANDS);
    // 1 자주(100만 단어에 10번 이상), 2 가끔(1번 이상), 3 드묾. 자료실의 우선순위 P1~P3와 같은 기준이다
    if (bands?.from !== from) bands = { from, common: new Map(['1', '2'].flatMap((n) => (from[n] ?? '').split(' ').map((w): [string, number] => [w, Number(n)]))) };
    return bands.common.get(key) ?? 3;
  }

  const isBase = (row: string) => row[0] === '>';
  const entryOf = async (key: string, row: string, first = ''): Promise<DictEntry> => {
    const all = row.split('|');
    // 바탕말의 뜻은 파생형에 맞는 품사의 것부터: implementation → implement는 '기구'보다 '실시하다'
    const senses = first ? [...all.filter((x) => first.includes(x[0]!)), ...all.filter((x) => !first.includes(x[0]!))] : all;
    return { key, ko: senses.map((x) => x.slice(1)), pos: senses.map((x) => x[0]).join(''), band: await bandOf(key) };
  };

  /** 사전에도 자료실에도 없는 말들: 파생 관계가 적힌 것 → 철자만 다른 말 → 규칙으로 찾은 바탕말. 단계마다 남은 말의 열쇠를 한 번에 읽는다 */
  async function derive(missing: string[][], have: Map<string, string>): Promise<DictEntry[]> {
    const out: DictEntry[] = [];
    let open = missing.map((words) => {
      const linked = words.find((w) => have.has(w));
      const steps: Base[][] = linked
        ? [[{ key: have.get(linked)!.slice(2), pos: have.get(linked)![1]! }]]
        : [words.flatMap(spellings).flatMap((w) => lemmaKeys('en', w)).map((key) => ({ key, pos: '' })), ...basesOf(words)];
      return { word: linked ?? words[0]!, steps };
    });
    for (let step = 0; (open = open.filter((w) => step < w.steps.length)).length; step += 1) {
      const keys = [...new Set(open.flatMap((w) => w.steps[step]!.map((b) => b.key)))];
      if (!keys.length) continue;
      const [dict, library] = await Promise.all([rows(keys), inLibrary(keys)]);
      // 철자만 다른 파생형: organisational → organizational → organization
      const further = await rows([...dict.values()].filter(isBase).map((row) => row.slice(2)));
      const found = async ({ key, pos }: Base): Promise<DictEntry | null> => {
        const row = dict.get(key);
        if (row && !isBase(row)) return entryOf(key, row, pos);
        const real = row && further.get(row.slice(2));
        if (real) return entryOf(row.slice(2), real, row[1]);
        const own = library.filter((e) => e.key === key);
        return own.length ? { key, ko: own.map((e) => e.ko) } : null;
      };
      const left: typeof open = [];
      for (const each of open) {
        let base: DictEntry | null = null;
        for (const b of each.steps[step]!) if ((base = await found(b))) break;
        if (base) out.push({ key: each.word, ko: [], base: base.key }, base);
        else left.push(each);
      }
      open = left;
    }
    return out;
  }

  async function dictAll(groups: string[][]): Promise<DictEntry[]> {
    if (groups.length > 1) many += 1;
    try {
      const have = await rows([...new Set(groups.flat())]);
      const isHere = (key: string) => have.has(key) && !isBase(have.get(key)!);
      const out = await Promise.all([...have.keys()].filter(isHere).sort((a, b) => Number(b.includes(' ')) - Number(a.includes(' '))).map((key) => entryOf(key, have.get(key)!)));
      let missing = groups.map((keys) => keys.filter((k) => k && !k.includes(' '))).filter((words) => words.length && !words.some(isHere));
      if (missing.length) {
        const own = new Set((await inLibrary([...new Set(missing.flat())])).map((e) => e.key));
        missing = missing.filter((words) => !words.some((w) => own.has(w)));
      }
      // 같은 바탕말로 여러 번 닿을 수 있다. 목록에 스스로 든 말이 먼저다
      const seen = new Set(out.map((e) => e.key));
      return [...out, ...(await derive(missing, have)).filter((e) => !seen.has(e.key) && seen.add(e.key))];
    } finally {
      if (groups.length > 1) many -= 1;
      trim();
    }
  }
  return { dictAll, dict: (keys) => dictAll([keys]) };
}

/**
 * 단어 넣기의 찾기(0.7.0): 엔진이 준 열쇠(말마다 하나의 묶음)로 낱말 파일과 사전을 한 번에 본다.
 * noDict: 사전을 읽지 못했다(설치를 마치기 전의 오프라인). 그때 못 찾은 영어 말은 모르는 말이 아니다
 */
export async function lookupWords(
  groups: { lang: Lang; keys: string[] }[], library: Pick<LibraryStore, 'lookup'>, dictAll: (groups: string[][]) => Promise<DictEntry[]>,
): Promise<{ lib: LibEntry[]; dict: DictEntry[]; noDict?: true }> {
  const langs = [...new Set(groups.map((g) => g.lang))];
  const english = groups.filter((g) => g.lang === 'en').map((g) => g.keys);
  const [lib, dict] = await Promise.all([
    Promise.all(langs.map((lang) => library.lookup(lang, [...new Set(groups.flatMap((g) => (g.lang === lang ? g.keys : [])))]))),
    english.length ? dictAll(english).catch(() => null) : [],
  ]);
  return { lib: lib.flat(), dict: dict ?? [], ...(!dict && { noDict: true }) };
}

// ── 바탕말의 규칙 ──────────────────────────────────────
// 없는 말이 후보에 섞여도 해가 없다: 사전이나 자료실에 있는 열쇠만 쓰인다.

/** 영국식과 미국식 철자, 붙임표의 있고 없음 */
export function spellings(w: string): string[] {
  const swaps: [RegExp, string][] = [
    [/(?<=.{4})is(e|ed|es|ing|er|ers|ations?|ational)$/, 'iz$1'], [/(?<=.{4})iz(e|ed|es|ing|er|ers|ations?|ational)$/, 'is$1'], [/yse(d|s)?$/, 'yze$1'],
    [/our/, 'or'], [/([^aeiou])or(s|ed|ing|ful|able|ite|hood)?$/, '$1our$2'], [/tre(s)?$/, 'ter$1'], [/([bt])er(s)?$/, '$1re$2'], [/ogue(s)?$/, 'og$1'],
    [/ll(ed|ing|er|or)$/, 'l$1'], [/([aeo])l(ed|ing|er|or)$/, '$1ll$2'], [/ae|oe/, 'e'], [/ence$/, 'ense'], [/ense$/, 'ence'], [/-/, ''],
  ];
  return swaps.filter(([from]) => from.test(w)).map(([from, to]) => w.replace(from, to));
}

type Base = { key: string; pos: string };
/** 꼬리 → 바탕말의 품사와 끝. 짧은 꼬리(-y, -al, -ist)는 우연히 겹치는 말이 많아(putty → put, dentist → dent) 사전 파일에 적힌 관계만 쓴다 */
const TAILS: [tail: string, pos: string, ...bases: string[]][] = [
  ['ably', 'a', 'able'], ['ily', 'a', 'y'], ['ly', 'a', '', 'le'], ['iness', 'a', 'y'], ['ness', 'a', ''], ['ability', 'av', 'able', ''], ['ibility', 'a', 'ible'], ['ivity', 'a', 'ive'],
  ['ization', 'v', 'ize', ''], ['isation', 'v', 'ize', ''], ['ification', 'v', 'ify'], ['ation', 'v', 'ate', 'e'], ['er', 'v', '', 'e'],
  ['izable', 'v', 'ize'], ['iable', 'v', 'y'], ['able', 'v', '', 'e'], ['iful', 'n', 'y'], ['ful', 'n', ''], ['iless', 'n', 'y'], ['less', 'n', ''], ['ize', 'na', '', 'y'],
  ['ship', 'n', ''], ['hood', 'n', ''], ['wards', 'n', ''], ['wise', 'n', ''], ['like', 'n', ''], ['ed', 'vn', '', 'e'], ['ing', 'v', '', 'e'],
];
const HEADS: [head: string, pos: string][] = [
  ['counter', ''], ['under', ''], ['inter', ''], ['super', ''], ['multi', ''], ['trans', ''], ['over', ''], ['anti', ''], ['semi', ''], ['self-', ''], ['non-', ''], ['pre-', ''], ['post-', ''], ['co-', ''],
  ['re-', 'v'], ['non', ''], ['mis', 'v'], ['dis', 'va'], ['pre', ''], ['un', 'av'], ['in', 'a'], ['im', 'a'], ['il', 'a'], ['ir', 'a'], ['re', 'v'], ['co', ''], ['en', ''],
];
const undouble = (s: string) => (s.length > 3 && s.at(-1) === s.at(-2) && !/[aeiouls]/.test(s.at(-1)!) ? [s.slice(0, -1)] : []);
const tail = (w: string): Base[] => TAILS.flatMap(([t, pos, ...bases]) => (w.length > t.length + 2 && w.endsWith(t)
  ? bases.flatMap((b) => [w.slice(0, -t.length) + b, ...(b === '' ? undouble(w.slice(0, -t.length)) : [])]).map((key) => ({ key, pos })) : []));
const head = (w: string): Base[] => HEADS.flatMap(([h, pos]) => (w.startsWith(h) && w.length - h.length >= 4 ? [{ key: w.slice(h.length), pos }] : []));

/** 바탕말의 후보. 앞의 묶음이 먼저다: 꼬리 하나 → 머리 하나 → 둘 다 → 붙임표로 이은 말의 끝 */
export function basesOf(words: string[]): Base[][] {
  const own = (list: Base[]) => list.filter((b) => b.key.length > 3 && !words.includes(b.key));
  return [
    own(words.flatMap(tail)), own(words.flatMap(head)),
    own(words.flatMap((w) => [...head(w), ...tail(w)].flatMap((b) => tail(b.key)))),
    own(words.filter((w) => w.includes('-')).flatMap((w) => { const last = w.split('-').at(-1)!; return [{ key: last, pos: '' }, ...tail(last)]; })),
  ];
}
