import type { Card, Changes, DayState, PracticeState } from './types.ts';
import { settle } from './lesson.ts';
import { cardKey, keyOf, notedIn } from './util.ts';

type Host = Pick<DayState, 'cards' | 'items' | 'screens' | 'changes'>;

/**
 * 하루나 연습 밖에서 생긴 변경(빼기, 다시 복습, 복습에 넣기, 뜻을 봄, 신고)을 진행 중인 상태에 접는다.
 * 지금 화면과 지난 화면은 그대로 두고, 앞으로 나올 화면에서만 보류된 대상과 신고된 문장을 뺀다.
 * 바뀐 것이 없으면 넘겨받은 상태를 그대로 돌려준다.
 */
function fold<T extends Host>(h0: T, ch: Changes, at: number, ghosts: string[] = []): { next: T; ghosts: string[] } | null {
  const h = structuredClone(h0);
  let touched = false;
  const same = (a: Card | undefined, b: Card) => a !== undefined && JSON.stringify(a) === JSON.stringify(b);
  for (const card of ch.cards) {
    const key = cardKey(card);
    if (!h.items[card.itemId]) {
      // 하루가 싣지 않는 카드가 밖에서 생겼다: 열쇠만 알아 둔다
      const day = h as Partial<DayState>;
      if (day.elsewhere !== undefined || day.record !== undefined) {
        if (!day.elsewhere?.includes(key)) {
          day.elsewhere = [...(day.elsewhere ?? []), key];
          touched = true;
        }
      }
      continue;
    }
    if (same(h.cards[key], card)) continue;
    h.cards[key] = card;
    ghosts = ghosts.filter((k) => k !== key);
    touched = true;
  }
  for (const k of ch.removedCards) {
    const day = h as Partial<DayState>;
    if (day.elsewhere?.includes(cardKey(k))) {
      day.elsewhere = day.elsewhere.filter((x) => x !== cardKey(k));
      touched = true;
    }
    if (!h.cards[cardKey(k)]) continue;
    delete h.cards[cardKey(k)];
    touched = true;
  }
  // 직전 사건의 changes를 다시 써도 옛 사본이 덮지 않게 한다
  const fresh = new Map(ch.cards.map((c) => [cardKey(c), c]));
  const gone = new Set(ch.removedCards.map(cardKey));
  h.changes.cards = h.changes.cards.filter((c) => !gone.has(cardKey(c))).map((c) => fresh.get(cardKey(c)) ?? c);
  const flagged = new Set(ch.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
  const live = (key: string) => h.cards[key] !== undefined && h.cards[key].status !== 'suspended';
  const before = JSON.stringify(h.screens);
  h.screens = h.screens.flatMap((s, i) => {
    if (i <= at) return [s];
    const targets = s.targets.filter(live);
    return targets.length && !flagged.has(s.sentence.ref) ? [{ ...s, targets }] : [];
  });
  // 완료 후의 연습이 적은 하루 기록: 그 문장은 '더 하기'에서 빼고, 연습의 수치는 하루의 다음 사건이 지우지 않게 이어받는다
  const rec = (h as Partial<DayState>).record;
  if (ch.day && rec && ch.day.day === rec.day) {
    const used = [...new Set([...(rec.usedRefs ?? []), ...(ch.day.usedRefs ?? [])])];
    const merged = { ...rec, usedRefs: used.length ? used : rec.usedRefs, extra: ch.day.extra ?? rec.extra, reviewed: Math.max(rec.reviewed, ch.day.reviewed) };
    if (JSON.stringify(merged) !== JSON.stringify(rec)) {
      (h as Partial<DayState>).record = merged;
      touched = true;
    }
    const shown = new Set(h.screens.slice(0, at + 1).map((s) => s.sentence.ref));
    h.screens = h.screens.filter((s, i) => i <= at || shown.has(s.sentence.ref) || !(ch.day?.usedRefs ?? []).includes(s.sentence.ref));
  }
  if (!touched && JSON.stringify(h.screens) === before && JSON.stringify(h.changes.cards) === JSON.stringify(h0.changes.cards)) return null;
  return { next: h, ghosts };
}

/** 하루 도중에 남기거나 지운 북마크와 메모. 뜻을 거둘 수 있는 읽기 후보만 적는다(나머지는 하루와 상관없다) */
function withNoted(d: DayState, ch: Changes): DayState {
  const marks = ch.marks.filter((m) => d.cards[keyOf(m.itemId, 'read')]?.status === 'candidate');
  if (!marks.length) return d;
  const changed = new Set(marks.map((m) => m.itemId));
  return { ...d, noted: [...(d.noted ?? []).filter((id) => !changed.has(id)), ...notedIn(marks)] };
}

/** 진행 중인 하루에 접는다. seq와 화면 순서는 바뀌지 않는다. 북마크와 메모는 하루와 관계없다 */
export function applyToDay(d: DayState, ch: Changes): DayState {
  // 복습이 닫힌 후에는 남은 화면이 '더 하기'로만 나온다. 그때도 앞의 화면만 고친다
  const folded = withNoted(fold(d, ch, d.phase === 'review' ? d.screenAt : d.screenAt - 1)?.next ?? d, ch);
  // 하루 도중에 낱말 덱을 끄거나 지우면 남은 낱말 확인을 내지 않는다. 이미 모른다고 한 낱말은 그대로 복습에 들어온다
  const id = folded.check?.deck.id;
  const off = id !== undefined && ((ch.decks ?? []).some((x) => x.id === id && !x.on) || (ch.removedDecks ?? []).includes(id));
  if (!off) return folded;
  const next = structuredClone(folded);
  delete next.check;
  next.record.checkDone = true;
  if (next.phase === 'check') {
    next.seq++;
    settle(next);
  }
  return next;
}

/** 진행 중인 연습에 접는다 */
export function applyToPractice(p: PracticeState, ch: Changes): PracticeState {
  const r = fold(p, ch, p.at, p.outside);
  if (!r) return p;
  return { ...r.next, outside: r.ghosts, limit: Math.min(r.next.limit, r.next.screens.length) };
}
