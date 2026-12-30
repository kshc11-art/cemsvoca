import type { Card, Flag, Item, Lang, Line, Pack, Sentence, Variant } from './types.ts';
import { seedOf, shuffled } from './prefs.ts';
import { lineRef, ownItems, sentenceId } from './util.ts';
import { findForm } from './libkeys.ts';

/** colloc(0.14.0): 항목마다, 그 말이 다른 말과 함께 든 연어를 문맥으로 만든 것. byItem에는 들지 않는다(그 말을 대표하는 문장이 아니다) */
export type SentenceIndex = { byItem: Record<string, Sentence[]>; byRef: Record<string, Sentence>; colloc: Record<string, Sentence[]> };
export const CONTEXT = { ripeDays: 7, every: 3 };

export function lineSentence(pack: Pack, line: Line): Sentence {
  return { ref: lineRef(pack.id, line.id), lang: pack.lang, text: line.text, seg: line.seg, read: line.read, ko: line.ko, spans: line.spans, variant: false };
}

/** 한국어를 보고 말해 볼 수 있는 예문: 중국어, 자료실의 예문이나 더한 문장, 번역이 있고 6조각(나눔이 없으면 12글자) 이하 */
export function speakable(v: Variant, lang: Lang): boolean {
  if (lang === 'en' || !v.ko || !['example', 'own'].includes(sentenceId(v.id).kind)) return false;
  return v.seg ? v.seg.filter((x) => /[\u3400-\u9fffA-Za-z0-9]/.test(x)).length <= 6 : [...v.text].length <= 12;
}

/**
 * 말을 대표하는 문장 하나를 고르는 한 곳(0.13.0): 좋은 것 먼저, 없으면 밋밋한 것(자료의 판정 dull). 틀린 문장과 다른 뜻의 문장(bad)은 문장이 되지 않고,
 * 사용자가 제외한 문장은 부르는 쪽이 먼저 뺀다(색인은 이미 빼고 준다). 새 단어, 플래시카드, 빈칸과 보기, 복습에 넣기가 모두 이것을 쓴다
 */
export const best = <T extends { dull?: true }>(list: T[]): T | undefined => list.find((x) => !x.dull) ?? list[0];

export function variantSentence(v: Variant, lang: Lang): Sentence {
  return {
    ref: v.id, lang, text: v.text, seg: v.seg, read: v.read, ko: v.ko,
    // 번역이 있는 짧은 중국어 예문은 그 번역이 말하기의 상황 문구다(저장하지 않고 여기서 만든다, 0.7.0)
    spans: [{ item: v.item, r: v.r, cue: v.cueKo ?? (speakable(v, lang) ? v.ko : undefined) }, ...(v.more ?? [])], give: v.give, variant: true, ...(v.dull ? { dull: true as const } : {}),
  };
}

/**
 * 항목별 문장 목록(5.6): 시작한 묶음의 줄과 교체 문장. 신고된 문장은 뺀다.
 * 카드가 생긴 묶음의 다른 줄도 '이미 시작한 묶음의 줄'로 본다.
 */
export function buildIndex(packs: Pack[], variants: Variant[], started: Set<string>, flags: Flag[], items: Item[] = []): SentenceIndex {
  const flagged = new Set(flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
  const judged = new Set(flags.filter((f) => f.kind !== 'star').map((f) => f.sentenceRef));
  const idx: SentenceIndex = { byItem: {}, byRef: {}, colloc: {} };
  const langOfItem: Record<string, Lang> = {};
  // 자료실에서 올라온 항목은 묶음에 없다: 언어는 항목에 있고, 묶음의 항목으로 합쳐진 것은 그 항목의 문장이 된다
  const alias: Record<string, string> = {};
  for (const it of items) {
    if (it.lang) langOfItem[it.id] = it.lang;
    if (it.aliasOf && it.aliasOf !== it.id) alias[it.id] = it.aliasOf;
  }
  // 연어의 문맥: 그 말이 다른 말과 함께 든 조각만(낱말 하나뿐인 조각은 문맥이 아니다). 사용자가 제외한 것은 뺀다. 번호는 칸에서의 차례라 연어를 더해도 바뀌지 않는다
  for (const it of items) {
    if (!it.lang || !it.extra?.colloc) continue;
    const list = it.extra.colloc.split(/[,，、;；]/).map((p) => p.trim()).flatMap((text, i): Sentence[] => {
      const r = text && text !== it.lemma ? findForm(it.lang!, it.lemma, text) : null;
      const ref = `c:${it.id}:${i + 1}`;
      return r?.length && !flagged.has(ref) ? [{ ref, lang: it.lang!, text, ko: '', spans: [{ item: alias[it.id] ?? it.id, r }], variant: true, colloc: true }] : [];
    });
    if (list.length) idx.colloc[alias[it.id] ?? it.id] = [...(idx.colloc[alias[it.id] ?? it.id] ?? []), ...list];
  }
  const owned = new Map(flags.filter((f) => f.fix || f.of !== undefined).map((f) => [f.sentenceRef, f]));
  const add = (s0: Sentence) => {
    // 제외는 이 한 곳이 본다. 지운 글에서 남긴 문장은 그 줄의 제외도 따른다(글을 지울 때 표시를 옮겨 적지 않는다)
    const k = sentenceId(s0.ref);
    // 남긴 문장에 제 표시가 있으면 그것이 정한다(되돌렸으면 쓴다). 없을 때만 그 줄의 표시를 따른다
    if (flagged.has(s0.ref) || (k.kind === 'kept' && !judged.has(s0.ref) && flagged.has(k.line)) || idx.byRef[s0.ref]) return;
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
 * 1·2회째와 '몰랐음' 직후는 원래 문장, 3회째부터는 직전 문장을 뺀 가장 오래전 문장(무작위가 켜져 있으면 그 안에서 무작위, 좋은 예문 먼저, 세 번에 한 번 연어).
 */
export function rankSentences(card: Card, index: SentenceIndex, random?: number): Sentence[] {
  let pool = index.byItem[card.itemId] ?? [];
  if (card.dir === 'produce') pool = pool.filter((s) => cueOf(s, card.itemId));
  const age = (s: Sentence) => card.shown[s.ref]?.day ?? -Infinity;
  const oldest = [...pool].sort((a, b) => age(a) - age(b) || (a.ref < b.ref ? -1 : 1));
  const origin = pool.find((s) => s.ref === card.srcRef);
  if (card.reps < 2 || card.lastGrade === 1) {
    return origin ? [origin, ...oldest.filter((s) => s !== origin)] : oldest;
  }
  // 문장이 하나뿐이면 있는 문장을 반복한다. random(씨앗, 0.11.0): 바로 전의 문장을 뺀 나머지에서 무작위로(그날과 그 카드가 같으면 같은 문장이다)
  const rest = oldest.filter((s) => s.ref !== card.lastRef);
  if (random === undefined) return [...rest, ...oldest.filter((s) => s.ref === card.lastRef)];
  // 0.14.0: 좋은 예문이 밋밋한 것보다 먼저다(그 안에서 무작위)
  const mixed = shuffled(rest, seedOf(`${random}:${card.itemId}|${card.dir}`));
  const base = [...mixed.filter((s) => !s.dull), ...mixed.filter((s) => s.dull), ...oldest.filter((s) => s.ref === card.lastRef)];
  // 0.14.0: 간격이 7일을 넘은 읽기·듣기 카드는 세 번에 한 번 연어를 문맥으로 낸다(가장 오래전에 본 것부터). 말하기 카드에는 내지 않는다: 상황 문구가 없다
  const ripe = card.dueDay !== undefined && card.lastDay !== undefined && card.dueDay - card.lastDay >= CONTEXT.ripeDays;
  const phrases = card.dir !== 'produce' && ripe && card.reps % CONTEXT.every === 0 ? [...(index.colloc[card.itemId] ?? [])].sort((a, b) => age(a) - age(b) || (a.ref < b.ref ? -1 : 1)) : [];
  return [...phrases.slice(0, 1), ...base];
}
