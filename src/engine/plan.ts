import type { Card, Clock, DayCheck, DayRecord, DayState, Deck, Item, LibEntry, Mark, Pack, PackProgress, Snapshot, Stage } from './types.ts';
import {
  BACK_AFTER_DAYS, HELD_REST_DAYS, EST_SAMPLE, EST_SCALE, FORECAST_DAYS, HOLD_CANDIDATES, HOLD_DAYS, HOLD_REVIEW_SHARE, SHARE,
} from './constants.ts';
import { studyDay } from './day.ts';
import { nextDay } from './memory.ts';
import { aliasId, cardKey, courseOf, fromText, guardRemovals, metIds, must, newProgress, notedIn, ownItems, packItems, sentenceId, deckDay } from './util.ts';
import { fixPack, tidy as tidyAll } from './fixes.ts';
import { WORDS_IN, toSpeak } from './words.ts';
import { buildIndex, hasSentence, usableSentences } from './sentences.ts';
import { expired, reviewQueue } from './candidates.ts';
import { byFirst, drawProbes } from './deckday.ts';
import { buildReview, reviewOrder } from './review.ts';
import { prefsOf, shareOf } from './prefs.ts';
import { WORDS, deckOfDay, deckReviewSecs, isLib, libTally, mergeAliases, paceOf, undoMerges, promote, quotaOf, twinKey, wordDecks } from './decks.ts';
import { isZh } from './libkeys.ts';
import { selection } from './notebook.ts';
import { settle, stagesFor } from './lesson.ts';

export const blankRecord = (day: number): DayRecord => ({ day, course: null, secs: { review: 0, text: 0, tryout: 0 }, reviewed: 0, newCards: 0, done: false, screens: 0, est: 0, hold: false });

export const emptyChanges = (): DayState['changes'] => ({ cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null });

/** 오늘의 학습일. 번호가 거꾸로 가면 기록된 마지막 날로 본다(8장) */
export function todayOf(s: Snapshot, c: Clock): number {
  return Math.max(studyDay(c), ...s.days.map((r) => r.day));
}

/** 하루에 쓸 수 있는 묶음: 보류한 것과 초안은 빼되, 사용자가 붙여 넣은 글은 초안이어도 쓴다(번역이 없을 뿐이다) */
export const usablePack = (p: Pack): boolean => !p.heldOut && (!p.draft || p.source.type === 'pasted');

/** 하루에 한 과정: 실제로 학습한 날을 기준으로 번갈아(5.3). 대화와 읽기가 함께 켜져 있으면 하루씩이다 */
export function pickCourse(s: Snapshot): string | null {
  const have = new Set(s.packs.filter(usablePack).map(courseOf));
  const list = s.settings.courses.filter((c) => have.has(c));
  if (!list.length) return null;
  const at = s.settings.lastCourse ? list.indexOf(s.settings.lastCourse) : -1;
  return list[(at + 1) % list.length] ?? null;
}

/**
 * 오늘의 글·대화(5.17): 켜진 글·대화 덱이 있으면 학습일마다 번갈아 하나, 없으면 설정의 과정.
 * 덱의 차례는 마지막으로 시작한 날의 덱 다음이다
 */
export function textChoice(s: Snapshot): { course: string | null; deck?: Deck } {
  const have = new Set(s.packs.filter(usablePack).map(courseOf));
  const decks = (s.decks ?? [])
    .filter((d) => d.on && d.kind === 'packs' && d.course !== undefined && have.has(d.course))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  if (!decks.length) return { course: pickCourse(s) };
  const last = s.days.filter((r) => r.started && r.deck !== undefined).sort((a, b) => b.day - a.day)[0]?.deck;
  const deck = decks[(decks.findIndex((d) => d.id === last) + 1) % decks.length]!;
  return { course: deck.course!, deck };
}

/** 다음 묶음의 순서(5.7): 가져온 글, 과정 수준, 가까운 아래 수준, 위 수준. 다음 묶음을 정하는 곳은 여기 하나다 */
export function unstarted(s: Snapshot, course: string): Pack[] {
  const level = s.settings.levels[course] ?? 1;
  const prog = new Map(s.progress.map((p) => [p.packId, p]));
  const rank = (p: Pack) => (p.source.type === 'pasted' ? -1 : p.level === level ? 0 : p.level < level ? level - p.level : 100 + p.level - level);
  return s.packs
    .filter((p) => courseOf(p) === course && usablePack(p) && (prog.get(p.id)?.status ?? 'new') === 'new')
    .sort((a, b) => rank(a) - rank(b) || (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1));
}

/** '몰랐음'으로 쉬어 가는 카드가 스스로 돌아올 날. 그런 카드가 아니면 undefined. 0.2.0의 기록은 마지막 복습일에서 센다 */
export function returnDay(card: Card, today: number): number | undefined {
  if (card.status !== 'suspended' || card.heldBy !== 'misses' || card.s === undefined) return undefined;
  return (card.heldDay ?? card.lastDay ?? today) + HELD_REST_DAYS;
}

/** 쉬어 가는 카드가 돌아올 날이 되었는지 */
export const rested = (card: Card, today: number): boolean => today >= (returnDay(card, today) ?? Infinity);

/** '몰랐음'이 이어져 쉬어 가던 표현은 14일 후 스스로 돌아온다(5.9): 돌아올 날이 된 카드를 풀린 모습으로 돌려준다 */
export function awake(card: Card, today: number): Card {
  if (!rested(card, today)) return card;
  const { heldBy: _h, heldDay: _d, checkDay: _c, ...rest } = card;
  return { ...rest, status: 'active', lapses: 0, dueDay: today };
}

/**
 * 그날의 눈으로 본 카드들. 저장된 카드를 읽는 곳(홈, 표현장, 자세히, 연습, 하루 시작)은 모두 이것을 거친다.
 * 저장은 그 카드가 처음 판정되거나 하루를 시작할 때 일어난다.
 */
export function cardsOn(s: Snapshot, today: number): Card[] {
  return s.cards.map((card) => awake(card, today));
}

/** 문장을 낼 수 있는 묶음: 진행 중이거나 종료한 것 */
export function startedPacks(s: Snapshot): Set<string> {
  return new Set(s.progress.filter((p) => p.status === 'active' || p.status === 'done').map((p) => p.packId));
}

function estScale(days: DayRecord[]): number {
  const screens = days.reduce((n, r) => n + r.screens, 0);
  const est = days.reduce((n, r) => n + r.est, 0);
  if (screens < EST_SAMPLE || est <= 0) return 1;
  const ratio = days.reduce((n, r) => n + (r.screens ? r.secs.review : 0), 0) / est;
  return Math.min(EST_SCALE[1], Math.max(EST_SCALE[0], ratio));
}

/** 부분으로 여는 하루(0.9.0, parts.ts가 준다): 과정, 낱말 덱, 낱말 확인을 했는지, 복습 상한, 새 카드, 확인할 행, 그리고 첫 자리를 잡기 전에 하루에 손댈 것 */
export type PlanOpt = { choice?: { course: string | null; deck?: Deck }; words?: Deck | null; checkDone?: boolean; cap?: (normal: number) => number; /** 새 단어에 쓸 초(0.14.0, 내 조합의 분) */ budget?: number; noNew?: boolean; keep?: (e: LibEntry) => boolean; shape?: (d: DayState) => void };

export function planDay(s0: Snapshot, c: Clock, o: PlanOpt = {}): DayState {
  // 0.5.0까지의 글이 든 항목의 사본을 먼저 옮기고, 고침과 어긋난 저장된 값을 맞춘다(옛 백업을 되살린 뒤에도). 그 뒤로는 글이 항목을 들지 않는 모양만 읽는다
  const tidy = tidyAll(s0);
  const byId = <T extends { id: string }>(old: T[], add: T[] = []): T[] => [...new Map([...old, ...add].map((x) => [x.id, x])).values()];
  const s: Snapshot = tidy.packs || tidy.items || tidy.variants ? { ...s0, packs: byId(s0.packs, tidy.packs), items: byId(s0.items, tidy.items), variants: byId(s0.variants, tidy.variants) } : s0;
  const day = todayOf(s, c);
  const record0 = s.days.find((r) => r.day === day);
  // 연습이 먼저 만든 기록은 과정과 보류를 정하지 않았다
  const existing = record0?.started ? record0 : undefined;
  const choice = o.choice ?? (existing ? { course: existing.course, deck: (s.decks ?? []).find((x) => x.id === existing.deck) } : textChoice(s));
  const course = choice.course;
  const inDeck = (p: Pack) => !choice.deck?.packIds || choice.deck.packIds.includes(p.id);
  const packById = new Map(s.packs.map((p) => [p.id, p]));
  const prog = new Map(s.progress.map((p) => [p.packId, p]));
  const coursePacks = s.packs.filter((p) => course !== null && courseOf(p) === course && usablePack(p) && inDeck(p));
  const readingDay = course?.endsWith('.reading') === true;
  const changes = emptyChanges();

  // 덱에서 올라온 항목과 같은 말이 시작한 묶음에 있으면 묶음의 항목으로 합친다(5.17)
  // 스스로를 가리키는 항목(잘못된 기록)은 합쳐지지 않은 것으로 바로잡는다
  Object.assign(changes, { ...(tidy.packs ? { packs: tidy.packs } : {}), ...(tidy.items ? { items: [...tidy.items] } : {}), ...(tidy.variants ? { variants: tidy.variants } : {}) });
  const healed = s.items.filter((it) => it.aliasOf !== undefined && it.aliasOf === it.id).map(({ aliasOf: _, ...it }): Item => it);
  const base = healed.length ? s.items.map((it) => healed.find((x) => x.id === it.id) ?? it) : s.items;
  if (healed.length) changes.items = [...(changes.items ?? []), ...healed];
  // 0.3.0이 뜻을 보지 않고 합친 것 가운데 뜻이 다른 것은 푼다
  const undone = undoMerges(healed.length ? { ...s, items: base } : s, day);
  const freed = new Map(undone.items.map((it) => [it.id, it]));
  const items0 = undone.items.length ? base.map((it) => freed.get(it.id) ?? it) : base;
  if (undone.items.length) changes.items = [...(changes.items ?? []), ...undone.items];
  changes.cards.push(...undone.cards);
  const merged = mergeAliases(items0 !== s.items || undone.cards.length ? { ...s, items: items0, cards: [...s.cards, ...undone.cards] } : s);
  const byStored = new Map(s.cards.map((x) => [cardKey(x), x]));
  // 복습한 카드를 잃는 합치기는 통째로 하지 않는다(guardRemovals). 시험은 struck이 생기면 실패한다
  const struck = guardRemovals((k) => byStored.get(k), merged);
  let known = items0;
  let held = undone.cards.length ? [...s.cards, ...undone.cards] : s.cards;
  if (merged.items.length && !struck.length) {
    const replaced = new Map(merged.items.map((it) => [it.id, it]));
    known = items0.map((it) => replaced.get(it.id) ?? it);
    // 옮겨 온 카드가 묶음 쪽의 기억 없는 후보를 갈음할 수 있다: 그 열쇠의 옛 카드도 뺀다
    const gone = new Set([...merged.removedCards, ...merged.cards].map(cardKey));
    held = [...held.filter((x) => !gone.has(cardKey(x))), ...merged.cards];
    changes.items = [...(changes.items ?? []), ...merged.items];
    changes.cards.push(...merged.cards);
    changes.removedCards.push(...merged.removedCards);
    changes.carried = merged.carried;
    changes.marks.push(...merged.marks);
  }

  const libIds = new Set(known.filter((it) => isLib(it)).map((it) => it.id));
  const cards: Card[] = [];
  let fellOut = 0;
  for (const card of held) {
    // 덱에서 온 자료실 낱말의 후보는 사람이 모른다고 한 것이다. 표시가 없던 때의 것도 지우지 않는다.
    // 글에서 뜻을 찾아봐 생긴 후보는 자료실의 말이어도 다른 찾아본 말과 같이 14학습일 뒤에 빠진다(되돌릴 수 있다)
    if (expired(card, day, s.days) && (!libIds.has(card.itemId) || fromText(card))) {
      changes.removedCards.push({ itemId: card.itemId, dir: card.dir });
      // 빠진 후보는 표현장에서 찾아 되돌릴 수 있게 적어 둔다(5.9)
      const at = changes.marks.findIndex((m) => m.itemId === card.itemId);
      const old: Mark = at >= 0 ? changes.marks[at]! : s.marks.find((m) => m.itemId === card.itemId) ?? { itemId: card.itemId, at: c.ms };
      const lost = { day, dir: card.dir, ...(card.srcRef ? { ref: card.srcRef } : {}) };
      const next: Mark = { ...old, lost: [...(old.lost ?? []).filter((x) => x.dir !== card.dir), lost] };
      if (at >= 0) changes.marks[at] = next;
      else changes.marks.push(next);
      fellOut++;
    } else {
      const now = awake(card, day);
      if (now !== card) changes.cards.push(now);
      cards.push(now);
    }
  }

  // 익은 듣기 카드의 단어는 말하기 후보가 된다(중국어, 하루 2개까지. 후보이므로 그날의 새 카드 몫 안에서 카드가 된다)
  const speak = toSpeak({ ...s, items: known, cards }, day, WORDS_IN.speakPerDay);
  cards.push(...speak); changes.cards.push(...speak);
  for (const x of [drawProbes({ ...s, items: known, cards }, day)]) { cards.push(...x.cards); changes.cards.push(...x.cards); if (x.items.length) (changes.items ??= []).push(...x.items); } // 넘긴 말에서 오늘의 아는 말 확인(0.13.0)

  const courseOfCard = (card: Card) => {
    const p = packById.get(card.srcRef?.split('/')[0] ?? '');
    return p ? courseOf(p) : null;
  };
  const cand0 = cards.filter((x) => x.status === 'candidate' && courseOfCard(x) === course).length;
  const before = s.days.filter((r) => r.day < day).sort((a, b) => b.day - a.day);
  const back = before[0] !== undefined && day - before[0].day - 1 >= BACK_AFTER_DAYS;
  const courseDays = before.filter((r) => r.course === course);
  let streak = 0;
  while (courseDays[streak]?.hold) streak++;
  // 읽는 날은 후보가 쌓여도 보류하지 않는다(5.18)
  const hold = existing && existing.course === course ? existing.hold : course !== null && !readingDay && cand0 >= HOLD_CANDIDATES && streak < HOLD_DAYS;

  const total = s.settings.minutes * 60;
  // 낱말 덱이 켜진 날의 배분(5.17): 낱말 덱만 70, 글·대화와 함께 60
  const words = o.words !== undefined ? o.words ?? undefined : existing ? (existing.words === undefined ? undefined : wordDecks(s).find((x) => x.id === existing.words)) : deckOfDay(s, course);
  // 켜진 다른 언어의 낱말 덱에서 온 후보는 그 덱의 날에 낸다
  const otherZh = words?.query ? wordDecks(s).filter((x) => x.id !== words.id).map((x) => isZh(x.query!.lang)) : [];
  const share = words ? (course === null ? WORDS.reviewAlone : WORDS.reviewWithText) : SHARE.review;
  const cap = total * (hold ? Math.max(HOLD_REVIEW_SHARE, share) : share);
  const scale = estScale(before);

  // 복습
  const allItems: Record<string, Item> = {};
  // 대화의 항목은 묶음이 참이다(저장소의 items에 같은 ID의 줄이 있어도 읽지 않는다). 그 밖은 저장된 항목
  for (const it of known) if (it.by) allItems[it.id] = it;
  for (const [id, it] of packItems(s.packs)) allItems[id] ??= it;
  const started = startedPacks(s);
  const index = buildIndex(s.packs, s.variants, started, s.flags, known);
  // 덱의 카드: 자료실의 말 가운데 덱의 낱말 확인이나 '복습에 넣기'로 온 것. 글에서 찾아본 자료실의 말은 다른 찾아본 말과 같은 줄에 선다
  const lib = (card: Card) => isLib(allItems[card.itemId]) && !fromText(card);
  let check: DayCheck | undefined;
  let queue: Card[] | undefined;
  const filters = (s.decks ?? []).filter((x) => x.on && x.kind === 'filter' && x.filter);
  if (words?.query || filters.length) {
    const focus = new Set(filters.flatMap((x) => selection({ ...s, items: known, cards }, [], x.filter!, day).rows.map((r) => r.item.id)));
    let quota = Infinity;
    let own: (c: Card) => boolean = () => false;
    if (words?.query) {
      const lang = words.query.lang;
      own = (card) => lib(card) && isZh(allItems[card.itemId]!.lang ?? 'en') === isZh(lang);
      // 열쇠, 읽기, 뜻이 같은 행은 한 번만 묻는다(5.17). 이미 만난 낱말의 쌍둥이는 그 낱말로 합쳐 만난 것으로 한다
      const metTwin = new Map<string, string>();
      for (const it of known) if (isLib(it) && it.lang) metTwin.set(twinKey(it), aliasId(it) ?? it.id);
      const feed: DayCheck['feed'] = [];
      const twins: NonNullable<DayCheck['twins']> = {};
      const firstOf = new Map<string, string>();
      for (const e of byFirst(s.feed?.[words.id] ?? [], words.first)) {
        if (allItems[e.id] || !e.ex.some((x) => !x.bad) || o.keep?.(e) === false) continue;
        const sig = twinKey(e);
        const met = metTwin.get(sig);
        if (met) {
          (changes.items ??= []).push({ ...promote(e, '', day).item, aliasOf: met });
          continue;
        }
        const first = firstOf.get(sig);
        if (first) (twins[first] ??= []).push(e);
        else {
          firstOf.set(sig, e.id);
          feed.push(e);
        }
      }
      const t = libTally({ ...s, items: known, cards }, lang);
      const reviewSecs = deckReviewSecs(s, course !== null);
      // 덱 시트와 같은 수를 쓴다: 화면의 접착이 실어 준 deckStatus가 있으면 그 하루 몫
      quota = s.status?.[words.id]?.quota ?? quotaOf({ waiting: t.waiting, unseen: s.counts?.[words.id]?.unseen ?? feed.length, rate: t.rate, targetDay: words.targetDay, today: day, reviewSecs, ...shareOf(s) });
      // 모른다고 한 낱말이 쌓이지 않게, 확인은 실제로 카드가 되는 속도의 2배에서 멈춘다
      const limit = 2 * Math.max(1, Math.min(quota, Math.floor(paceOf(s.days, words.id, day, reviewSecs, shareOf(s).max))));
      if (!(o.checkDone ?? existing?.checkDone)) check = {
        deck: { id: words.id, name: words.name, dir: words.dir }, lang, src: (s.uploads ?? []).find((u) => u.id === feed[0]?.upload)?.name ?? words.name,
        feed, at: 0, quota, pending: cards.filter((x) => x.status === 'candidate' && own(x) && hasSentence(x, index)).length, limit, budget: o.budget ?? total * (course === null ? WORDS.checkAlone : WORDS.checkWithText), secs: 0, out: s.flags.filter((f) => !f.resolved && f.sentenceRef.startsWith('v:')).map((f) => f.sentenceRef),
        ...(Object.keys(twins).length ? { twins } : {}),
      };
      // 저장 층이 준 행에는 고침이 입혀져 있다. 그 고침을 적어 둔다: 하루 도중에 버리면 자료의 값(old)으로 돌아갈 수 있게
      const ids = new Set([...feed, ...Object.values(twins).flat()].map((e) => e.id));
      const lineOf = (ref: string) => { const k = sentenceId(ref); return k.kind === 'example' && ids.has(k.item); };
      if (check) check.fixes = Object.fromEntries([...s.marks.flatMap((m) => (m.fix && ids.has(m.itemId) ? [[m.itemId, m.fix] as const] : [])), ...s.flags.flatMap((f) => (f.fix && lineOf(f.sentenceRef) ? [[f.sentenceRef, f.fix] as const] : []))]);
    }
    const wait = (card: Card) => lib(card) && !own(card) && otherZh.includes(isZh(allItems[card.itemId]!.lang ?? 'en'));
    queue = reviewQueue(cards, allItems, day, { own, ahead: (card) => card.pinned === true || lib(card), quota: Math.max(0, quota - ((existing && words && deckDay(existing, words.id)?.deckNew) || 0)), focus, wait });
  }
  const screens = buildReview({
    cards, items: allItems, index, today: day, cap: (o.cap ?? ((x: number) => x))(Math.max(0, cap - (existing?.secs.review ?? 0))), scale,
    newLeft: o.noNew ? 0 : prefsOf(s.settings).newPerDay - (existing?.newCards ?? 0), order: reviewOrder(s.settings, day), idPrefix: `${day}-${existing?.screens ?? 0}-`, usedRefs: record0?.usedRefs,
    queue, group: words && course !== null ? { has: lib, cap: cap * WORDS.deckPart } : undefined,
  });

  // 글·대화와 써 보기
  const progress: Record<string, PackProgress> = {};
  const packs: Record<string, Pack> = {};
  const use = (p: Pack) => {
    packs[p.id] = p;
    return (progress[p.id] ??= structuredClone(prog.get(p.id) ?? newProgress(p.id)));
  };
  const stages: Stage[] = [];
  const byEnd = (a: Pack, b: Pack) => (prog.get(a.id)!.endedDay ?? 0) - (prog.get(b.id)!.endedDay ?? 0) || (a.id < b.id ? -1 : 1);
  const ended = coursePacks.filter((p) => prog.get(p.id)?.status === 'done').sort(byEnd);
  const active = coursePacks.filter((p) => prog.get(p.id)?.status === 'active').sort((a, b) => (prog.get(a.id)!.startedDay ?? 0) - (prog.get(b.id)!.startedDay ?? 0))[0];
  const waiting = course === null ? [] : unstarted(s, course).filter(inDeck);
  const replay = (p: Pack, kinds: ('D4' | 'D5')[]) => {
    use(p);
    stages.push(...kinds.map((kind): Stage => ({ sec: 'text', kind, pack: p.id, replay: true })));
  };
  const lastOf = (p: Pack) => Math.max(prog.get(p.id)?.endedDay ?? 0, prog.get(p.id)?.heardDay ?? 0);
  let own: Stage[] = [];
  if (readingDay) {
    // 읽는 날(5.18): 읽던 글, 그리고 다시 읽기. 새 글은 복습 후에 시작한다(tryStartPack)
    if (active) {
      use(active);
      own = stagesFor(active, progress[active.id]!);
      stages.push(...own);
    }
    const before = ended.filter((p) => (prog.get(p.id)!.endedDay ?? 0) < day && prog.get(p.id)!.heardDay !== day);
    // 직전에 읽은 글과 세 번 전의 글. 읽을 글이 없는 날은 가장 오래전에 읽은 글 하나
    const again = active || waiting.length ? [before.at(-1), before.at(-3)] : [[...before].sort((a, b) => lastOf(a) - lastOf(b) || (a.id < b.id ? -1 : 1))[0]];
    for (const p of again) {
      if (!p) continue;
      use(p);
      stages.push({ sec: 'tryout', kind: 'again', pack: p.id });
    }
    own = [];
  } else if (active) {
    const p = use(active);
    // 첫날 하지 못한 역할 말하기는 넘기고 다음 학습일의 단계로 간다
    if (p.step === 'R2' && !p.short) p.step = 'D4';
    own = stagesFor(active, p);
    if (back && own[0]?.sec === 'text' && own[0].kind !== 'D1' && own[0].kind !== 'D4') replay(active, ['D4']);
    stages.push(...own.filter((x) => x.sec === 'text'));
  } else if (ended.length && (hold || back)) {
    // 보류일과 쉬다 온 날: 가장 최근에 종료한 묶음
    replay(must(ended.at(-1)), hold ? ['D4', 'D5'] : ['D4']);
  } else if (ended.length && !waiting.length) {
    // 5.10은 '가장 오래전에 종료한 묶음'이지만 그대로면 매일 같은 묶음이다. 다시 들은 날도 함께 보아 돌아가며 낸다
    replay(must([...ended].sort((a, b) => lastOf(a) - lastOf(b) || (a.id < b.id ? -1 : 1))[0]), ['D4']);
  }
  // 지연 확인(5.8): 종료 후 달력으로 3일, 14일
  for (const p of ended) {
    const pr = prog.get(p.id)!;
    const gone = day - (pr.endedDay ?? day);
    for (const t of p.tryouts ?? []) {
      if (pr.tryouts[t.id] || t.when === 'now' || gone < (t.when === 'd3' ? 3 : 14)) continue;
      use(p);
      stages.push({ sec: 'tryout', kind: 'tryout', pack: p.id, tryout: t.id });
    }
  }
  stages.push(...own.filter((x) => x.sec === 'tryout'));
  const nextPack = waiting[0] ?? null;
  if (nextPack) use(nextPack);

  // 오늘 다룰 수 있는 항목과 그 카드만 싣는다
  const items: Record<string, Item> = {};
  const take = (id: string) => {
    if (allItems[id]) items[id] = allItems[id];
  };
  for (const p of Object.values(packs)) {
    for (const it of ownItems(p)) take(it.id);
    for (const l of p.lines) for (const sp of l.spans) take(sp.item);
  }
  for (const sc of screens) for (const sp of sc.sentence.spans) take(sp.item);
  const working: Record<string, Card> = {};
  const others = new Array<number>(FORECAST_DAYS).fill(0);
  const noSentence: string[] = [];
  const sole: Record<string, string> = {};
  for (const card of cards) {
    const usable = hasSentence(card, index);
    if (items[card.itemId]) {
      working[cardKey(card)] = card;
      if (!usable) noSentence.push(cardKey(card));
      const only = usableSentences(card, index);
      if (only.length === 1 && only[0]) sole[cardKey(card)] = only[0].ref;
    } else if (usable && card.status === 'active' && nextDay(card) !== undefined) {
      const n = Math.max(1, nextDay(card)! - day);
      if (n <= FORECAST_DAYS) others[n - 1] = (others[n - 1] ?? 0) + 1;
    }
  }
  const lessonIds = new Set(Object.keys(packs));
  const metAll = new Set<string>();
  for (const p of s.packs) if (started.has(p.id) && !lessonIds.has(p.id)) for (const id of metIds(p)) if (allItems[id]) metAll.add(id);

  const record: DayRecord = existing ? { ...existing, ...(o.choice ? { course, hold, ...(choice.deck ? { deck: choice.deck.id } : {}) } : {}) } : { ...blankRecord(day), ...record0, course, hold, started: true };
  if (!existing && choice.deck) record.deck = choice.deck.id;
  if ((!existing || o.words) && words) record.words = words.id;
  const d: DayState = {
    v: 1, day, tz: c.tz, course, seq: 0, lastMs: c.ms, phase: 'review', more: false, hold, back,
    total, cap, scale, screens, screenAt: 0, reviewClosed: false,
    stages, stageAt: -1, doneStages: [], extra: false, pos: 0,
    nextPack: nextPack?.id ?? null, packLeft: waiting.length, cand0, holdOver: streak >= HOLD_DAYS,
    packs, items, cards: working, noSentence, sole, progress,
    met: Object.keys(items).filter((id) => metAll.has(id)), looked: [], touched: [], doneLabels: [], noted: notedIn(s.marks),
    tally: { known: 0, missed: 0, added: 0, ok: 0, other: 0, stuck: 0 },
    others, logBase: c.ms, logN: 0,
    record: structuredClone(record), changes,
  };
  if (check) d.check = check;
  if (fellOut) d.fellOut = fellOut;
  d.unread = waiting.map((p) => p.id);
  // 합치면서 대화의 단어로 따라온 고침(덱의 단어를 고친 것)은 오늘부터 보인다: 묶음에 입혀 저장하고 하루가 든 사본도 바꾼다
  if (changes.marks.some((m) => m.fix)) {
    const marks = [...new Map([...s.marks, ...changes.marks].map((m) => [m.itemId, m])).values()];
    for (const p of s.packs) {
      const next = fixPack(p, marks, s.flags);
      if (next === p) continue;
      changes.packs = [...(changes.packs ?? []).filter((x) => x.id !== p.id), next];
      if (d.packs[p.id]) d.packs[p.id] = structuredClone(next);
      for (const it of next.items) if (d.items[it.id]) d.items[it.id] = { ...d.items[it.id]!, ko: it.ko, ...(it.read !== undefined ? { read: it.read } : {}) };
    }
  }
  d.had = s.packs.map((p) => p.id);
  if (struck.length) d.struck = struck;
  const outside = cards.filter((x) => !working[cardKey(x)]).map(cardKey);
  if (outside.length) d.elsewhere = outside;
  if (words && course !== null) d.textPart = WORDS.textPart;
  o.shape?.(d);
  settle(d);
  d.changes.day = d.record;
  return d;
}
