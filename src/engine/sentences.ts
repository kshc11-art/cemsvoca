import type { Card, Flag, Item, Lang, Line, Pack, Sentence, Variant } from './types.ts';
import { lineRef, ownItems, sentenceId } from './util.ts';

export type SentenceIndex = { byItem: Record<string, Sentence[]>; byRef: Record<string, Sentence> };

export function lineSentence(pack: Pack, line: Line): Sentence {
  return { ref: lineRef(pack.id, line.id), lang: pack.lang, text: line.text, seg: line.seg, read: line.read, ko: line.ko, spans: line.spans, variant: false };
}

export function variantSentence(v: Variant, lang: Lang): Sentence {
  return {
    ref: v.id, lang, text: v.text, seg: v.seg, read: v.read, ko: v.ko,
    spans: [{ item: v.item, r: v.r, cue: v.cueKo }, ...(v.more ?? [])], give: v.give, variant: true,
  };
}

/**
 * 항목별 문장 목록(5.6): 시작한 묶음의 줄과 교체 문장. 신고된 문장은 뺀다.
 * 카드가 생긴 묶음의 다른 줄도 '이미 시작한 묶음의 줄'로 본다.
 */
export function buildIndex(packs: Pack[], variants: Variant[], started: Set<string>, flags: Flag[], items: Item[] = []): SentenceIndex {
  const flagged = new Set(flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
  const idx: SentenceIndex = { byItem: {}, byRef: {} };
  const langOfItem: Record<string, Lang> = {};
  // 자료실에서 올라온 항목은 묶음에 없다: 언어는 항목에 있고, 묶음의 항목으로 합쳐진 것은 그 항목의 문장이 된다
  const alias: Record<string, string> = {};
  for (const it of items) {
    if (it.lang) langOfItem[it.id] = it.lang;
    if (it.aliasOf && it.aliasOf !== it.id) alias[it.id] = it.aliasOf;
  }
  const owned = new Map(flags.filter((f) => f.fix || f.of !== undefined).map((f) => [f.sentenceRef, f]));
  const add = (s0: Sentence) => {
    // 제외는 이 한 곳이 본다. 지운 글에서 남긴 문장은 그 줄의 제외도 따른다(글을 지울 때 표시를 옮겨 적지 않는다)
    const k = sentenceId(s0.ref);
    if (flagged.has(s0.ref) || (k.kind === 'kept' && flagged.has(k.line)) || idx.byRef[s0.ref]) return;
    const f = owned.get(s0.ref);
    const s: Sentence = f ? { ...s0, own: { ...(f.fix ? { fix: f.fix } : {}), ...(f.of !== undefined ? { of: f.of } : {}) } } : s0;
    idx.byRef[s.ref] = s;
    for (const id of new Set(s.spans.map((sp) => sp.item))) (idx.byItem[id] ??= []).push(s);
  };
  const all: Variant[] = [];
  for (const p of packs) {
    for (const it of ownItems(p)) langOfItem[it.id] ??= p.lang;
    if (!started.has(p.id) || p.heldOut) continue;
    // 교체 문장도 시작한 묶음의 것만 쓴다(5.3): 뒤의 과의 문장은 모르는 말이 가득하다
    if (p.source.type !== 'pasted') all.push(...(p.variants ?? []));
    for (const line of p.lines) add(lineSentence(p, line));
  }
  for (const v of [...all, ...variants]) {
    const lang = langOfItem[v.item];
    if (lang) add(variantSentence(alias[v.item] ? { ...v, item: alias[v.item]! } : v, lang));
  }
  for (const list of Object.values(idx.byItem)) list.sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0));
  return idx;
}

/** 쓸 문장이 하나라도 있는 카드인지(6.4). 없으면 기한으로 세지 않는다 */
export function usableSentences(card: Card, index: SentenceIndex): Sentence[] {
  return (index.byItem[card.itemId] ?? []).filter((s) => card.dir !== 'produce' || cueOf(s, card.itemId));
}

export function hasSentence(card: Card, index: SentenceIndex): boolean {
  return usableSentences(card, index).length > 0;
}

export function cueOf(s: Sentence, itemId: string): string | undefined {
  return s.spans.find((sp) => sp.item === itemId && sp.cue)?.cue;
}

/**
 * 한 카드에 낼 문장의 순위(5.6). 오늘 이미 나온 문장을 빼는 것은 부르는 쪽이 한다.
 * 1·2회째와 '몰랐음' 직후는 원래 문장, 3회째부터는 직전 문장을 뺀 가장 오래전 문장.
 */
export function rankSentences(card: Card, index: SentenceIndex): Sentence[] {
  let pool = index.byItem[card.itemId] ?? [];
  if (card.dir === 'produce') pool = pool.filter((s) => cueOf(s, card.itemId));
  const age = (s: Sentence) => card.shown[s.ref]?.day ?? -Infinity;
  const oldest = [...pool].sort((a, b) => age(a) - age(b) || (a.ref < b.ref ? -1 : 1));
  const origin = pool.find((s) => s.ref === card.srcRef);
  if (card.reps < 2 || card.lastGrade === 1) {
    return origin ? [origin, ...oldest.filter((s) => s !== origin)] : oldest;
  }
  // 문장이 하나뿐이면 있는 문장을 반복한다
  return [...oldest.filter((s) => s.ref !== card.lastRef), ...oldest.filter((s) => s.ref === card.lastRef)];
}
