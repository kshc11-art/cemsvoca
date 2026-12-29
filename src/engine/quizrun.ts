// 0.12.0 연습의 새 종류: 판을 시작하고 이어 가는 일, 일정에 닿는 답(DESIGN 7장). 문제는 quiz.ts, 답 보기는 quizmark.ts
import type { Card, Changes, Clock, FlagWhy, Item, LibEntry, LogEntry, PlannedScreen, Quiz, QuizAnswer, QuizEnd, QuizMode, QuizResult, QuizState, Select, Snapshot } from './types.ts';
import { APP, PARAMS, REVIEW_STEP_MAX_SECS } from './constants.ts';
import { ymd } from './day.ts';
import { libCandidate, naturalDir } from './decks.ts';
import { log, putCard, reviewGrade } from './grading.ts';
import { nextDay } from './memory.ts';
import { blankRecord, cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { prefsOf } from './prefs.ts';
import { QUIZ_KINDS, ctxOf, fitKinds, inOrder, makeQuiz, quizSeed, quizWords } from './quiz.ts';
import { markQuiz } from './quizmark.ts';
import { buildIndex, usableSentences } from './sentences.ts';
import { usesOf, koByLemma } from './uses.ts';
import { keyOf, leftIds } from './util.ts';

/**
 * 한 판. 대상의 말을 설정의 순서로 놓고 앞에서부터 문제를 만든다(재료가 없는 말은 건너뛴다). pool은 저장 층이 quizWant로 읽은 보기의 재료다.
 * 씨앗은 그날과 그 종류로 답한 수여서, 같은 때에 다시 부르면 같은 판과 같은 보기다. 만들 것이 없으면 null
 */
export function startQuiz(s: Snapshot, recent: LogEntry[], sel: Select, mode: QuizMode, o: { size: number }, pool: LibEntry[], c: Clock): QuizState | null {
  const kinds = prefsOf(s.settings).practice.kinds;
  // 섞어서는 새 종류를 하나라도 켜 두었을 때만 있다(간단에는 없다)
  if (mode === 'mix' ? !kinds.length : !QUIZ_KINDS[mode].langs.includes(sel.lang)) return null;
  const day = todayOf(s, c);
  const seed = quizSeed(recent, mode, day);
  const { words, cands } = quizWords(s, recent, sel, pool, day);
  const ctx = ctxOf(s, sel.lang, cands, seed);
  const quiz: Quiz[] = [];
  const items: Record<string, Item> = {};
  const refs: Record<string, string> = {};
  const spare: Record<number, Quiz> = {};
  for (const w of inOrder(s, recent, words, seed, day)) {
    if (quiz.length >= o.size) break;
    // 섞어서: 그 말의 상태에 맞는 종류의 차례에서 만들어지는 첫 문제. 둘째로 만들어지는 것은 다시 낼 때 쓴다(같은 말을 같은 종류로 잇달아 묻지 않는다)
    const made = mode === 'mix' ? fitKinds({ item: w.row.item, status: w.fit, lang: sel.lang }, kinds, quiz.length)/* 둘이면 된다 */.reduce<Quiz[]>((got, k) => { const x = got.length < 2 ? makeQuiz(k, w, ctx) : null; return x ? [...got, x] : got; }, []) : [makeQuiz(mode, w, ctx)].flatMap((x) => (x ? [x] : []));
    const q = made[0];
    if (!q) continue;
    if (made[1]) spare[quiz.length] = made[1];
    quiz.push(q);
    items[w.cand.id] = w.row.item;
    if (w.sentence) refs[w.cand.id] = w.sentence.ref;
  }
  if (!quiz.length) return null;
  const ids = new Set(quiz.map((q) => q.itemId));
  const cards = Object.fromEntries(cardsOn(s, day).filter((k) => ids.has(k.itemId)).map((k) => [keyOf(k.itemId, k.dir), k]));
  // 틀린 병음이 적힐 곳(보고 누른 성조와 같다): 말하기 카드, 없으면 말해 볼 문장이 있는 말만 후보가 된다
  const speak: Record<string, string> = {};
  if (mode === 'pinyin') {
    const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
    for (const id of ids) {
      const first = usableSentences({ itemId: id, dir: 'produce' } as Card, index)[0];
      if (first && !s.cards.some((k) => k.itemId === id && k.dir === 'produce')) speak[id] = first.ref;
    }
  }
  const koOf = koByLemma(s.items);
  return {
    v: 1, kind: 'quiz', mode, day, seq: 0, lastMs: c.ms, logBase: c.ms, logN: 0, secs: 0, quiz, at: 0, results: [], first: quiz.length, tries: {}, again: prefsOf(s.settings).practice.again, refs, added: [], ...(mode === 'mix' ? { spare } : {}),
    uses: quiz.map((q) => usesOf(items[q.itemId]!, q.lang, koOf)), cards, items, speak, record: s.days.find((r) => r.day === day) ?? blankRecord(day), changes: emptyChanges(),
  };
}

export const quizOf = (p: QuizState): Quiz | null => p.quiz[p.at] ?? null;
/** 지금 문제가 판 끝에 다시 낸 것인가 */
export const isRetry = (p: QuizState): boolean => p.at >= p.first;

const MISS: Quiz['kind'][] = ['pickKo', 'pickWord', 'pickHear'];
const lastId = (p: QuizState): string => `${p.day}:${p.logBase}:${p.logN}`;

function drillLine(p: QuizState, c: Clock, q: Quiz, a: QuizAnswer | null, res: QuizResult | null, retry: boolean, undoes?: string): string {
  const said = a?.form === 'typed' ? (a.text.trim() ? { said: a.text.trim() } : {}) : a?.form === 'choice' && q.form === 'choice' && q.options[a.pick] ? { pick: q.options[a.pick]!.text } : {};
  p.changes.log.push({
    id: `${p.day}:${p.logBase}:${++p.logN}`, ts: c.ms, day: p.day, ymd: ymd(p.day), tz: c.tz, itemId: q.itemId, dir: q.kind === 'pinyin' ? 'produce' : naturalDir(q.lang), kind: p.items[q.itemId]?.kind ?? 'word',
    ...(res ? { src: 'drill' as const, drill: { kind: q.kind, ok: res.ok, ...said, ...(res.near ? { near: true as const } : {}), ...(a?.form === 'typed' && a.hinted ? { hinted: true as const } : {}) } } : { src: 'undo' as const, undoes }),
    changed: false, first: false, ...(q.show.ref ? { sentenceRef: q.show.ref } : {}), ...(a?.ms !== undefined ? { totalMs: a.ms } : {}), ...(retry ? { retry: true as const } : {}), app: APP, params: PARAMS,
  });
  return lastId(p);
}

/** 그 말의 카드 하나에 등급을 적는다(복습과 같은 한 곳). 바뀌었으면 참 */
function count(p: QuizState, c: Clock, q: Quiz, card: Card, g: 1 | 2 | 3, how: 'tap' | 'typed'): number | null {
  const key = keyOf(card.itemId, card.dir);
  const due = (card.dueDay ?? Infinity) <= p.day;
  const screen: PlannedScreen = { id: `q${p.day}-${p.logBase}-${p.at}`, dir: card.dir, sentence: { ref: q.show.ref ?? '', lang: q.lang, text: '', ko: '', spans: [], variant: false }, targets: [key], hinted: false, est: 0 };
  const r = reviewGrade(p, c, key, g, screen, 0, { due }, { src: 'practice', countMiss: due && card.dir !== 'produce', show: false, early: 'half', how });
  (p.undo ??= {})[key] = { before: card, after: p.cards[key]!, log: lastId(p) };
  return r.changed ? nextDay(p.cards[key]!) ?? null : null;
}

/**
 * 채점하고 다음으로. 일정에 닿는 답은 셋이다(빈칸의 맞힘은 0.10.0부터 있다):
 * 뜻·단어·듣고 고르기의 틀림 → 그 말의 읽기·듣기 카드의 몰랐음. 맞게 친 철자 → 읽기 카드의 맞힘(한 글자 실수나 힌트면 어려움). 틀린 병음 → 말하기 쪽의 막힘(카드가 있으면 몰랐음, 없으면 말해 볼 문장이 있을 때 후보).
 * 그 밖은 기록만 남는다: 고르기의 맞힘(모르고도 맞는다), 빈칸 고르기의 틀림(보기가 그 문장에 맞는 말일 수 있다), 받아쓰기·연어·불변화사·양사·간체(뜻을 아는지를 묻는 것이 아니다).
 * 틀린 문제는 설정의 횟수만큼 판 끝에 다시 붙고, 다시 낸 답은 일정에 넣지 않는다
 */
export function answerQuiz(p0: QuizState, a: QuizAnswer, c: Clock): QuizState {
  const q = quizOf(p0);
  if (!q || a.form !== q.form) return p0;
  const p: QuizState = structuredClone(p0);
  p.changes = emptyChanges();
  delete p.undo;
  const res = markQuiz(q, a);
  const retry = isRetry(p0);
  p.lastLog = drillLine(p, c, q, a, res, retry);
  const card = (dir: Card['dir']): Card | undefined => { const k = p.cards[keyOf(q.itemId, dir)]; return k?.status === 'active' ? k : undefined; };
  if (!retry) {
    const natural = card(naturalDir(q.lang));
    const mark = (next: number | null, counted: QuizResult['counted']) => { if (next !== null) { res.counted = counted; res.next = next; } };
    if (!res.ok && MISS.includes(q.kind) && natural) mark(count(p, c, q, natural, 1, 'tap'), 'miss');
    else if (res.ok && q.kind === 'spell' && natural) {
      const hard = res.near || (a.form === 'typed' && a.hinted === true);
      mark(count(p, c, q, natural, hard ? 2 : 3, 'typed'), hard ? 'hard' : 'right');
    } else if (!res.ok && q.kind === 'pinyin') {
      const say = card('produce');
      if (say) mark(count(p, c, q, say, 1, 'typed'), 'block');
      else if (p.speak[q.itemId] && !p.cards[keyOf(q.itemId, 'produce')]) {
        const made: Card = { itemId: q.itemId, dir: 'produce', status: 'candidate', priority: 1, evidenceAt: [p.day], srcRef: p.speak[q.itemId], reps: 0, lapses: 0, shown: {} };
        putCard(p, made);
        (p.undo ??= {})[keyOf(q.itemId, 'produce')] = { before: null, after: made };
        res.counted = 'block';
      }
    }
  }
  if (!res.ok && (p.tries[p.at] ?? 0) < p.again) {
    // 섞어서의 판은 다른 종류로 다시 묻는다(있을 때). 그 뒤에 또 틀리면 처음의 종류로 돌아온다
    const other = p.spare?.[p.at];
    p.quiz.push(structuredClone(other ?? q));
    if (other && p.spare) p.spare[p.quiz.length - 1] = q;
    p.uses.push(p.uses[p.at] ?? []);
    p.tries[p.quiz.length - 1] = (p.tries[p.at] ?? 0) + 1;
    res.again = true;
  }
  p.results.push(res);
  p.at++;
  p.seq++;
  p.secs += Math.min(REVIEW_STEP_MAX_SECS, Math.max(0, (c.ms - p.lastMs) / 1000));
  p.lastMs = c.ms;
  return p;
}

/** 마지막 답을 거둔다(다음 답 전까지): 카드는 전의 모습으로(생긴 후보는 없어진다), 다시 붙은 문제는 떨어지고, 기록에는 되돌림 줄이 더해진다 */
export function backQuiz(p0: QuizState, c: Clock): QuizState {
  if (!p0.lastLog || p0.at < 1) return p0;
  const p: QuizState = structuredClone(p0);
  p.changes = emptyChanges();
  p.at--;
  const res = p.results.pop();
  if (res?.again) { p.quiz.pop(); p.uses.pop(); delete p.tries[p.quiz.length]; delete p.spare?.[p.quiz.length]; }
  const undone = Object.entries(p.undo ?? {});
  for (const [key, u] of undone) {
    if (JSON.stringify(p.cards[key]) !== JSON.stringify(u.after)) continue;
    if (u.before === null) { delete p.cards[key]; p.changes.removedCards.push({ itemId: u.after.itemId, dir: u.after.dir }); continue; }
    if (u.log) log(p, c, u.after, u.before, 'undo', undefined, JSON.stringify(u.after) !== JSON.stringify(u.before), { undoes: u.log });
    putCard(p, u.before);
  }
  drillLine(p, c, p.quiz[p.at]!, null, null, false, p.lastLog);
  delete p.lastLog;
  delete p.undo;
  p.seq++;
  p.lastMs = c.ms;
  return p;
}

/** 문제 하나를 판에서 뺀다(다시 내기의 번호를 맞춘다) */
function drop(p: QuizState, i: number): void {
  p.quiz.splice(i, 1);
  p.uses.splice(i, 1);
  if (i < p.first) p.first--;
  if (p.spare) p.spare = Object.fromEntries(Object.entries(p.spare).flatMap(([k, v]) => (Number(k) === i ? [] : [[Number(k) > i ? Number(k) - 1 : Number(k), v]])));
  p.tries = Object.fromEntries(Object.entries(p.tries).flatMap(([k, n]) => (Number(k) === i ? [] : [[Number(k) > i ? Number(k) - 1 : Number(k), n]])));
}

/** 신고: 방금 답한 문제면 그 답을 거두고, 그 문제(아직 답하지 않았으면 지금 문제)를 판에서 뺀다. 문장이 있는 문제면 그 문장을 이유와 함께 제외한다 */
export function flagQuiz(p0: QuizState, why: FlagWhy, c: Clock): QuizState {
  const p: QuizState = p0.lastLog && p0.at > 0 ? backQuiz(p0, c) : { ...structuredClone(p0), changes: emptyChanges() };
  const q = quizOf(p);
  if (!q) return p0;
  // 다시 붙은 같은 문제도 함께 뺀다
  for (let i = p.quiz.length - 1; i >= p.at; i--) if (p.quiz[i]!.itemId === q.itemId && p.quiz[i]!.kind === q.kind) drop(p, i);
  if (q.show.ref) p.changes.flags.push({ sentenceRef: q.show.ref, at: c.ms, kind: why, resolved: false });
  delete p.lastLog;
  p.seq++;
  return p;
}

const PICKS: Quiz['kind'][] = ['pickKo', 'pickWord', 'pickHear', 'pickBlank'];
const hasCard = (p: QuizState, itemId: string): boolean => Object.values(p.cards).some((k) => k.itemId === itemId);

export function quizEnd(p: QuizState): QuizEnd {
  const done = p.results.slice(0, p.first);
  const missed = p.quiz.slice(0, Math.min(p.first, p.results.length)).filter((q, i) => !p.results[i]!.ok && PICKS.includes(q.kind) && !hasCard(p, q.itemId) && !p.added.includes(q.itemId) && p.refs[q.itemId] !== undefined);
  return {
    asked: p.first, right: done.filter((r) => r.ok).length, retried: Math.max(0, p.results.length - p.first), secs: Math.round(p.secs), counted: p.results.filter((r) => r.counted !== 'none').length,
    missedNoCard: [...new Map(missed.map((q) => [q.itemId, { itemId: q.itemId, word: p.items[q.itemId]?.lemma ?? '', ko: p.items[q.itemId]?.ko ?? '' }])).values()],
  };
}

/** [복습에 넣기]: 카드 없이 틀린 말을 직접 넣은 후보로(처음 문장은 그 말의 첫 문장). 하루 새 카드의 수와 복습에서만 카드가 되는 규칙은 그대로다 */
export function quizAdd(p0: QuizState, ids: string[], c: Clock): QuizState {
  const list = quizEnd(p0).missedNoCard.filter((m) => ids.includes(m.itemId));
  if (!list.length) return p0;
  const p: QuizState = structuredClone(p0);
  p.changes = emptyChanges();
  for (const m of list) {
    const lang = p.quiz.find((q) => q.itemId === m.itemId)!.lang;
    putCard(p, libCandidate(m.itemId, naturalDir(lang), p.day, p.refs[m.itemId]));
    p.added.push(m.itemId);
  }
  p.seq++;
  p.lastMs = c.ms;
  return p;
}

/** 밖의 변경을 진행 중인 판에 접는다(applyToPractice가 부른다): 카드는 밖의 것으로, 사용자가 뺀 말·지운 말·숨긴 말·다른 이름이 된 말의 남은 문제는 뺀다 */
export function foldQuiz(p0: QuizState, ch: Changes): QuizState {
  const p: QuizState = structuredClone(p0);
  const mine = new Set(p.quiz.map((q) => q.itemId));
  let touched = false;
  for (const k of ch.cards) if (mine.has(k.itemId) && JSON.stringify(p.cards[keyOf(k.itemId, k.dir)]) !== JSON.stringify(k)) { p.cards[keyOf(k.itemId, k.dir)] = k; touched = true; }
  for (const k of ch.removedCards) if (p.cards[keyOf(k.itemId, k.dir)]) { delete p.cards[keyOf(k.itemId, k.dir)]; touched = true; }
  const fresh = new Map(ch.cards.map((k) => [keyOf(k.itemId, k.dir), k]));
  const goneCards = new Set(ch.removedCards.map((k) => keyOf(k.itemId, k.dir)));
  p.changes.cards = p.changes.cards.filter((k) => !goneCards.has(keyOf(k.itemId, k.dir))).map((k) => fresh.get(keyOf(k.itemId, k.dir)) ?? k);
  const out = new Set([...ch.cards.filter((k) => k.status === 'suspended' && k.heldBy === 'user').map((k) => k.itemId), ...(ch.erased ?? []), ...(ch.removedItems ?? []), ...leftIds(ch)]);
  const offRefs = new Set([...ch.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef), ...(ch.removedVariants ?? [])]);
  for (let i = p.quiz.length - 1; i >= p.at; i--) {
    const q = p.quiz[i]!;
    if (out.has(q.itemId) || (q.show.ref !== undefined && offRefs.has(q.show.ref))) { drop(p, i); touched = true; }
  }
  for (const id of out) if (p.speak[id]) { delete p.speak[id]; touched = true; }
  return touched ? p : p0;
}
