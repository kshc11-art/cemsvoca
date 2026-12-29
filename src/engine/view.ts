import type { Clock, DaySummary, DayState, Pack, ReadStep, ReviewScreen, Snapshot, Stage, Step, TryoutTarget } from './types.ts';
import { FORECAST_DAYS } from './constants.ts';
import { dueAfter, isDue, nextDay } from './memory.ts';
import { cardKey, keyOf, must, stageLabel, stepLabel } from './util.ts';
import { current, isReadStage, liveTargets, ownLines, settle, wordsIn } from './lesson.ts';
import { TEXT, cutsOf } from './reading.ts';
import { canMore } from './session.ts';
import { holdsOnMiss } from './grading.ts';
import { cardsOn, planDay, returnDay, startedPacks, todayOf } from './plan.ts';
import type { PlanOpt } from './plan.ts';
import { buildIndex, hasSentence } from './sentences.ts';
import { notebookCounts } from './notebook.ts';
import { WORDS, deckOfDay, deckReviewSecs, finishOf, lateOf, libTally } from './decks.ts';

/** 지금 보여 줄 화면 */
export function stepOf(d: DayState): Step {
  if (d.phase === 'done') return { kind: 'done', summary: summaryOf(d) };
  if (d.phase === 'review') return { kind: 'review', screen: screenOf(d, d.screenAt), index: d.screenAt, total: d.screens.length };
  // 낱말 확인은 Step에 없다. 화면은 checkOf()를 먼저 본다
  if (d.phase === 'check') throw new Error('낱말 확인 단계: checkOf를 쓸 것');
  const { st, pack } = current(d);
  // 읽기 단계도 Step에 없다. 화면은 readOf()를 먼저 본다
  if (isReadStage(st)) throw new Error('읽기 단계: readOf를 쓸 것');
  if (st.sec === 'text') {
    switch (st.kind) {
      case 'D1': return d.pos === 0 ? { kind: 'listen', pack, again: false, replays: 1 } : { kind: 'questions', pack };
      case 'D2': return { kind: 'lines', pack, line: d.pos };
      case 'D3': return { kind: 'shadow', pack, line: d.pos };
      case 'D4': return { kind: 'listen', pack, again: true, replays: 1 };
      case 'D5': return { kind: 'shadow', pack, line: 'all' };
      default: throw new Error('읽기 단계');
    }
  }
  if (st.kind === 'again') throw new Error('읽기 단계');
  if (st.kind === 'role') return { kind: 'role', pack, speaker: st.speaker, line: must(ownLines(pack, st.speaker)[d.pos]) };
  const tid = st.tryout;
  const tryout = (pack.tryouts ?? []).find((t) => t.id === tid)!;
  const targets: TryoutTarget[] = [];
  for (const id of tryout.items) {
    const item = d.items[id];
    if (!item) continue;
    const card = d.cards[keyOf(id, 'produce')] ?? null;
    const live = card?.status === 'active';
    // 쉬어 가던 표현은 막히면 풀려 다음 날 예정이 된다
    const stuck = live ? dueAfter(card, 1, d.day) : card?.status === 'suspended' && card.s !== undefined ? d.day + 1 : null;
    targets.push({ item, card, ifOk: live ? dueAfter(card, 3, d.day) : null, ifStuck: stuck });
  }
  return { kind: 'tryout', pack, tryout, targets };
}

/** 읽기 단계의 화면(5.18). 읽기 단계가 아니면 null. 화면은 checkOf, readOf, stepOf의 순서로 본다 */
export function readOf(d: DayState): ReadStep | null {
  if (d.phase !== 'lesson' || d.stageAt < 0) return null;
  const { st, pack, p } = current(d);
  if (!isReadStage(st)) return null;
  if (st.sec === 'text' && st.kind === 'CHUNK') {
    const lines = p.chunks ?? [];
    const line = must(lines[d.pos]);
    return { kind: 'chunk', pack, line, cuts: cutsOf(pack.lang, must(pack.lines[line]).text), index: d.pos, total: lines.length };
  }
  const again = st.sec === 'tryout';
  const para = again ? 1 : p.para ?? 1;
  return { kind: 'read', pack, again, para, words: wordsIn(pack, para), lastWpm: p.wpm.at(-1) ?? null };
}

function screenOf(d: DayState, i: number): ReviewScreen {
  const s = must(d.screens[i]);
  return {
    id: s.id, dir: s.dir, sentence: s.sentence, cue: s.cue, hinted: s.hinted,
    targets: liveTargets(d, i).map((key) => {
      const card = must(d.cards[key]);
      const partly = dueAfter(card, 2, d.day, 'ignore');
      const holds = holdsOnMiss(card, true);
      return {
        item: must(d.items[card.itemId]), card, ifKnown: s.hinted ? partly : dueAfter(card, 3, d.day, 'ignore'), ifPartly: partly,
        ifMissed: holds ? null : dueAfter(card, 1, d.day, 'ignore'), heldIfMissed: holds, ifEasy: null, uses: [],
      };
    }),
  };
}

function summaryOf(d: DayState): DaySummary {
  const counts = [...d.others];
  for (const card of Object.values(d.cards)) {
    const next = nextDay(card);
    if (card.status !== 'active' || next === undefined || d.noSentence.includes(cardKey(card))) continue;
    const n = Math.max(1, next - d.day);
    if (n <= FORECAST_DAYS) counts[n - 1] = (counts[n - 1] ?? 0) + 1;
  }
  const active = Object.values(d.progress).find((p) => p.status === 'active');
  const { review, text, tryout } = d.record.secs;
  return {
    known: d.tally.known, missed: d.tally.missed, added: d.tally.added, newCards: d.record.newCards,
    packTitle: d.touched[0] ? must(d.packs[d.touched[0]]).title : d.record.checked ? d.check?.deck.name ?? null : null,
    stepLabels: d.doneLabels,
    packs: d.touched.map((id) => ({ id, title: must(d.packs[id]).title, stepLabels: d.doneBy?.[id] ?? [] })),
    minutes: Math.round((review + text + tryout) / 60),
    secs: d.record.secs,
    tryouts: { ok: d.tally.ok, other: d.tally.other, stuck: d.tally.stuck },
    forecast: counts.map((count, i) => ({ day: d.day + i + 1, count })),
    // 보류했다가 같은 날 다시 찾아봐 풀린 말은 뺀다
    held: (d.heldToday ?? []).flatMap((id) => (d.items[id] && Object.values(d.cards).some((k) => k.itemId === id && k.status === 'suspended') ? [d.items[id]] : [])),
    tomorrowStep: active ? stepLabel(active.step === 'R2' && !active.short ? 'D4' : active.step) : d.packLeft > 0 ? (d.course?.endsWith('.reading') ? '새 글' : '새 대화') : null,
    noNewPack: d.course !== null && !active && d.packLeft === 0,
    canMore: canMore(d),
    ...(d.read?.length
      ? { reading: d.read.map((r) => ({ packId: r.packId, title: must(d.packs[r.packId]).title, again: r.again, words: r.words, wpm: r.wpm, lastWpm: r.lastWpm, per100: r.again || !r.words ? null : Math.round((r.lookups / r.words) * 1000) / 10 })) }
      : {}),
    ...(d.fellOut ? { fellOut: d.fellOut } : {}),
  };
}

const lineSecs = { D1: 8, D2: 20, D3: 17, D4: 6, D5: 12 };
const baseSecs = { D1: 40, D2: 0, D3: 20, D4: 10, D5: 10 };

function stageSecs(st: Stage, pack: Pack): number {
  if (st.sec === 'tryout' && st.kind === 'again') return wordsIn(pack) * TEXT.secsPerWord;
  if (st.sec === 'text') {
    if (st.kind === 'READ') return wordsIn(pack) * TEXT.secsPerWord + 30;
    if (st.kind === 'CHUNK') return TEXT.chunkSentences * TEXT.chunkSecs;
  }
  if (st.sec === 'text' && st.kind !== 'READ' && st.kind !== 'CHUNK') return pack.lines.length * lineSecs[st.kind] + baseSecs[st.kind];
  return st.kind === 'role' ? ownLines(pack, st.speaker).length * 15 : 30;
}

/**
 * 기한인 표현의 수: 지금의 자료로 오늘(ahead 0)이나 그 후의 날에 복습에 나올 표현을 센다.
 * 방향이 여럿이어도 표현 하나로 세고, 그날 돌아오는 쉬어 가던 표현을 넣으며, 쓸 문장이 없는 카드는 뺀다.
 * 홈의 '오늘 기한'과 '내일 기한'은 이 함수 하나로 센다.
 */
export function dueOn(s: Snapshot, c: Clock, ahead = 0): number {
  const day = todayOf(s, c) + ahead;
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  return new Set(cardsOn(s, day).filter((x) => isDue(x, day) && hasSentence(x, index)).map((x) => x.itemId)).size;
}

/**
 * 앞으로 14일의 날짜별 복습 카드 수를 지금의 자료로 센다. 완료 요약의 forecast와 같은 셈이며,
 * 하루를 마친 후의 연습이나 표현장에서 바뀐 것까지 들어간다. 밀린 카드는 내일로 센다.
 */
export function forecastOf(s: Snapshot, c: Clock): { day: number; count: number }[] {
  const today = todayOf(s, c);
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const counts = new Array<number>(FORECAST_DAYS).fill(0);
  for (const card of s.cards) {
    if (!hasSentence(card, index)) continue;
    const next = card.status === 'active' ? nextDay(card) : returnDay(card, today);
    if (next === undefined) continue;
    const n = Math.max(1, next - today);
    if (n <= FORECAST_DAYS) counts[n - 1] = (counts[n - 1] ?? 0) + 1;
  }
  return counts.map((count, i) => ({ day: today + i + 1, count }));
}

/** 홈 화면의 오늘 요약. 하루를 시작했을 때의 계획을 그대로 읽는다 */
export function homeSummary(s: Snapshot, c: Clock, o?: PlanOpt): {
  course: string | null;
  /** words: 낱말 확인의 예상 시간(분). 낱말 덱이 없으면 0 */
  minutes: { review: number; text: number; tryout: number; words: number };
  dueItems: number;
  /** 오늘 복습에 처음 나오는 기다리던 말의 수 */
  newItems: number;
  pack: { id: string; title: string; titleKo: string | null; studyDay: number; stepLabel: string } | null;
  /** 오늘 그 묶음을 마치면 이어서 시작할 수 있는 다음 묶음(시간이 남을 때) */
  then: { id: string; title: string } | null;
  tryouts: number;
  doneToday: boolean;
  /** 표현장의 표현 수와 오늘 기한인 표현 수 */
  notebook: { all: number; due: number; lost: number };
  /** 오늘의 글·대화 덱과 켜진 낱말 덱(5.17). met은 만난 낱말 수 */
  deck: { id: string; name: string } | null;
  /** ask: 오늘 낱말 확인이 물을 수(0.9.0). waiting: 기다리는 후보. 한도에 닿아 묻지 못하면 ask가 0이다 */
  words: { id: string; name: string; met: number; total: number; targetDay?: number; lateDays: number; ask?: number; waiting?: number } | null;
} {
  const d = planDay(s, c, o);
  const day = todayOf(s, c);
  // 새 묶음은 복습과 낱말 확인 후에 시작하므로 아직 계획에 없다. 그 앞을 마친 것으로 보고 정한다
  const plan = d.phase === 'review' || d.phase === 'check' ? structuredClone(d) : d;
  if (plan !== d && !Object.values(plan.progress).some((p) => p.status === 'active')) {
    delete plan.check;
    Object.assign(plan, { phase: 'review', reviewClosed: true });
    settle(plan);
  }
  // 오늘 차례가 될 수 있는 단계만 센다: 새 상황은 다시 듣는 날이나 줄여 가는 묶음에서만 나온다
  const reachable = (st: Stage) => {
    if (st.sec === 'text' || st.kind === 'role' || st.kind === 'again') return true;
    const p = must(plan.progress[st.pack]);
    const tid = st.tryout;
    const t = (must(plan.packs[st.pack]).tryouts ?? []).find((x) => x.id === tid);
    return t?.when !== 'now' || p.short === true || ['D4', 'D5', 'R1', 'NOW'].includes(p.step);
  };
  const stages = plan.stages.filter(reachable);
  const mins = (sec: 'text' | 'tryout') => Math.round(stages.filter((st) => st.sec === sec).reduce((n, st) => n + stageSecs(st, must(plan.packs[st.pack])), 0) / 60);
  const first = stages.find((st) => st.sec === 'text') ?? stages.find((st) => plan.progress[st.pack]?.status === 'active') ?? stages[0];
  const pack = first ? must(plan.packs[first.pack]) : null;
  const p = pack ? must(plan.progress[pack.id]) : null;
  // 오늘 마지막 날인 묶음(다시 듣는 날, 줄여 가는 묶음, 읽던 글) 다음에는 새 묶음이 이어질 수 있다
  const ends = p?.status === 'active' && (p.short === true || ['D4', 'D5', 'R1', 'NOW', 'READ', 'CHUNK'].includes(p.step));
  const then = ends && plan.nextPack && plan.nextPack !== pack?.id ? plan.packs[plan.nextPack] ?? null : null;
  const reviewSecs = d.screens.reduce((n, sc) => n + sc.est * d.scale, 0);
  const textDeck = (s.decks ?? []).find((x) => x.id === d.record.deck);
  const wd = (s.decks ?? []).find((x) => x.id === d.record.words && x.on) ?? deckOfDay(s, d.course);
  let words: { id: string; name: string; met: number; total: number; targetDay?: number; lateDays: number; ask?: number; waiting?: number } | null = null;
  let checkSecs = 0;
  if (wd?.query) {
    const k = d.check;
    const st = s.status?.[wd.id];
    const fed = s.feed?.[wd.id]?.length ?? 0;
    const n = st ?? s.counts?.[wd.id] ?? { total: fed, unseen: fed };
    const t = libTally({ ...s, cards: cardsOn(s, day) }, wd.query.lang);
    // 늦은 날은 덱 시트와 같은 수다: 실어 준 deckStatus가 있으면 그것, 없으면 언어 전체의 수로 어림
    const remain = t.waiting + n.unseen * t.rate;
    const late = st ? st.lateDays : lateOf(wd, remain, finishOf(s, wd, remain, day, deckReviewSecs(s, d.course !== null)));
    words = { id: wd.id, name: wd.name, met: n.total - n.unseen, total: n.total, lateDays: late };
    if (wd.targetDay !== undefined) words.targetDay = wd.targetDay;
    // 낱말 확인을 마친 날에는 남은 시간이 없다
    if (k) {
      const need = Math.ceil(Math.max(0, (k.limit ?? 2 * Math.max(1, k.quota)) - k.pending) / Math.max(0.1, t.rate));
      checkSecs = Math.min(k.budget, Math.min(k.feed.length, need) * WORDS.checkSecs);
      Object.assign(words, { ask: Math.min(k.feed.length, need, Math.floor(k.budget / WORDS.checkSecs)), waiting: k.pending });
    }
  }
  return {
    course: d.course,
    // 복습 화면이 하나라도 있으면 0분이라 하지 않는다(기다리는 말 하나는 반 분이 안 된다)
    minutes: { review: reviewSecs > 0 ? Math.max(1, Math.round(reviewSecs / 60)) : 0, text: mins('text'), tryout: mins('tryout'), words: Math.round(checkSecs / 60) },
    dueItems: dueOn(s, c),
    newItems: new Set(d.screens.flatMap((sc) => sc.targets).filter((k) => d.cards[k]?.status === 'candidate').map((k) => d.cards[k]!.itemId)).size,
    pack: pack && p && first
      ? { id: pack.id, title: pack.title, titleKo: pack.titleKo ?? null, studyDay: p.days + (p.lastDay === day ? 0 : 1), stepLabel: stageLabel(first, pack) }
      : null,
    then: then ? { id: then.id, title: then.title } : null,
    tryouts: stages.filter((st) => st.sec === 'tryout').length,
    doneToday: s.days.some((r) => r.day === day && r.done),
    notebook: notebookCounts(s, day),
    deck: textDeck ? { id: textDeck.id, name: textDeck.name } : null,
    words,
  };
}

