// 영어 낱말의 꼴(5.18): 글을 낱말로 나누고, 활용형에서 기본형의 열쇠 후보를, 누른 자리에서 여러 단어 표현의 열쇠 후보를 낸다
import type { Lang, Pack, Range } from './types.ts';
import { libKey } from './libkeys.ts';

const WORD = /(?:\d+(?:[.,]\d+)+|[A-Za-z0-9]+)(?:['\u2019-][A-Za-z0-9]+)*/g; // 12,000과 3.5도 한 단어
export type Tok = { text: string; at: number; end: number };
export const wordsOf = (text: string): Tok[] => [...text.matchAll(WORD)].map((m) => ({ text: m[0], at: m.index, end: m.index + m[0].length }));
export const countWords = (text: string): number => text.match(WORD)?.length ?? 0;

/** 떨어져 쓰인 구동사: 동사와 불변화사 사이의 단어 수 */
export const GAP = 3;

// ── 기본형 찾기 ────────────────────────────────────────────

/** 불규칙 활용: 꼴 → 기본형 */
const IRREGULAR: Record<string, string> = Object.fromEntries(`
am be|is be|are be|was be|were be|been be|being be|has have|had have|having have|does do|did do|done do|doing do|goes go|went go|gone go
said say|made make|took take|taken take|came come|saw see|seen see|knew know|known know|got get|gotten get|gave give|given give|found find
thought think|told tell|became become|left leave|felt feel|put put|brought bring|began begin|begun begin|kept keep|held hold|wrote write|written write
stood stand|heard hear|let let|meant mean|set set|met meet|ran run|paid pay|sat sit|spoke speak|spoken speak|lay lie|lain lie|led lead|read read
grew grow|grown grow|lost lose|fell fall|fallen fall|sent send|built build|understood understand|drew draw|drawn draw|broke break|broken break|beaten beat|proven prove|shown show
spent spend|cut cut|rose rise|risen rise|drove drive|driven drive|bought buy|wore wear|worn wear|chose choose|chosen choose|sought seek|threw throw|thrown throw
caught catch|dealt deal|won win|forgot forget|forgotten forget|laid lay|sold sell|fought fight|bore bear|borne bear|taught teach|ate eat|eaten eat
flew fly|flown fly|hung hang|struck strike|stricken strike|shook shake|shaken shake|rode ride|ridden ride|fed feed|shot shoot|drank drink|drunk drink
hit hit|arose arise|arisen arise|froze freeze|frozen freeze|stole steal|stolen steal|swept sweep|slept sleep|woke wake|woken wake|sang sing|sung sing
sank sink|sunk sink|bent bend|bound bind|bled bleed|blew blow|blown blow|bred breed|burnt burn|clung cling|crept creep|dug dig|dreamt dream|dwelt dwell
fled flee|flung fling|forbade forbid|forbidden forbid|forgave forgive|forgiven forgive|ground grind|hid hide|hidden hide|knelt kneel|leapt leap|learnt learn
lent lend|lit light|mistook mistake|mistaken mistake|overcame overcome|rang ring|rung ring|shone shine|shrank shrink|shrunk shrink|slid slide|sped speed
spun spin|split split|spread spread|sprang spring|sprung spring|stuck stick|stung sting|strove strive|striven strive|swore swear|sworn swear|swam swim|swum swim
swung swing|tore tear|torn tear|trod tread|trodden tread|undertook undertake|undertaken undertake|upheld uphold|withdrew withdraw|withdrawn withdraw|wept weep|wound wind|wove weave|woven weave
men man|women woman|children child|people person|feet foot|teeth tooth|mice mouse|geese goose|lives life|wives wife|knives knife|leaves leaf|selves self|halves half|shelves shelf|wolves wolf|thieves thief|loaves loaf|calves calf|hooves hoof|scarves scarf
bit bite|bitten bite|stank stink|stunk stink|slung sling|spat spit|stimuli stimulus|corpora corpus|nuclei nucleus|fungi fungus|bacteria bacterium|curricula curriculum
criteria criterion|phenomena phenomenon|data datum|media medium|analyses analysis|crises crisis|theses thesis|hypotheses hypothesis|bases basis|indices index|matrices matrix
better good|best good|worse bad|worst bad|further far|farther far|less little|least little|more much|most much
`.trim().split(/[|\n]/).map((x) => x.trim().split(' ') as [string, string]));

const VOWEL = /[aeiou]/;
/** 불규칙 동사 앞에 붙는 말: withheld, underwent, rebuilt, misled */
const PREFIXED = /^(be|fore|mis|out|over|re|under|un|up|with)(.+)$/;
/** 표현의 끝 단어로는 떼지 않는 비교급(get better는 get good이 아니다) */
const COMPARED = /^(better|best|worse|worst|less|least|more|most|further|farther)$|(er|est)$/;

/**
 * 글의 꼴에서 기본형의 열쇠 후보. 앞의 것이 더 그럴듯하다: 불규칙 → 꼴 그대로 → 꼬리를 뗀 것.
 * 사전과 자료실에 있는 열쇠만 맞으므로 없는 말(bak, runn)이 섞여도 해가 없다
 */
export function lemmaKeys(lang: Lang, word: string): string[] {
  const w = libKey(lang, word.replace(/['\u2019]s$/i, ''));
  if (lang !== 'en' || !w) return w ? [w] : [];
  const out: string[] = [];
  const add = (x: string) => {
    if (x.length >= 2 && !out.includes(x)) out.push(x);
  };
  if (IRREGULAR[w]) add(IRREGULAR[w]);
  else {
    const [, head, tail] = PREFIXED.exec(w) ?? [];
    if (tail && tail.length > 2 && IRREGULAR[tail]) add(head + IRREGULAR[tail]);
    if (w.length > 4 && w.endsWith('men')) add(`${w.slice(0, -3)}man`);
  }
  add(w);
  const strip = (tail: string, forms: (stem: string) => string[]) => {
    if (w.length > tail.length + 1 && w.endsWith(tail)) for (const x of forms(w.slice(0, -tail.length))) add(x);
  };
  const undouble = (stem: string) => (stem.length > 2 && stem.at(-1) === stem.at(-2) && !VOWEL.test(stem.at(-1)!) ? [stem.slice(0, -1)] : []);
  strip('ies', (s) => [`${s}y`, `${s}ie`]);
  strip('ied', (s) => [`${s}y`]);
  strip('ier', (s) => [`${s}y`]);
  strip('iest', (s) => [`${s}y`]);
  strip('ily', (s) => [`${s}y`]);
  strip('es', (s) => [s, `${s}e`]);
  strip('s', (s) => (s.endsWith('s') ? [] : [s]));
  strip('ed', (s) => [s, `${s}e`, ...undouble(s)]);
  if (/^[a-z]+ying$/.test(w)) add(`${w.slice(0, -4)}ie`); // lying, dying, tying
  strip('ing', (s) => [s, `${s}e`, ...undouble(s)]);
  strip('er', (s) => [s, `${s}e`, ...undouble(s)]);
  strip('est', (s) => [s, `${s}e`, ...undouble(s)]);
  strip('ly', (s) => [s, `${s}le`]);
  strip("n't", (s) => [s]);
  return out;
}

// ── 누른 자리의 품사 ───────────────────────────────────────

const BEFORE_NOUN = new Set("a an the these those my your his its our their some any no each every another of in on at from into about between during without through under against among than very".split(' '));
const BEFORE_VERB = new Set("to will would can could may might must should shall don't doesn't didn't won't can't couldn't wouldn't cannot not never i you we they he she who let please".split(' '));

/**
 * 바로 앞 단어와 꼴로 어림한 품사. 'n'은 동사가 아닌 말, 'v'는 동사, null은 모름(열에 여섯).
 * 글 20편으로 잰 것: 'n'은 96%, 'v'는 85%가 맞는다. 그래서 뜻을 빼지 않고 순서에만 쓴다
 */
export function posHint(text: string, at: number): 'n' | 'v' | null {
  const toks = wordsOf(text);
  const i = toks.findIndex((t) => at >= t.at && at < t.end);
  if (i < 0) return null;
  const w = toks[i]!.text.toLowerCase();
  const joined = i > 0 && !/[.!?:;,()"\u201c\u201d]/.test(text.slice(toks[i - 1]!.end, toks[i]!.at));
  const before = joined ? toks[i - 1]!.text.toLowerCase().replace('\u2019', "'") : '';
  // 분사는 명사 앞에 오므로 모름이다(a leaked letter, of frozen peas)
  if (BEFORE_NOUN.has(before)) return /(ing|ed)$/.test(w) || (IRREGULAR[w] && /(en|wn|rn|ught)$/.test(w)) ? null : 'n';
  if (/[^e]ed$/.test(w)) return 'v';
  // 제목의 From Farm to Freezer
  if (before === 'to' && /^[A-Z]/.test(toks[i]!.text)) return null;
  return BEFORE_VERB.has(before) && !w.endsWith('ing') ? 'v' : null;
}

const PARTICLES = new Set(['up', 'out', 'off', 'on', 'in', 'down', 'over', 'away', 'back', 'through', 'around', 'along', 'apart', 'aside', 'forward', 'together', 'about', 'across', 'by', 'into', 'onto', 'upon', 'round']);

const PRONOUN = new Set(['it', 'him', 'her', 'them', 'me', 'us', 'you']);
const DETERMINER = new Set(['a', 'an', 'the', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'this', 'that', 'these', 'those']);
const AFTER_SPLIT = new Set(['at', 'and', 'or', 'but', 'to', 'than', 'because', 'if', 'when', 'while', 'before', 'after', 'again']);

/**
 * 표현이 그 자리에 맞는가. 떨어진 자리에는 나눌 수 있다고 적힌 구동사만(적혀 있지 않으면 사이가 대명사 하나일 때만), 명사 자리에는 구동사가 아닌 것만 맞는다(his hands in his pockets의 hand in)
 */
export function phraseFits(text: string, r: Range[], e: { lemma: string; extra?: Record<string, string> }): boolean {
  const separable = e.extra?.separable;
  if (r.length > 1) return separable === '가능' || (!separable && PRONOUN.has(text.slice(r[0]![1], r[1]![0]).trim().toLowerCase()));
  return !PARTICLES.has(e.lemma.split(' ')[1] ?? '') || posHint(text, r[0]![0]) !== 'n';
}

/**
 * 누른 자리가 든 여러 단어 표현의 열쇠 후보(긴 것부터). 2~6단어의 이은 말과, 떨어져 쓰인 구동사(사이 세 단어까지).
 * 표현의 첫 단어와 끝 단어는 활용을 허용한다. 문장부호를 건너지 않는다. 떨어진 불변화사는 그 뒤에서
 * 말이 끊길 때만 구동사로 본다(take weekends off to …, put the box on the table은 아니다). 사이가 대명사 하나면 관사만 아니면 된다. 자리가 둘인 것은 나눌 수 있는 구동사(separable)에만 쓴다
 */
export function phraseKeys(lang: Lang, text: string, at: number): { key: string; r: Range[] }[] {
  if (lang !== 'en') return [];
  const toks = wordsOf(text);
  const here = toks.findIndex((t) => at >= t.at && at < t.end);
  if (here < 0) return [];
  const low = toks.map((t) => libKey(lang, t.text));
  const out: { key: string; r: Range[] }[] = [];
  const seen = new Set<string>();
  /** i번째 단어부터 j번째 단어까지 사이에 문장부호가 있는가 */
  const broken = (i: number, j: number) => toks.slice(i, j).some((t, k) => /[,.;:!?()"\u201c\u201d\u2013\u2014]/.test(text.slice(t.end, toks[i + k + 1]!.at)));
  const add = (key: string, r: Range[]) => {
    const id = `${key}|${r.join(';')}`;
    if (!seen.has(id)) {
      seen.add(id);
      out.push({ key, r });
    }
  };
  for (let n = 6; n >= 2; n--) {
    for (let i = Math.max(0, here - n + 1); i <= here && i + n <= toks.length; i++) {
      if (broken(i, i + n - 1)) continue;
      const r: Range[] = [[toks[i]!.at, toks[i + n - 1]!.end]];
      const mid = low.slice(i + 1, i + n - 1);
      for (const first of lemmaKeys(lang, toks[i]!.text).slice(0, 4)) {
        for (const last of n > 1 ? [low[i + n - 1]!, ...(COMPARED.test(low[i + n - 1]!) ? [] : lemmaKeys(lang, toks[i + n - 1]!.text).slice(0, 3))] : ['']) add([first, ...mid, last].join(' '), r);
      }
      add(low.slice(i, i + n).join(' '), r);
    }
  }
  // 떨어진 구동사: 동사 … 불변화사
  for (let i = Math.max(0, here - GAP - 1); i <= here; i++) {
    for (let j = i + 2; j <= Math.min(toks.length - 1, i + GAP + 1); j++) {
      if (j < here || !PARTICLES.has(low[j]!) || (i !== here && j !== here) || broken(i, j)) continue;
      const next = toks[j + 1] && !broken(j, j + 1) ? low[j + 1]! : null;
      if (next && !(j === i + 2 && PRONOUN.has(low[i + 1]!) ? !DETERMINER.has(next) : AFTER_SPLIT.has(next))) continue;
      if (low.slice(i + 1, j).some((w) => w === 'to' || PARTICLES.has(w))) continue;
      for (const verb of lemmaKeys(lang, toks[i]!.text).slice(0, 4)) add(`${verb} ${low[j]}`, [[toks[i]!.at, toks[i]!.end], [toks[j]!.at, toks[j]!.end]]);
    }
  }
  return out;
}

/** 글 한 편의 모든 자리에서 나올 수 있는 표현의 열쇠. 저장 층이 이 열쇠로 자료실의 표현을 한 번에 찾는다 */
export function phraseKeysOf(pack: Pack): string[] {
  const out = new Set<string>();
  for (const line of pack.lines) for (const t of wordsOf(line.text)) for (const k of phraseKeys(pack.lang, line.text, t.at)) out.add(k.key);
  return [...out];
}

/** 예문에서 표현의 자리: 첫 단어의 활용을 허용한다(ran out of → run out of). 없으면 null */
export function findInflected(lang: Lang, lemma: string, text: string): Range[] | null {
  if (lang !== 'en') return null;
  const want = wordsOf(lemma).map((t) => libKey(lang, t.text));
  const toks = wordsOf(text);
  if (!want.length) return null;
  for (let i = 0; i + want.length <= toks.length; i++) {
    if (!lemmaKeys(lang, toks[i]!.text).includes(want[0]!)) continue;
    if (want.slice(1).every((w, k) => libKey(lang, toks[i + k + 1]!.text) === w)) return [[toks[i]!.at, toks[i + want.length - 1]!.end]];
  }
  return null;
}
