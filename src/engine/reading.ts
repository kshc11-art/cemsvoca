// 내 글 읽기의 규칙(0.4.0): 글을 나누고, 누른 자리의 기본형과 표현을 찾고, 뜻의 순서를 정하고, 긴 문장을 끊는다. 순수 함수다
import type { Clock, DictEntry, Found, Item, Lang, LibEntry, Line, Lookup, Pack, Range, Sense, Snapshot, TextPlan, Variant } from './types.ts';
import { libKey } from './libkeys.ts';
import { promote } from './decks.ts';
import { startedPacks } from './plan.ts';

export const TEXT = {
  /** 글 한 편의 단어 수 상한, 받는 글의 범위 */
  packWords: 600,
  minWords: 20,
  maxWords: 6000,
  /** 끊어 읽는 문장의 단어 수, 한 덩어리의 가장 짧은 길이, 전치사 앞에서 끊기 시작하는 길이 */
  longWords: 20,
  chunkMin: 3,
  chunkPrep: 6,
  chunkSentences: 3,
  /** 떨어져 쓰인 구동사: 동사와 불변화사 사이의 단어 수 */
  gap: 3,
  /** 뜻 풍선에 먼저 보이는 수 */
  senses: 3,
};

const WORD = /[A-Za-z0-9]+(?:['\u2019-][A-Za-z0-9]+)*/g;
export type Tok = { text: string; at: number; end: number };
export const wordsOf = (text: string): Tok[] => [...text.matchAll(WORD)].map((m) => ({ text: m[0], at: m.index, end: m.index + m[0].length }));
export const countWords = (text: string): number => text.match(WORD)?.length ?? 0;

// ── 글 넣기 ────────────────────────────────────────────────

const ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'st', 'vs', 'etc', 'e.g', 'i.e', 'no', 'inc', 'ltd', 'jr', 'sr', 'mt', 'u.s', 'u.k', 'a.m', 'p.m', 'fig', 'gen', 'col', 'sen', 'rep', 'gov', 'approx']);

/** 문단 하나를 문장으로. 마침표·물음표·느낌표 다음에 빈칸과 대문자·따옴표·숫자가 오면 끊는다. 약어와 머리글자는 예외 */
export function sentencesOf(para: string): string[] {
  const out: string[] = [];
  let from = 0;
  const re = /[.!?]+["'\u2019\u201d)\]]*\s+(?=["'\u2018\u201c(\[]?[A-Z0-9])/g;
  for (let m = re.exec(para); m; m = re.exec(para)) {
    const head = para.slice(from, m.index);
    const last = /([A-Za-z.]+)$/.exec(head)?.[1]?.toLowerCase() ?? '';
    if (m[0].startsWith('.') && m[0][1] !== '.' && (ABBR.has(last) || /^[a-z]$/.test(last))) continue;
    const end = m.index + m[0].length;
    out.push(para.slice(from, end).trim());
    from = end;
  }
  const rest = para.slice(from).trim();
  if (rest) out.push(rest);
  return out;
}

/** 붙여 넣은 글을 문단과 문장으로 나누고 600단어 이하의 초안 묶음으로. 줄을 문단마다 빈칸으로 이으면 정리한 원문이다 */
export function planText(text: string, title: string, s: Snapshot, c: Clock): TextPlan {
  const clean = text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\t\u00a0 ]+/g, ' ').replace(/ *\n */g, '\n').trim();
  const words = countWords(clean);
  if (!clean) return { packs: [], words: 0, problem: 'empty' };
  const letters = clean.replace(/\s/g, '');
  if ((letters.match(/[A-Za-z]/g)?.length ?? 0) < letters.length * 0.6) return { packs: [], words, problem: 'not-english' };
  if (words < TEXT.minWords) return { packs: [], words, problem: 'short' };
  if (words > TEXT.maxWords) return { packs: [], words, problem: 'long' };
  // 빈 줄이 있으면 빈 줄이 문단의 경계이고 그 안의 줄바꿈은 이어 붙인다. 없으면 줄마다 문단이다
  const paras = (/\n\s*\n/.test(clean) ? clean.split(/\n\s*\n/).map((p) => p.replace(/\n/g, ' ')) : clean.split('\n')).map((p) => p.trim()).filter(Boolean);
  const units = paras.map((p) => sentencesOf(p));
  // 문단 경계에서 나눈다. 한 문단이 600단어를 넘으면 문장 경계에서 나눈다
  const groups: { para: number; text: string }[][] = [[]];
  let size = 0;
  units.forEach((sentences, pi) => {
    const n = sentences.reduce((a, x) => a + countWords(x), 0);
    if (size > 0 && size + n > TEXT.packWords) {
      groups.push([]);
      size = 0;
    }
    for (const sentence of sentences) {
      const k = countWords(sentence);
      if (size > 0 && size + k > TEXT.packWords) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1)!.push({ para: pi + 1, text: sentence });
      size += k;
    }
  });
  const base = `en.r.pasted-${c.ms.toString(36)}`;
  const taken = new Set(s.packs.map((p) => p.id));
  const name = title.trim() || (units[0]?.[0] ?? '').slice(0, 60);
  const packs = groups.filter((g) => g.length).map((g, i, all): Pack => {
    let id = `${base}-${i + 1}`;
    while (taken.has(id)) id += 'x';
    return {
      format: 'cems-pack-1', id, rev: 1, lang: 'en', kind: 'reading', title: all.length > 1 ? `${name} (${i + 1}/${all.length})` : name,
      level: s.settings.levels['en.reading'] ?? 1, order: c.ms + i, source: { type: 'pasted', private: true }, draft: true, coverage: 'selected',
      lines: g.map((x, k): Line => ({ id: `L${k + 1}`, para: x.para, text: x.text, ko: '', spans: [] })), items: [],
    };
  });
  return { packs, words };
}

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
  for (let i = Math.max(0, here - TEXT.gap - 1); i <= here; i++) {
    for (let j = i + 2; j <= Math.min(toks.length - 1, i + TEXT.gap + 1); j++) {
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

const overlap = (a: Range[], b: Range[]) => a.some((x) => b.some((y) => x[0] < y[1] && y[0] < x[1]));
const within = (inner: Range[], outer: Range[]) => inner.every((x) => outer.some((y) => x[0] >= y[0] && x[1] <= y[1]));

/** 영어 항목: 묶음의 것과 올라온 것. 열쇠 → 항목들 */
function englishItems(s: Snapshot, pack?: Pack): Map<string, Item[]> {
  const out = new Map<string, Item[]>();
  const add = (it: Item, lang: Lang) => {
    if (lang !== 'en' || it.aliasOf || it.name || it.kind === 'pattern') return;
    const k = libKey('en', it.lemma);
    const list = out.get(k) ?? [];
    if (!list.some((x) => x.id === it.id)) out.set(k, [...list, it]);
  };
  const started = startedPacks(s);
  for (const p of s.packs) if (started.has(p.id) || p.id === pack?.id) for (const it of p.items) add(it, p.lang);
  for (const it of pack?.items ?? []) add(it, pack!.lang);
  for (const it of s.items) if (it.lang) add(it, it.lang);
  return out;
}

/**
 * 새 글의 문장에서 찾은 것: 자료실의 여러 단어 표현(밑줄이 된다)과 이미 만난 항목(읽을수록 그 항목의 문장이 는다).
 * 같은 자리에서는 긴 표현이 이긴다
 */
export function findInText(pack: Pack, s: Snapshot, phrases: LibEntry[]): Found[] {
  const byKey = new Map<string, LibEntry>();
  for (const e of phrases) if (e.kind !== 'pattern' && !byKey.has(e.key)) byKey.set(e.key, e);
  const mine = englishItems(s);
  const out: Found[] = [];
  for (const line of pack.lines) {
    const taken: Range[][] = [];
    const toks = wordsOf(line.text);
    const place = (r: Range[], f: Omit<Found, 'line' | 'r'>) => {
      if (taken.some((x) => overlap(x, r))) return false;
      taken.push(r);
      out.push({ line: line.id, r, ...f });
      return true;
    };
    for (const t of toks) {
      for (const k of phraseKeys(pack.lang, line.text, t.at)) {
        if (k.r[0]![0] !== t.at) continue;
        const own = mine.get(k.key)?.find((it) => it.kind === 'expr');
        const entry = byKey.get(k.key);
        if ((own && place(k.r, { itemId: own.id })) || (!own && entry && place(k.r, { entry }))) break;
      }
    }
    for (const t of toks) {
      const own = lemmaKeys(pack.lang, t.text).map((k) => mine.get(k)?.find((it) => it.kind === 'word')).find((x) => x);
      if (own) place([[t.at, t.end]], { itemId: own.id });
    }
  }
  return out;
}

/** 찾은 것을 초안 묶음에 넣는다: 줄의 spans, 묶음의 items와 variants(자료실의 표현은 올라온 꼴로) */
export function applyFound(pack: Pack, found: Found[], s: Snapshot, src = ''): Pack {
  const next: Pack = structuredClone(pack);
  const items = new Map(next.items.map((it) => [it.id, it]));
  const variants: Variant[] = [...(next.variants ?? [])];
  const known = new Map<string, Item>();
  for (const list of englishItems(s).values()) for (const it of list) known.set(it.id, it);
  for (const f of found) {
    const line = next.lines.find((l) => l.id === f.line);
    if (!line) continue;
    let item = f.itemId ? known.get(f.itemId) : undefined;
    if (!item && f.entry) {
      const p = promote(f.entry, src);
      item = p.item;
      for (const v of p.variants) if (!variants.some((x) => x.id === v.id)) variants.push(v);
    }
    if (!item || line.spans.some((sp) => sp.item === item!.id && sp.r.join() === f.r.join())) continue;
    line.spans.push({ item: item.id, r: f.r });
    if (!items.has(item.id)) items.set(item.id, item);
  }
  next.items = [...items.values()];
  if (variants.length) next.variants = variants;
  return next;
}

// ── 뜻 찾기 ────────────────────────────────────────────────

/** 누른 자리의 단어와, 자료실과 사전에 물을 열쇠(표현의 열쇠가 먼저) */
export function lookupKeys(pack: Pack, line: number, at: number): { word: string; r: Range; keys: string[] } | null {
  const text = pack.lines[line]?.text;
  const tok = text === undefined ? undefined : wordsOf(text).find((t) => at >= t.at && at < t.end);
  if (!tok || text === undefined) return null;
  return { word: tok.text, r: [tok.at, tok.end], keys: [...new Set([...phraseKeys(pack.lang, text, at).map((k) => k.key), ...lemmaKeys(pack.lang, tok.text)])] };
}

/**
 * 누른 자리에 보일 뜻. 순서: 내 것(이 글에서 찾은 표현, 전에 선택한 뜻) → 자료실 → 사전 → 바탕말의 사전 뜻.
 * 표현이 단어보다 먼저다. 세 개까지 senses, 나머지는 more
 */
export function lookup(pack: Pack, line: number, at: number, s: Snapshot, lib: LibEntry[], dict: DictEntry[]): Lookup {
  const head = lookupKeys(pack, line, at);
  if (!head) return { word: '', keys: [], senses: [], more: [] };
  const text = pack.lines[line]!.text;
  const here: Range[] = [head.r];
  const all: Sense[] = [];
  const push = (x: Sense) => {
    if (!all.some((y) => y.lemma === x.lemma && y.ko === x.ko && y.kind === x.kind)) all.push(x);
  };
  const mine = englishItems(s, pack);
  // 1. 이 줄에 이미 걸린 것(넣을 때 찾은 표현, 전에 누른 것)
  const defs = new Map<string, Item>();
  for (const list of mine.values()) for (const it of list) defs.set(it.id, it);
  for (const sp of pack.lines[line]!.spans) {
    const it = defs.get(sp.item);
    if (it && within(here, sp.r)) push({ from: 'mine', lemma: it.lemma, ko: it.ko, kind: it.kind, r: sp.r, itemId: it.id });
  }
  const phrases = phraseKeys(pack.lang, text, at);
  const words = lemmaKeys(pack.lang, head.word);
  const cands: { key: string; r: Range[]; kind: 'expr' | 'word' }[] = [...phrases.map((k) => ({ ...k, kind: 'expr' as const })), ...words.map((key) => ({ key, r: here, kind: 'word' as const }))];
  // 2. 전에 선택한 뜻
  for (const k of cands) for (const it of mine.get(k.key) ?? []) if ((it.kind === 'word') === (k.kind === 'word')) push({ from: 'mine', lemma: it.lemma, ko: it.ko, kind: it.kind, r: k.r, itemId: it.id });
  // 3. 자료실
  for (const k of cands) {
    for (const e of lib.filter((x) => x.key === k.key && (x.kind === 'word') === (k.kind === 'word')).sort((a, b) => (a.sense ?? 1) - (b.sense ?? 1))) {
      push({ from: 'library', lemma: e.lemma, ko: e.ko, kind: e.kind, r: k.r, entry: e });
    }
  }
  // 4. 사전, 5. 바탕말의 사전 뜻
  const byKey = new Map(dict.map((d) => [d.key, d]));
  // -ly를 떼고 찾은 것은 바탕말의 뜻이다(quietly → quiet)
  const whole = libKey(pack.lang, head.word);
  const derived = (key: string, kind: 'expr' | 'word') => kind === 'word' && whole.endsWith('ly') && key !== whole;
  for (const k of cands) for (const ko of byKey.get(k.key)?.ko ?? []) push({ from: derived(k.key, k.kind) ? 'dict-base' : 'dict', lemma: k.key, ko, kind: k.kind, r: k.r });
  for (const key of words) {
    const base = byKey.get(key)?.base;
    for (const ko of (base ? byKey.get(base)?.ko : undefined) ?? []) push({ from: 'dict-base', lemma: base!, ko, kind: 'word', r: here });
  }
  return { word: head.word, keys: head.keys, senses: all.slice(0, TEXT.senses), more: all.slice(TEXT.senses) };
}

// ── 끊어 읽기 ──────────────────────────────────────────────

const CONJ = new Set(['and', 'but', 'or', 'because', 'although', 'though', 'while', 'when', 'whenever', 'if', 'unless', 'since', 'so', 'that', 'which', 'who', 'whom', 'whose', 'where', 'whereas', 'after', 'before', 'until', 'once', 'as', 'than', 'whether']);
const PREP = new Set(['in', 'on', 'at', 'with', 'for', 'from', 'by', 'about', 'through', 'during', 'between', 'among', 'against', 'under', 'over', 'without', 'within', 'into', 'across', 'toward', 'towards', 'despite', 'behind', 'beyond', 'throughout']);

/**
 * 긴 문장(20단어 이상)의 끊는 자리(글자 위치, 덩어리의 시작). 쉼표·쌍반점·줄표 다음, 접속사와 관계사 앞,
 * 덩어리가 6단어를 넘으면 전치사 앞. 덩어리는 3단어 이상이다. 짧은 문장은 끊지 않는다
 */
export function cutsOf(lang: Lang, text: string): number[] {
  const toks = wordsOf(text);
  if (lang !== 'en' || toks.length < TEXT.longWords) return [];
  const cuts: number[] = [];
  let start = 0;
  for (let i = 1; i < toks.length; i++) {
    const size = i - start;
    const left = toks.length - i;
    if (size < TEXT.chunkMin || left < TEXT.chunkMin) continue;
    const gap = text.slice(toks[i - 1]!.end, toks[i]!.at);
    const w = toks[i]!.text.toLowerCase();
    const mark = /[,;:\u2014\u2013(]/.test(gap);
    // 전치사 앞은 약한 자리다: 세 단어 안에 쉼표나 접속사가 오면 그쪽에서 끊는다(take it for granted that …)
    const strongSoon = [1, 2, 3].some((k) => i + k < toks.length && (CONJ.has(toks[i + k]!.text.toLowerCase()) || /[,;:\u2014\u2013(]/.test(text.slice(toks[i + k - 1]!.end, toks[i + k]!.at))));
    if (mark || CONJ.has(w) || (PREP.has(w) && size >= TEXT.chunkPrep && !strongSoon)) {
      cuts.push(toks[i]!.at);
      start = i;
    }
  }
  return cuts;
}

/** 끊어 읽을 문장: 20단어 이상인 것 가운데 뜻을 연 곳이 있는 것부터, 긴 순서로 3개까지(줄의 번호) */
export function chunkLines(pack: Pack, looked: Set<string>): number[] {
  return pack.lines
    .map((l, i) => ({ i, n: countWords(l.text), hit: l.spans.some((sp) => looked.has(sp.item)) }))
    .filter((x) => x.n >= TEXT.longWords && cutsOf(pack.lang, pack.lines[x.i]!.text).length > 0)
    .sort((a, b) => Number(b.hit) - Number(a.hit) || b.n - a.n || a.i - b.i)
    .slice(0, TEXT.chunkSentences)
    .map((x) => x.i)
    .sort((a, b) => a - b);
}
