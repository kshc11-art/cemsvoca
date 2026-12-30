// 고치기(0.6.0, DESIGN 9.7): 저장된 항목과 문장은 '자료 + 고침'이다. 자료가 말하는 것은 자료실의 행과 대화 묶음,
// 사용자가 고친 것은 Mark.fix(항목)와 Flag.fix(문장) 한 곳에만 있고, 둘을 합치는 함수는 fixEntry와 fixPack뿐이다
import type { Card, Changes, Clock, Fix, FixPatch, Flag, Item, LibEntry, LineFix, LinePatch, Mark, Own, Pack, Range, Refixed, Snapshot, Variant } from './types.ts';
import { directCells, put, putCells, settle, settleCells, withAttrs, withCells } from './cells.ts';
import { findForm } from './libkeys.ts';
import { findInflected } from './forms.ts';
import { emptyChanges } from './plan.ts';
import { lineRef, packItems, sentenceId, wasOf } from './util.ts';
import { promote } from './decks.ts';
import { tidyTexts } from './reading.ts';

const exRef = (id: string, i: number): string => `v:${id}:${i + 1}`;
/**
 * 조각마다의 읽기를 한 줄로, 그리고 되돌리기. 엑셀의 모양 그대로다: 조각은 빈칸으로 나누고 조각 안의 빈칸은 `_`(yìbǎi_wǔshí), 문장부호의 읽기는 빈 글자다.
 * 앱, 내보내는 표, 도구가 이 둘만 쓴다
 */
export const readJoin = (read: string[] | undefined): string => (read ?? []).map((x) => x.replace(/ /g, '_')).join(' ');
export const readSplit = (v: string): string[] => v.split(' ').map((x) => x.replace(/_/g, ' '));
const [joined, parts] = [readJoin, readSplit];
const placeOf = (e: Pick<LibEntry, 'lang' | 'lemma'>, text: string): Range[] | null => findForm(e.lang, e.lemma, text) ?? findInflected(e.lang, e.lemma, text);
const bare = <T extends object>(x: T): T | undefined => (Object.values(x).some((v) => v !== undefined) ? (Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T) : undefined);

/**
 * 예문 하나에 대해 사용자가 말한 것. 예문에는 변하지 않는 이름이 없다(ID는 자리이고 자리는 새 자료에서 옮겨 간다):
 * 그래서 Flag는 자료가 말하는 그 문장(of)을 함께 적고, 찾을 때는 of로 찾는다. of가 없는 옛 Flag는 자리로 찾는다
 */
function flagOf(e: LibEntry, flags: Flag[], i: number): Flag | undefined {
  const text = e.ex[i]!.text;
  return flags.find((f) => f.of !== undefined && f.of === text && f.sentenceRef.startsWith(`v:${e.id}:`)) ?? flags.find((f) => f.of === undefined && f.sentenceRef === exRef(e.id, i));
}

/** 자료실의 행에 사용자의 고침을 입힌 것. 입힐 수 없는 고침(글에서 그 말을 찾지 못함, 조각의 수가 다른 읽기)은 건너뛴다 */
export function fixEntry(e: LibEntry, own: Own): LibEntry {
  const fix = own.mark?.fix;
  const ex = e.ex.map((x, i) => {
    const f = flagOf(e, own.flags, i)?.fix;
    if (!f) return x;
    let next = x;
    if (f.text && f.text.v !== x.text && placeOf(e, f.text.v)) {
      const { at: _at, seg: _seg, read: _read, ...rest } = x;
      next = { ...rest, text: f.text.v };
    }
    if (f.ko && f.ko.v !== next.ko) next = { ...next, ko: f.ko.v };
    if (f.read && next.read && f.read.v !== joined(next.read) && parts(f.read.v).length === next.read.length) next = { ...next, read: parts(f.read.v) };
    return next;
  });
  const changed = ex.some((x, i) => x !== e.ex[i]) || (fix?.ko && fix.ko.v !== e.ko) || (fix?.read && fix.read.v !== (e.read ?? ''));
  if (!changed) return withCells(e, fix);
  return withCells({ ...e, ...(fix?.ko ? { ko: fix.ko.v } : {}), ...(fix?.read ? { read: fix.read.v } : {}), ex }, fix);
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const withFix = <T extends { fix?: object }>(row: T, fix: object | undefined): T => {
  const { fix: _f, ...rest } = row;
  return (fix ? { ...rest, fix } : rest) as T;
};


/**
 * 새 자료가 왔을 때 한 항목의 고침, 문장, 문장의 표시(Flag), 카드의 처음 문장이 있을 자리를 함께 정한다(한 곳).
 * e는 고침을 입히기 전의 행(없어졌으면 undefined), own은 그 항목의 표시와 Flag, stored는 그 항목의 저장된 문장 전부, cards는 그 항목의 카드.
 * - 고침: 표(같아졌으면 지움, 전의 값이면 그대로, 다르게 바뀌었으면 사용자의 값이 이기고 changed, 없으면 gone).
 * - 문장: 자료가 말하는 글이 같으면 같은 문장이다(자리가 옮겨 가면 ID, Flag, 카드의 srcRef가 함께 옮겨 간다).
 *   새 자료에 없는 문장은 지우되, 카드가 처음 만난 문장과, 쓸 문장(제외하지 않은 새 예문과 지운 글에서 남긴 문장)이 하나도 없을 때의 전의 문장은 남긴다.
 *   남기는 문장의 ID를 새 예문이 차지했으면 `v:<항목>:kept-<n>`으로 옮긴다.
 *   0.13.0: 카드가 처음 만난 문장이라도, 그 자리에 전에 없던 새 문장이 왔으면 남기지 않고(카드는 새 문장을 보인다), 같은 글이 쓰지 않는 문장(bad)이 되었으면 쓸 문장으로 옮긴다.
 *   o.rekept: 0.12.0이 옛 규칙으로 남긴 문장(`kept-<n>`)에 선 카드도 쓸 문장으로 옮긴다(0.13.0을 처음 열 때 저장 층이 한 번 돈다).
 *   자리만 밀린 것, 쓸 문장이 없는 행, 사용자가 글을 고친 문장은 전처럼 남긴다. 밋밋함(dull)만으로는 옮기지 않는다.
 * - Flag의 열쇠는 언제나 그 문장이 저장된 열쇠다. 저장된 문장이 없을 때만 `v:<항목>:gone-<n>`으로 간다(그 문장이 다시 오면 of로 찾아 돌아온다).
 * - 행이 없어지면(e가 undefined) 저장된 문장과 열쇠는 그대로 두고 고침에 gone만 적는다.
 * - 별표를 붙인 문장(0.14.0)은 자료에서 빠져도 남긴다(`kept-<n>`): 보관함에서 찾는다. 자료에 있되 쓰지 않는 문장(틀림, 다른 뜻)이 된 것은 저장된 문장으로 두지 않고(두면 그 말을 묻는다)
 *   그 줄에 번역과 병음만 적는다(Flag.was).
 * 돌려주는 것은 바뀐 것뿐이다: marks, flags(쓸 줄), dropFlags(지울 열쇠), put(새 예문 전부와 남긴 문장), remove, cards. entry는 고침을 입힌 행
 */
export function refix(id: string, e: LibEntry | undefined, own: Own, stored: Variant[], cards: Card[], o: { rekept?: boolean } = {}): Refixed {
  const out: Refixed = { marks: [], flags: [], dropFlags: [], put: [], remove: [], cards: [] };
  const isMine = (ref: string) => { const k = sentenceId(ref); return k.kind === 'example' && k.item === id; };
  const flags = own.flags.filter((f) => isMine(f.sentenceRef));
  let mark = own.mark;
  if (mark?.fix) {
    const fix = bare<Fix>({ ko: settle(mark.fix.ko, e?.ko), read: settle(mark.fix.read, e ? e.read ?? '' : undefined), ...settleCells(mark.fix, e) });
    if (!same(fix, mark.fix)) mark = withFix(mark, fix);
  }
  // 자료가 스스로 '대만에서 쓰지 않는 말'이라고 하면 사용자의 표시는 지운다(한 곳에만 둔다)
  if (mark?.attrs?.tw?.by === 'user' && e && (e.attrs.tw === mark.attrs.tw.v || e.tags.includes('tw:other'))) {
    const { tw: _t, ...attrs } = mark.attrs;
    const { attrs: _a, ...rest } = mark;
    mark = Object.keys(attrs).length ? { ...rest, attrs } : rest;
  }
  if (mark && mark !== own.mark) out.marks.push(mark);
  const lineFix = (f: Flag, x: LibEntry['ex'][number] | undefined): Flag => {
    if (!f.fix) return f;
    const fix = bare<LineFix>({ text: settle(f.fix.text, x?.text), ko: settle(f.fix.ko, x ? x.ko ?? '' : undefined), read: settle(f.fix.read, x ? joined(x.read) : undefined) });
    return same(fix, f.fix) ? f : withFix(f, fix);
  };
  if (!e) {
    for (const f of flags) { const next = lineFix(f, undefined); if (next !== f) out.flags.push(next); }
    return out;
  }
  // 1. 예문마다 그 문장의 Flag를 찾는다: 자료가 말하는 글(of), 원본이 고친 글이 된 경우는 그 글, of가 없는 옛 줄은 자리
  const used = new Set<Flag>();
  const final = new Map<Flag, Flag>();
  e.ex.forEach((x, i) => {
    const f = flags.find((y) => !used.has(y) && (y.of !== undefined ? y.of === x.text || y.fix?.text?.v === x.text : y.sentenceRef === exRef(id, i)));
    if (!f) return;
    used.add(f);
    const { of: _o, was: _w, ...rest } = lineFix(f, x);
    final.set(f, { ...rest, sentenceRef: exRef(id, i), of: x.text, ...(f.star && x.bad && { was: wasOf(x) }) });
  });
  out.entry = fixEntry(e, { ...(mark ? { mark } : {}), flags: [...final.values()] });
  const next = promote(out.entry, '').variants;
  const ids = new Set(next.map((v) => v.id));
  // 2. 저장된 예문: 자료가 말하는 글이 같은 새 예문이 있으면 그 자리로, 없으면 남길지 지울지
  const flagAt = new Map(flags.map((f) => [f.sentenceRef, f]));
  const moved = new Map<string, string>();
  const lost: Variant[] = [];
  for (const v of stored.filter((x) => isMine(x.id))) {
    const f = flagAt.get(v.id);
    const data = f?.of ?? f?.fix?.text?.old ?? v.text;
    const at = e.ex.findIndex((x, i) => ids.has(exRef(id, i)) && (x.text === data || (f !== undefined && final.get(f)?.sentenceRef === exRef(id, i))));
    if (at >= 0) moved.set(v.id, exRef(id, at));
    else lost.push(v);
  }
  // 지운 글에서 남긴 문장은 그 줄의 제외도 따른다(buildIndex와 같다)
  const off = (ref: string, list: Iterable<Flag>) => { const k = sentenceId(ref); const all = [...list]; const own = all.find((f) => f.sentenceRef === ref); return own ? !own.resolved : k.kind === 'kept' && all.some((f) => !f.resolved && f.sentenceRef === k.line); };
  const usable = next.some((v) => !off(v.id, final.values())) || stored.some((v) => !isMine(v.id) && !off(v.id, own.flags));
  const needed = new Set(cards.map((c) => c.srcRef));
  const taken = new Set([...stored.map((v) => v.id), ...ids, ...flags.map((f) => f.sentenceRef)]);
  const free = (word: 'kept' | 'gone'): string => { for (let n = 1; ; n++) if (!taken.has(`v:${id}:${word}-${n}`)) { taken.add(`v:${id}:${word}-${n}`); return `v:${id}:${word}-${n}`; } };
  const kept: Variant[] = [];
  const starred = new Map<string, string>(); // 별표 때문에만 남긴 문장의 새 자리. 카드는 따라가지 않는다
  const keep = (v: Variant, at: Map<string, string>) => {
    at.set(v.id, ids.has(v.id) ? free('kept') : v.id);
    kept.push({ ...v, id: at.get(v.id)! });
  };
  // 0.13.0: 카드가 처음 만난 문장이 새 자료에서 쓸 수 없게 되었을 때. 사용자가 고친 문장(글, 번역, 읽기)은 언제나 전처럼 남긴다
  const dataOf = (v: Variant) => { const f = flagAt.get(v.id); return f?.of ?? f?.fix?.text?.old ?? v.text; };
  const oldTexts = new Set(stored.filter((x) => isMine(x.id)).map(dataOf));
  const good = next.filter((v) => !off(v.id, final.values()));
  const jump = new Map<string, string>();
  for (const v of lost) {
    // 별표: 자료에 있으면(쓰지 않는 문장이 되었다) 위에서 그 줄에 적었다
    const star = () => { if (flagAt.get(v.id)?.star && !e.ex.some((x) => x.text === dataOf(v))) keep(v, starred); };
    if (!needed.has(v.id) && (usable || off(v.id, flags))) { star(); continue; }
    if (needed.has(v.id) && !flagAt.get(v.id)?.fix) {
      // 그 자리에 전에 없던 새 문장이 왔다(깨진 문장을 갈아 넣음): 옛 문장을 남기지 않는다. 카드는 그 자리의 새 문장을 보인다
      const here = next.find((x) => x.id === v.id);
      if (here && !oldTexts.has(here.text)) { star(); continue; }
      // 같은 글이 이제 쓰지 않는 문장이 되었다(틀림, 다른 뜻): 쓸 문장이 있으면 그리로 옮긴다(좋은 것 먼저). 없으면 전처럼 남긴다
      // rekept(0.13.0을 처음 열 때 한 번): 0.12.0이 받은 자료에서 옛 규칙이 남긴 문장(`kept-<n>`: 글이 자료에 없다)도 쓸 문장으로 옮긴다.
      // 남긴 문장은 제가 있던 자리를 적어 두지 않아, 그 자리의 새 문장이 아니라 그 행의 좋은 첫 문장으로 간다
      const stale = e.ex.some((x) => x.bad && x.text === dataOf(v)) || (o.rekept === true && /:kept-\d+$/.test(v.id));
      const to = stale ? good.find((x) => !x.dull) ?? good[0] : undefined;
      if (to) { jump.set(v.id, to.id); star(); continue; }
    }
    keep(v, moved);
  }
  out.put = [...next, ...kept];
  // 자리를 옮긴 문장의 옛 ID도 지운다(새 예문이 그 ID를 쓰지 않으면)
  out.remove = stored.filter((v) => isMine(v.id) && !out.put.some((x) => x.id === v.id)).map((v) => v.id);
  // 3. 찾지 못한 Flag: 그 문장을 남겼으면 그 열쇠로 따라가고, 저장된 문장이 없으면 gone의 열쇠로
  for (const f of flags) {
    if (used.has(f)) continue;
    const g = lineFix(f, undefined);
    const keptAt = lost.some((v) => v.id === f.sentenceRef) ? moved.get(f.sentenceRef) ?? starred.get(f.sentenceRef) : undefined;
    const to = keptAt ?? (sentenceId(f.sentenceRef).kind === 'example' && /gone-\d+$/.test(f.sentenceRef) ? f.sentenceRef : free('gone'));
    const text = stored.find((v) => v.id === f.sentenceRef)?.text;
    final.set(f, { ...g, sentenceRef: to, ...(g.of === undefined && text !== undefined ? { of: g.fix?.text?.old ?? text } : {}) });
  }
  const written = new Set<string>();
  for (const [f, g] of final) {
    written.add(g.sentenceRef);
    if (!same(f, g)) out.flags.push(g);
  }
  out.dropFlags = flags.map((f) => f.sentenceRef).filter((k) => !written.has(k));
  out.cards = cards.flatMap((c) => { const to = c.srcRef === undefined ? undefined : moved.get(c.srcRef) ?? jump.get(c.srcRef); return to !== undefined && to !== c.srcRef ? [{ ...c, srcRef: to }] : []; });
  return out;
}

const dialogue = (p: Pack): boolean => p.source.type !== 'pasted';

/** 대화 묶음에 고침을 입힌 것: 항목의 뜻과 읽기, 줄의 번역과 읽기. 줄의 글은 고치지 않는다(자리가 어긋난다). 붙여 넣은 글은 그대로 돌려준다 */
export function fixPack(pack: Pack, marks: Mark[], flags: Flag[]): Pack {
  if (!dialogue(pack)) return pack;
  const byItem = new Map(marks.flatMap((m) => (m.fix ? [[m.itemId, m.fix] as const] : [])));
  const byLine = new Map(flags.flatMap((f) => (f.fix ? [[f.sentenceRef, f.fix] as const] : [])));
  const items = pack.items.map((it) => {
    const f = byItem.get(it.id);
    if (!f || it.by) return it;
    const next = withCells({ ...it, ...(f.ko ? { ko: f.ko.v } : {}), ...(f.read ? { read: f.read.v } : {}) }, f);
    return same(next, it) ? it : next;
  });
  const lines = pack.lines.map((l) => {
    const f = byLine.get(lineRef(pack.id, l.id));
    if (!f) return l;
    let next = l;
    if (f.ko && f.ko.v !== l.ko) next = { ...next, ko: f.ko.v };
    if (f.read && l.read && f.read.v !== joined(l.read) && parts(f.read.v).length === l.read.length) next = { ...next, read: parts(f.read.v) };
    return next;
  });
  return items.every((it, i) => it === pack.items[i]) && lines.every((l, i) => l === pack.lines[i]) ? pack : { ...pack, items, lines };
}

/** 대화 묶음의 새 판(고침을 입히기 전)이 왔을 때 고침의 상태. 바뀐 표시와 Flag만 돌려준다 */
export function refixPack(pack: Pack, marks: Mark[], flags: Flag[]): { marks: Mark[]; flags: Flag[] } {
  const out = { marks: [] as Mark[], flags: [] as Flag[] };
  if (!dialogue(pack)) return out;
  const items = new Map(pack.items.filter((it) => !it.by).map((it) => [it.id, it]));
  for (const m of marks) {
    const it = items.get(m.itemId);
    if (!m.fix || !it) continue;
    const fix = bare<Fix>({ ko: settle(m.fix.ko, it.ko), read: settle(m.fix.read, it.read ?? ''), ...settleCells(m.fix, it) });
    if (same(fix, m.fix)) continue;
    const { fix: _f, ...rest } = m;
    out.marks.push(fix ? { ...rest, fix } : rest);
  }
  const lines = new Map(pack.lines.map((l) => [lineRef(pack.id, l.id), l]));
  for (const f of flags) {
    const l = lines.get(f.sentenceRef);
    if (!f.fix || !l) continue;
    const fix = bare<LineFix>({ text: f.fix.text, ko: settle(f.fix.ko, l.ko), read: settle(f.fix.read, joined(l.read)) });
    if (same(fix, f.fix)) continue;
    const { fix: _f, ...rest } = f;
    out.flags.push(fix ? { ...rest, fix } : rest);
  }
  return out;
}

const markOf = (s: Snapshot, itemId: string, at: number): Mark => s.marks.find((m) => m.itemId === itemId) ?? { itemId, at };

/** 항목의 뜻·읽기를 고치거나 '대만에서 쓰지 않는 말'로 적는다 */
export function fixItem(s: Snapshot, itemId: string, patch: FixPatch, c: Clock, entry?: LibEntry): Changes {
  const ch = emptyChanges();
  const own = s.items.find((it) => it.id === itemId && it.by);
  const packs = own ? [] : s.packs.filter((p) => dialogue(p) && p.items.some((it) => it.id === itemId && !it.by));
  // 두 묶음이 같은 항목을 정의하면 판이 높은 쪽이 그 항목이다(packItems). 고친 값은 정의하는 묶음 모두에 쓴다
  const item: Pick<Item, 'ko' | 'read' | 'pos' | 'extra'> | undefined = own ?? (packs.length ? packItems(packs).get(itemId) : undefined) ?? (entry?.id === itemId ? entry : undefined);
  if (!item) return ch;
  // 손으로 넣은 단어(직접 넣은 뜻)에는 원본이 없다: 그대로 바꾸고 고침은 적지 않는다(내보내는 표에 나가지 않는다)
  if (own?.by === 'user') {
    const next = directCells({ ...own, ...(patch.ko?.trim() ? { ko: patch.ko.trim() } : {}), ...(patch.read?.trim() ? { read: patch.read.trim() } : {}) }, patch);
    if (!same(next, own)) ch.items = [next];
    if (patch.tw === undefined && !patch.attrs) return ch;
  }
  const direct = own?.by === 'user';
  const old = markOf(s, itemId, c.ms);
  const ko = put(old.fix?.ko, item.ko, direct ? undefined : patch.ko?.trim() || undefined, c.ms);
  const read = put(old.fix?.read, item.read ?? '', direct ? undefined : patch.read?.trim() || undefined, c.ms);
  const cells = direct ? undefined : putCells(old.fix, item, patch, c.ms);
  let mark = withAttrs(withFix(old, bare<Fix>({ ko: ko.fix, read: read.fix, ...cells?.fix })), patch.attrs);
  if (patch.tw !== undefined) {
    const { tw: _t, ...attrs } = mark.attrs ?? {};
    const next = patch.tw ? { ...attrs, tw: { v: 'other', by: 'user' as const } } : attrs;
    const { attrs: _a, ...rest } = mark;
    mark = Object.keys(next).length ? { ...rest, attrs: next } : rest;
    // 대만에서 쓰지 않는 말은 쉬게 한다. 다시 쓰겠다면 표현장에서 푼다
    if (patch.tw) ch.cards.push(...s.cards.filter((k) => k.itemId === itemId && k.status !== 'suspended').map((k): Card => ({ ...k, status: 'suspended', heldBy: 'user' })));
  }
  if (!same(mark, old) || !s.marks.includes(old)) ch.marks.push({ ...mark, at: c.ms });
  const apply = <T extends Pick<Item, 'ko' | 'read' | 'pos' | 'extra'>>(it: T): T => {
    const next = { ...it, ko: ko.value };
    if (read.value !== '' || it.read !== undefined) next.read = read.value;
    return (cells ? cells.set(next) : next) as T;
  };
  if (own && !direct && !same(apply(own), own)) ch.items = [apply(own)];
  if (packs.length) ch.packs = packs.filter((p) => p.items.some((it) => it.id === itemId && !same(apply(it), it))).map((p) => ({ ...p, items: p.items.map((it) => (it.id === itemId ? apply(it) : it)) }));
  if (ch.packs && !ch.packs.length) delete ch.packs;
  return ch;
}

/** 문장의 글·번역·읽기를 고친다. 예문은 variants, 대화의 줄은 그 묶음에 쓴다 */
export function fixLine(s: Snapshot, sentenceRef: string, patch: LinePatch, c: Clock, entry?: LibEntry): Changes {
  const ch = emptyChanges();
  const old: Flag = s.flags.find((f) => f.sentenceRef === sentenceRef) ?? { sentenceRef, at: c.ms, kind: 'fix', resolved: true };
  // of: 자료가 말하는 그 문장(자료실의 예문만). 글을 고친 뒤에도 처음의 글이다
  const done = (fix: LineFix | undefined, of?: string) => ch.flags.push({ ...withFix(old, fix), ...(old.of === undefined && of !== undefined ? { of } : {}), at: c.ms });
  const variant = s.variants.find((v) => v.id === sentenceRef);
  if (variant) {
    const item = s.items.find((it) => it.id === variant.item) ?? s.packs.flatMap((p) => p.items).find((it) => it.id === variant.item);
    let next: Variant = variant;
    const text = put(old.fix?.text, variant.text, patch.text?.trim() || undefined, c.ms);
    if (text.value !== variant.text) {
      // 글을 고치면 그 말의 자리를 다시 찾는다. 찾지 못하는 글은 쓸 수 없다. 조각과 읽기는 글에 묶여 있어 함께 뗀다
      const r = item?.lang ? placeOf({ lang: item.lang, lemma: item.lemma }, text.value) : null;
      if (!r) return emptyChanges();
      const { seg: _s, read: _r, ...rest } = variant;
      next = { ...rest, text: text.value, r };
    }
    const ko = put(old.fix?.ko, variant.ko, patch.ko?.trim(), c.ms);
    if (ko.value !== next.ko) next = { ...next, ko: ko.value };
    if (patch.read && (!next.read || patch.read.length !== next.read.length)) return emptyChanges();
    const read = put(old.fix?.read, joined(variant.read), patch.read ? joined(patch.read) : undefined, c.ms);
    if (next.read && read.value !== joined(next.read)) next = { ...next, read: parts(read.value) };
    const fix = bare<LineFix>({ text: text.fix, ko: ko.fix, read: read.fix });
    // 사용자가 더한 문장에는 원본이 없다: 문장을 바로 바꾸고 고침은 적지 않는다
    if (sentenceId(sentenceRef).kind === 'own') return next === variant ? ch : { ...ch, variants: [next] };
    if (next === variant && same(fix, old.fix)) return ch;
    if (next !== variant) ch.variants = [next];
    done(fix, sentenceId(sentenceRef).kind === 'example' ? old.fix?.text?.old ?? variant.text : undefined);
    return ch;
  }
  // 아직 올라오지 않은 행의 예문(낱말 확인, 검색 결과): 고침만 적는다. 항목과 예문은 만들지 않는다(덱이 만난 말로 세지 않게)
  const k = sentenceId(sentenceRef);
  const x = entry && k.kind === 'example' && k.item === entry.id && /^\d+$/.test(k.n) ? entry.ex[Number(k.n) - 1] : undefined;
  if (entry && x) {
    const text = put(old.fix?.text, x.text, patch.text?.trim() || undefined, c.ms);
    if ((text.value !== x.text && !placeOf(entry, text.value)) || (patch.read && (!x.read || patch.read.length !== x.read.length))) return ch;
    const fix = bare<LineFix>({ text: text.fix, ko: put(old.fix?.ko, x.ko ?? '', patch.ko?.trim(), c.ms).fix, read: put(old.fix?.read, joined(x.read), patch.read ? joined(patch.read) : undefined, c.ms).fix });
    if (!same(fix, old.fix)) done(fix, old.fix?.text?.old ?? x.text);
    return ch;
  }
  const pack = s.packs.find((p) => dialogue(p) && sentenceRef.startsWith(`${p.id}/`));
  const line = pack?.lines.find((l) => lineRef(pack.id, l.id) === sentenceRef);
  // 대화의 줄은 글을 고치지 않는다: 줄에 걸린 모든 항목의 자리가 글에 묶여 있다
  if (!pack || !line || patch.text !== undefined) return ch;
  if (patch.read && (!line.read || patch.read.length !== line.read.length)) return ch;
  const ko = put(old.fix?.ko, line.ko, patch.ko?.trim(), c.ms);
  const read = put(old.fix?.read, joined(line.read), patch.read ? joined(patch.read) : undefined, c.ms);
  const fix = bare<LineFix>({ text: old.fix?.text, ko: ko.fix, read: read.fix });
  const moved = ko.value !== line.ko || read.value !== joined(line.read);
  if (!moved && same(fix, old.fix)) return ch;
  if (moved) ch.packs = [{ ...pack, lines: pack.lines.map((l) => (l === line ? { ...l, ko: ko.value, ...(l.read ? { read: parts(read.value) } : {}) } : l)) }];
  done(fix);
  return ch;
}

/** 고침 하나를 버린다: 자료의 값(old)으로 되돌린다 */
export function unfix(s: Snapshot, target: { itemId: string; field: keyof Fix; key?: string } | { sentenceRef: string; field: keyof LineFix }, c: Clock): Changes {
  if ('itemId' in target) {
    const whole = s.marks.find((m) => m.itemId === target.itemId)?.fix;
    // 풀이의 칸 하나(0.11.0): 자료의 값으로 되돌리면 그 칸의 고침이 없어진다
    if (target.field === 'extra') {
      const x = target.key ? whole?.extra?.[target.key] : undefined;
      return x ? fixItem(s, target.itemId, { extra: { [target.key!]: x.old } }, c) : emptyChanges();
    }
    const f = whole?.[target.field];
    if (!f) return emptyChanges();
    const ch = fixItem(s, target.itemId, { [target.field]: f.old }, c);
    // 아직 올라오지 않은 행의 고침: 표시에서만 지운다
    if (!ch.marks.length) {
      const m = s.marks.find((x) => x.itemId === target.itemId)!;
      const { [target.field]: _x, ...rest } = m.fix!;
      ch.marks.push({ ...withFix(m, bare<Fix>(rest)), at: c.ms });
    }
    return ch;
  }
  const flag = s.flags.find((x) => x.sentenceRef === target.sentenceRef);
  const f = flag?.fix?.[target.field];
  if (!flag || !f) return emptyChanges();
  const ch = fixLine(s, target.sentenceRef, target.field === 'read' ? { read: parts(f.old) } : { [target.field]: f.old }, c);
  // 저장된 문장이 없는 고침(아직 올라오지 않은 행의 예문): 표시에서만 지운다
  if (!ch.flags.length) {
    const { [target.field]: _x, ...rest } = flag.fix!;
    ch.flags.push({ ...withFix(flag, bare<LineFix>(rest)), at: c.ms });
  }
  return ch;
}

/**
 * 앱을 열 때 한 번 하는 손질(두 번 해도 같다). 저장 층이 앱을 열 때와 백업을 되살린 뒤에 부르고, 하루를 시작할 때 엔진도 스스로 부른다.
 * 1. 쓰던 글의 옮김(tidyTexts): 0.5.0까지의 글이 든 항목의 사본을 옮기고 비운다.
 * 2. 고침대로 다시 맞춤: 고침은 적혀 있는데 저장된 항목·예문·대화 묶음의 값이 다르면 고친 값으로 쓴다
 *    (고침을 모르는 옛 앱이 새 자료를 받아 자료의 값으로 다시 쓴 경우). 그 열쇠에 다른 문장이 와 있으면 입히지 않는다
 */
export function tidy(s0: Snapshot): Changes {
  const out = tidyTexts(s0);
  const byId = <T extends { id: string }>(old: T[], add: T[] = []): T[] => [...new Map([...old, ...add].map((x) => [x.id, x])).values()];
  const s: Snapshot = out.packs ? { ...s0, packs: byId(s0.packs, out.packs), items: byId(s0.items, out.items), variants: byId(s0.variants, out.variants) } : s0;
  const fixes = new Map(s.marks.flatMap((m) => (m.fix ? [[m.itemId, m.fix] as const] : [])));
  const items = s.items.flatMap((it) => {
    const f = it.by ? fixes.get(it.id) : undefined;
    if (!f) return [];
    const next = withCells({ ...it, ...(f.ko ? { ko: f.ko.v } : {}), ...(f.read ? { read: f.read.v } : {}) }, f);
    return same(next, it) ? [] : [next];
  });
  const lines = new Map(s.flags.flatMap((f) => (f.fix ? [[f.sentenceRef, f] as const] : [])));
  const variants = s.variants.flatMap((v) => {
    const f = lines.get(v.id);
    if (!f?.fix) return [];
    const fix = f.fix;
    // 이 열쇠의 문장이 그 고침의 문장인지: 자료가 말하는 글(of)이거나 고친 글이어야 한다
    const data = f.of ?? fix.text?.old;
    if (data !== undefined && v.text !== data && v.text !== fix.text?.v) return [];
    let next: Variant = v;
    if (fix.text && v.text !== fix.text.v) {
      const item = s.items.find((it) => it.id === v.item);
      const r = item?.lang ? placeOf({ lang: item.lang, lemma: item.lemma }, fix.text.v) : null;
      if (r) { const { seg: _s, read: _r, ...rest } = v; next = { ...rest, text: fix.text.v, r }; }
    }
    if (fix.ko && next.ko !== fix.ko.v) next = { ...next, ko: fix.ko.v };
    if (fix.read && next.read && joined(next.read) !== fix.read.v && parts(fix.read.v).length === next.read.length) next = { ...next, read: parts(fix.read.v) };
    return next === v ? [] : [next];
  });
  const packs = s.packs.flatMap((p) => { const next = fixPack(p, s.marks, s.flags); return next === p ? [] : [next]; });
  if (items.length) out.items = byId(out.items ?? [], items);
  if (variants.length) out.variants = byId(out.variants ?? [], variants);
  if (packs.length) out.packs = byId(out.packs ?? [], packs);
  return out;
}
