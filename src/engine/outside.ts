import type { Card, Changes, DayState, LibEntry, LineFix, PracticeState } from './types.ts';
import { foldDrill, refreshTones } from './drills.ts';
import { foldQuiz } from './quizrun.ts';
import type { AnyPractice } from './types.ts';
import { foldFlash } from './flash.ts';
import { readJoin, readSplit } from './fixes.ts';
import { liveTargets, settle } from './lesson.ts';
import { cardKey, courseOf, keyOf, leftIds, lineRef, newProgress, notedIn, packItems } from './util.ts';
import { lineSentence, variantSentence } from './sentences.ts';
import { usablePack } from './plan.ts';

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
  for (const id of ch.erased ?? []) if (h.items[id]) { delete h.items[id]; touched = true; }
  // 합쳐지거나 기본형을 고쳐 다른 이름이 된 말, 숨긴 말(0.11.0): 카드 없이 묻던 것(연습의 복습 밖 항목)까지 남은 화면에서 뺀다
  for (const id of leftIds(ch)) for (const key of Object.keys(h.cards)) if (key.startsWith(`${id}|`) && h.cards[key]!.status !== 'suspended') { delete h.cards[key]; ghosts = ghosts.filter((k) => k !== key); touched = true; }
  // 밖에서 고친 항목과 문장(고치기, 새 자료): 하루가 든 사본을 바꾼다. 지금 화면도 고친 값으로 보인다
  for (const it of ch.items ?? []) {
    if (!h.items[it.id] || JSON.stringify(h.items[it.id]) === JSON.stringify(it)) continue;
    h.items[it.id] = it;
    touched = true;
  }
  const lines = new Map((ch.packs ?? []).filter((p) => p.source.type !== 'pasted').flatMap((p) => p.lines.map((l) => [lineRef(p.id, l.id), lineSentence(p, l)] as const)));
  for (const p of (ch.packs ?? []).filter((x) => x.source.type !== 'pasted')) {
    for (const it of packItems([p]).values()) if (h.items[it.id] && !it.by && JSON.stringify(h.items[it.id]) !== JSON.stringify(it)) { h.items[it.id] = it; touched = true; }
    const held = (h as Partial<DayState>).packs;
    if (held?.[p.id] && JSON.stringify(held[p.id]) !== JSON.stringify(p)) { held[p.id] = structuredClone(p); touched = true; }
  }
  const fixed = new Map((ch.variants ?? []).map((v) => [v.id, v]));
  if (fixed.size || lines.size) {
    h.screens = h.screens.map((sc) => {
      const v = fixed.get(sc.sentence.ref);
      // 합쳐진 단어의 예문은 화면에서 대화의 단어를 가리키고 있다: 다시 만들 때 그 자리의 항목을 그대로 둔다
      const next = v ? { ...variantSentence({ ...v, item: sc.sentence.spans[0]?.item ?? v.item }, sc.sentence.lang), ...(sc.sentence.own ? { own: sc.sentence.own } : {}) } : lines.get(sc.sentence.ref);
      if (!next) return sc;
      const sentence = { ...next, ...(sc.sentence.own && !next.own ? { own: sc.sentence.own } : {}) };
      if (JSON.stringify(sentence) === JSON.stringify(sc.sentence)) return sc;
      touched = true;
      return { ...sc, sentence };
    });
  }
  // 문장의 고침이 바뀌었으면(내 것 그대로, 버림) 그 문장을 든 화면이 아는 고침도 바꾼다
  for (const f of ch.flags) {
    const own = f.fix || f.of !== undefined ? { ...(f.fix ? { fix: f.fix } : {}), ...(f.of !== undefined ? { of: f.of } : {}) } : undefined;
    h.screens = h.screens.map((sc) => {
      if (sc.sentence.ref !== f.sentenceRef || JSON.stringify(sc.sentence.own) === JSON.stringify(own)) return sc;
      touched = true;
      const { own: _o, ...rest } = sc.sentence;
      return { ...sc, sentence: own ? { ...rest, own } : rest };
    });
  }
  // 직전 사건의 changes를 다시 써도 옛 사본이 덮지 않게 한다
  const fresh = new Map(ch.cards.map((c) => [cardKey(c), c]));
  const gone = new Set(ch.removedCards.map(cardKey));
  h.changes.cards = h.changes.cards.filter((c) => !gone.has(cardKey(c))).map((c) => fresh.get(cardKey(c)) ?? c);
  // 제외한 문장과 지운 문장(사용자가 더한 문장을 지움)은 남은 화면에서 뺀다
  const flagged = new Set([...ch.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef), ...(ch.removedVariants ?? [])]);
  // 밖에서(플래시카드, 빈칸) 오늘 답해 계산된 카드는 남은 화면에서 뺀다(0.10.0): 그 답이 오늘의 복습이다. 그대로 두면 같은 말을 또 묻고 둘째 답은 기록만 남는다
  const today = (h as { day?: number }).day;
  const answered = new Set(ch.cards.filter((c) => today !== undefined && c.status === 'active' && c.lastDay === today).map(cardKey));
  const live = (key: string) => h.cards[key] !== undefined && h.cards[key].status !== 'suspended' && !answered.has(key);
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
/**
 * 하루 도중에 글을 지움(4.6): 그 글의 단계와 '다음 글'을 하루에서 뺀다. 빼지 않으면 지운 글을 읽게 되고 뜻을 선택하는 순간 글이 다시 저장된다.
 * 읽고 있던 글이면 다음 단계로 넘어간다. 그날의 다음 글은 다시 정하지 않는다(다음 학습일에 나온다)
 */
function withoutPacks(d: DayState, ch: Changes): DayState {
  const removed = (ch.removedPacks ?? []).filter((id) => !d.gone?.includes(id));
  if (!removed.length) return d;
  const gone = removed.filter((id) => d.packs[id] || d.nextPack === id || d.stages.some((st) => st.pack === id));
  const next = structuredClone(d);
  next.gone = [...(next.gone ?? []), ...removed];
  // 지운 글에서 오늘 한 선택은 선 것으로 세지 않는다. 카드에 한 일은 남는다(그 말을 찾아본 것은 사실이다)
  if (next.acts) next.acts = next.acts.filter((a) => !removed.some((id) => a.ref.startsWith(`${id}/`)));
  // 글을 지울 때 저장소에 남긴 항목과 문장: 그 글의 문장에서 뜻을 열었다 되돌릴 때 지우지 않는다
  next.kept = [...(next.kept ?? []), ...(ch.items ?? []).map((it) => it.id), ...(ch.variants ?? []).map((v) => v.id)];
  if (next.unread) {
    next.unread = next.unread.filter((id) => !removed.includes(id));
    next.packLeft = next.unread.length;
  }
  if (!gone.length) return next;
  const here = next.phase === 'lesson' && next.stageAt >= 0 && gone.includes(next.stages[next.stageAt]!.pack);
  for (const id of gone) {
    delete next.packs[id];
    delete next.progress[id];
    delete next.doneBy?.[id];
    if (next.nextPack === id) {
      next.nextPack = null;
      if (!next.unread) next.packLeft = Math.max(0, next.packLeft - 1);
    }
  }
  next.touched = next.touched.filter((id) => !gone.includes(id));
  if (next.read) next.read = next.read.filter((r) => !gone.includes(r.packId));
  next.changes.progress = next.changes.progress.filter((p) => !gone.includes(p.packId));
  if (next.changes.packs) next.changes.packs = next.changes.packs.filter((p) => !gone.includes(p.id));
  if (here) {
    next.stageAt = -1;
    next.seq++;
    settle(next);
  }
  return next;
}

/**
 * 읽는 날에 아직 아무 글도 읽지 않았고 읽을 새 글도 없을 때 넣은 글은 오늘의 글이 된다(4.6).
 * 잘못 넣은 글을 지우고 다시 넣은 날, 글 없이 시작한 날에 다음 학습일까지 기다리지 않게 한다.
 * 그 때문에 닫혔던 하루는 다시 열린다: 읽은 것도 판정한 것도 지우지 않고, 글을 읽으면 다시 완료가 된다
 */
function withNewText(d0: DayState, ch: Changes): DayState {
  // 글이 하나도 없어 과정 없이 시작한 날에 넣은 첫 글은 그날의 과정이 된다
  const course = d0.course ?? (ch.packs ?? []).filter((p) => p.kind === 'reading' && usablePack(p)).map(courseOf)[0] ?? null;
  if (!course?.endsWith('.reading')) return d0;
  const fresh = (ch.packs ?? [])
    // 새 글: 하루를 시작할 때 없던 글이다. 있던 글도 변경에 실려 온다(단어 넣기가 줄에 건 자리, 앱을 열 때의 손질): 하루가 싣지 않았다는 것만으로 새 글로 보면
    // 다 읽은 글이 오늘의 글이 되어 그 진행(읽은 속도, 시작한 날)이 지워진다. 가진 글의 목록이 없는 옛 하루(0.7.0까지)에는 새 글을 다음 학습일로 둔다
    .filter((p) => courseOf(p) === course && usablePack(p) && !d0.packs[p.id] && !d0.unread?.includes(p.id) && d0.had !== undefined && !d0.had.includes(p.id) && !d0.gone?.includes(p.id))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1));
  if (!fresh.length) return d0;
  // 읽지 않은 글의 수는 언제나 맞춘다(영수증의 '다음 학습')
  const d = structuredClone(d0);
  d.unread = [...(d.unread ?? []), ...fresh.map((p) => p.id)];
  // 새 글에 걸린 단어는 그 글이 가리키고 있다: 오늘의 선택을 거두어도 그 항목을 지우지 않는다
  d.kept = [...new Set([...(d.kept ?? []), ...fresh.flatMap((p) => p.lines.flatMap((l) => l.spans.map((sp) => sp.item)))])];
  d.packLeft = d0.unread ? d.unread.length : d0.packLeft + fresh.length;
  // 오늘의 글이 되는 때: 아직 새 글을 읽지 않았고 읽을 글도 없다. 복습을 하다 멈춘 날은 멈춘 자리 그대로 둔다(그 글은 다음 학습일에 온다: 이어 하는 하루는 새 글을 시작하지 않는다)
  const stopped = d.phase === 'done' && !d.record.done;
  if (d.more || d.nextPack || stopped || d.read?.some((r) => !r.again) || Object.values(d.progress).some((p) => p.status === 'active')) return d;
  const pack = fresh[0]!;
  if (d.course === null) {
    d.course = course;
    d.record.course = course;
    // 부분으로 연 하루: 차례로 하는 하루면 오늘의 글이 된 과정을 할 부분에 넣는다(내 조합이 뺀 것이 아니면)
    if (course && d.parts && !d.parts.only && !d.parts.mix && !d.parts.order.includes(`text:${course}`)) d.parts = { ...d.parts, order: [...d.parts.order, `text:${course}`] };
  }
  // 닫혔던 하루가 이 글로 다시 열린다: 그 과정은 오늘 마친 부분이 아니다
  if (course && d.record.parts?.includes(`text:${course}`) && !d.read?.length) {
    d.record.parts = d.record.parts.filter((x) => x !== `text:${course}`);
    if (d.parts) d.parts = { ...d.parts, done: d.record.parts };
  }
  d.packs[pack.id] = structuredClone(pack);
  d.progress[pack.id] = newProgress(pack.id);
  d.nextPack = pack.id;
  if (d.phase === 'done' || d.phase === 'lesson') {
    if (d.phase === 'done') {
      d.phase = 'lesson';
      d.record.done = false;
    }
    d.seq++;
    settle(d);
    d.changes.day = d.record;
  }
  return d;
}

/** 쓰던 글의 옮김(tidyTexts)이 밖에서 저장됐다: 하루가 든 그 글의 사본에서도 항목과 예문을 비운다. 줄과 걸린 자리는 하루의 것이 그대로다 */
function withTidied(d: DayState, ch: Changes): DayState {
  const ids = (ch.packs ?? []).filter((p) => p.source.type === 'pasted' && !p.items.length && d.packs[p.id] && (d.packs[p.id]!.items.length || d.packs[p.id]!.variants?.length)).map((p) => p.id);
  if (!ids.length) return d;
  const packs = { ...d.packs };
  for (const id of ids) {
    const { variants: _v, ...rest } = packs[id]!;
    packs[id] = { ...rest, items: [] };
  }
  return { ...d, packs };
}

/**
 * 낱말 확인이 든 행(아직 올라오지 않은 자료실의 행)의 뜻·읽기·예문을 밖에서 고치거나 고침을 버렸다: 그 행을 다시 맞춘다.
 * 보이는 화면이 바로 고친 것이 되고, 누른 뒤에 올라오는 항목과 예문도 고친 것이다. 버린 칸은 적어 둔 자료의 값(old)으로 돌아간다
 */
function withFeedFixes(d: DayState, ch: Changes): DayState {
  const k = d.check;
  if (!k || (!ch.marks.length && !ch.flags.length)) return d;
  const fixes = { ...k.fixes };
  let touched = false;
  const value = (key: string, now: LineFix | undefined, field: keyof LineFix): string | undefined => now?.[field]?.v ?? fixes[key]?.[field]?.old;
  const remake = (e: LibEntry): LibEntry => {
    let next = e;
    const m = ch.marks.find((x) => x.itemId === e.id);
    if (m) {
      const [ko, read] = [value(e.id, m.fix, 'ko'), value(e.id, m.fix, 'read')];
      if ((ko !== undefined && ko !== e.ko) || (read !== undefined && read !== (e.read ?? ''))) next = { ...next, ...(ko !== undefined ? { ko } : {}), ...(read !== undefined ? { read } : {}) };
    }
    const ex = next.ex.map((x, i) => {
      const ref = `v:${e.id}:${i + 1}`;
      const f = ch.flags.find((y) => y.sentenceRef === ref);
      if (!f) return x;
      const [text, ko, read] = [value(ref, f.fix, 'text'), value(ref, f.fix, 'ko'), value(ref, f.fix, 'read')];
      let y = x;
      if (text !== undefined && text !== y.text) { const { at: _a, seg: _s, read: _r, ...rest } = y; y = { ...rest, text }; }
      if (ko !== undefined && ko !== (y.ko ?? '')) y = { ...y, ko };
      if (read !== undefined && y.read && readJoin(y.read) !== read && readSplit(read).length === y.read.length) y = { ...y, read: readSplit(read) };
      return y;
    });
    if (ex.some((x, i) => x !== next.ex[i])) next = { ...next, ex };
    if (next !== e) touched = true;
    return next;
  };
  const feed = k.feed.map(remake);
  const twins = k.twins ? Object.fromEntries(Object.entries(k.twins).map(([id, list]) => [id, list.map(remake)])) : undefined;
  for (const m of ch.marks) if (m.fix) fixes[m.itemId] = m.fix; else delete fixes[m.itemId];
  for (const f of ch.flags) if (f.fix) fixes[f.sentenceRef] = f.fix; else delete fixes[f.sentenceRef];
  return touched ? { ...d, check: { ...k, feed, ...(twins ? { twins } : {}), fixes } } : d;
}

/** 밖에서 글의 줄에 단어를 걸었다(단어 넣기): 하루가 든 그 글의 줄에도 건다. 하루의 줄을 통째로 바꾸지 않는다(오늘 선택해 건 자리가 있다) */
function withPlaces(d: DayState, ch: Changes): DayState {
  const mine = (ch.packs ?? []).filter((p) => p.source.type === 'pasted' && d.packs[p.id]);
  if (!mine.length && !ch.progress.length) return d;
  let next: DayState | null = null;
  for (const p of mine) for (const l of p.lines) for (const sp of l.spans) {
    const line = (next ?? d).packs[p.id]!.lines.find((x) => x.id === l.id);
    if (!line || line.spans.some((x) => x.item === sp.item && x.r.join() === sp.r.join())) continue;
    next ??= structuredClone(d);
    next.packs[p.id]!.lines.find((x) => x.id === l.id)!.spans.push(sp);
  }
  // 답을 넣어 거둔 '뜻 없는 표시'는 하루가 든 진행에서도 거둔다(다음 저장이 되살리지 않게). 하루의 다른 칸은 그대로다
  for (const p of ch.progress) {
    const mine = (next ?? d).progress[p.packId];
    if (!mine?.unknown?.length || !mine.unknown.some((u) => !(p.unknown ?? []).some((x) => x.line === u.line && x.r[0] === u.r[0]))) continue;
    next ??= structuredClone(d);
    const own = next.progress[p.packId]!;
    own.unknown = own.unknown!.filter((u) => (p.unknown ?? []).some((x) => x.line === u.line && x.r[0] === u.r[0]));
  }
  return next ?? d;
}

/** 하루의 끝의 성조: 그 단어의 읽기를 밖에서 고쳤으면 아직 열린 문제는 고친 읽기로 채점한다 */
function withTones(d: DayState, ch: Changes): DayState {
  const t = d.tones;
  const drills = t ? refreshTones(t.drills, t.at, ch) : null;
  return t && drills ? { ...d, tones: { ...t, drills } } : d;
}

export function applyToDay(d0: DayState, ch: Changes): DayState {
  const d = withTones(withPlaces(withFeedFixes(withTidied(d0, ch), ch), ch), ch);
  // 복습이 닫힌 후에는 남은 화면이 '더 하기'로만 나온다. 그때도 앞의 화면만 고친다
  const folded = withNewText(withoutPacks(withNoted(fold(d, ch, d.phase === 'review' ? d.screenAt : d.screenAt - 1)?.next ?? d, ch), ch), ch);
  // 하루 도중에 낱말 덱을 끄거나 지우면 남은 낱말 확인을 내지 않는다. 이미 모른다고 한 낱말은 그대로 복습에 들어온다
  const id = folded.check?.deck.id;
  const off = id !== undefined && ((ch.decks ?? []).some((x) => x.id === id && !x.on) || (ch.removedDecks ?? []).includes(id));
  if (!off) {
    // 서 있던 복습 화면의 말을 밖에서 모두 답했으면 다음 화면으로 간다
    // (사용자가 뺀 말로 빈 화면은 전처럼 그 자리에 둔다: 보던 화면이다)
    const here = folded.screens[folded.screenAt]?.targets ?? [];
    const answered = here.some((k) => folded.cards[k]?.status === 'active' && folded.cards[k]!.lastDay === folded.day);
    if (folded.phase !== 'review' || folded === d0 || !answered || liveTargets(folded, folded.screenAt).length) return folded;
    const moved = structuredClone(folded);
    moved.seq++;
    settle(moved);
    return moved;
  }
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
export function applyToPractice<T extends AnyPractice>(p0: T, ch: Changes): T {
  if (p0.kind === 'flash') return foldFlash(p0, ch) as T;
  if (p0.kind === 'quiz') return foldQuiz(p0, ch) as T;
  // 채점하는 연습(0.8.0)도 같은 자리에 있다: 화면이 아니라 문제를 들고 있어 따로 접는다
  if ('drills' in p0) return foldDrill(p0, ch) as T;
  // 하루가 열린 채 하는 연습(0.9.0): 하루가 쓴 하루 기록을 받는다. 받지 않으면 연습이 든 옛 사본이 하루의 수(쓴 시간, 복습한 수, 마친 부분)를 덮는다
  const day = ch.day && ch.day.day === p0.record.day && ch.day !== p0.record ? ch.day : null;
  const p: PracticeState = day ? { ...p0, record: { ...day, reviewed: Math.max(day.reviewed, p0.record.reviewed), ...(p0.record.extra ?? day.extra ? { extra: (p0.record.extra?.screens ?? 0) >= (day.extra?.screens ?? 0) ? p0.record.extra! : day.extra! } : {}), ...(p0.record.usedRefs ?? day.usedRefs ? { usedRefs: [...new Set([...(day.usedRefs ?? []), ...(p0.record.usedRefs ?? [])])] } : {}) } } : p0;
  const r = fold(p, ch.day ? { ...ch, day: null } : ch, p.at, p.outside);
  if (!r) return p as T;
  return { ...r.next, outside: r.ghosts, limit: Math.min(r.next.limit, r.next.screens.length) } as T;
}
