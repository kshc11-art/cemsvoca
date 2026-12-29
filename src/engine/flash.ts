// 0.9.0 플래시카드: 앞은 단어나 뜻, 누르면 뒤(뜻, 예문, 소리). 연습과 같은 자리에 저장하는 셋째 종류다
import type { Card, Changes, Clock, DeckQuery, Filter, Flash, FlashDir, FlashState, Grade, Item, NextDays, LibEntry, LogEntry, PlannedScreen, Round, Row, Select, Snapshot } from './types.ts';
import { APP, PARAMS, REVIEW_STEP_MAX_SECS } from './constants.ts';
import { ymd } from './day.ts';
import { dueAfter, grade, isDue, nextDay } from './memory.ts';
import { blankRecord, cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { selection } from './notebook.ts';
import { buildIndex, variantSentence, best } from './sentences.ts';
import { libCandidate, naturalDir, promote } from './decks.ts';
import { holdsOnMiss, log, putCard, reviewGrade } from './grading.ts';
import { koByLemma, usesOf } from './uses.ts';
import { prefsOf, seedOf, shuffled } from './prefs.ts';
import { ordered } from './sorts.ts';
import { keyOf, leftIds } from './util.ts';
import { selectFilter } from './parts.ts';

/** 만난 단어 가운데 플래시카드가 되는 것: 뒤에 보일 예문이 있고, 사용자가 복습에서 빼지 않았고, 대만에서 쓰지 않는 말로 적지 않은 것. 기한인 것, 약한 것이 먼저 */
function met(s: Snapshot, recent: LogEntry[], sel: Select, day: number, seed = 0): { flash: Flash; item: Item }[] {
  const f: Filter = selectFilter(sel);
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const out = new Set([...s.cards.filter((k) => k.status === 'suspended').map((k) => k.itemId), ...s.marks.filter((m) => m.attrs?.tw?.by === 'user').map((m) => m.itemId)]);
  const rank = { due: 0, weak: 1, waiting: 2, learning: 3, none: 4, stable: 5, held: 6, empty: 7 };
  const active = new Set(s.cards.filter((k) => k.status === 'active').map((k) => keyOf(k.itemId, k.dir)));
  const koOf = koByLemma(s.items);
  const urgent = selection(s, recent, f, day).rows
    .filter((r) => !r.item.name && !out.has(r.item.id))
    .sort((a, b) => rank[a.status] - rank[b.status] || a.metDay - b.metDay || (a.item.id < b.item.id ? -1 : 1));
  // 한 판의 차례(0.11.0): 설정의 순서. 무작위는 최근 7일에 낸 것을 뒤로 보낸다
  const pr = prefsOf(s.settings);
  const lately = new Set(recent.filter((e) => e.src !== 'lookup' && e.src !== 'undo').map((e) => e.itemId));
  return ordered(urgent, pr.order.practice, seed, { weak: (r) => Number(r.status === 'weak') + (r.reps ? (r.miss ?? 0) / r.reps : 0), added: (r) => r.metDay, recent: (r) => lately.has(r.item.id), ...(pr.recentFirst ? { first: (r: Row) => day - r.metDay < 30 } : {}) })
    .flatMap((r) => {
      const sen = best(index.byItem[r.item.id] ?? []);
      const lang = r.item.lang ?? sen?.lang;
      if (!sen || !lang) return [];
      const span = sen.spans.find((sp) => sp.item === r.item.id);
      // 앞면은 그 답이 적힐 카드의 방향을 따른다(0.10.0): 듣기 카드의 단어는 소리가 앞이다. 카드가 없으면 글자
      const card = active.has(keyOf(r.item.id, naturalDir(lang))) ? naturalDir(lang) : undefined;
      return [{ item: r.item, flash: { itemId: r.item.id, lang, word: r.item.lemma, ...(r.item.read ? { read: r.item.read } : {}), ko: r.item.ko, sentence: { ref: sen.ref, text: sen.text, ko: sen.ko, ...(sen.read ? { read: sen.read } : {}), r: span?.r ?? [] }, front: card === 'listen' ? 'sound' as const : 'word' as const, uses: usesOf(r.item, lang, koOf), ...(card ? { card } : {}) } }];
    });
}

/** 낱말 파일의 행을 한 장으로. 쓸 예문이 없으면 null */
function fresh(e: LibEntry, day: number, out: Set<string>): Flash | null {
  const v = best(promote(e, '', day).variants.filter((x) => !out.has(x.id)));
  if (!v) return null;
  const sen = variantSentence(v, e.lang);
  return { itemId: e.id, lang: e.lang, word: e.lemma, ...(e.read ? { read: e.read } : {}), ko: e.ko, sentence: { ref: sen.ref, text: sen.text, ko: sen.ko, ...(sen.read ? { read: sen.read } : {}), r: v.r }, fresh: true, front: 'word', uses: usesOf(e, e.lang) };
}

/** 그 대상이 주는 장의 수(만난 단어). 아직 만나지 않은 단어의 수는 저장 층이 센다 */
export function flashCount(s: Snapshot, recent: LogEntry[], sel: Select, c: Clock): number {
  return sel.fresh ? 0 : met(s, recent, sel, todayOf(s, c)).length;
}

/**
 * 아직 만나지 않은 단어를 읽어 올 조건(sel.fresh일 때만): 덱을 골랐으면 그 덱의 조건과 순서, 아니면 그 언어의 낱말 파일 전체. group이 있으면 저장 층이 groupOf로 거른다.
 * 알았음이라 한 단어는 만난 단어가 되어(단어 확인과 같다) 다음 판에 오지 않고, 몰랐음이라 하고 복습에 넣지 않은 단어는 만나지 않은 채여서 다음 판의 앞에 다시 온다
 */
export function flashWant(s: Snapshot, sel: Select, size: Round): { query: DeckQuery; deck: string | null; n: number; group?: Select['group'] } | null {
  if (!sel.fresh) return null;
  const deck = sel.deck === undefined ? undefined : (s.decks ?? []).find((d) => d.id === sel.deck && d.query);
  return { query: deck?.query ?? { lang: sel.lang }, deck: deck?.id ?? null, n: size, ...(sel.group?.length ? { group: sel.group } : {}) };
}

function open(s: Snapshot, flash: Flash[], items: Record<string, Item>, rows: Record<string, LibEntry>, dir: FlashDir, c: Clock): FlashState {
  const day = todayOf(s, c);
  const ids = new Set(flash.map((x) => x.itemId));
  // 그 단어들의 카드를 모두 싣는다: 카드가 있는지(복습에 넣을 수 있는지)와 기한인지를 판이 안다
  const cards = Object.fromEntries(s.cards.filter((k) => ids.has(k.itemId)).map((k) => [keyOf(k.itemId, k.dir), cardsOn({ ...s, cards: [k] }, day)[0] ?? k]));
  return { v: 1, kind: 'flash', dir, day, seq: 0, lastMs: c.ms, logBase: c.ms, logN: 0, secs: 0, flash, at: 0, known: [], cards, items, fresh: rows, added: [], record: s.days.find((r) => r.day === day) ?? blankRecord(day), changes: emptyChanges() };
}

/** 한 판. 만난 단어는 sel의 조건으로, sel.fresh면 rows(저장 층이 flashWant로 읽은 행)에서. 만들 것이 없으면 null */
export function startFlash(s: Snapshot, recent: LogEntry[], sel: Select, o: { size: Round; dir: FlashDir | 'mixed' }, rows: LibEntry[], c: Clock): FlashState | null {
  const day = todayOf(s, c);
  if (sel.fresh) {
    const have = new Set(s.items.map((it) => it.id));
    const out = new Set(s.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
    const list = rows.filter((e) => !have.has(e.id)).flatMap((e) => { const x = fresh(e, day, out); return x ? [{ e, x }] : []; }).slice(0, o.size);
    return list.length ? open(s, sided(list.map((y) => y.x), o.dir, c.ms), {}, Object.fromEntries(list.map((y) => [y.e.id, y.e])), o.dir === 'mixed' ? 'toKo' : o.dir, c) : null;
  }
  const list = met(s, recent, sel, day, seedOf(`flash:${c.ms}`)).slice(0, o.size);
  return list.length ? open(s, sided(list.map((y) => y.flash), o.dir, c.ms), Object.fromEntries(list.map((y) => [y.item.id, y.item])), {}, o.dir === 'mixed' ? 'toKo' : o.dir, c) : null;
}

/** 방향 섞기(0.11.0): 장마다 방향을 씨앗으로 정해 적는다(절반씩). 장에 방향이 적혀 있으면 판의 방향보다 먼저다 */
function sided(flash: Flash[], dir: FlashDir | 'mixed', seed: number): Flash[] {
  if (dir !== 'mixed') return flash;
  const order = shuffled(flash.map((_, i) => i), seedOf(`dir:${seed}`));
  return flash.map((x, i) => ({ ...x, dir: order.indexOf(i) % 2 ? 'fromKo' as const : 'toKo' as const }));
}

export const flashOf = (p: FlashState): Flash | null => p.flash[p.at] ?? null;

const activeCard = (p: FlashState, itemId: string, dir: Card['dir']): Card | undefined => { const k = p.cards[keyOf(itemId, dir)]; return k?.status === 'active' ? k : undefined; };

/**
 * 그 답이 적힐 카드와 등급(0.10.0). 단어 → 뜻: 그 말의 읽기·듣기 카드. 뜻 → 단어: 맞혔으면 말하기 카드에 그 등급, 읽기·듣기 카드에 '알았음'
 * (더 어려운 일을 해냈다), 못 했으면 말하기 카드가 있을 때만 '몰랐음'(말하지 못한 것이 알아듣지 못한 것은 아니다). 카드가 없으면 빈 줄이고 기록만 남는다
 */
function targetsOf(p: FlashState, x: Flash, g: Grade): { card: Card; g: Grade }[] {
  const nat = activeCard(p, x.itemId, naturalDir(x.lang));
  if ((x.dir ?? p.dir) === 'toKo') return nat ? [{ card: nat, g }] : [];
  const say = activeCard(p, x.itemId, 'produce');
  return [...(say ? [{ card: say, g }] : []), ...(nat && g > 1 ? [{ card: nat, g: 3 as Grade }] : [])];
}

/** 지금 장의 단추 넷에 보일 날: 그 답이 적힐 첫 카드의 것. 카드가 없으면 모두 null이고 moves가 거짓이다 */
export function flashNext(p: FlashState): NextDays {
  const x = flashOf(p);
  const k = x && !x.fresh ? targetsOf(p, x, 3)[0]?.card : undefined;
  if (!k) return { 1: null, 2: null, 3: null, 4: null, held: false, moves: false };
  const held = holdsOnMiss(k, isDue(k, p.day));
  const say = (x!.dir ?? p.dir) === 'toKo' || k.dir === 'produce';
  const day = (g: Grade) => dueAfter(k, say ? g : 3, p.day, 'half');
  return { 1: !say || held ? null : dueAfter(k, 1, p.day, 'half'), 2: day(2), 3: day(3), 4: day(4), held: say && held, moves: grade(k, 3, p.day, 'half').changed };
}

function flashLog(p: FlashState, c: Clock, x: Flash, ok: boolean | null, undoes?: string, g?: Grade): string {
  p.changes.log.push({
    id: `${p.day}:${p.logBase}:${++p.logN}`, ts: c.ms, day: p.day, ymd: ymd(p.day), tz: c.tz, itemId: x.itemId, dir: naturalDir(x.lang), kind: p.items[x.itemId]?.kind ?? p.fresh[x.itemId]?.kind ?? 'word',
    ...(ok === null ? { src: 'undo' as const, undoes } : { src: 'drill' as const, drill: { kind: 'flash' as const, ok, ...(g !== undefined ? { g } : {}) } }), changed: false, first: false, sentenceRef: x.sentence.ref, app: APP, params: PARAMS,
  });
  return `${p.day}:${p.logBase}:${p.logN}`;
}

/**
 * 답하기(0.10.0): 답은 복습이다. 기한인 카드는 그날의 복습이 되고(복습이 다시 묻지 않는다), 기한 전의 맞힘은 간격의 절반이 지났으면 계산하고 아니면 기록만 남는다.
 * 몰랐음은 언제든 계산한다(쉬게 하는 수에는 기한인 카드의 것만 센다). 같은 날의 둘째 답은 기록만이다. saw: 소리가 앞면인 장에서 글자를 먼저 봤으면 알았음과 쉬움이 어려움이 된다.
 * 만나지 않은 단어를 맞혔으면 만난 단어가 된다(항목과 예문만 올라오고 카드는 없다: 단어 확인의 알았음과 같다)
 */
export function answerFlash(p0: FlashState, asked: Grade, c: Clock, o: { saw?: boolean; revealMs?: number } = {}): FlashState {
  const x = flashOf(p0);
  if (!x) return p0;
  const p: FlashState = structuredClone(p0);
  p.changes = emptyChanges();
  delete p.undo;
  const g: Grade = o.saw && asked >= 3 ? 2 : asked;
  const known = g > 1;
  p.known.push(known);
  p.grades = [...(p.grades ?? []), g];
  if (known && x.fresh && p.fresh[x.itemId]) {
    const up = promote(p.fresh[x.itemId]!, '', p.day);
    p.changes.items = [up.item];
    p.changes.variants = up.variants;
  }
  const targets = x.fresh ? [] : targetsOf(p, x, g);
  let moved = false;
  for (const t of targets) {
    const key = keyOf(t.card.itemId, t.card.dir);
    const due = isDue(t.card, p.day);
    const screen: PlannedScreen = { id: `f${p.day}-${p.logBase}-${p.at}`, dir: t.card.dir, sentence: { ref: x.sentence.ref, lang: x.lang, text: x.sentence.text, ko: x.sentence.ko, spans: [{ item: x.itemId, r: x.sentence.r }], variant: false }, targets: [key], hinted: false, est: 0 };
    const r = reviewGrade(p, c, key, t.g, screen, 0, { due, ...(o.revealMs !== undefined ? { revealMs: o.revealMs } : {}) }, { src: 'practice', countMiss: due, show: false, early: 'half', how: 'button' });
    p.lastLog = `${p.day}:${p.logBase}:${p.logN}`;
    (p.undo ??= {})[key] = { before: t.card, after: p.cards[key]!, log: p.lastLog };
    if (r.changed) { moved = true; if (due) p.cleared = (p.cleared ?? 0) + 1; }
  }
  if (!targets.length) p.lastLog = flashLog(p, c, x, known, undefined, g);
  p.moved = [...(p.moved ?? []), moved];
  p.at++;
  p.seq++;
  p.secs += Math.min(REVIEW_STEP_MAX_SECS, Math.max(0, (c.ms - p.lastMs) / 1000));
  p.lastMs = c.ms;
  return p;
}

/** 판의 끝에 보일 것: 오늘 남은 복습(이 판의 앞과 뒤), 장마다의 등급과 다음에 묻는 날. s는 이 판의 변경을 저장한 뒤의 것이다 */
export function flashEnd(s: Snapshot, p: FlashState, _c: Clock): { left: { before: number; after: number }; cards: { itemId: string; word: string; grade: Grade; next: number | null; moved: boolean }[] } {
  const after = cardsOn(s, p.day).filter((k) => isDue(k, p.day)).length;
  const cards = p.flash.slice(0, p.at).map((x, i) => {
    const k = activeCard(p, x.itemId, naturalDir(x.lang)) ?? activeCard(p, x.itemId, 'produce');
    return { itemId: x.itemId, word: x.word, grade: p.grades?.[i] ?? ((p.known[i] ? 3 : 1) as Grade), next: k ? nextDay(k) ?? null : null, moved: p.moved?.[i] ?? false };
  });
  return { left: { before: after + (p.cleared ?? 0), after }, cards };
}

/** 마지막 답을 거둔다(다음 답 전까지): 그 장을 다시 낸다. 움직인 카드는 전의 모습으로, 올라온 단어는 다시 내려간다 */
export function backFlash(p0: FlashState, c: Clock): FlashState {
  if (!p0.lastLog || p0.at < 1) return p0;
  const p: FlashState = structuredClone(p0);
  p.changes = emptyChanges();
  p.at--;
  const known = p.known.pop();
  p.grades = (p.grades ?? []).slice(0, p.at);
  p.moved = (p.moved ?? []).slice(0, p.at);
  const x = p.flash[p.at]!;
  const undone = Object.entries(p.undo ?? {});
  for (const [key, u] of undone) {
    if (JSON.stringify(p.cards[key]) !== JSON.stringify(u.after) || !u.before) continue;
    const changed = JSON.stringify(u.after) !== JSON.stringify(u.before);
    if (changed && u.before.s !== u.after.s && isDue(u.before, p.day)) p.cleared = Math.max(0, (p.cleared ?? 0) - 1);
    log(p, c, u.after, u.before, 'undo', undefined, changed, { undoes: u.log });
    if (changed) putCard(p, u.before);
  }
  if (known && x.fresh && !p.added.includes(x.itemId)) {
    const up = promote(p.fresh[x.itemId]!, '', p.day);
    p.changes.removedItems = [up.item.id];
    p.changes.removedVariants = up.variants.map((v) => v.id);
  }
  if (!undone.length) flashLog(p, c, x, null, p.lastLog);
  delete p.lastLog;
  delete p.undo;
  p.seq++;
  p.lastMs = c.ms;
  return p;
}

const hasCard = (p: FlashState, itemId: string): boolean => Object.values(p.cards).some((k) => k.itemId === itemId);

/** 판이 끝난 뒤: 아직 복습에 없는 '몰랐음' 단어 */
export function flashMissed(p: FlashState): { itemId: string; word: string; ko: string }[] {
  return p.flash.filter((x, i) => p.known[i] === false && !hasCard(p, x.itemId) && !p.added.includes(x.itemId)).map((x) => ({ itemId: x.itemId, word: x.word, ko: x.ko }));
}

/** [복습에 넣기]: 직접 넣은 후보가 된다(처음 문장은 그 장의 예문). 만나지 않은 단어는 이때 처음 저장소에 온다. 하루 20개와 '복습에서만 카드가 된다'는 그대로다 */
export function flashAdd(p0: FlashState, ids: string[], c: Clock): FlashState {
  const want = new Set(ids);
  const list = flashMissed(p0).filter((x) => want.has(x.itemId));
  if (!list.length) return p0;
  const p: FlashState = structuredClone(p0);
  p.changes = emptyChanges();
  for (const m of list) {
    const x = p.flash.find((y) => y.itemId === m.itemId)!;
    if (x.fresh) {
      const up = promote(p.fresh[x.itemId]!, '', p.day);
      (p.changes.items ??= []).push(up.item);
      (p.changes.variants ??= []).push(...up.variants);
      p.items[x.itemId] = up.item;
    }
    putCard(p, libCandidate(x.itemId, naturalDir(x.lang), p.day, x.sentence.ref));
    p.added.push(x.itemId);
  }
  p.seq++;
  p.lastMs = c.ms;
  return p;
}

/** 몰랐음이라 한 장만으로 새 판. 없으면 null */
export function flashAgain(p: FlashState, c: Clock): FlashState | null {
  const flash = p.flash.filter((_, i) => p.known[i] === false);
  if (!flash.length || p.at < p.flash.length) return null;
  return { ...structuredClone(p), seq: 0, lastMs: c.ms, logBase: c.ms, logN: 0, secs: 0, flash, at: 0, known: [], changes: emptyChanges(), lastLog: undefined, undo: undefined } as FlashState;
}

/** 밖의 변경을 진행 중인 판에 접는다(applyToPractice가 부른다): 카드, 고친 뜻과 읽기, 뺀 단어와 지운 단어 */
export function foldFlash(p0: FlashState, ch: Changes): FlashState {
  const p: FlashState = structuredClone(p0);
  const mine = new Set(p.flash.map((x) => x.itemId));
  let touched = false;
  for (const k of ch.cards) if (mine.has(k.itemId) && JSON.stringify(p.cards[keyOf(k.itemId, k.dir)]) !== JSON.stringify(k)) { p.cards[keyOf(k.itemId, k.dir)] = k; touched = true; }
  for (const k of ch.removedCards) if (p.cards[keyOf(k.itemId, k.dir)]) { delete p.cards[keyOf(k.itemId, k.dir)]; touched = true; }
  const fresh = new Map(ch.cards.map((k) => [keyOf(k.itemId, k.dir), k]));
  const goneCards = new Set(ch.removedCards.map((k) => keyOf(k.itemId, k.dir)));
  p.changes.cards = p.changes.cards.filter((k) => !goneCards.has(keyOf(k.itemId, k.dir))).map((k) => fresh.get(keyOf(k.itemId, k.dir)) ?? k);
  for (const it of [...(ch.items ?? []), ...(ch.packs ?? []).flatMap((pk) => pk.items)]) {
    if (!mine.has(it.id)) continue;
    if (p.items[it.id] && JSON.stringify(p.items[it.id]) !== JSON.stringify(it)) { p.items[it.id] = it; touched = true; }
    p.flash = p.flash.map((x) => (x.itemId === it.id && (x.ko !== it.ko || (it.read !== undefined && x.read !== it.read)) ? (touched = true, { ...x, ko: it.ko, ...(it.read !== undefined ? { read: it.read } : {}) }) : x));
  }
  // 아직 넘기지 않은 장에서 뺄 것: 사용자가 뺀 단어, 지운 단어, 제외하거나 지운 문장
  const out = new Set([...ch.cards.filter((k) => k.status === 'suspended' && k.heldBy === 'user').map((k) => k.itemId), ...(ch.erased ?? []), ...(ch.removedItems ?? []).filter((id) => !p.fresh[id]), ...leftIds(ch)]);
  const offRefs = new Set([...ch.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef), ...(ch.removedVariants ?? [])]);
  const keep = p.flash.map((x, i) => i < p.at || (!out.has(x.itemId) && (!offRefs.has(x.sentence.ref) || x.fresh === true)));
  if (keep.includes(false)) {
    p.flash = p.flash.filter((_, i) => keep[i]);
    touched = true;
  }
  for (const id of ch.erased ?? []) if (p.items[id]) { delete p.items[id]; touched = true; }
  return touched ? p : p0;
}
