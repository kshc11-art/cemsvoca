import type { Card, DayRecord, Item, Range, Sentence } from './types.ts';
import { CANDIDATE_DAYS } from './constants.ts';
import { cardKey } from './util.ts';
import { FIRST } from './constants.ts';
import { isDue, retrievability } from './memory.ts';

const overlaps = (a: Range, b: Range) => a[0] < b[1] && b[0] < a[1];
const same = (a: Range, b: Range) => a[0] === b[0] && a[1] === b[1];

/**
 * 조각을 눌렀을 때 보여 줄 것(5.7)과 후보가 될 것(5.9).
 * 표현·문형이 먼저, 조각의 낱말이 그 아래. 조각이 고정 부분 하나와 정확히 같으면 낱말은 후보가 아니다.
 */
export function gloss(sentence: Sentence, itemId: string, pos: number | undefined, items: Record<string, Item>): { item: Item; candidate: boolean }[] {
  const hits = sentence.spans.filter((sp) => sp.item === itemId);
  const span = hits.find((sp) => sp.r[0]?.[0] === pos) ?? hits[0];
  const item = items[itemId];
  if (!span || !item) return [];
  if (item.name) return [{ item, candidate: false }];
  if (item.kind !== 'word') return [{ item, candidate: true }];
  const piece = span.r[0];
  if (!piece) return [{ item, candidate: true }];
  const out: { item: Item; candidate: boolean }[] = [];
  let exact = false;
  for (const sp of sentence.spans) {
    const it = items[sp.item];
    if (!it || it.kind === 'word' || !sp.r.some((r) => overlaps(r, piece))) continue;
    if (sp.r.some((r) => same(r, piece))) exact = true;
    if (!out.some((o) => o.item.id === it.id)) out.push({ item: it, candidate: true });
  }
  out.push({ item, candidate: !exact });
  return out;
}

/** 14일 동안 카드가 되지 못한 후보(5.9) */
export function expired(card: Card, today: number, days: DayRecord[]): boolean {
  // 사람이 직접 넣은 후보는 카드가 될 때까지 지우지 않는다
  if (card.status !== 'candidate' || card.pinned) return false;
  const from = Math.max(...card.evidenceAt, -Infinity);
  // 쉬는 날에는 아무것도 쌓이지 않으므로(5.10) 학습한 날만 센다. 달력으로 세면 2주를 쉰 날 후보가 모두 사라진다.
  // 0.9.0부터는 복습을 한 날만 센다(마친 부분이 적힌 하루 기록): 후보는 복습에서만 카드가 되므로 글만 읽은 날에 늙으면 찾아본 말이 모두 빠진다
  return days.filter((r) => r.day > from && r.day < today && (r.parts === undefined || r.parts.includes('review'))).length >= CANDIDATE_DAYS;
}

const kindRank = (items: Record<string, Item>, c: Card) => (items[c.itemId]?.kind === 'word' ? 1 : 0);
/** 읽기 후보의 순서: 자료실의 말 0, 사전의 초급·중급 1·2, 직접 넣은 뜻 2, 사전의 고급 3, 흔한 정도를 모르는 사전의 말 4. 읽기 후보가 아니면 0 */
function readRank(items: Record<string, Item>, c: Card): number {
  const it = items[c.itemId];
  if (c.dir !== 'read' || !it || it.by === 'library' || (it.by !== 'dict' && it.by !== 'user')) return 0;
  if (it.by === 'user') return 2;
  const band = Number(it.attrs?.level?.v);
  return band >= 1 && band <= 3 ? band : 4;
}
const byKey = (a: Card, b: Card) => (cardKey(a) < cardKey(b) ? -1 : 1);

/** 5.4의 대상 목록: 예정일이나 확인일이 된 카드(기억 확률이 낮은 순), 이어서 후보(5.9의 순서). 새 항목의 순서를 정하는 곳은 여기 하나다 */
export function reviewQueue(cards: Card[], items: Record<string, Item>, today: number, deck?: { own: (c: Card) => boolean; ahead: (c: Card) => boolean; quota: number; focus?: Set<string>; wait?: (c: Card) => boolean }): Card[] {
  const ripe = cards.filter((c) => isDue(c, today) && items[c.itemId]);
  // 아는 말 확인(0.13.0)은 하루 셋까지, 기한인 카드 뒤에 선다(오래 기다린 것부터). 넘치면 다음 날로 밀린다: 급하지 않다
  const probes = ripe.filter((c) => c.probe !== undefined).sort((a, b) => (a.dueDay ?? 0) - (b.dueDay ?? 0) || byKey(a, b)).slice(0, FIRST.perDay);
  const due = [...ripe.filter((c) => c.probe === undefined).sort((a, b) => retrievability(a, today) - retrievability(b, today) || byKey(a, b)), ...probes];
  // 말하기로 넘어가는 자료실의 단어(0.7.0)는 맨 뒤에 선다: 덱의 새 단어 몫을 쓰지 않고 다른 후보를 앞지르지 않는다. 그날 시간이 남을 때만 카드가 된다
  const speak = (c: Card) => c.dir === 'produce' && c.pinned === true && items[c.itemId]?.by === 'library';
  const all = cards
    // 후보는 다음 학습일부터 대상이다
    .filter((c) => c.status === 'candidate' && items[c.itemId] && Math.min(...c.evidenceAt) < today && !deck?.wait?.(c))
    .sort(
      (a, b) =>
        (a.priority ?? 3) - (b.priority ?? 3) ||
        // 켜 둔 필터 덱의 조건에 맞는 후보가 같은 우선순위 안에서 먼저
        Number(deck?.focus?.has(b.itemId) ?? false) - Number(deck?.focus?.has(a.itemId) ?? false) ||
        kindRank(items, a) - kindRank(items, b) ||
        Math.min(...a.evidenceAt) - Math.min(...b.evidenceAt) ||
        byKey(a, b),
    );
  const fresh = all.filter((c) => !speak(c));
  const last = all.filter(speak);
  // 읽다가 찾아본 것(5.18)은 그들끼리만 순서를 다시 정한다: 내 자료의 말과 흔한 말이 드문 말보다 먼저.
  // 대화에서 온 후보와의 순서(먼저 찾아본 것이 먼저)는 그대로여서 한 언어가 다른 언어를 밀어내지 않는다
  const slots = fresh.flatMap((c, i) => (c.dir === 'read' ? [i] : []));
  const reads = slots.map((i) => fresh[i]!).sort((a, b) => (a.priority ?? 3) - (b.priority ?? 3) || Number(deck?.focus?.has(b.itemId) ?? false) - Number(deck?.focus?.has(a.itemId) ?? false) || readRank(items, a) - readRank(items, b) || Math.min(...a.evidenceAt) - Math.min(...b.evidenceAt) || byKey(a, b));
  slots.forEach((i, k) => (fresh[i] = reads[k]!));
  if (!deck) return [...due, ...fresh, ...last];
  // 낱말 덱이 켜진 날(5.17): 써 보기에서 막힌 것, 낱말 덱의 오늘 몫, 나머지. 몫을 넘는 덱의 후보는 오늘 내지 않는다
  // own: 켜진 덱과 같은 언어의 자료실 낱말. ahead: 그 밖에 사람이 직접 넣은 것(앞 덱이나 다른 언어에서 모른다고 한 낱말, 복습에 넣기).
  // 직접 넣은 것은 덱의 몫에 묶이지 않고 먼저 나온다. 덱을 바꾸거나 꺼도 남지 않게 하기 위함이다
  const others = fresh.filter((c) => !deck.own(c));
  const first = others.filter((c) => c.priority === 1 || deck.ahead(c));
  const own = fresh.filter((c) => deck.own(c)).slice(0, deck.quota);
  const rest = others.filter((c) => c.priority !== 1 && !deck.ahead(c));
  return [...due, ...first, ...own, ...rest, ...last];
}
