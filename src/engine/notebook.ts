import type { AttrValue, Card, Changes, Clock, Dir, Facets, Filter, Fixed, FixRow, Item, LogEntry, Mark, Pack, Row, Snapshot, Sort, Status } from './types.ts';
import { isLib, libCandidate, naturalDir } from './decks.ts';
import { dupKey, notParts, sortRows } from './sorts.ts';
import { groupOf, isSure, isZh, matchTags } from './libkeys.ts';
import { isDue, nextDay } from './memory.ts';
import { cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { buildIndex, hasSentence, best } from './sentences.ts';
import { aliasId, courseOf, lineRef, metIds, ownItems, packItems, sentenceId, fileTags, taggedRow, tagsFor } from './util.ts';
import { studyDay, ymd } from './day.ts';

export const STABLE_DAYS = 21;
export const RECENT_DAYS = 7;
const NOTE_MAX = 200;

/** 카드 하나의 상태(5.16) */
export function statusOf(card: Card | undefined, today: number, usable = true): Status {
  if (!card) return 'none';
  // 쓸 문장이 남지 않은 카드는 저장된 상태와 관계없이 그렇게 보인다. 보류를 풀어도 물을 것이 없다
  if (!usable) return 'empty';
  if (card.status === 'suspended') return 'held';
  if (card.status === 'candidate') return 'waiting';
  if (isDue(card, today)) return 'due';
  const s = card.s ?? 0;
  if (s >= STABLE_DAYS) return 'stable';
  return card.lastGrade === 1 || card.lapses >= 2 ? 'weak' : 'learning';
}

// 대표 상태: 손이 먼저 가야 하는 것부터
const RANK: Status[] = ['due', 'weak', 'waiting', 'learning', 'stable', 'held', 'empty', 'none'];

/** 성조와 띄어쓰기 없이도 찾게 한다. ü는 u로도 v로도 찾는다 */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, '').toLowerCase().replace(/v/g, 'u');
}

type Met = { item: Item; packs: Pack[]; metDay: number };

/** 읽다가 사전에서 선택했거나 직접 뜻을 넣은 항목. 글을 지우면 묶음 밖에 남는다 */
const isOwn = (item: Item): boolean => (item.by === 'dict' || item.by === 'user') && item.lang !== undefined;

/**
 * 만난 항목: 시작한 대화 묶음(진행 중, 완료, 아는 묶음)의 항목과 저장된 항목(자료실에서 올라온 말, 사전에서 선택한 뜻, 직접 넣은 뜻).
 * 인명·지명은 복습할 수 없어 뺀다. 글은 항목을 들지 않는다: 시작한 글은 그 말이 걸린 글로만 적힌다(packs)
 */
function metItems(s: Snapshot): Map<string, Met> {
  const prog = new Map(s.progress.map((p) => [p.packId, p]));
  const out = new Map<string, Met>();
  const startedAt = (pack: Pack): number | null => {
    const p = prog.get(pack.id);
    return !p || p.status === 'new' || p.status === 'check' || pack.heldOut ? null : p.startedDay ?? p.endedDay ?? 0;
  };
  const defs = packItems(s.packs);
  for (const pack of s.packs) {
    const day = startedAt(pack);
    if (day === null) continue;
    for (const { id } of ownItems(pack)) {
      const item = defs.get(id)!;
      if (item.name) continue;
      const m = out.get(id);
      if (m) {
        m.packs.push(pack);
        m.metDay = Math.min(m.metDay, day);
      } else out.set(id, { item, packs: [pack], metDay: day });
    }
  }
  // 묶음의 항목으로 합쳐진 것은 그 항목으로 보인다(5.17)
  for (const item of s.items) {
    if (!(isLib(item) || isOwn(item)) || aliasId(item) || out.has(item.id)) continue;
    out.set(item.id, { item, packs: [], metDay: item.met ?? Infinity });
  }
  for (const pack of s.packs) {
    const day = startedAt(pack);
    if (day === null || pack.source.type !== 'pasted') continue;
    for (const id of metIds(pack)) {
      const m = out.get(id);
      if (!m) continue;
      m.packs.push(pack);
      m.metDay = Math.min(m.metDay, day);
    }
  }
  for (const m of out.values()) if (m.metDay === Infinity) m.metDay = 0;
  return out;
}

/** 항목의 속성: 묶음이 준 급수, 올라올 때의 속성, 묶음의 항목에 붙인 속성의 순서로 뒤의 것이 이긴다 */
export function attrsOf(item: Item, mark?: Mark): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {};
  for (const [k, v] of Object.entries(item.exam ?? {})) if (v !== undefined && v !== null) out[k] = { v: String(v), by: 'source' };
  return { ...out, ...item.attrs, ...mark?.attrs };
}

const valuesOf = (a: AttrValue | undefined, sure: boolean | undefined): string[] => (!a || (sure && !isSure(a.by)) ? ['none'] : a.v.split('|'));

function examTags(item: Item): string[] {
  const tags = Object.entries(item.exam ?? {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}:${v}`);
  return tags.length ? tags : ['none'];
}

type Ctx = { row: Row; met: Met; attrs: Record<string, AttrValue>; off: boolean; dup: boolean; wrong: boolean };
const any = <T>(want: T[] | undefined, have: T[]) => !want?.length || have.some((x) => want.includes(x));

/**
 * 필터 그룹: 그룹 안은 '또는', 그룹 사이는 '그리고'. 필터를 더하려면 이 표에 한 줄을 더한다.
 * 상태와 방향은 같은 카드가 둘 다 맞아야 하므로 한 줄로 본다.
 */
const GROUPS: ((f: Filter, x: Ctx, today: number) => boolean)[] = [
  (f, { row }) => {
    const cards = f.dir?.length ? row.cards.filter((c) => f.dir!.includes(c.dir)) : row.cards;
    if (f.dir?.length && !cards.length) return false;
    if (!f.status?.length) return true;
    return cards.length ? cards.some((c) => f.status!.includes(c.status)) : f.status.includes('none');
  },
  (f, { row }) => !f.ids || f.ids.includes(row.item.id),
  (f, { row }) => any(f.kind, [row.item.kind]),
  (f, { met }) => any(f.course, met.packs.map(courseOf)),
  (f, { met }) => any(f.packs, met.packs.map((p) => p.id)),
  (f, { met }) => any(f.level, met.packs.map((p) => p.level)),
  (f, { row }) => any(f.exam, examTags(row.item)),
  (f, { attrs }) => Object.entries(f.attrs ?? {}).every(([name, want]) => any(want, valuesOf(attrs[name], f.sure))),
  (f, { row }) => !f.star || row.star,
  (f, { row }) => !f.noted || row.note !== undefined,
  (f, { row }) => !f.lost || row.lost === true,
  (f, { row, met }) => f.lang === undefined || isZh(row.item.lang ?? met.packs[0]?.lang ?? 'en') === isZh(f.lang),
  (f, { row }) => any(f.group, [groupOf(row.item)]),
  (f, { row }, today) => !f.metToday || row.metDay === today,
  // 0.11.0: 태그(없는 것은 'none'), 넣은 날, 같은 단어, 오답노트
  (f, { row }) => any(f.tags, row.tags?.length ? row.tags : ['none']) && (!f.passed || row.passed !== undefined),
  (f, { row }, today) => !f.added || today - row.metDay < (f.added === 'today' ? 1 : Number(f.added)),
  (f, x) => (!f.dup || x.dup) && (!f.wrong || x.wrong),
  (f, { row }, today) => f.recent !== 'met' || today - row.metDay < RECENT_DAYS,
  (f, { row }, today) => f.recent !== 'missed' || (row.missedDay !== undefined && today - row.missedDay < RECENT_DAYS),
  (f, { row }) => {
    const q = fold(f.q ?? '');
    return q === '' || [row.item.lemma, row.item.read ?? '', row.item.ko, row.note ?? ''].some((t) => fold(t).includes(q));
  },
];

function rowsOf(s: Snapshot, recent: LogEntry[], today: number): Ctx[] {
  const cards = new Map<string, Card[]>();
  for (const c of cardsOn(s, today)) cards.set(c.itemId, [...(cards.get(c.itemId) ?? []), c]);
  const marks = new Map(s.marks.map((m) => [m.itemId, m]));
  const missed = new Map<string, number>();
  const undone = new Set(recent.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : [])));
  // 대화의 말로 합쳐진 자료실의 말이 틀린 것은 그 대화의 말의 틀림이다
  const alias = new Map(s.items.flatMap((it) => (aliasId(it) ? [[it.id, aliasId(it)!] as const] : [])));
  for (const e of recent) {
    const id = alias.get(e.itemId) ?? e.itemId;
    if (e.grade === 1 && !undone.has(e.id)) missed.set(id, Math.max(missed.get(id) ?? -Infinity, e.day));
  }
  const order: Dir[] = ['listen', 'read', 'produce'];
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const out = [...metItems(s).values()].map((met): Ctx => {
    const own = (cards.get(met.item.id) ?? []).sort((a, b) => order.indexOf(a.dir) - order.indexOf(b.dir));
    const list = own.map((c) => {
      const usable = hasSentence(c, index);
      return { dir: c.dir, status: statusOf(c, today, usable), dueDay: c.status === 'active' && usable ? nextDay(c) : undefined };
    });
    const status = RANK.find((st) => list.some((c) => c.status === st)) ?? 'none';
    const days = list.flatMap((c) => (c.dueDay === undefined ? [] : [c.dueDay]));
    const mark = marks.get(met.item.id);
    const told = s.tally?.[met.item.id];
    const row: Row = {
      item: met.item, status, cards: list, nextDay: days.length ? Math.min(...days) : undefined,
      star: mark?.star === true, note: mark?.note || undefined, metDay: met.metDay, missedDay: missed.get(met.item.id), hideKo: status === 'due',
      ...(tagsFor(mark, met.item).length ? { tags: tagsFor(mark, met.item) } : {}), ...(met.item.passed !== undefined && !own.length ? { passed: met.item.passed } : {}), reps: told?.n ?? own.reduce((n, k) => n + k.reps, 0), miss: told?.miss ?? own.reduce((n, k) => n + k.lapses, 0),
    };
    // 되돌릴 수 있는 것만 빠진 것으로 센다: 쓸 문장이 없으면(문장 제외) [모두 되돌리기]가 할 일이 없다
    if (mark?.lost?.length && !own.length && index.byItem[met.item.id]?.length) row.lost = true;
    return { row, met, attrs: attrsOf(met.item, mark), off: mark?.off !== undefined, dup: false, wrong: own.some((k) => k.lastGrade === 1) };
  });
  // 같은 단어(열쇠가 같고 중국어는 성조 뺀 읽기도 같은 것)가 둘 이상인 말
  const seen = new Map<string, number>();
  for (const x of out) if (!x.off) seen.set(dupKey(x.row.item), (seen.get(dupKey(x.row.item)) ?? 0) + 1);
  for (const x of out) x.dup = !x.off && (seen.get(dupKey(x.row.item)) ?? 0) > 1;
  return out;
}

/** 덱으로 좁히기: 필터 덱은 그 필터, 낱말 덱은 조건에 맞는 올라온 항목, 글·대화 덱은 그 묶음들의 항목 */
function inDeck(s: Snapshot, f: Filter, x: Ctx, today: number): boolean {
  const deck = f.deck === undefined ? undefined : (s.decks ?? []).find((d) => d.id === f.deck);
  if (!deck) return f.deck === undefined;
  if (deck.kind === 'filter') return GROUPS.every((g) => g(deck.filter ?? {}, x, today));
  if (deck.kind === 'words') {
    if (!deck.query) return false;
    // 묶음의 항목으로 합쳐진 낱말은 그 묶음의 항목으로 보인다
    const q = deck.query;
    return (isLib(x.met.item) && matchTags(x.met.item.tags ?? [], q)) || s.items.some((it) => aliasId(it) === x.met.item.id && isLib(it) && matchTags(it.tags ?? [], q));
  }
  return x.met.packs.some((p) => (deck.packIds ? deck.packIds.includes(p.id) : courseOf(p) === deck.course));
}

/** 숨긴 말은 off 조건일 때만 나온다. 빼기 조건의 칸 하나에라도 맞으면 빠진다 */
const passes = (s: Snapshot, f: Filter, x: Ctx, today: number): boolean =>
  x.off === (f.off === true) && GROUPS.every((g) => g(f, x, today)) && inDeck(s, f, x, today) && !notParts(f).some((n) => GROUPS.every((g) => g(n, x, today)));

/** 표현장의 목록. recent는 최근 7일의 기록 */
export function notebook(s: Snapshot, recent: LogEntry[], f: Filter, sort: Sort, c: Clock, seed = 0): {
  rows: Row[];
  counts: { all: number; due: number; weak: number; held: number; star: number; lost: number };
  facets: Facets;
} {
  const today = todayOf(s, c);
  const everything = rowsOf(s, recent, today);
  const all = everything.filter((x) => !x.off);
  const rows = sortRows(everything.filter((x) => passes(s, f, x, today)).map((x) => x.row), sort, seed);
  const attrs: NonNullable<Facets['attrs']> = {};
  for (const x of all) {
    for (const [name, a] of Object.entries(x.attrs)) {
      for (const v of a.v.split('|')) {
        const n = ((attrs[name] ??= {})[v] ??= { all: 0, sure: 0 });
        n.all++;
        if (isSure(a.by)) n.sure++;
      }
    }
  }
  const has = (st: Status) => all.filter((x) => x.row.cards.some((k) => k.status === st)).length;
  const packs = new Map<string, { id: string; title: string; n: number }>();
  for (const { met } of all) for (const p of met.packs) packs.set(p.id, { id: p.id, title: p.title, n: (packs.get(p.id)?.n ?? 0) + 1 });
  const uniq = <T>(list: T[]) => [...new Set(list)].sort();
  return {
    rows,
    counts: { all: all.length, due: has('due'), weak: has('weak'), held: has('held'), star: all.filter((x) => x.row.star).length, lost: all.filter((x) => x.row.lost).length },
    facets: {
      packs: [...packs.values()],
      levels: uniq(all.flatMap((x) => x.met.packs.map((p) => p.level))),
      exams: uniq(all.flatMap((x) => examTags(x.row.item))),
      courses: uniq(all.flatMap((x) => x.met.packs.map(courseOf))),
      attrs,
    },
  };
}

export function notebookCounts(s: Snapshot, today: number): { all: number; due: number; lost: number } {
  const met = metItems(s);
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const carded = new Set(s.cards.map((c) => c.itemId));
  const lost = s.marks.filter((m) => m.lost?.length && met.has(m.itemId) && !carded.has(m.itemId) && index.byItem[m.itemId]?.length).length;
  return { all: met.size, due: new Set(cardsOn(s, today).filter((c) => isDue(c, today) && met.has(c.itemId) && hasSentence(c, index)).map((c) => c.itemId)).size, lost };
}

/** 필터에 맞는 항목과 그 카드(연습의 대상) */
export function selection(s: Snapshot, recent: LogEntry[], f: Filter, today: number): { rows: Row[]; packOf: Map<string, Pack> } {
  const all = rowsOf(s, recent, today).filter((x) => passes(s, f, x, today));
  return { rows: all.map((x) => x.row), packOf: new Map(all.flatMap((x) => (x.met.packs[0] ? [[x.row.item.id, x.met.packs[0]] as const] : []))) };
}

const changesOf = (part: Partial<Changes>): Changes => ({ ...emptyChanges(), ...part });

/** 북마크와 메모(200자) */
export function markItem(s: Snapshot, itemId: string, patch: { star?: boolean; note?: string }, c: Clock): Changes {
  const old: Mark = s.marks.find((m) => m.itemId === itemId) ?? { itemId, at: c.ms };
  const next: Mark = { ...old, at: c.ms };
  if (patch.star !== undefined) next.star = patch.star;
  if (patch.note !== undefined) next.note = [...patch.note.trim()].slice(0, NOTE_MAX).join('');
  return changesOf({ marks: [next] });
}

/** 복습에 넣기: 카드가 없는 항목에 후보(우선순위 2, 방향은 묶음 종류). 이미 카드면 변화 없음 */
export function addToReview(s: Snapshot, itemIds: string[], c: Clock): Changes {
  const today = todayOf(s, c);
  const met = metItems(s);
  const cards: Card[] = [];
  for (const itemId of new Set(itemIds)) {
    const m = met.get(itemId);
    const pack = m?.packs[0];
    if (m && !pack && m.item.lang) {
      // 자료실에서 올라온 항목: 방향은 언어로, 처음 묻는 문장은 첫 예문
      const dir = naturalDir(m.item.lang);
      const first = best(s.variants.filter((v) => v.item === itemId && !s.flags.some((f) => f.sentenceRef === v.id && !f.resolved)).sort((a, b) => (a.id < b.id ? -1 : 1)));
      if (first && !s.cards.some((k) => k.itemId === itemId)) cards.push(libCandidate(itemId, dir, today, first.id));
      continue;
    }
    if (!m || !pack) continue;
    const dir: Dir = pack.kind === 'reading' ? 'read' : 'listen';
    if (s.cards.some((k) => k.itemId === itemId && k.dir === dir)) continue;
    const line = pack.lines.find((l) => l.spans.some((sp) => sp.item === itemId));
    cards.push({ itemId, dir, status: 'candidate', priority: 2, pinned: true, evidenceAt: [today], srcRef: line ? lineRef(pack.id, line.id) : undefined, reps: 0, lapses: 0, shown: {} });
  }
  return changesOf({ cards });
}

/**
 * 빠진 것 되돌리기(5.9): 뜻을 찾아봤지만 14학습일 동안 카드가 되지 못해 빠진 후보를 다시 후보로 한다.
 * 되돌린 후보는 카드가 될 때까지 지워지지 않는다. ids를 주지 않으면 모두
 */
export function restoreLost(s: Snapshot, c: Clock, ids?: string[]): Changes {
  const today = todayOf(s, c);
  const met = metItems(s);
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const cards: Card[] = [];
  const marks: Mark[] = [];
  for (const m of s.marks) {
    if (!m.lost?.length || !met.has(m.itemId) || (ids && !ids.includes(m.itemId)) || s.cards.some((k) => k.itemId === m.itemId)) continue;
    for (const l of m.lost) {
      const srcRef = l.ref !== undefined && index.byRef[l.ref] ? l.ref : best(index.byItem[m.itemId] ?? [])?.ref;
      if (srcRef === undefined) continue;
      cards.push({ itemId: m.itemId, dir: l.dir, status: 'candidate', priority: 2, pinned: true, evidenceAt: [today], srcRef, reps: 0, lapses: 0, shown: {} });
    }
    if (!cards.some((k) => k.itemId === m.itemId)) continue;
    const { lost: _, ...rest } = m;
    marks.push(rest);
  }
  return changesOf({ cards, marks });
}

/** 빼기: 그 항목의 모든 방향을 보류 */
export function holdItem(s: Snapshot, itemId: string, _c: Clock): Changes {
  return changesOf({ cards: s.cards.filter((k) => k.itemId === itemId && k.status !== 'suspended').map((k) => ({ ...k, status: 'suspended', heldBy: 'user' })) });
}

/** 다시 복습: 보류를 풀고 '몰랐음' 횟수를 0으로, 다음 날 예정. 기억 상태가 없으면 후보로 */
export function resumeItem(s: Snapshot, itemId: string, c: Clock): Changes {
  const today = todayOf(s, c);
  const cards = s.cards.filter((k) => k.itemId === itemId && k.status === 'suspended').map((k): Card => {
    const { heldBy: _h, checkDay: _c, ...rest } = k;
    return k.s === undefined ? { ...rest, status: 'candidate', priority: 2, evidenceAt: [today], lapses: 0 } : { ...rest, status: 'active', lapses: 0, dueDay: today + 1 };
  });
  return changesOf({ cards });
}

/** 문장 제외를 되돌림: 그 문장이 유일하던 카드는 저장된 상태 그대로 돌아온다 */
export function unflag(s: Snapshot, sentenceRef: string): Changes {
  const own = s.flags.filter((f) => f.sentenceRef === sentenceRef && !f.resolved).map((f) => ({ ...f, resolved: true }));
  // 지운 글에서 남긴 문장이 그 줄의 제외를 따르고 있을 때: 그 문장의 표시를 풀린 것으로 적는다(줄의 표시는 그대로 둔다)
  const k = sentenceId(sentenceRef);
  const line = k.kind === 'kept' && !s.flags.some((f) => f.sentenceRef === sentenceRef) ? s.flags.find((f) => f.sentenceRef === k.line && !f.resolved) : undefined;
  return changesOf({ flags: line ? [{ sentenceRef, at: line.at, kind: line.kind, resolved: true }] : own });
}

/** 표현장에서 뜻을 봄: 오늘 기한인 카드에만 남긴다. 그날의 '알았음'은 2로 계산된다 */
export function peekItem(s: Snapshot, itemId: string, c: Clock): Changes {
  const today = todayOf(s, c);
  return changesOf({ cards: cardsOn(s, today).filter((k) => k.itemId === itemId && isDue(k, today) && k.peekDay !== today).map((k) => ({ ...k, peekDay: today })) });
}

// ── 고친 것의 목록과 내보내는 표(9.7) ──────────────────────

/**
 * 고친 것과 제외한 문장을 모은 줄: 항목의 뜻, 읽기, 대만에서 안 씀, 그리고 문장의 글, 번역, 읽기, 제외.
 * 문장의 줄에는 자료가 말하는 그 문장(of)이 함께 간다(엑셀에서 그 예문을 찾는 열쇠). 저장된 문장이 없어도 id는 그 말의 ID다.
 * 아직 만나지 않은 말은 lemma가 비어 있다(저장 층이 자료실에서 채운다)
 */
export function fixRows(s: Snapshot): FixRow[] {
  const items = new Map<string, Item & { lang: FixRow['lang'] }>(packItems(s.packs));
  for (const it of s.items) if (it.lang && it.by) items.set(it.id, { ...it, lang: it.lang });
  const rows: FixRow[] = [];
  const flagsOf = (x: Fixed) => ({ ...(x.changed ? { changed: true as const } : {}), ...(x.gone ? { gone: true as const } : {}) });
  const langOf = (id: string): FixRow['lang'] => items.get(id)?.lang ?? (id.startsWith('zh') ? 'zh-TW' : 'en');
  for (const m of s.marks) {
    const head = { id: m.itemId, lang: langOf(m.itemId), lemma: items.get(m.itemId)?.lemma ?? '' };
    for (const field of ['ko', 'read'] as const) {
      const f = m.fix?.[field];
      if (f) rows.push({ ...head, field, old: f.old, now: f.v, at: f.at, ...flagsOf(f) });
    }
    if (m.attrs?.tw?.by === 'user') rows.push({ ...head, field: 'tw', old: '', now: m.attrs.tw.v, at: m.at });
    // 0.11.0: 품사, 풀이의 칸, 분류의 칸(사용자의 값), 태그, 지운(숨긴) 말. 도구가 엑셀 원본에 넣는다(지움은 넣기 전에 목록을 보인다)
    if (m.fix?.pos) rows.push({ ...head, field: 'pos', old: m.fix.pos.old, now: m.fix.pos.v, at: m.fix.pos.at, ...flagsOf(m.fix.pos) });
    for (const [k, f] of Object.entries(m.fix?.extra ?? {})) rows.push({ ...head, field: `x.${k}`, old: f.old, now: f.v, at: f.at, ...flagsOf(f) });
    for (const [k, v] of Object.entries(m.attrs ?? {})) if (v.by === 'user' && k !== 'tw') rows.push({ ...head, field: `a.${k}`, old: items.get(m.itemId)?.attrs?.[k]?.v ?? '', now: v.v, at: m.at });
    // 태그: 표시의 것이 파일의 것과 다를 때만(차례는 보지 않는다. 비운 것도 나간다)
    const was = fileTags(items.get(m.itemId) ?? taggedRow(s, m.itemId));
    if (m.tags && [...m.tags].sort().join() !== [...was].sort().join()) rows.push({ ...head, field: 'tags', old: was.join(', '), now: m.tags.join(', '), at: m.at });
    if (m.off) rows.push({ ...head, field: 'removed', old: head.lemma, now: '지움', at: m.off.at });
  }
  const variants = new Map(s.variants.map((v) => [v.id, v]));
  const lines = new Map(s.packs.flatMap((p) => p.lines.map((l) => [lineRef(p.id, l.id), { text: l.text, lang: p.lang }] as const)));
  for (const f of s.flags) {
    const v = variants.get(f.sentenceRef);
    const kind = sentenceId(f.sentenceRef);
    // 사용자가 더한 문장은 앱과 백업에만 있다: 표에 나가지 않는다
    if (kind.kind === 'own') continue;
    const line = lines.get(f.sentenceRef);
    const id = v?.item ?? (kind.kind === 'other' ? f.sentenceRef : kind.item);
    const text = v?.text ?? line?.text ?? '';
    const of = f.of ?? f.fix?.text?.old ?? text;
    const head = { id, lang: line?.lang ?? langOf(id), lemma: items.get(id)?.lemma ?? '', ref: f.sentenceRef, of };
    for (const field of ['text', 'ko', 'read'] as const) {
      const x = f.fix?.[field];
      if (x) rows.push({ ...head, field: `ex.${field}`, old: x.old, now: x.v, at: x.at, ...flagsOf(x) });
    }
    // 자료에서 없어진 문장의 제외(열쇠가 gone)는 내지 않는다: 원본에 이미 반영됐거나 그 문장이 없다. 표시는 남아 그 문장이 돌아오면 다시 제외된다
    if (!f.resolved && !(kind.kind === 'example' && kind.n.startsWith('gone-'))) rows.push({ ...head, field: 'ex.removed', old: text, now: '', at: f.at });
  }
  return rows;
}

/** 내보내는 표(CSV). 첫 줄은 칸의 이름이다. 자료에 없는 고침(gone)은 넣지 않는다: 원본에 넣을 자리가 없다. 목록에는 나온다 */
export function fixCsv(rows: FixRow[], tz: number): string {
  const cell = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
  const date = (ms: number) => { const n = String(ymd(studyDay({ ms, tz }))); return `${n.slice(0, 4)}-${n.slice(4, 6)}-${n.slice(6, 8)}`; };
  return [['id', 'lang', 'lemma', 'field', 'ref', 'old', 'now', 'date', 'of'], ...rows.filter((r) => !r.gone).map((r) => [r.id, r.lang, r.lemma, r.field, r.ref ?? '', r.old, r.now, date(r.at), r.of ?? ''])].map((row) => row.map(cell).join(',')).join('\n');
}
