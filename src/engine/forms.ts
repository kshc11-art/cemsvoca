// 영어 낱말의 꼴(5.18): 글을 낱말로 나누고, 활용형에서 기본형의 열쇠 후보를, 누른 자리에서 여러 단어 표현의 열쇠 후보를 낸다
import type { Lang, Pack, Range } from './types.ts';
import { libKey } from './libkeys.ts';

const WORD = /[A-Za-z0-9]+(?:['\u2019-][A-Za-z0-9]+)*/g;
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
grew grow|grown grow|lost lose|fell fall|fallen fall|sent send|built build|understood understand|drew draw|drawn draw|broke break|broken break
spent spend|cut cut|rose rise|risen rise|drove drive|driven drive|bought buy|wore wear|worn wear|chose choose|chosen choose|sought seek|threw throw|thrown throw
caught catch|dealt deal|won win|forgot forget|forgotten forget|laid lay|sold sell|fought fight|bore bear|borne bear|born bear|taught teach|ate eat|eaten eat
flew fly|flown fly|hung hang|struck strike|stricken strike|shook shake|shaken shake|rode ride|ridden ride|fed feed|shot shoot|drank drink|drunk drink
hit hit|arose arise|arisen arise|froze freeze|frozen freeze|stole steal|stolen steal|swept sweep|slept sleep|woke wake|woken wake|sang sing|sung sing
sank sink|sunk sink|bent bend|bound bind|bled bleed|blew blow|blown blow|bred breed|burnt burn|clung cling|crept creep|dug dig|dreamt dream|dwelt dwell
fled flee|flung fling|forbade forbid|forbidden forbid|forgave forgive|forgiven forgive|ground grind|hid hide|hidden hide|knelt kneel|leapt leap|learnt learn
lent lend|lit light|mistook mistake|mistaken mistake|overcame overcome|rang ring|rung ring|shone shine|shrank shrink|shrunk shrink|slid slide|sped speed
spun spin|split split|spread spread|sprang spring|sprung spring|stuck stick|stung sting|strove strive|striven strive|swore swear|sworn swear|swam swim|swum swim
swung swing|tore tear|torn tear|trod tread|trodden tread|undertook undertake|undertaken undertake|upheld uphold|withdrew withdraw|withdrawn withdraw|wept weep|wound wind|wove weave|woven weave
men man|women woman|children child|people person|feet foot|teeth tooth|mice mouse|geese goose|lives life|wives wife|knives knife|leaves leaf|selves self|halves half|shelves shelf|wolves wolf|thieves thief
criteria criterion|phenomena phenomenon|data datum|media medium|analyses analysis|crises crisis|theses thesis|hypotheses hypothesis|bases basis|indices index|matrices matrix
better good|best good|worse bad|worst bad|further far|farther far|less little|least little|more much|most much
`.trim().split(/[|\n]/).map((x) => x.trim().split(' ') as [string, string]));

const VOWEL = /[aeiou]/;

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
  strip('ing', (s) => [s, `${s}e`, ...undouble(s)]);
  strip('er', (s) => [s, `${s}e`, ...undouble(s)]);
  strip('est', (s) => [s, `${s}e`, ...undouble(s)]);
  strip('ly', (s) => [s, `${s}le`]);
  strip("n't", (s) => [s]);
  return out;
}

const PARTICLES = new Set(['up', 'out', 'off', 'on', 'in', 'down', 'over', 'away', 'back', 'through', 'around', 'along', 'apart', 'aside', 'forward', 'together', 'about', 'across', 'by', 'into', 'onto', 'upon', 'round']);

/**
 * 누른 자리가 든 여러 단어 표현의 열쇠 후보(긴 것부터). 2~6단어의 이은 말과, 떨어져 쓰인 구동사(사이 세 단어까지).
 * 표현의 첫 단어와 끝 단어는 활용을 허용한다
 */
export function phraseKeys(lang: Lang, text: string, at: number): { key: string; r: Range[] }[] {
  if (lang !== 'en') return [];
  const toks = wordsOf(text);
  const here = toks.findIndex((t) => at >= t.at && at < t.end);
  if (here < 0) return [];
  const low = toks.map((t) => libKey(lang, t.text));
  const out: { key: string; r: Range[] }[] = [];
  const seen = new Set<string>();
  const add = (key: string, r: Range[]) => {
    const id = `${key}|${r.join(';')}`;
    if (!seen.has(id)) {
      seen.add(id);
      out.push({ key, r });
    }
  };
  for (let n = 6; n >= 2; n--) {
    for (let i = Math.max(0, here - n + 1); i <= here && i + n <= toks.length; i++) {
      const r: Range[] = [[toks[i]!.at, toks[i + n - 1]!.end]];
      const mid = low.slice(i + 1, i + n - 1);
      for (const first of lemmaKeys(lang, toks[i]!.text).slice(0, 4)) {
        for (const last of n > 1 ? [low[i + n - 1]!, ...lemmaKeys(lang, toks[i + n - 1]!.text).slice(0, 3)] : ['']) add([first, ...mid, last].join(' '), r);
      }
      add(low.slice(i, i + n).join(' '), r);
    }
  }
  // 떨어진 구동사: 동사 … 불변화사
  for (let i = Math.max(0, here - GAP - 1); i <= here; i++) {
    for (let j = i + 2; j <= Math.min(toks.length - 1, i + GAP + 1); j++) {
      if (j < here || !PARTICLES.has(low[j]!) || (i !== here && j !== here)) continue;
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
