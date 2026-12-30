import type { Clock, DayEvent, DayState, Grade, Sentence } from './types.ts';
import { REVIEW_STEP_MAX_SECS, STEP_MAX_SECS } from './constants.ts';
import { cardKey, fromText, guardRemovals, keyOf, lastByKey, lineRef, must } from './util.ts';
import { lineSentence } from './sentences.ts';
import { gloss } from './candidates.ts';
import { OutsideCard, act, evidence, gradeOf, putCard, unact, reviewGrade, saidOtherwise, tryoutOk, tryoutOther } from './grading.ts';
import { completeStage, current, hasWork, isReadStage, liveTargets, ownLines, settle } from './lesson.ts';
import { readEvent } from './readday.ts';
import { emptyChanges } from './plan.ts';
import { checkEvent } from './deckday.ts';
import { isLib } from './decks.ts';
import { toneEvent } from './drills.ts';

type Ev<T extends DayEvent['type']> = Extract<DayEvent, { type: T }>;

/**
 * 사건 하나를 반영한 새 DayState. 지금 화면의 것이 아니거나(at이 다름) 그 화면에서 뜻이 없는 사건이면
 * 넘겨받은 d를 그대로 돌려준다. changes에는 이 사건이 바꾼 것만 들어간다.
 */
export function dispatch(d0: DayState, e: DayEvent, c: Clock): DayState {
  if (e.at !== d0.seq) return d0;
  const d = structuredClone(d0);
  d.changes = emptyChanges();
  if (d.phase !== 'done') {
    const dt = Math.min(d.phase === 'review' ? REVIEW_STEP_MAX_SECS : STEP_MAX_SECS, Math.max(0, (c.ms - d.lastMs) / 1000));
    d.record.secs[d.phase === 'review' ? 'review' : d.phase === 'check' ? 'text' : current(d).st.sec] += dt;
    if (d.phase === 'check' && d.check) d.check.secs += dt;
  }
  d.lastMs = c.ms;
  try {
    if (!apply(d, e, c, Math.max(0, c.ms - d0.lastMs))) return d0;
  } catch (err) {
    // 싣지 않은 카드에 쓰려는 사건은 없던 것으로 한다
    if (err instanceof OutsideCard) return d0;
    throw err;
  }
  // 복습한 카드를 지우는 변경은 막는다: 카드는 남고 struck에 적힌다(시험은 이것이 생기면 실패한다)
  const struck = guardRemovals((k) => d0.cards[k], d.changes);
  for (const k of struck) if (d0.cards[k]) d.cards[k] = d0.cards[k];
  if (struck.length) d.struck = [...(d.struck ?? []), ...struck];
  d.changes.cards = lastByKey(d.changes.cards, cardKey);
  d.changes.progress = lastByKey(d.changes.progress, (p) => p.packId);
  d.changes.day = d.record;
  // 부분으로 연 하루(0.9.0)는 대화나 글을 실제로 한 때에만 과정의 차례를 적는다
  if (d.course && !(d0.parts?.only && d0.phase !== 'lesson')) d.changes.settings = { lastCourse: d.course };
  return d;
}

function advance(d: DayState): true {
  d.seq++;
  settle(d);
  return true;
}

function apply(d: DayState, e: DayEvent, c: Clock, stayMs: number): boolean {
  if (e.type === 'tones') return toneEvent(d, e, c, stayMs);
  if (e.type === 'more') return more(d);
  if (d.phase === 'done') return false;
  // 지금 부분을 그 자리에 두고 홈으로(0.9.0). 하루는 열린 채다: startPart가 그 자리에서 잇거나 다른 부분으로 다시 짠다
  if (e.type === 'leave') {
    if (!d.parts?.at) return false;
    d.parts = { ...d.parts, begun: [...new Set([...d.parts.begun, d.parts.at])], at: null };
    d.seq++;
    return true;
  }
  if (e.type === 'stop') {
    d.record.done = d.record.done || (!d.parts?.only && (d.phase !== 'review' || d.reviewClosed || d.screenAt >= d.screens.length));
    d.phase = 'done';
    d.seq++;
    return true;
  }
  if (d.phase === 'check') return checkEvent(d, e, c) && advance(d);
  // 잘못 연 뜻 되돌리기: 화면은 그대로이고 카드와 기록만 바뀐다
  if (e.type === 'undo') return undo(d, e, c);
  return d.phase === 'review' ? review(d, e, c, stayMs) : lesson(d, e, c);
}

/** 잘못 연 뜻을 되돌린다(5.4). 대화의 줄에서 연 것이면 그 묶음의 '뜻을 연 수'도 되돌린다(다시 열면 다시 센다) */
function undo(d: DayState, e: Ev<'undo'>, c: Clock): boolean {
  const tapped = d.looked.includes(tapKey(e.itemId));
  const res = unact(d, c, keyOf(e.itemId, e.dir), (a) => a.r === undefined, true);
  if (!res) return false;
  const p = res.left || !tapped || d.items[e.itemId]?.name ? undefined : Object.values(d.progress).find((x) => d.packs[x.packId]?.source.type !== 'pasted' && res.removed.some((a) => a.ref.startsWith(`${x.packId}/`)));
  if (p && p.lookups > 0) {
    p.lookups--;
    if (d.met.includes(e.itemId) && p.relookups > 0) p.relookups--;
    d.changes.progress.push(p);
  }
  d.seq++;
  return true;
}

function review(d: DayState, e: DayEvent, c: Clock, stayMs: number): boolean {
  const screen = must(d.screens[d.screenAt]);
  const live = liveTargets(d, d.screenAt);
  const card = (key: string) => must(d.cards[key]);
  const produce = screen.dir === 'produce';
  const no = d.record.screens + 1;
  const extra = { revealMs: 'revealMs' in e ? e.revealMs : undefined, plays: 'plays' in e ? e.plays : undefined, totalMs: stayMs };
  const how = { src: 'review', countMiss: true, show: true } as const;
  // 글에서 찾아본 자료실의 말은 덱의 몫으로 세지 않는다
  const textKeys = new Set(live.filter((k) => fromText(card(k))));
  const tally = (g: Grade, r: { wasNew: boolean; held: boolean }, itemId: string) => {
    if (r.held) d.heldToday = [...new Set([...(d.heldToday ?? []), itemId])];
    if (r.wasNew) d.record.newCards++;
    if (r.wasNew && isLib(d.items[itemId]) && !textKeys.has(keyOf(itemId, screen.dir))) {
      d.record.deckNew = (d.record.deckNew ?? 0) + 1;
      if (d.parts && d.record.words) ((d.record.byDeck ??= {})[d.record.words] ??= { checked: 0, deckNew: 0 }).deckNew++;
      // 카드가 된 만큼 기다리는 후보가 준다: 그만큼 오늘의 낱말 확인이 더 묻는다
      if (d.check) d.check.pending = Math.max(0, d.check.pending - 1);
    }
    d.tally[g === 1 ? 'missed' : 'known']++;
    d.record.reviewed++;
  };
  const close = (counted: boolean): true => {
    d.record.usedRefs = [...new Set([...(d.record.usedRefs ?? []), screen.sentence.ref])];
    if (counted) {
      d.record.screens++;
      d.record.est += screen.est;
    }
    d.screenAt++;
    // 실제 시간이 상한에 닿으면 진행 중인 화면까지만 한다(5.4)
    if (!d.more && d.record.secs.review >= d.cap) d.reviewClosed = true;
    return advance(d);
  };
  switch (e.type) {
    case 'review': {
      if (produce) return false;
      for (const key of live) {
        const id = card(key).itemId; // 아는 말 확인은 맞히면 카드가 없어진다(0.13.0): 먼저 읽어 둔다
        const a = gradeOf(e, id, screen, live.length);
        tally(a.g, reviewGrade(d, c, key, a.g, screen, no, extra, { ...how, how: a.how }), id);
      }
      return close(true);
    }
    case 'produce': {
      if (!produce) return false;
      for (const key of live) {
        if (e.result === 'other') saidOtherwise(d, c, key, screen, no, extra);
        else {
          // 앞면에 뜻을 함께 보여 준 화면의 '알았음'과 '쉬움'은 '어려움'으로 기록한다(5.5)
          const a = gradeOf(e, card(key).itemId, screen);
          tally(a.g, reviewGrade(d, c, key, a.g, screen, no, extra, { ...how, how: a.how }), card(key).itemId);
        }
      }
      return close(true);
    }
    case 'flag':
      // 신고한 문장의 복습은 기억 상태에 반영하지 않는다(7.4)
      d.changes.flags.push({ ...screen.sentence.own, sentenceRef: screen.sentence.ref, at: c.ms, kind: e.why ?? 'odd', resolved: false });
      for (const [key, ref] of Object.entries(d.sole ?? {})) if (ref === screen.sentence.ref && !d.noSentence.includes(key)) d.noSentence.push(key);
      return close(false);
    case 'suspend': {
      const key = live.find((k) => card(k).itemId === e.itemId);
      if (!key) return false;
      putCard(d, { ...card(key), status: 'suspended', heldBy: 'user' });
      return liveTargets(d, d.screenAt).length ? true : close(false);
    }
    case 'lookup':
      if (live.some((k) => card(k).itemId === e.itemId)) return false;
      return lookup(d, c, screen.sentence, e, screen.dir === 'read' ? 'read' : 'listen');
    default:
      return false;
  }
}

const tapKey = (itemId: string) => `tap:${itemId}`;

/**
 * 뜻을 열어 봄(5.9). 하루에 한 번만 세되 후보가 되는 항목마다 센다:
 * 낱말을 한 번 열었어도 다른 줄에서 그 낱말이 표현·문형의 일부이면 표현·문형은 새로 후보가 된다.
 */
function lookup(d: DayState, c: Clock, sentence: Sentence, e: Ev<'lookup'>, dir: 'listen' | 'read'): boolean {
  const shown = gloss(sentence, e.itemId, e.pos, d.items);
  const fresh = shown.filter((g) => g.candidate && !d.looked.includes(g.item.id));
  if (!shown.length || (!fresh.length && d.looked.includes(tapKey(e.itemId)))) return false;
  d.looked.push(...new Set([tapKey(e.itemId), ...fresh.map((g) => g.item.id)]));
  // 오늘 지운 글의 문장에서 연 뜻(복습 화면이 들고 있던 문장): 문장과 항목을 남기지 않으면 그 후보는 물을 문장이 없다
  const orphan = !sentence.variant && d.gone?.includes(sentence.ref.split('/')[0] ?? '') === true;
  for (const g of fresh) {
    let ref = sentence.ref;
    let made: { items: string[]; variants: string[] } | undefined;
    const span = sentence.spans.find((sp) => sp.item === g.item.id);
    if (orphan && span) {
      ref = `v:${sentence.ref}:${g.item.id}`;
      (d.changes.variants ??= []).push({ id: ref, item: g.item.id, text: sentence.text, ko: sentence.ko, r: span.r, origin: 'user', ...(sentence.seg && sentence.read ? { seg: sentence.seg, read: sentence.read } : {}) });
      (d.changes.items ??= []).push({ ...g.item, lang: g.item.lang ?? sentence.lang });
      // 이 열기로 저장소에 새로 생긴 것만 적는다: 글을 지울 때 남긴 것(kept)과 전부터 올라와 있던 자료실의 말(met)은 되돌려도 남는다
      const had = (id: string) => d.kept?.includes(id) === true;
      made = { items: had(g.item.id) || g.item.met !== undefined ? [] : [g.item.id], variants: had(ref) ? [] : [ref] };
    }
    // 저장된 항목이 아닐 수 있다(옛 버전에서 시작한 하루가 든 글의 사본: 밑줄만 그어져 있던 낱말 파일의 표현): 새 카드를 만들 때는 항목도 함께 쓴다.
    // 항목 없는 카드는 묻지도 못하고 표현장에도 없다. 되돌리면 이 열기로 생긴 것(만난 적 없는 항목)은 함께 없앤다
    if (!orphan && g.item.by && !d.cards[keyOf(g.item.id, dir)] && !d.elsewhere?.includes(keyOf(g.item.id, dir))) {
      (d.changes.items ??= []).push({ ...g.item, lang: g.item.lang ?? sentence.lang });
      if (g.item.met === undefined) made = { items: [g.item.id], variants: [] };
    }
    act(d, c, g.item.id, dir, ref, { ref: sentence.ref }, { made });
  }
  return true;
}

function lesson(d: DayState, e: DayEvent, c: Clock): boolean {
  const { st, pack, p } = current(d);
  const finish = (): true => {
    completeStage(d);
    return advance(d);
  };
  const step = (last: number): true => {
    if (d.pos >= last) return finish();
    d.pos++;
    d.seq++;
    return true;
  };

  if (isReadStage(st)) return readEvent(d, e, c, pack, p, finish);
  if (st.sec === 'text') {
    if (e.type === 'lookup') {
      if (st.kind !== 'D2' || st.replay || e.line !== d.pos) return false;
      const name = d.items[e.itemId]?.name === true;
      const fresh = !d.looked.includes(tapKey(e.itemId)) && !d.looked.includes(e.itemId);
      if (!lookup(d, c, lineSentence(pack, must(pack.lines[d.pos])), e, pack.kind === 'reading' ? 'read' : 'listen')) return false;
      if (fresh && !name) {
        p.lookups++;
        if (d.met.includes(e.itemId)) p.relookups++;
        d.changes.progress.push(p);
      }
      return true;
    }
    if (st.kind === 'D1' && !st.replay && d.pos === 1) {
      if (e.type !== 'answers') return false;
      const qs = pack.questions ?? [];
      p.firstListen ??= { right: qs.filter((q, i) => e.picked[i] === q.answer).length, of: qs.length };
      return finish();
    }
    if (e.type !== 'next') return false;
    if (st.kind === 'D1' && !st.replay) return step((pack.questions ?? []).length ? 1 : 0);
    if (st.kind === 'D2' || st.kind === 'D3') return step(st.replay ? 0 : pack.lines.length - 1);
    return finish();
  }
  if (st.kind === 'again') return false;

  if (st.kind === 'role') {
    if (e.type !== 'role') return false;
    const mine = ownLines(pack, st.speaker);
    const line = must(pack.lines[must(mine[d.pos])]);
    const r = (p.roles[st.speaker] ??= { day: d.day, ok: 0, stuck: 0 });
    r.day = d.day;
    if (e.ok) r.ok++;
    else {
      r.stuck++;
      // 그 줄의 문형과 굳은 표현 모두가 꺼내 쓰기 후보(5.8)
      for (const sp of line.spans) {
        if (sp.cue && d.items[sp.item] && d.items[sp.item]?.kind !== 'word') evidence(d, c, sp.item, 'produce', 1, lineRef(pack.id, line.id), 'tryout');
      }
    }
    d.changes.progress.push(p);
    return step(mine.length - 1);
  }

  if (e.type !== 'tryout' || st.kind !== 'tryout') return false;
  const t = (pack.tryouts ?? []).find((x) => x.id === st.tryout)!;
  p.tryouts[t.id] = { day: d.day, result: e.result };
  d.tally[e.result]++;
  for (const id of t.items) {
    const item = d.items[id];
    if (!item || item.kind === 'word') continue;
    if (e.result === 'ok') tryoutOk(d, c, id);
    else if (e.result === 'other') tryoutOther(d, c, id);
    else {
      const line = pack.lines.find((l) => l.spans.some((sp) => sp.item === id && sp.cue));
      const has = d.cards[keyOf(id, 'produce')];
      if (has || line) evidence(d, c, id, 'produce', 1, line ? lineRef(pack.id, line.id) : undefined, 'tryout');
    }
  }
  return finish();
}

export function canMore(d: DayState): boolean {
  if (d.phase !== 'done') return false;
  for (let i = d.screenAt; i < d.screens.length; i++) {
    if (liveTargets(d, i).some((k) => d.cards[k]?.status === 'active')) return true;
  }
  return hasWork(d);
}

/** '더 하기': 남은 단계를 시간 제한 없이 이어 간다. 새 카드는 더 넣지 않는다(5.10) */
function more(d: DayState): boolean {
  if (!canMore(d)) return false;
  d.more = true;
  d.reviewClosed = false;
  d.screens = d.screens.map((s, i) => (i < d.screenAt ? s : { ...s, targets: s.targets.filter((k) => d.cards[k]?.status !== 'candidate') }));
  d.phase = 'review';
  return advance(d);
}
