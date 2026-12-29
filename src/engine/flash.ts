// 0.9.0 플래시카드: 앞은 단어나 뜻, 누르면 뒤(뜻, 예문, 소리). 연습과 같은 자리에 저장하는 셋째 종류다
import type { Changes, Clock, DeckQuery, Filter, Flash, FlashDir, FlashState, Grade, Item, NextDays, LibEntry, LogEntry, PlannedScreen, Round, Select, Snapshot } from './types.ts';
import { APP, PARAMS, REVIEW_STEP_MAX_SECS } from './constants.ts';
import { ymd } from './day.ts';
import { isDue } from './memory.ts';
import { blankRecord, cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { selection } from './notebook.ts';
import { buildIndex, variantSentence } from './sentences.ts';
import { libCandidate, naturalDir, promote } from './decks.ts';
import { log, putCard, reviewGrade } from './grading.ts';
import { keyOf } from './util.ts';
import { selectFilter } from './parts.ts';

/** 만난 단어 가운데 플래시카드가 되는 것: 뒤에 보일 예문이 있고, 사용자가 복습에서 빼지 않았고, 대만에서 쓰지 않는 말로 적지 않은 것. 기한인 것, 약한 것이 먼저 */
function met(s: Snapshot, recent: LogEntry[], sel: Select, day: number): { flash: Flash; item: Item }[] {
  const f: Filter = selectFilter(sel);
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const out = new Set([...s.cards.filter((k) => k.status === 'suspended').map((k) => k.itemId), ...s.marks.filter((m) => m.attrs?.tw?.by === 'user').map((m) => m.itemId)]);
  const rank = { due: 0, weak: 1, waiting: 2, learning: 3, none: 4, stable: 5, held: 6, empty: 7 };
  return selection(s, recent, f, day).rows
    .filter((r) => !r.item.name && !out.has(r.item.id))
    .sort((a, b) => rank[a.status] - rank[b.status] || a.metDay - b.metDay || (a.item.id < b.item.id ? -1 : 1))
    .flatMap((r) => {
      const sen = (index.byItem[r.item.id] ?? [])[0];
      const lang = r.item.lang ?? sen?.lang;
      if (!sen || !lang) return [];
      const span = sen.spans.find((sp) => sp.item === r.item.id);
      return [{ item: r.item, flash: { itemId: r.item.id, lang, word: r.item.lemma, ...(r.item.read ? { read: r.item.read } : {}), ko: r.item.ko, sentence: { ref: sen.ref, text: sen.text, ko: sen.ko, ...(sen.read ? { read: sen.read } : {}), r: span?.r ?? [] } } }];
    });
}

/** 낱말 파일의 행을 한 장으로. 쓸 예문이 없으면 null */
function fresh(e: LibEntry, day: number): Flash | null {
  const v = promote(e, '', day).variants[0];
  if (!v) return null;
  const sen = variantSentence(v, e.lang);
  return { itemId: e.id, lang: e.lang, word: e.lemma, ...(e.read ? { read: e.read } : {}), ko: e.ko, sentence: { ref: sen.ref, text: sen.text, ko: sen.ko, ...(sen.read ? { read: sen.read } : {}), r: v.r }, fresh: true };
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
export function startFlash(s: Snapshot, recent: LogEntry[], sel: Select, o: { size: Round; dir: FlashDir }, rows: LibEntry[], c: Clock): FlashState | null {
  const day = todayOf(s, c);
  if (sel.fresh) {
    const have = new Set(s.items.map((it) => it.id));
    const list = rows.filter((e) => !have.has(e.id)).flatMap((e) => { const x = fresh(e, day); return x ? [{ e, x }] : []; }).slice(0, o.size);
    return list.length ? open(s, list.map((y) => y.x), {}, Object.fromEntries(list.map((y) => [y.e.id, y.e])), o.dir, c) : null;
  }
  const list = met(s, recent, sel, day).slice(0, o.size);
  return list.length ? open(s, list.map((y) => y.flash), Object.fromEntries(list.map((y) => [y.item.id, y.item])), {}, o.dir, c) : null;
}

export const flashOf = (p: FlashState): Flash | null => p.flash[p.at] ?? null;

/** 형만 먼저 넣었다(0.10.0): 뒤의 커밋이 날을 채운다 */
export const flashNext = (_p: FlashState): NextDays => ({ 1: null, 2: null, 3: null, 4: null, held: false, moves: false });

function flashLog(p: FlashState, c: Clock, x: Flash, ok: boolean | null, undoes?: string): string {
  p.changes.log.push({
    id: `${p.day}:${p.logBase}:${++p.logN}`, ts: c.ms, day: p.day, ymd: ymd(p.day), tz: c.tz, itemId: x.itemId, dir: naturalDir(x.lang), kind: p.items[x.itemId]?.kind ?? p.fresh[x.itemId]?.kind ?? 'word',
    ...(ok === null ? { src: 'undo' as const, undoes } : { src: 'drill' as const, drill: { kind: 'flash' as const, ok } }), changed: false, first: false, sentenceRef: x.sentence.ref, app: APP, params: PARAMS,
  });
  return `${p.day}:${p.logBase}:${p.logN}`;
}

/**
 * 답하기. 알았음은 기록만 남는다(기한 전의 성공도, 기한인 카드의 성공도 간격을 늘리지 않는다: 답을 스스로 매기는 빠른 훑기다).
 * 몰랐음은 기한이 된 카드에만 '몰랐음'으로 반영한다. 만나지 않은 단어를 알았음이라 하면 만난 단어가 된다(항목과 예문만 올라오고 카드는 없다: 단어 확인의 알았음과 같다)
 */
export function answerFlash(p0: FlashState, g: Grade | boolean, c: Clock, _o: { saw?: boolean; revealMs?: number } = {}): FlashState {
  // 형만 먼저 넣었다(0.10.0): 등급의 계산은 뒤의 커밋이 한다. 지금은 0.9.0의 규칙 그대로(2 이상은 알았음)
  const known = typeof g === 'boolean' ? g : g > 1;
  const x = flashOf(p0);
  if (!x) return p0;
  const p: FlashState = structuredClone(p0);
  p.changes = emptyChanges();
  delete p.undo;
  p.known.push(known);
  p.lastLog = flashLog(p, c, x, known);
  if (known && x.fresh && p.fresh[x.itemId]) {
    const up = promote(p.fresh[x.itemId]!, '', p.day);
    p.changes.items = [up.item];
    p.changes.variants = up.variants;
  }
  const due = known || x.fresh ? undefined : Object.values(p.cards).filter((k) => k.itemId === x.itemId && k.status === 'active' && isDue(k, p.day)).sort((a, b) => Number(b.dir === naturalDir(x.lang)) - Number(a.dir === naturalDir(x.lang)))[0];
  if (due) {
    const key = keyOf(due.itemId, due.dir);
    const before = structuredClone(due);
    const screen: PlannedScreen = { id: `f${p.day}-${p.logBase}-${p.at}`, dir: due.dir, sentence: { ref: x.sentence.ref, lang: x.lang, text: x.sentence.text, ko: x.sentence.ko, spans: [{ item: x.itemId, r: x.sentence.r }], variant: false }, targets: [key], hinted: false, est: 0 };
    reviewGrade(p, c, key, 1, screen, 0, { due: true }, { src: 'practice', countMiss: true, show: false });
    p.undo = { [key]: { before, after: p.cards[key]!, log: `${p.day}:${p.logBase}:${p.logN}` } };
  }
  p.at++;
  p.seq++;
  p.secs += Math.min(REVIEW_STEP_MAX_SECS, Math.max(0, (c.ms - p.lastMs) / 1000));
  p.lastMs = c.ms;
  return p;
}

/** 마지막 답을 거둔다(다음 답 전까지): 그 장을 다시 낸다. 움직인 카드는 전의 모습으로, 올라온 단어는 다시 내려간다 */
export function backFlash(p0: FlashState, c: Clock): FlashState {
  if (!p0.lastLog || p0.at < 1) return p0;
  const p: FlashState = structuredClone(p0);
  p.changes = emptyChanges();
  p.at--;
  const known = p.known.pop();
  const x = p.flash[p.at]!;
  for (const [key, u] of Object.entries(p.undo ?? {})) {
    if (JSON.stringify(p.cards[key]) !== JSON.stringify(u.after) || !u.before) continue;
    log(p, c, u.after, u.before, 'undo', undefined, true, { undoes: u.log });
    putCard(p, u.before);
  }
  if (known && x.fresh && !p.added.includes(x.itemId)) {
    const up = promote(p.fresh[x.itemId]!, '', p.day);
    p.changes.removedItems = [up.item.id];
    p.changes.removedVariants = up.variants.map((v) => v.id);
  }
  flashLog(p, c, x, null, p.lastLog);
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
  const out = new Set([...ch.cards.filter((k) => k.status === 'suspended' && k.heldBy === 'user').map((k) => k.itemId), ...(ch.erased ?? []), ...(ch.removedItems ?? []).filter((id) => !p.fresh[id])]);
  const offRefs = new Set([...ch.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef), ...(ch.removedVariants ?? [])]);
  const keep = p.flash.map((x, i) => i < p.at || (!out.has(x.itemId) && (!offRefs.has(x.sentence.ref) || x.fresh === true)));
  if (keep.includes(false)) {
    p.flash = p.flash.filter((_, i) => keep[i]);
    touched = true;
  }
  for (const id of ch.erased ?? []) if (p.items[id]) { delete p.items[id]; touched = true; }
  return touched ? p : p0;
}
