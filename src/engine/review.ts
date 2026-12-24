import type { Card, Item, PlannedScreen, Sentence } from './types.ts';
import { EST, TARGETS_PER_SCREEN } from './constants.ts';
import { cardKey } from './util.ts';
import { cueOf, rankSentences, type SentenceIndex } from './sentences.ts';
import { reviewQueue } from './candidates.ts';

export type ReviewInput = {
  cards: Card[];
  items: Record<string, Item>;
  index: SentenceIndex;
  today: number;
  /** 복습 상한(초) */
  cap: number;
  /** 예상 시간 조정 비율(5.1) */
  scale: number;
  /** 오늘 더 넣을 수 있는 새 카드 수 */
  newLeft: number;
  idPrefix: string;
  /** 주어지면 예정 목록 대신 이 카드들을 이 순서로 화면에 싣는다(고른 목록 연습용) */
  queue?: Card[];
  /** 오늘 이미 낸 문장 */
  usedRefs?: string[];
  maxScreens?: number;
  /** 한 무리의 카드가 쓸 수 있는 시간의 상한(초): 낱말 덱의 카드는 복습 상한의 절반까지(5.17) */
  group?: { has: (c: Card) => boolean; cap: number };
};

export function screenEst(dir: Card['dir'], targets: Card[]): number {
  const fresh = (c: Card) => c.status === 'candidate';
  if (dir === 'produce') return targets.some(fresh) ? EST.newProduce : EST.produce;
  return EST.screen + targets.reduce((n, c) => n + (fresh(c) ? EST.newTarget : EST.target), 0);
}

/** 복습 구간의 문장 화면 구성(5.4) */
export function buildReview(inp: ReviewInput): PlannedScreen[] {
  const { items, index, today } = inp;
  const queue = inp.queue ?? reviewQueue(inp.cards, items, today);
  const dueRecognise = new Set(queue.filter((c) => c.status === 'active' && c.dir !== 'produce').map((c) => c.itemId));
  const placed = new Set<string>();
  const usedRefs = new Set<string>(inp.usedRefs ?? []);
  const produced = new Set<string>();
  const recognised = new Set<string>();
  const screens: Omit<PlannedScreen, 'id'>[] = [];
  let newLeft = inp.newLeft;
  let total = 0;
  let grouped = 0;

  for (const card of queue) {
    if (placed.has(cardKey(card))) continue;
    const isNew = card.status === 'candidate';
    if (isNew && newLeft <= 0) continue;
    const free = (s: Sentence) => !usedRefs.has(s.ref);
    let sentence: Sentence | undefined;
    let targets: Card[] = [card];

    if (card.dir === 'produce') {
      // 같은 항목의 알아보기 카드가 오늘 대상이면 꺼내 쓰기는 다음 날로 넘긴다
      if (recognised.has(card.itemId) || dueRecognise.has(card.itemId)) continue;
      sentence = rankSentences(card, index).find(free);
    } else {
      if (produced.has(card.itemId)) continue;
      sentence = rankSentences(card, index).find(free);
      if (sentence) {
        const inSentence = new Set(sentence.spans.map((sp) => sp.item));
        let fresh = isNew ? 1 : 0;
        for (const other of queue) {
          if (targets.length >= TARGETS_PER_SCREEN) break;
          if (other === card || other.dir !== card.dir || placed.has(cardKey(other))) continue;
          if (!inSentence.has(other.itemId) || produced.has(other.itemId)) continue;
          if (other.status === 'candidate') {
            if (fresh >= newLeft) continue;
            fresh++;
          }
          targets.push(other);
        }
      }
    }
    // 쓸 문장이 없으면 그 카드는 다음 날로 넘긴다
    if (!sentence) continue;

    const est = screenEst(card.dir, targets);
    if (total + est * inp.scale > inp.cap || screens.length >= (inp.maxScreens ?? Infinity)) break;
    if (inp.group?.has(card)) {
      if (grouped + est * inp.scale > inp.group.cap) continue;
      grouped += est * inp.scale;
    }
    total += est * inp.scale;
    usedRefs.add(sentence.ref);
    for (const t of targets) {
      placed.add(cardKey(t));
      (card.dir === 'produce' ? produced : recognised).add(t.itemId);
      if (t.status === 'candidate') newLeft--;
    }
    screens.push({
      dir: card.dir, sentence, targets: targets.map(cardKey), est,
      cue: card.dir === 'produce' ? cueOf(sentence, card.itemId) : undefined,
      hinted: card.dir === 'produce' && card.hinted === true,
    });
  }
  return mix(screens).map((s, i) => ({ ...s, id: `${inp.idPrefix}${i + 1}` }));
}

/** 방향이 섞이도록 꺼내 쓰기 화면을 알아보기 화면 사이에 고르게 놓는다. 각 방향 안의 순서는 그대로다 */
function mix<T extends { dir: Card['dir'] }>(screens: T[]): T[] {
  const rec = screens.filter((s) => s.dir !== 'produce');
  const pro = screens.filter((s) => s.dir === 'produce');
  if (!rec.length || !pro.length) return screens;
  const out: T[] = [];
  let p = 0;
  rec.forEach((s, i) => {
    out.push(s);
    while (p < pro.length && (p + 1) * rec.length <= (i + 1) * (pro.length + 1)) {
      out.push(pro[p++]!);
    }
  });
  return [...out, ...pro.slice(p)];
}
