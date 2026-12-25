// 내 글 읽기의 규칙(0.4.0): 글을 나누고, 누른 자리의 기본형과 표현을 찾고, 뜻의 순서를 정하고, 긴 문장을 끊는다. 순수 함수다
import type { Changes, Clock, DictEntry, Found, Item, Lang, LibEntry, Lookup, Pack, Range, Sense, Snapshot, Variant } from './types.ts';
import { buildIndex } from './sentences.ts';
import { lineRef, packItems } from './util.ts';
import { libKey } from './libkeys.ts';
import { GAP, countWords, lemmaKeys, phraseFits, phraseKeys, posHint, wordsOf } from './forms.ts';
import { emptyChanges, startedPacks } from './plan.ts';

export const TEXT = {
  /** 글 한 편의 단어 수 상한, 받는 글의 범위 */
  packWords: 600,
  minWords: 20,
  maxWords: 6000,
  /** 끊어 읽는 문장의 단어 수, 한 덩어리의 가장 짧은 길이, 전치사 앞에서 끊기 시작하는 길이 */
  longWords: 20,
  chunkMin: 3,
  chunkPrep: 6,
  chunkJoin: 5,
  chunkSentences: 3,
  /** 떨어져 쓰인 구동사: 동사와 불변화사 사이의 단어 수 */
  gap: GAP,
  /** 뜻 풍선에 먼저 보이는 수 */
  senses: 3,
  /** 예상 시간: 단어 하나에 0.45초(분당 133단어), 끊어 읽는 문장 하나에 25초. 이보다 빠른 속도(분당 600단어)는 재지 않은 것으로 본다 */
  secsPerWord: 0.45,
  chunkSecs: 25,
  maxWpm: 600,
  minWpm: 20,
};


export { planText, sentencesOf, titleOf, isWrapped } from './textin.ts';

// ── 글에서 찾기 ────────────────────────────────────────────

const overlap = (a: Range[], b: Range[]) => a.some((x) => b.some((y) => x[0] < y[1] && y[0] < x[1]));
const within = (inner: Range[], outer: Range[]) => inner.every((x) => outer.some((y) => x[0] >= y[0] && x[1] <= y[1]));

/** 영어 항목: 시작한 대화 묶음의 것과 저장된 것(자료실에서 올라온 말, 사전에서 선택한 뜻, 직접 넣은 뜻). 열쇠 → 항목들. 글은 항목을 들지 않는다 */
function englishItems(s: Snapshot): Map<string, Item[]> {
  const out = new Map<string, Item[]>();
  const seen = new Set<string>();
  const add = (it: Item, lang: Lang) => {
    if (lang !== 'en' || (it.aliasOf && it.aliasOf !== it.id) || it.name || it.kind === 'pattern') return;
    if (seen.has(it.id)) return;
    seen.add(it.id);
    const k = libKey('en', it.lemma);
    const list = out.get(k);
    if (list) list.push(it);
    else out.set(k, [it]);
  };
  const started = startedPacks(s);
  for (const it of packItems(s.packs.filter((p) => started.has(p.id))).values()) add(it, it.lang);
  for (const it of s.items) if (it.lang && it.by) add(it, it.lang);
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
        const own = mine.get(k.key)?.find((it) => it.kind === 'expr' && phraseFits(line.text, k.r, it));
        const entry = byKey.get(k.key);
        if ((own && place(k.r, { itemId: own.id })) || (!own && entry && phraseFits(line.text, k.r, entry) && place(k.r, { entry }))) break;
      }
    }
    for (const t of toks) {
      const own = lemmaKeys(pack.lang, t.text).map((k) => mine.get(k)?.find((it) => it.kind === 'word')).find((x) => x);
      if (own) place([[t.at, t.end]], { itemId: own.id });
    }
  }
  return out;
}

/**
 * 찾은 것을 초안 묶음의 줄에 건다(spans). 글은 항목을 들지 않는다: 자리는 항목의 ID만 가리킨다.
 * 자료실의 표현은 누르기 전에는 항목이 아니다(밑줄만 있고, 눌렀을 때의 뜻은 자료실의 행에서 온다)
 */
export function applyFound(pack: Pack, found: Found[], _s?: Snapshot, _src?: string): Pack {
  const next: Pack = structuredClone(pack);
  for (const f of found) {
    const line = next.lines.find((l) => l.id === f.line);
    const id = f.itemId ?? f.entry?.id;
    if (!line || !id || line.spans.some((sp) => sp.item === id && sp.r.join() === f.r.join())) continue;
    line.spans.push({ item: id, r: f.r });
  }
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
  const cardOf = new Map(s.cards.filter((k) => k.dir === 'read').map((k) => [k.itemId, k]));
  const push = (x: Sense) => {
    if (all.some((y) => (y.lemma === x.lemma && y.ko === x.ko && y.kind === x.kind) || (x.itemId !== undefined && y.itemId === x.itemId && y.r.join() === x.r.join()))) return;
    const card = x.itemId === undefined ? undefined : cardOf.get(x.itemId);
    all.push(card ? { ...x, card } : x);
  };
  const mine = englishItems(s);
  // 1. 이 줄에 이미 걸린 것(전에 누른 것, 넣을 때 찾은 말). 누르지 않은 밑줄은 자료실의 행에서 뜻이 온다
  const defs = new Map<string, Item>();
  for (const list of mine.values()) for (const it of list) defs.set(it.id, it);
  for (const sp of pack.lines[line]!.spans) {
    const it = defs.get(sp.item);
    if (!within(here, sp.r)) continue;
    const row = it ? undefined : lib.find((e) => e.id === sp.item);
    if (it) push({ from: 'mine', lemma: it.lemma, ko: it.ko, kind: it.kind, r: sp.r, itemId: it.id, item: it });
    else if (row) push({ from: 'library', lemma: row.lemma, ko: row.ko, kind: row.kind, r: sp.r, entry: row });
  }
  const phrases = phraseKeys(pack.lang, text, at);
  const words = lemmaKeys(pack.lang, head.word);
  const cands: { key: string; r: Range[]; kind: 'expr' | 'word' }[] = [...phrases.map((k) => ({ ...k, kind: 'expr' as const })), ...words.map((key) => ({ key, r: here, kind: 'word' as const }))];
  // 2. 전에 선택한 뜻
  for (const k of cands) for (const it of mine.get(k.key) ?? []) if ((it.kind === 'word') === (k.kind === 'word') && (it.kind === 'word' || phraseFits(text, k.r, it))) push({ from: 'mine', lemma: it.lemma, ko: it.ko, kind: it.kind, r: k.r, itemId: it.id, item: it });
  // 3. 자료실
  for (const k of cands) {
    for (const e of lib.filter((x) => x.key === k.key && (x.kind === 'word') === (k.kind === 'word') && (x.kind === 'word' || phraseFits(text, k.r, x))).sort((a, b) => (a.sense ?? 1) - (b.sense ?? 1))) {
      // 이미 올라온 행은 내 것이다: 같은 항목을 두 번 올리지 않는다
      const own = defs.get(e.id);
      if (own) push({ from: 'mine', lemma: own.lemma, ko: own.ko, kind: own.kind, r: k.r, itemId: own.id, item: own });
      else push({ from: 'library', lemma: e.lemma, ko: e.ko, kind: e.kind, r: k.r, entry: e });
    }
  }
  // 4. 사전, 5. 바탕말의 사전 뜻
  const byKey = new Map(dict.map((d) => [d.key, d]));
  // -ly를 떼고 찾은 것은 바탕말의 뜻이다(quietly → quiet)
  const whole = libKey(pack.lang, head.word.replace(/['\u2019]s$/i, ''));
  const derived = (key: string, kind: 'expr' | 'word') => kind === 'word' && whole.endsWith('ly') && key !== whole;
  // 사전의 뜻이 항목이 될 때의 id: `en:<기본형>:d<사전에서의 순서>`. 그 id가 다른 뜻으로 쓰였으면 100씩 민다
  const dictSense = (from: 'dict' | 'dict-base', key: string, kind: 'expr' | 'word', r: Range[]) => {
    const e = byKey.get(key);
    (e?.ko ?? []).forEach((ko, i) => {
      if (all.some((y) => y.kind === kind && y.ko === ko)) return; // introverted와 introvert의 '내성적'
      let n = i + 1;
      // 그 뜻인지는 사전의 글로 견준다(사용자가 고친 항목이면 고치기 전의 값)
      const fixOf = (id: string) => s.marks.find((m) => m.itemId === id)?.fix?.ko;
      while (defs.get(`${pack.lang}:${key}:d${n}`) && (fixOf(`${pack.lang}:${key}:d${n}`)?.old ?? defs.get(`${pack.lang}:${key}:d${n}`)!.ko) !== ko) n += 100;
      const fixed = fixOf(`${pack.lang}:${key}:d${n}`);
      // 그 번호의 항목이 이미 내 것이면(바탕말로 닿아 열쇠로는 찾지 못한 것) 내 것으로 낸다: 카드가 함께 실려 선택이 그 위에 적힌다
      const own = defs.get(`${pack.lang}:${key}:d${n}`);
      if (own) push({ from: 'mine', lemma: own.lemma, ko: own.ko, kind: own.kind, r, itemId: own.id, item: own });
      // 고친 적이 있는 뜻(거두어 항목은 없어졌어도 고침은 남아 있다)은 고친 글로 낸다
      else push({ from, lemma: key, ko: fixed?.old === ko ? fixed.v : ko, kind, r, newId: `${pack.lang}:${key}:d${n}`, ...(e?.band !== undefined ? { band: e.band } : {}) });
    });
  };
  for (const k of cands) if (k.kind === 'word' || phraseFits(text, k.r, { lemma: k.key })) dictSense(derived(k.key, k.kind) ? 'dict-base' : 'dict', k.key, k.kind, k.r);
  for (const key of words) {
    const base = byKey.get(key)?.base;
    if (base) dictSense('dict-base', base, 'word', here);
  }
  const sorted = byPlace(all, posHint(text, at), whole, byKey);
  return { word: head.word, keys: head.keys, senses: sorted.slice(0, TEXT.senses), more: sorted.slice(TEXT.senses) };
}

/**
 * 누른 자리의 품사로 단어의 뜻을 다시 늘어놓는다. 자료실의 뜻이 먼저이지만 품사가 어긋나고(to filter의 '필터', the freezer의 '얼다')
 * 사전에 맞는 뜻이 있으면 그 다음이다. 사전의 뜻은 맞는 것이 먼저. 내 것과 표현은 그대로다
 */
function byPlace(all: Sense[], hint: 'n' | 'v' | null, whole: string, dict: Map<string, DictEntry>): Sense[] {
  // -er은 형용사의 비교급에서만 뗀다: freezer는 freeze의 활용이 아니다
  const doer = (x: Sense) => whole.endsWith('er') && x.lemma.toLowerCase() !== whole;
  const wrong = (x: Sense): boolean => {
    if (x.from === 'library') {
      if (x.entry?.pos === '동사') return doer(x) || (hint === 'n' && !/하다(?=$|[;,/ ])/.test(x.ko)); // '감소하다'는 명사 자리에서도 뜻이 통한다
      return hint === 'v' && x.entry?.pos === '명사' && !/다(?=$|[;,/ ])/.test(x.ko); // '급회전; 방향을 틀다'처럼 두 품사가 함께 적힌 뜻은 둘 다다
    }
    const e = dict.get(x.lemma);
    const pos = e?.pos?.[e.ko.indexOf(x.ko)];
    if (!pos) return false;
    return pos === 'v' ? hint === 'n' || (hint === null && doer(x)) : hint === 'v' && !(pos === 'a' && whole.endsWith('ed')); // complicated, terrified는 형용사다
  };
  const rank = (x: Sense): number => (x.from === 'mine' || x.kind !== 'word' ? 0 : x.from === 'library' ? (wrong(x) ? 2 : 0) : wrong(x) ? 3 : 1);
  return all.map((x, i) => ({ x, i, n: rank(x) })).sort((a, b) => a.n - b.n || a.i - b.i).map((r) => r.x);
}

// ── 끊어 읽기 ──────────────────────────────────────────────

const CONJ = new Set(['but', 'because', 'although', 'though', 'while', 'when', 'whenever', 'if', 'unless', 'since', 'that', 'which', 'who', 'whom', 'whose', 'where', 'whereas', 'after', 'before', 'until', 'once', 'as', 'than', 'whether']);
const PREP = new Set(['in', 'on', 'at', 'with', 'for', 'from', 'by', 'about', 'through', 'during', 'between', 'among', 'against', 'under', 'over', 'without', 'within', 'into', 'across', 'toward', 'towards', 'despite', 'behind', 'beyond', 'throughout']);
const MARK = /[,;:\u2014\u2013()]|\s-\s/;

/**
 * 긴 문장(20단어 이상)의 끊는 자리(글자 위치, 덩어리의 시작). 문장부호 다음, 접속사와 관계사 앞,
 * 덩어리가 6단어를 넘으면 전치사 앞. 덩어리는 3단어 이상이고 여는 괄호와 따옴표는 뒤의 덩어리에 붙는다. 짧은 문장은 끊지 않는다
 */
export function cutsOf(lang: Lang, text: string): number[] {
  const toks = wordsOf(text);
  if (lang !== 'en' || toks.length < TEXT.longWords) return [];
  const low = (i: number): string => toks[i]?.text.toLowerCase() ?? '';
  const gap = (i: number): string => text.slice(toks[i - 1]!.end, toks[i]!.at);
  const marked = (i: number, n: number): boolean => Array.from({ length: n }, (_, k) => i + k + 1).some((k) => k < toks.length && MARK.test(gap(k)));
  const joins = (i: number): boolean => low(i) === 'and' || low(i) === 'or';
  /** 앞뒤와 한 덩어리인 접속사: less than, as well as, so that, in which */
  const bound = (i: number): boolean => {
    const [before, w] = [low(i - 1), low(i)];
    if (w === 'than' && ['less', 'more', 'fewer', 'rather', 'other'].includes(before)) return true;
    if (w === 'as' && (before === 'such' || ['as', 'so'].includes(low(i - 2)) || low(i + 2) === 'as')) return true;
    if (w === 'that' && before === 'so') return true;
    return PREP.has(before) || before === 'of' || before === 'to' || joins(i - 1);
  };
  /** 절이나 긴 말을 잇는 and와 or. 둘을 짧게 잇거나(mental and physical) 곧 쉼표나 접속사가 오면 끊지 않는다 */
  const links = (i: number, size: number): boolean =>
    size >= TEXT.chunkJoin && toks.length - i >= TEXT.chunkJoin && !marked(i, 4) && ![i + 2, i + 3].some(joins) && !CONJ.has(low(i + 2)) && !PREP.has(low(i + 2));
  const cuts: number[] = [];
  let start = 0;
  for (let i = 1; toks.length - i >= TEXT.chunkMin; i++) {
    const size = i - start;
    const w = low(i);
    const between = gap(i);
    let cut: boolean;
    if (between.includes('(') && text.slice(toks[i]!.at, toks[i + 2]?.at).includes(')')) cut = false; // 한 단어짜리 괄호 (ATO), (22%)
    else if (MARK.test(between)) cut = size >= TEXT.chunkMin || /[;:\u2014(]/.test(between);
    else if (size < TEXT.chunkMin) cut = false;
    else if (joins(i)) cut = links(i, size);
    else if (CONJ.has(w)) cut = !bound(i);
    // 전치사 앞은 약한 자리다: 세 단어 안에 쉼표나 접속사가 오면 그쪽에서 끊는다(take it for granted that …)
    else cut = PREP.has(w) && size >= TEXT.chunkPrep && !marked(i, 3) && ![1, 2, 3].some((k) => CONJ.has(low(i + k))) && !/ing$/.test(low(i - 1));
    if (!cut) continue;
    cuts.push(toks[i]!.at - (/["\u201c(\u2018[]*$/.exec(between)?.[0].length ?? 0));
    start = i;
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

// ── 글 지우기, 쓰던 글의 옮김 ──────────────────────────────

/**
 * 글 지우기(5.18): 글은 지워지고 만난 항목, 카드, 기록, 읽은 속도(진행 기록)는 남는다. 항목은 글에 없으므로 옮길 것이 없다.
 * 카드가 처음 만난 문장과, 다른 문장이 없는 말의 문장은 교체 문장(`v:<글>/<줄>:<항목>`)으로 남긴다.
 * 그 줄을 제외해 두었으면 남긴 문장도 제외된 것으로 읽힌다(buildIndex가 그 줄의 표시를 본다): 표시를 옮겨 적지 않는다
 */
export function removeText(s0: Snapshot, packId: string, _c: Clock): Changes {
  const tidy = tidyTexts(s0);
  const s: Snapshot = tidy.packs ? { ...s0, packs: s0.packs.map((p) => tidy.packs!.find((x) => x.id === p.id) ?? p), items: [...s0.items, ...(tidy.items ?? [])], variants: [...s0.variants, ...(tidy.variants ?? [])] } : s0;
  const pack = s.packs.find((p) => p.id === packId);
  if (!pack || pack.source.type !== 'pasted') return emptyChanges();
  const others = s.packs.filter((p) => p.id !== packId);
  const own = new Set(s.items.filter((it) => it.by === 'dict' || it.by === 'user').map((it) => it.id));
  const kept = new Set([...s.cards.map((c) => c.itemId), ...s.marks.map((m) => m.itemId)]);
  const rest = buildIndex(others, s.variants, startedPacks(s), s.flags, s.items);
  const variants: Variant[] = [];
  const cards = [];
  const isOff = (ref: string) => s.flags.some((f) => f.sentenceRef === ref && !f.resolved);
  const sentence = (itemId: string, lineId: string): string | undefined => {
    const line = pack.lines.find((l) => l.id === lineId);
    const span = line?.spans.find((sp) => sp.item === itemId);
    if (!line || !span) return undefined;
    const id = `v:${packId}/${lineId}:${itemId}`;
    if (!variants.some((v) => v.id === id)) variants.push({ id, item: itemId, text: line.text, ko: line.ko, r: span.r, origin: 'user' });
    return id;
  };
  for (const id of new Set(pack.lines.flatMap((l) => l.spans.map((sp) => sp.item)))) {
    if (!(own.has(id) || kept.has(id)) || (rest.byItem[id] ?? []).length) continue;
    // 제외하지 않은 줄을 먼저 남긴다
    const lines = pack.lines.filter((l) => l.spans.some((sp) => sp.item === id));
    const first = lines.find((l) => !isOff(lineRef(packId, l.id))) ?? lines[0];
    if (first) sentence(id, first.id);
  }
  for (const c of s.cards) {
    if (!c.srcRef?.startsWith(`${packId}/`)) continue;
    const id = sentence(c.itemId, c.srcRef.slice(packId.length + 1));
    if (id) cards.push({ ...c, srcRef: id });
  }
  // 빠진 후보가 가리키던 문장도 옮긴다
  const marks = s.marks.flatMap((m) => {
    if (!m.lost?.some((l) => l.ref?.startsWith(`${packId}/`))) return [];
    return [{ ...m, lost: m.lost.map((l) => { const id = l.ref?.startsWith(`${packId}/`) ? sentence(m.itemId, l.ref.slice(packId.length + 1)) : undefined; return id ? { ...l, ref: id } : l; }) }];
  });
  const moved = { items: [...(tidy.items ?? [])], variants: [...(tidy.variants ?? []), ...variants] };
  const packs = (tidy.packs ?? []).filter((p) => p.id !== packId);
  return { ...emptyChanges(), cards, marks, ...(moved.items.length ? { items: moved.items } : {}), variants: moved.variants, ...(packs.length ? { packs } : {}), removedPacks: [packId] };
}

/**
 * 쓰던 글의 옮김(0.6.0): 0.5.0까지의 글은 항목의 사본(Pack.items)과 자료실 표현의 예문(Pack.variants)을 들고 있었다. 그것을 한 번 옮기고 글에서 비운다.
 * - 저장소에 이미 있는 항목(자료실에서 올라온 말)과 대화 묶음이 정의하는 항목의 사본: 버린다(저장된 쪽이 참이다).
 * - 사전에서 선택한 뜻, 직접 넣은 뜻: 저장소로 옮긴다.
 * - 밑줄로 걸린 자료실의 표현: 카드나 표시(북마크, 메모, 빠진 기록)가 있으면 그 예문과 함께 옮기고, 누른 적이 없으면 버린다(자리만 남고 뜻은 자료실의 행에서 온다).
 * 카드, 줄, 걸린 자리는 건드리지 않는다. 사본이 없으면 아무 일도 없다(두 번 해도 같다). 옛 백업을 되살리면 다시 한다
 */
export function tidyTexts(s: Snapshot): Changes {
  const out = emptyChanges();
  const old = s.packs.filter((p) => p.source.type === 'pasted' && (p.items.length > 0 || (p.variants?.length ?? 0) > 0));
  if (!old.length) return out;
  const stored = new Set(s.items.filter((it) => it.by).map((it) => it.id));
  const defined = packItems(s.packs);
  const held = new Set([...s.cards.map((c) => c.itemId), ...s.marks.map((m) => m.itemId)]);
  const haveV = new Set(s.variants.map((v) => v.id));
  const startedIds = startedPacks(s);
  const prog = new Map(s.progress.map((p) => [p.packId, p]));
  const items = new Map<string, Item>();
  const variants = new Map<string, Variant>();
  const packs: Pack[] = [];
  for (const p of old) {
    const day = prog.get(p.id)?.startedDay;
    for (const it of p.items) {
      if (stored.has(it.id) || defined.has(it.id)) continue;
      const mine = it.by === 'dict' || it.by === 'user';
      // 시작하지 않은 글의 사본은 넣을 때 걸린 것일 뿐이다: 카드도 표시도 없으면(거둔 뜻의 찌꺼기) 옮기지 않는다
      if ((!mine || !startedIds.has(p.id)) && !held.has(it.id)) continue;
      const before = items.get(it.id);
      const met = Math.min(before?.met ?? Infinity, it.met ?? day ?? Infinity);
      items.set(it.id, { ...(before ?? it), by: it.by ?? 'user', lang: it.lang ?? p.lang, ...(Number.isFinite(met) ? { met } : {}) });
      for (const v of p.variants ?? []) if (v.item === it.id && !haveV.has(v.id)) variants.set(v.id, v);
    }
    const { variants: _v, ...rest } = p;
    packs.push({ ...rest, items: [] });
  }
  if (items.size) out.items = [...items.values()];
  if (variants.size) out.variants = [...variants.values()];
  out.packs = packs;
  return out;
}
