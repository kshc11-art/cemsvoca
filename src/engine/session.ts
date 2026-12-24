import type { Clock, DayEvent, DayState, Grade, Item, Line, Pack, PackProgress, Range, Sentence } from './types.ts';
import { REVIEW_STEP_MAX_SECS, STEP_MAX_SECS } from './constants.ts';
import { cardKey, keyOf, lastByKey, lineRef, must } from './util.ts';
import { lineSentence } from './sentences.ts';
import { gloss } from './candidates.ts';
import { evidence, putCard, reviewGrade, saidOtherwise, tryoutOk, tryoutOther } from './grading.ts';
import { completeStage, current, hasWork, isReadStage, liveTargets, ownLines, settle, wordsIn } from './lesson.ts';
import { TEXT } from './reading.ts';
import { wordsOf } from './forms.ts';
import { libKey } from './libkeys.ts';
import { promote } from './decks.ts';
import { emptyChanges } from './plan.ts';
import { checkEvent } from './deckday.ts';
import { isLib } from './decks.ts';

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
  if (!apply(d, e, c, Math.max(0, c.ms - d0.lastMs))) return d0;
  d.changes.cards = lastByKey(d.changes.cards, cardKey);
  d.changes.progress = lastByKey(d.changes.progress, (p) => p.packId);
  d.changes.day = d.record;
  if (d.course) d.changes.settings = { lastCourse: d.course };
  return d;
}

function advance(d: DayState): true {
  d.seq++;
  settle(d);
  return true;
}

function apply(d: DayState, e: DayEvent, c: Clock, stayMs: number): boolean {
  if (e.type === 'more') return more(d);
  if (d.phase === 'done') return false;
  if (e.type === 'stop') {
    d.record.done = d.record.done || d.phase !== 'review' || d.reviewClosed || d.screenAt >= d.screens.length;
    d.phase = 'done';
    d.seq++;
    return true;
  }
  if (d.phase === 'check') return checkEvent(d, e, c) && advance(d);
  return d.phase === 'review' ? review(d, e, c, stayMs) : lesson(d, e, c);
}

function review(d: DayState, e: DayEvent, c: Clock, stayMs: number): boolean {
  const screen = must(d.screens[d.screenAt]);
  const live = liveTargets(d, d.screenAt);
  const card = (key: string) => must(d.cards[key]);
  const produce = screen.dir === 'produce';
  const no = d.record.screens + 1;
  const extra = { revealMs: 'revealMs' in e ? e.revealMs : undefined, plays: 'plays' in e ? e.plays : undefined, totalMs: stayMs };
  const how = { src: 'review', countMiss: true, show: true } as const;
  const tally = (g: Grade, r: { wasNew: boolean; held: boolean }, itemId: string) => {
    if (r.held) d.heldToday = [...new Set([...(d.heldToday ?? []), itemId])];
    if (r.wasNew) d.record.newCards++;
    if (r.wasNew && isLib(d.items[itemId])) {
      d.record.deckNew = (d.record.deckNew ?? 0) + 1;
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
      const missed = new Set(e.missed);
      for (const key of live) {
        const g: Grade = missed.has(card(key).itemId) ? 1 : e.replayed && screen.dir === 'listen' ? 2 : 3;
        tally(g, reviewGrade(d, c, key, g, screen, no, extra, how), card(key).itemId);
      }
      return close(true);
    }
    case 'produce': {
      if (!produce) return false;
      for (const key of live) {
        if (e.result === 'other') saidOtherwise(d, c, key, screen, no, extra);
        else {
          // 앞면에 뜻을 함께 보여 준 화면의 '알았음'은 '겨우'로 기록한다(5.5)
          const g: Grade = e.result === 'missed' ? 1 : e.result === 'partly' || screen.hinted ? 2 : 3;
          tally(g, reviewGrade(d, c, key, g, screen, no, extra, how), card(key).itemId);
        }
      }
      return close(true);
    }
    case 'flag':
      // 신고한 문장의 복습은 기억 상태에 반영하지 않는다(7.4)
      d.changes.flags.push({ sentenceRef: screen.sentence.ref, at: c.ms, kind: 'odd', resolved: false });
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
  for (const g of fresh) evidence(d, c, g.item.id, dir, 3, sentence.ref, 'lookup');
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

  if (isReadStage(st)) return reading(d, e, c, pack, p, finish);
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

/** 누른 곳에 항목을 걸고 그 문장과 함께 읽기 후보로 한다(5.18) */
function hang(d: DayState, c: Clock, pack: Pack, p: PackProgress, lineAt: number, item: Item, r: Range[], first: boolean): void {
  const line = must(pack.lines[lineAt]);
  if (!line.spans.some((sp) => sp.item === item.id && sp.r.join() === r.join())) line.spans.push({ item: item.id, r });
  if (!pack.items.some((it) => it.id === item.id)) pack.items.push(item);
  (d.changes.packs ??= []).push(pack);
  const met = d.items[item.id] !== undefined && d.met.includes(item.id);
  d.items[item.id] ??= item;
  const fresh = !d.looked.includes(item.id);
  if (fresh) {
    d.looked.push(item.id);
    // 그 자리를 연 때 이미 셌으면 다시 세지 않는다
    const here = openKey(pack, line, '');
    if (!d.looked.some((k) => k.startsWith(here) && r.some(([a, b]) => a <= Number(k.slice(here.length)) && Number(k.slice(here.length)) < b))) p.lookups++;
    if (met) p.relookups++;
    if (!first) p.notFirst = (p.notFirst ?? 0) + 1;
  }
  if (!item.name) evidence(d, c, item.id, 'read', 3, lineRef(pack.id, line.id), 'lookup');
  d.changes.progress.push(p);
}

/** 뜻을 연 자리: 하루에 한 번만 센다 */
const openKey = (pack: Pack, line: Line, at: number | ''): string => `open:${lineRef(pack.id, line.id)}:${at}`;

/**
 * 이 줄의 r에서 이 글을 읽다가 선택한 뜻을 거둔다(keep은 남긴다). 카드가 되기 전의 후보만이다: 복습한 기록은 지우지 않는다.
 * 이 자리에서 생긴 항목은 함께 없어지고, 넣을 때 찾은 표현과 전에 만난 말은 걸린 채로 남는다
 */
function takeBack(d: DayState, pack: Pack, line: Line, r: Range[], keep?: string): boolean {
  let any = false;
  for (const sp of line.spans.filter((x) => x.item !== keep && x.r.some(([a, b]) => r.some(([c, e]) => a < e && c < b)))) {
    const key = keyOf(sp.item, 'read');
    const card = d.cards[key];
    if (card?.status !== 'candidate' || !card.srcRef?.startsWith(`${pack.id}/`)) continue;
    delete d.cards[key];
    d.changes.cards = d.changes.cards.filter((x) => cardKey(x) !== key);
    d.changes.removedCards.push({ itemId: sp.item, dir: 'read' });
    if (card.evidenceAt[0] === d.day) d.tally.added = Math.max(0, d.tally.added - 1);
    d.looked = d.looked.filter((x) => x !== sp.item);
    const item = d.items[sp.item];
    if (item?.by === 'dict' || item?.by === 'user' || (item?.kind === 'word' && !d.met.includes(sp.item))) {
      line.spans.splice(line.spans.indexOf(sp), 1);
      if (!pack.lines.some((l) => l.spans.some((x) => x.item === sp.item))) pack.items = pack.items.filter((it) => it.id !== sp.item);
    }
    any = true;
  }
  if (any) (d.changes.packs ??= []).push(pack);
  return any;
}

/** 읽기 단계의 사건: 뜻을 엶, 뜻 선택, 뜻 입력, 다 읽음, 끊어 읽기의 다음 */
function reading(d: DayState, e: DayEvent, c: Clock, pack: Pack, p: PackProgress, finish: () => true): boolean {
  const { st } = current(d);
  if (e.type === 'pick') {
    const line = pack.lines[e.line];
    const sense = e.sense;
    if (!line || !sense.r.length || sense.r.some(([a, b]) => a < 0 || b > line.text.length || a >= b)) return false;
    let item: Item | undefined = (sense.itemId ? d.items[sense.itemId] : undefined) ?? sense.item;
    if (!item && sense.entry) {
      // 자료실의 행: 올라와 만난 항목이 되고 예문은 교체 문장이 된다
      const up = promote(sense.entry, '', d.day);
      item = d.items[up.item.id] ?? up.item;
      if (!d.items[up.item.id]) {
        (d.changes.items ??= []).push(up.item);
        (d.changes.variants ??= []).push(...up.variants);
      }
    }
    if (!item && sense.newId && sense.ko.trim()) {
      item = { id: sense.newId, rev: 1, kind: sense.kind, lemma: sense.lemma, ko: sense.ko, by: 'dict', lang: pack.lang, met: d.day };
      if (sense.band !== undefined) item.attrs = { level: { v: String(sense.band), by: 'source', src: '사전' } };
    }
    if (!item) return false;
    // 같은 자리에서 앞서 선택한 다른 뜻은 이 뜻으로 바뀐다
    takeBack(d, pack, line, sense.r, item.id);
    hang(d, c, pack, p, e.line, item, sense.r, (e.rank ?? 0) === 0);
    d.seq++;
    return true;
  }
  if (e.type === 'open' || e.type === 'unpick') {
    const line = pack.lines[e.line];
    if (!line || !wordsOf(line.text).some((t) => t.at === e.word[0] && t.end === e.word[1])) return false;
    if (e.type === 'open') {
      const key = openKey(pack, line, e.word[0]);
      if (d.looked.includes(key)) return false;
      d.looked.push(key);
      p.lookups++;
      d.changes.progress.push(p);
      return true;
    }
    const marks = p.unknown ?? [];
    const at = marks.findIndex((u) => u.line === line.id && u.r[0] === e.word[0]);
    if (at >= 0) marks.splice(at, 1);
    if (!takeBack(d, pack, line, [e.word]) && at < 0) return false;
    d.changes.progress.push(p);
    d.seq++;
    return true;
  }
  if (e.type === 'gloss') {
    const line = pack.lines[e.line];
    const tok = line ? wordsOf(line.text).find((t) => t.at === e.r[0] && t.end === e.r[1]) : undefined;
    if (!line || !tok) return false;
    const ko = e.ko.trim();
    const marks = (p.unknown ??= []);
    const at = marks.findIndex((u) => u.line === line.id && u.r[0] === e.r[0]);
    if (!ko) {
      // 뜻 없이 표시만: 뜻이 생길 때까지 후보가 아니다
      if (at >= 0) return false;
      marks.push({ line: line.id, r: e.r, word: tok.text });
      d.changes.progress.push(p);
      d.seq++;
      return true;
    }
    if (at >= 0) marks.splice(at, 1);
    const lemma = e.lemma.trim() || tok.text;
    const item: Item = { id: `${pack.lang}:${libKey(pack.lang, lemma)}:m${c.ms.toString(36)}`, rev: 1, kind: /\s/.test(lemma) ? 'expr' : 'word', lemma, ko, by: 'user', lang: pack.lang, met: d.day };
    takeBack(d, pack, line, [e.r], item.id);
    hang(d, c, pack, p, e.line, item, [e.r], true);
    d.seq++;
    return true;
  }
  if (st.sec === 'text' && st.kind === 'CHUNK') {
    if (e.type !== 'next') return false;
    if (d.pos >= (p.chunks?.length ?? 0) - 1) return finish();
    d.pos++;
    d.seq++;
    return true;
  }
  if (e.type !== 'read') return false;
  const again = st.sec === 'tryout';
  const from = again ? 1 : p.para ?? 1;
  const last = Math.max(1, ...pack.lines.map((l) => l.para ?? 1));
  const upTo = again || e.upTo === undefined ? last : Math.min(last, Math.max(from, e.upTo));
  const words = wordsIn(pack, from, upTo);
  const wpm = e.activeMs > 0 ? Math.round(words / (e.activeMs / 60000)) : 0;
  const timed = wpm >= TEXT.minWpm && wpm <= TEXT.maxWpm ? wpm : null;
  const before = p.wpm.at(-1) ?? null;
  // 글을 끝까지 읽은 것만 속도로 남긴다. 나누어 읽은 글은 마지막 토막의 속도다
  if (timed !== null && upTo === last) p.wpm.push(timed);
  if (!again) {
    if (upTo < last) p.para = upTo + 1;
    else delete p.para;
  }
  (d.read ??= []).push({ packId: pack.id, again, words, wpm: timed, lastWpm: before, lookups: p.lookups });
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
