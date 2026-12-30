// 하루 흐름 안의 낱말 확인(설계서 5.17): 복습 다음, 글·대화 앞. 0.13.0: 단추 넷, 아는 말 확인, 한 낱말 뒤로, 목록
import type { Card, Changes, CheckStep, Clock, DayEvent, DayState, Deck, Grade, Item, LibEntry, Snapshot, Variant } from './types.ts';
import { FIRST } from './constants.ts';
import { libCandidate, naturalDir, promote } from './decks.ts';
import { putCard } from './grading.ts';
import { firstD } from './memory.ts';
import { blankRecord, emptyChanges, todayOf } from './plan.ts';
import { seedOf } from './prefs.ts';
import { best, variantSentence } from './sentences.ts';
import { koByLemma, usesOf } from './uses.ts';
import { keyOf, must } from './util.ts';
import { groupOf, isZh } from './libkeys.ts';

/** 끝에 서 있는 낱말 확인(0.13.0): 넷의 수와, 한 낱말 뒤로 갈 수 있는지. 아니면 null */
export const checkEnd = (d: DayState): { by: [number, number, number, number]; canBack: boolean } | null =>
  (d.phase === 'check' && d.check?.hold ? { by: d.record.checkBy ?? [0, 0, 0, 0], canBack: d.check.undo !== undefined } : null);

/** 낱말 확인을 이어 갈지: 확인할 낱말이 있고, 기다리는 후보가 하루 몫의 2배가 안 되고, 시간이 남았을 때 */
export function checkOpen(d: DayState): boolean {
  const k = d.check;
  return k !== undefined && !d.more && k.at < k.feed.length && k.pending < (k.limit ?? 2 * Math.max(1, k.quota)) && k.secs < k.budget;
}

/** 처음 물을 문장: 밋밋하지 않은 첫 예문(자료의 판정). 모두 밋밋하면 첫 예문. 예문 전체에서 고른다(좋은 예문이 맨 뒤에 더해져 있을 수 있다) */
export const firstOf = (variants: Variant[]): Variant => must(best(variants));
/** 아는 말 확인까지의 날수: 말마다 흩는다(같은 날 넘긴 말이 한날에 몰리지 않게) */
export const probeGap = (itemId: string): number => FIRST.known + (seedOf(`probe:${itemId}`) % FIRST.spread);
/**
 * 아는 말 확인의 카드: 안정도는 만난 날에서 물을 날까지의 간격이다. FSRS의 첫 값(알았음 2.3일)은 앱에서 처음 배운 기억의 것이고, 전부터 알던 말은 새 기억이 아니다.
 * 짐작일 뿐이라 간격을 벌어 주지 않는다: 그날 한 번 묻고, 맞히면 카드가 없어지고 틀리면 새 카드로 다시 시작한다(reviewGrade)
 */
export const probeCard = (itemId: string, dir: Card['dir'], met: number, due: number, srcRef: string | undefined): Card =>
  ({ itemId, dir, status: 'active', evidenceAt: [met], ...(srcRef ? { srcRef } : {}), s: Math.max(1, due - met), d: firstD(3), lastDay: met, dueDay: due, probe: met, reps: 0, lapses: 0, shown: {} });
/** 어려움(본 적은 있는데 확실하지 않음): 바로 카드가 되고 3일 뒤에 묻는다. 그날부터는 여느 카드다 */
const hardCard = (itemId: string, dir: Card['dir'], day: number, srcRef: string): Card =>
  ({ itemId, dir, status: 'active', evidenceAt: [day], srcRef, s: FIRST.hardDays, d: firstD(2), lastDay: day, dueDay: day + FIRST.hardDays, lastGrade: 2, reps: 0, lapses: 0, shown: {} });

const stepOf = (d: DayState, entry: LibEntry, at: number): CheckStep => {
  const k = must(d.check);
  const { item, variants: all } = promote(entry, k.src, d.day);
  const variants = usable(k, all);
  const first = firstOf(variants);
  // 다른 예문: 그 말의 다른 문장, 그리고 그 말이 다른 뜻으로 쓰인 예문(other. 문장으로는 쓰지 않는다)
  const more = [...variants.filter((v) => v !== first).map((v) => ({ text: v.text, ko: v.ko })), ...entry.ex.filter((x) => x.other).map((x) => ({ text: x.text, ko: x.ko ?? '', other: true as const, ...(x.otherKo ? { otherKo: x.otherKo } : {}) }))].slice(0, 3);
  return {
    kind: 'check', deck: k.deck, entry, item, sentence: variantSentence(first, entry.lang), index: at, total: k.feed.length, ifMissed: d.day + 1,
    next: { 1: d.day + 1, 2: d.day + FIRST.hardDays, 3: d.day + probeGap(item.id), 4: null },
    uses: usesOf(item, entry.lang, koByLemma(Object.values(d.items))), more, canBack: k.undo !== undefined,
  };
};

/** 그 말의 문장으로 낼 수 있는 예문: 제외한 것을 뺀다. 모두 제외했으면 전부(답하는 길은 막지 않는다) */
const usable = (k: DayState['check'], all: Variant[]): Variant[] => { const rest = all.filter((v) => !k?.out?.includes(v.id)); return rest.length ? rest : all; };

/** 지금 확인할 낱말. 낱말 확인 단계가 아니면 null */
export function checkOf(d: DayState): CheckStep | null {
  if (d.phase !== 'check' || !d.check || d.check.hold) return null;
  return stepOf(d, must(d.check.feed[d.check.at]), d.check.at);
}
/**
 * 낱말 하나의 답. 확인은 기억 상태의 판정이 아니다(뜻을 보고 누른다): 카드의 처음을 정할 뿐이다.
 * 1 몰랐음: 후보가 되어 다음 학습일에 그 예문으로 처음 묻는다. 2 어려움: 3일 뒤의 카드. 3 알았음: 아는 말 확인. 4 쉬움: 카드 없음.
 * 하루의 새 단어로 세는 것은 1과 2다
 */
function one(d: DayState, g: Grade, old = false): void {
  const k = must(d.check);
  const entry = must(k.feed[k.at]);
  const { item, variants: all } = promote(entry, k.src, d.day);
  const variants = usable(k, all);
  const fresh = d.items[item.id] === undefined;
  d.items[item.id] = item;
  (d.changes.items ??= []).push(item);
  (d.changes.variants ??= []).push(...all);
  // 열쇠, 읽기, 뜻이 같은 다른 행은 이 낱말로 합쳐 함께 만난 것이 된다
  const twins = (k.twins?.[entry.id] ?? []).map((twin) => ({ ...promote(twin, k.src, d.day).item, aliasOf: item.id }));
  d.changes.items.push(...twins);
  const dir = k.deck.dir ?? naturalDir(entry.lang);
  const key = keyOf(item.id, dir);
  // 이 낱말의 카드가 이미 저장되어 있으면(하루가 싣지 않은 것) 새로 쓰지 않는다
  const free = !d.elsewhere?.includes(key);
  const card = !free || g === 4 ? undefined
    : g === 1 ? libCandidate(item.id, dir, d.day, firstOf(variants).id)
      : g === 2 ? hardCard(item.id, dir, d.day, firstOf(variants).id)
        : probeCard(item.id, dir, d.day, d.day + probeGap(item.id), firstOf(variants).id);
  if (card) putCard(d, card);
  if (card && g <= 2) { d.tally.added++; k.pending++; }
  if (card && g === 2) newCard(d, 1);
  k.at++;
  count(d, g, groupOf(entry), 1, old);
  if (old) delete k.undo;
  else k.undo = { items: fresh ? [item.id, ...twins.map((t) => t.id)] : [], variants: fresh ? all.map((v) => v.id) : [], ...(card ? { card: key } : {}), g, group: groupOf(entry) };
  if (!d.doneLabels.includes('낱말 확인')) d.doneLabels.push('낱말 확인');
}
/** 어려움은 그 자리에서 카드가 된다: 그날의 새 카드로 센다(복습에서 카드가 된 후보와 같은 자리에) */
function newCard(d: DayState, n: 1 | -1): void {
  d.record.newCards += n;
  d.record.deckNew = (d.record.deckNew ?? 0) + n;
  if (d.parts && d.record.words) ((d.record.byDeck ??= {})[d.record.words] ??= { checked: 0, deckNew: 0 }).deckNew += n;
}
function count(d: DayState, g: Grade, group: ReturnType<typeof groupOf>, n: 1 | -1, old = false): void {
  const k = must(d.check);
  d.record.checked = (d.record.checked ?? 0) + n;
  // 옛 사건은 단추마다의 수를 적지 않는다(전의 버전과 같은 기록을 남긴다)
  if (!old) d.record.checkBy = (d.record.checkBy ?? [0, 0, 0, 0]).map((x, i) => (i === g - 1 ? x + n : x)) as [number, number, number, number];
  // 덱마다, 구분마다(0.9.0). 0.8.0에서 하다 만 하루는 적지 않는다(그 하루는 0.8.0과 같은 기록을 남긴다)
  if (d.parts) {
    const mine = ((d.record.byDeck ??= {})[k.deck.id] ??= { checked: 0, deckNew: 0 });
    mine.checked += n;
    mine.by = { ...mine.by, [group]: (mine.by?.[group] ?? 0) + n };
  }
}

export function checkEvent(d: DayState, e: DayEvent, _c: Clock): boolean {
  const k = d.check;
  if (!k) return false;
  // 끝에 서 있을 때: [다음]이 넘기고, 한 낱말 뒤로만 받는다
  if (k.hold) {
    if (e.type === 'next') { delete k.hold; return true; }
    if (e.type !== 'checkBack') return false;
    delete k.hold;
  }
  const done = handle(d, k, e, _c);
  // 단추 넷으로 답한 마지막 낱말에서 확인이 닫히면 끝에 선다(옛 사건은 전처럼 바로 넘어간다)
  if (done && e.type !== 'checkBack' && !(e.type === 'check' && e.g === undefined) && !checkOpen(d)) k.hold = true;
  return done;
}
function handle(d: DayState, k: NonNullable<DayState['check']>, e: DayEvent, _c: Clock): boolean {
  // g가 없는 옛 사건은 옛 뜻 그대로다: 알았음은 카드 없음(지금의 쉬움), 몰랐음은 후보
  if (e.type === 'check') { one(d, e.g ?? (e.known ? 4 : 1), e.g === undefined); return true; }
  if (e.type === 'flag') {
    // 문장 제외(0.13.0): 보이던 예문을 이유와 함께 제외한다(사용자의 다른 제외와 같은 줄: 자료를 다시 받아도 남고 고친 것의 표에 나간다). 같은 말이 다음 쓸 예문으로 남는다
    const entry = must(k.feed[k.at]);
    const { item, variants: all } = promote(entry, k.src, d.day);
    const shown = firstOf(usable(k, all));
    d.changes.flags.push({ sentenceRef: shown.id, at: _c.ms, kind: e.why ?? 'odd', resolved: false, of: k.fixes?.[shown.id]?.text?.old ?? shown.text });
    k.out = [...(k.out ?? []), shown.id];
    k.undo = { items: [], variants: [], g: 4, group: groupOf(entry), flag: shown.id };
    if (all.some((v) => !k.out!.includes(v.id))) return true;
    // 쓸 예문이 남지 않았다: 그 말은 카드 없이, 세지 않고 지나간다. 만난 말로 올라와 표현장에서 찾을 수 있다(카드 없음, 쓸 문장 없음)
    const fresh = d.items[item.id] === undefined;
    d.items[item.id] = item;
    (d.changes.items ??= []).push(item);
    (d.changes.variants ??= []).push(...all);
    k.undo = { ...k.undo, items: fresh ? [item.id] : [], variants: fresh ? all.map((v) => v.id) : [], skipped: true };
    k.at++;
    return true;
  }
  if (e.type !== 'checkBack' || !k.undo || (k.at < 1 && !k.undo.flag)) return false;
  // 방금 답한 하나를 거둔다: 생긴 항목과 문장과 카드를 지우고 수를 되돌린다. 전부터 있던 것은 건드리지 않는다
  const u = k.undo;
  if (u.flag) {
    // 제외를 거둔다: 풀린 것으로 적는다(표현장의 '제외 풀기'와 같다)
    const f = d.changes.flags.find((x) => x.sentenceRef === u.flag);
    d.changes.flags.push({ sentenceRef: u.flag, at: _c.ms, kind: f?.kind ?? 'odd', resolved: true });
    k.out = (k.out ?? []).filter((r) => r !== u.flag);
    if (u.skipped) k.at--;
  } else {
    k.at--;
    count(d, u.g, u.group, -1);
  }
  if (u.card) {
    const [itemId, dir] = u.card.split('|') as [string, Card['dir']];
    delete d.cards[u.card];
    d.changes.removedCards.push({ itemId, dir });
    if (u.g <= 2) { d.tally.added--; k.pending--; }
    if (u.g === 2) newCard(d, -1);
  }
  for (const id of u.items) delete d.items[id];
  if (u.items.length) (d.changes.removedItems ??= []).push(...u.items);
  if (u.variants.length) (d.changes.removedVariants ??= []).push(...u.variants);
  delete k.undo;
  return true;
}

const itemLang = (it: Item) => it.lang ?? (it.id.startsWith('zh') ? 'zh-TW' as const : 'en' as const);
const firstRef = (s: Snapshot, itemId: string): string | undefined => { const own = s.variants.filter((v) => v.item === itemId); return own.length ? firstOf(own).id : undefined; };

/**
 * [나중에 한 번 확인]: 카드 없는 아는 말(전에 알았음으로 넘긴 말, 목록에서 넘긴 말)을 아는 말 확인에 넣는다. 묻지 않고는 하지 않는다.
 * 물을 날은 오늘부터 말마다 흩는다. 문장이 없는 말과 이미 카드가 있는 말은 건너뛴다
 */
export function probeWords(s: Snapshot, ids: string[], c: Clock): Changes {
  const [ch, day] = [emptyChanges(), todayOf(s, c)];
  for (const it of s.items) {
    const dir = naturalDir(itemLang(it));
    if (!ids.includes(it.id) || s.cards.some((k) => k.itemId === it.id) || !firstRef(s, it.id)) continue;
    ch.cards.push(probeCard(it.id, dir, day, day + probeGap(it.id), firstRef(s, it.id)));
    if (it.passed !== undefined) { const { passed: _p, ...rest } = it; (ch.items ??= []).push(rest); }
  }
  return ch;
}

/**
 * 넘긴 말에서 오늘의 아는 말 확인을 뽑는다(하루를 시작할 때): 기한인 확인이 셋이 안 되는 날에만, 둘까지. 넘긴 지 세 주가 된 말 가운데 오래된 주부터, 한 주 안에서는 씨앗으로.
 * 뽑힌 말은 오늘 기한의 확인 카드가 되고 넘김 표시가 지워진다. 같은 날 다시 불러도 같은 말이다
 */
export function drawProbes(s: Pick<Snapshot, 'items' | 'cards' | 'variants' | 'marks'>, day: number, lang?: Item['lang']): { cards: Card[]; items: Item[] } {
  const waiting = s.cards.filter((k) => k.probe !== undefined && (k.dueDay ?? Infinity) <= day).length;
  const room = Math.min(FIRST.draw - s.items.filter((it) => it.probed === day).length, FIRST.perDay - waiting);
  if (room <= 0) return { cards: [], items: [] };
  const carded = new Set(s.cards.map((k) => k.itemId));
  const off = new Set(s.marks.filter((m) => m.off).map((m) => m.itemId));
  const picked = s.items
    .filter((it) => it.passed !== undefined && day - it.passed >= FIRST.known && !carded.has(it.id) && !off.has(it.id) && (lang === undefined || isZh(itemLang(it)) === isZh(lang)))
    .map((it) => ({ it, week: Math.floor(it.passed! / 7), order: seedOf(`draw:${day}:${it.id}`), ref: firstRef(s as Snapshot, it.id) }))
    .filter((x) => x.ref !== undefined)
    .sort((a, b) => a.week - b.week || a.order - b.order || (a.it.id < b.it.id ? -1 : 1))
    .slice(0, room);
  return {
    cards: picked.map((x) => probeCard(x.it.id, naturalDir(itemLang(x.it)), x.it.passed!, day, x.ref)),
    items: picked.map(({ it }) => { const { passed: _p, ...rest } = it; return { ...rest, probed: day }; }),
  };
}

/** 새 단어의 차례: 목록에서 모른다고 누른 말(Deck.first)이 누른 차례로 먼저, 나머지는 덱의 차례 그대로 */
export function byFirst<T extends { id: string }>(rows: T[], first: string[] | undefined): T[] {
  if (!first?.length) return rows;
  const at = new Map(first.map((id, i) => [id, i]));
  return [...rows.filter((e) => at.has(e.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!), ...rows.filter((e) => !at.has(e.id))];
}
const sortable = (s: Snapshot, deck: Deck): LibEntry[] => {
  const [met, seen] = [new Set(s.items.map((it) => it.id)), new Set(deck.first ?? [])];
  return (s.feed?.[deck.id] ?? []).filter((e) => !met.has(e.id) && !seen.has(e.id) && e.ex.some((x) => !x.bad));
};
/** 아는 단어 먼저 빼기(0.13.0)의 한 쪽: 덱의 차례로 아직 만나지 않았고 목록에서 보지 않은 행 n개. 하루 없이 연다 */
export const sortPage = (s: Snapshot, deckId: string, n: number = FIRST.page): LibEntry[] => { const deck = (s.decks ?? []).find((x) => x.id === deckId); return deck ? sortable(s, deck).slice(0, n) : []; };

/**
 * 한 쪽의 답. 가르기만 한다: 배우는 것이 아니다(목록의 한 줄로 본 말은 문장과 함께 배운 것이 아니다).
 * 누르지 않은 말: 카드 없이 넘김(Item.passed). 뒤에 drawProbes가 조금씩 뽑아 한 번 묻는다.
 * 누른 말(unknown): 새 단어로 남는다. 항목도 후보도 카드도 생기지 않고 하루의 수에 들지 않는다. 덱에 적어 두어(Deck.first) 새 단어가 가장 먼저 가져온다.
 * 하루의 수에 한도가 없고 쓴 시간(secs)만 그날의 연습 시간에 더한다
 */
export function sortWords(s: Snapshot, deckId: string, page: string[], unknown: string[], c: Clock, secs = 0): Changes {
  const [ch, day] = [emptyChanges(), todayOf(s, c)];
  const deck = (s.decks ?? []).find((x) => x.id === deckId);
  if (!deck) return ch;
  const rows = sortable(s, deck).filter((e) => page.includes(e.id));
  const src = (s.uploads ?? []).find((u) => u.id === rows[0]?.upload)?.name ?? deck.name;
  for (const e of rows) {
    if (unknown.includes(e.id)) continue;
    const up = promote(e, src, day);
    (ch.items ??= []).push({ ...up.item, passed: day });
    (ch.variants ??= []).push(...up.variants);
  }
  const first = [...(deck.first ?? []), ...rows.filter((e) => unknown.includes(e.id)).map((e) => e.id)];
  if (first.length !== (deck.first ?? []).length) ch.decks = [{ ...deck, first }];
  if (secs > 0) { const rec = s.days.find((r) => r.day === day) ?? blankRecord(day); ch.day = { ...rec, extra: { secs: (rec.extra?.secs ?? 0) + secs, screens: rec.extra?.screens ?? 0 } }; }
  return ch;
}

/** 한 쪽 뒤로: 그 쪽에서 넘긴 말(오늘 넘겼고 카드가 없는 것)의 항목과 문장을 지우고, 누른 말을 덱의 적어 둔 것에서 뺀다 */
export function sortBack(s: Snapshot, deckId: string, page: string[], unknown: string[], c: Clock): Changes {
  const [ch, day] = [emptyChanges(), todayOf(s, c)];
  const deck = (s.decks ?? []).find((x) => x.id === deckId);
  if (!deck) return ch;
  const carded = new Set(s.cards.map((k) => k.itemId));
  const gone = s.items.filter((it) => page.includes(it.id) && !unknown.includes(it.id) && it.passed === day && !carded.has(it.id)).map((it) => it.id);
  if (gone.length) { ch.removedItems = gone; ch.removedVariants = s.variants.filter((v) => gone.includes(v.item)).map((v) => v.id); }
  const first = (deck.first ?? []).filter((id) => !(page.includes(id) && unknown.includes(id)));
  if (first.length !== (deck.first ?? []).length) { const { first: _f, ...rest } = deck; ch.decks = [first.length ? { ...rest, first } : rest]; }
  return ch;
}
