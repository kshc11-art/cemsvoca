import type { Card, Item, PlannedScreen, Sentence, Snapshot } from './types.ts';
import { EST, TARGETS_PER_SCREEN } from './constants.ts';
import { cardKey } from './util.ts';
import { nextDay } from './memory.ts';
import { cueOf, rankSentences, type SentenceIndex } from './sentences.ts';
import { reviewQueue } from './candidates.ts';
import { prefsOf, seedOf } from './prefs.ts';
import { dupKey, mixed } from './sorts.ts';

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
  /** 한 무리의 카드가 이 시간(초)을 넘게 쓰고 있으면 그 무리의 새 카드를 더 넣지 않는다: 낱말 덱은 복습 상한의 절반(5.17) */
  group?: { has: (c: Card) => boolean; cap: number };
  /** 0.11.0 순서(reviewOrder가 설정에서 만든다): mixed 섞어서, sentence 문장을 무작위로, seed 그날의 씨앗 */
  order?: { mixed: boolean; sentence: boolean; seed: number };
};

export function screenEst(dir: Card['dir'], targets: Card[]): number {
  const fresh = (c: Card) => c.status === 'candidate';
  if (dir === 'produce') return targets.some(fresh) ? EST.newProduce : EST.produce;
  return EST.screen + targets.reduce((n, c) => n + (fresh(c) ? EST.newTarget : EST.target), 0);
}

/** 복습 구간의 문장 화면 구성(5.4) */
export function buildReview(inp: ReviewInput): PlannedScreen[] {
  // 기한이 된 카드만으로 상한이 차는 날에는 새 카드를 싣지 않는다. 같은 문장에 얹는 것도 싣지 않는다: 밀린 날에 일이 더 는다
  if (inp.newLeft > 0 && inp.maxScreens === undefined) {
    const dueOnly = build({ ...inp, newLeft: 0 });
    if (dueOnly.capped) return dueOnly.screens;
  }
  return build(inp).screens;
}

function build(inp: ReviewInput): { screens: PlannedScreen[]; capped: boolean } {
  const { items, index, today } = inp;
  const listed = inp.queue ?? reviewQueue(inp.cards, items, today);
  // 어제 넘긴 꺼내 쓰기는 쓸 문장이 적으므로 먼저 자리를 잡는다. 뒤에 두면 그 문장을 알아듣기 화면이 날마다 먼저 쓴다
  const carried = (c: Card) => c.status === 'active' && c.dir === 'produce' && (nextDay(c) ?? Infinity) < today;
  const queue = inp.queue ? listed : [...listed.filter(carried), ...listed.filter((c) => !carried(c))];
  const dueRecognise = new Set(queue.filter((c) => c.status === 'active' && c.dir !== 'produce').map((c) => c.itemId));
  // 한 표현은 하루에 한 방향만 묻는다. 둘 다 기한이면 더 오래전에 물은 방향의 차례다(5.4): 말하기가 듣기 뒤에서 하루 넘게 밀리지 않는다
  const asked = (c: Card) => c.lastDay ?? -Infinity;
  const due = (c: Card) => nextDay(c) ?? Infinity;
  // 물은 날이 같으면(둘 다 물은 적이 없을 때도) 기한이 더 밀린 쪽
  const first = (c: Card, o: Card) => asked(c) < asked(o) || (asked(c) === asked(o) && due(c) < due(o));
  const produceFirst = new Set(
    queue.filter((c) => c.status === 'active' && c.dir === 'produce' && queue.some((o) => o.itemId === c.itemId && o.dir !== 'produce' && o.status === 'active' && first(c, o))).map((c) => c.itemId),
  );

  const placed = new Set<string>();
  const usedRefs = new Set<string>(inp.usedRefs ?? []);
  const produced = new Set<string>();
  const recognised = new Set<string>();
  const screens: Omit<PlannedScreen, 'id'>[] = [];
  let newLeft = inp.newLeft;
  let total = 0;
  let grouped = 0;
  let capped = false;

  for (const card of queue) {
    if (placed.has(cardKey(card))) continue;
    const isNew = card.status === 'candidate';
    if (isNew && newLeft <= 0) continue;
    const free = (s: Sentence) => !usedRefs.has(s.ref);
    let sentence: Sentence | undefined;
    let targets: Card[] = [card];

    if (card.dir === 'produce') {
      // 같은 항목의 알아보기 카드가 오늘 대상이면 꺼내 쓰기는 다음 날로 넘긴다
      if (recognised.has(card.itemId) || (dueRecognise.has(card.itemId) && !produceFirst.has(card.itemId))) continue;
      sentence = rankSentences(card, index, inp.order?.sentence ? inp.order.seed : undefined).find(free);
    } else {
      if (produced.has(card.itemId) || produceFirst.has(card.itemId)) continue;
      sentence = rankSentences(card, index, inp.order?.sentence ? inp.order.seed : undefined).find(free);
      if (sentence) {
        const inSentence = new Set(sentence.spans.map((sp) => sp.item));
        let fresh = isNew ? 1 : 0;
        for (const other of queue) {
          if (targets.length >= TARGETS_PER_SCREEN) break;
          if (other === card || other.dir !== card.dir || placed.has(cardKey(other))) continue;
          if (!inSentence.has(other.itemId) || produced.has(other.itemId) || produceFirst.has(other.itemId)) continue;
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
    if (total + est * inp.scale > inp.cap || screens.length >= (inp.maxScreens ?? Infinity)) {
      capped = true;
      break;
    }
    if (inp.group?.has(card)) {
      // 상한은 새 카드에만 건다. 기한이 된 카드는 무리와 관계없이 급한 순서로 나온다: 기한을 굶기면 일정이 무너진다
      if (isNew && grouped + est * inp.scale > inp.group.cap) continue;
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
  // 섞어서(0.11.0): 낼 화면은 위에서 급한 순서로 이미 정해졌다. 알아보기와 꺼내 쓰기를 따로 섞은 뒤 전처럼 고르게 놓는다
  const near = nearOf(inp.items);
  const each = (list: typeof screens) => (inp.order?.mixed ? mixed(list, inp.order.seed, (a, b) => a.targets.some((x) => b.targets.some((y) => near(x, y)))) : list);
  const placed2 = inp.order?.mixed ? [...each(screens.filter((s) => s.dir !== 'produce')), ...each(screens.filter((s) => s.dir === 'produce'))] : screens;
  return { screens: mix(placed2).map((s, i) => ({ ...s, id: `${inp.idPrefix}${i + 1}` })), capped };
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

/** 설정에서 복습의 순서를(planDay와 연습이 buildReview에 준다). 씨앗은 그날이다: 닫았다 열어도 같은 차례 */
export function reviewOrder(settings: Snapshot['settings'], day: number): NonNullable<ReviewInput['order']> {
  const o = prefsOf(settings).order;
  return { mixed: o.review === 'mixed', sentence: o.sentence === 'random', seed: seedOf(`day:${day}`) };
}

/** 헷갈리는 짝인가(카드의 열쇠 둘): 같은 단어의 다른 뜻이거나, 한쪽의 비슷한 말·반대말 칸에 다른 쪽의 기본형이 적혀 있다 */
function nearOf(items: Record<string, Item>): (a: string, b: string) => boolean {
  const id = (key: string) => key.slice(0, key.lastIndexOf('|'));
  const names = (it: Item) => [it.extra?.syn, it.extra?.similar, it.extra?.ant].flatMap((v) => (v ?? '').split(/[,，、;；]/).map((t) => t.trim().toLowerCase()).filter(Boolean));
  return (a, b) => {
    const [x, y] = [items[id(a)], items[id(b)]];
    if (!x || !y || x === y) return false;
    return dupKey(x) === dupKey(y) || names(x).includes(y.lemma.toLowerCase()) || names(y).includes(x.lemma.toLowerCase());
  };
}
