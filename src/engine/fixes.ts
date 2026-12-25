// 고치기(0.6.0, DESIGN 9.7): 저장된 항목과 문장은 '자료 + 고침'이다. 자료가 말하는 것은 자료실의 행과 대화 묶음,
// 사용자가 고친 것은 Mark.fix(항목)와 Flag.fix(문장) 한 곳에만 있고, 둘을 합치는 함수는 fixEntry와 fixPack뿐이다
import type { Card, Changes, Clock, Fix, Fixed, FixPatch, FixRow, Flag, Item, LibEntry, LineFix, LinePatch, Mark, Own, Pack, Range, Refixed, Snapshot, Variant } from './types.ts';
import { findForm } from './libkeys.ts';
import { findInflected } from './forms.ts';
import { emptyChanges } from './plan.ts';
import { lineRef, packItems, sentenceId } from './util.ts';
import { promote } from './decks.ts';
import { tidyTexts } from './reading.ts';
import { ymd, studyDay } from './day.ts';

const exRef = (id: string, i: number): string => `v:${id}:${i + 1}`;
/**
 * 조각마다의 읽기를 한 줄로, 그리고 되돌리기. 엑셀의 모양 그대로다: 조각은 빈칸으로 나누고 조각 안의 빈칸은 `_`(yìbǎi_wǔshí), 문장부호의 읽기는 빈 글자다.
 * 앱, 내보내는 표, 도구가 이 둘만 쓴다
 */
export const readJoin = (read: string[] | undefined): string => (read ?? []).map((x) => x.replace(/ /g, '_')).join(' ');
export const readSplit = (v: string): string[] => v.split(' ').map((x) => x.replace(/_/g, ' '));
const joined = readJoin;
const parts = readSplit;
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
  if (!changed) return e;
  return { ...e, ...(fix?.ko ? { ko: fix.ko.v } : {}), ...(fix?.read ? { read: fix.read.v } : {}), ex };
}

/** 고침 하나와 자료의 값(없으면 undefined)을 견준다: 같아졌으면 지우고, 다르게 바뀌었으면 old를 바꾸고 changed, 없으면 gone */
function settle(f: Fixed | undefined, src: string | undefined): Fixed | undefined {
  if (!f) return undefined;
  const { changed: _c, gone: _g, ...plain } = f;
  if (src === undefined) return f.gone ? f : { ...plain, ...(f.changed ? { changed: true as const } : {}), gone: true };
  if (src === f.v) return undefined;
  if (src !== f.old) return { ...plain, old: src, changed: true };
  return f.gone ? { ...plain, ...(f.changed ? { changed: true as const } : {}) } : f;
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
 * - Flag의 열쇠는 언제나 그 문장이 저장된 열쇠다. 저장된 문장이 없을 때만 `v:<항목>:gone-<n>`으로 간다(그 문장이 다시 오면 of로 찾아 돌아온다).
 * - 행이 없어지면(e가 undefined) 저장된 문장과 열쇠는 그대로 두고 고침에 gone만 적는다.
 * 돌려주는 것은 바뀐 것뿐이다: marks, flags(쓸 줄), dropFlags(지울 열쇠), put(새 예문 전부와 남긴 문장), remove, cards. entry는 고침을 입힌 행
 */
export function refix(id: string, e: LibEntry | undefined, own: Own, stored: Variant[], cards: Card[]): Refixed {
  const out: Refixed = { marks: [], flags: [], dropFlags: [], put: [], remove: [], cards: [] };
  const isMine = (ref: string) => { const k = sentenceId(ref); return k.kind === 'example' && k.item === id; };
  const flags = own.flags.filter((f) => isMine(f.sentenceRef));
  let mark = own.mark;
  if (mark?.fix) {
    const fix = bare<Fix>({ ko: settle(mark.fix.ko, e?.ko), read: settle(mark.fix.read, e ? e.read ?? '' : undefined) });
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
    const { of: _o, ...rest } = lineFix(f, x);
    final.set(f, { ...rest, sentenceRef: exRef(id, i), of: x.text });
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
  const off = (ref: string, list: Iterable<Flag>) => [...list].some((f) => f.sentenceRef === ref && !f.resolved);
  const usable = next.some((v) => !off(v.id, final.values())) || stored.some((v) => !isMine(v.id) && !off(v.id, own.flags));
  const needed = new Set(cards.map((c) => c.srcRef));
  const taken = new Set([...stored.map((v) => v.id), ...ids, ...flags.map((f) => f.sentenceRef)]);
  const free = (word: 'kept' | 'gone'): string => { for (let n = 1; ; n++) if (!taken.has(`v:${id}:${word}-${n}`)) { taken.add(`v:${id}:${word}-${n}`); return `v:${id}:${word}-${n}`; } };
  const kept: Variant[] = [];
  for (const v of lost) {
    if (!needed.has(v.id) && (usable || off(v.id, flags))) continue;
    const to = ids.has(v.id) ? free('kept') : v.id;
    moved.set(v.id, to);
    kept.push(to === v.id ? v : { ...v, id: to });
  }
  out.put = [...next, ...kept];
  // 자리를 옮긴 문장의 옛 ID도 지운다(새 예문이 그 ID를 쓰지 않으면)
  out.remove = stored.filter((v) => isMine(v.id) && !out.put.some((x) => x.id === v.id)).map((v) => v.id);
  // 3. 찾지 못한 Flag: 그 문장을 남겼으면 그 열쇠로 따라가고, 저장된 문장이 없으면 gone의 열쇠로
  for (const f of flags) {
    if (used.has(f)) continue;
    const g = lineFix(f, undefined);
    const to = lost.some((v) => v.id === f.sentenceRef) && moved.has(f.sentenceRef) ? moved.get(f.sentenceRef)! : sentenceId(f.sentenceRef).kind === 'example' && /gone-\d+$/.test(f.sentenceRef) ? f.sentenceRef : free('gone');
    const text = stored.find((v) => v.id === f.sentenceRef)?.text;
    final.set(f, { ...g, sentenceRef: to, ...(g.of === undefined && text !== undefined ? { of: g.fix?.text?.old ?? text } : {}) });
  }
  const written = new Set<string>();
  for (const [f, g] of final) {
    written.add(g.sentenceRef);
    if (!same(f, g)) out.flags.push(g);
  }
  out.dropFlags = flags.map((f) => f.sentenceRef).filter((k) => !written.has(k));
  out.cards = cards.flatMap((c) => { const to = c.srcRef === undefined ? undefined : moved.get(c.srcRef); return to !== undefined && to !== c.srcRef ? [{ ...c, srcRef: to }] : []; });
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
    const next = { ...it, ...(f.ko ? { ko: f.ko.v } : {}), ...(f.read ? { read: f.read.v } : {}) };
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
    const fix = bare<Fix>({ ko: settle(m.fix.ko, it.ko), read: settle(m.fix.read, it.read ?? '') });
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

/** 칸 하나를 고친다: 자료의 값으로 고치면 고침이 없어진다. old는 처음의 자료 값 그대로다 */
function put(f: Fixed | undefined, cur: string, v: string | undefined, at: number): { fix: Fixed | undefined; value: string } {
  if (v === undefined) return { fix: f, value: cur };
  const old = f?.old ?? cur;
  return v === old ? { fix: undefined, value: old } : { fix: { v, old, at }, value: v };
}

const markOf = (s: Snapshot, itemId: string, at: number): Mark => s.marks.find((m) => m.itemId === itemId) ?? { itemId, at };

/** 항목의 뜻·읽기를 고치거나 '대만에서 쓰지 않는 말'로 적는다 */
export function fixItem(s: Snapshot, itemId: string, patch: FixPatch, c: Clock, entry?: LibEntry): Changes {
  const ch = emptyChanges();
  const own = s.items.find((it) => it.id === itemId && it.by);
  const packs = own ? [] : s.packs.filter((p) => dialogue(p) && p.items.some((it) => it.id === itemId && !it.by));
  // 두 묶음이 같은 항목을 정의하면 판이 높은 쪽이 그 항목이다(packItems). 고친 값은 정의하는 묶음 모두에 쓴다
  const item: Pick<Item, 'ko' | 'read'> | undefined = own ?? (packs.length ? packItems(packs).get(itemId) : undefined) ?? (entry?.id === itemId ? entry : undefined);
  if (!item) return ch;
  const old = markOf(s, itemId, c.ms);
  const ko = put(old.fix?.ko, item.ko, patch.ko?.trim() || undefined, c.ms);
  const read = put(old.fix?.read, item.read ?? '', patch.read?.trim() || undefined, c.ms);
  let mark = withFix(old, bare<Fix>({ ko: ko.fix, read: read.fix }));
  if (patch.tw !== undefined) {
    const { tw: _t, ...attrs } = mark.attrs ?? {};
    const next = patch.tw ? { ...attrs, tw: { v: 'other', by: 'user' as const } } : attrs;
    const { attrs: _a, ...rest } = mark;
    mark = Object.keys(next).length ? { ...rest, attrs: next } : rest;
    // 대만에서 쓰지 않는 말은 쉬게 한다. 다시 쓰겠다면 표현장에서 푼다
    if (patch.tw) ch.cards.push(...s.cards.filter((k) => k.itemId === itemId && k.status !== 'suspended').map((k): Card => ({ ...k, status: 'suspended', heldBy: 'user' })));
  }
  if (!same(mark, old) || !s.marks.includes(old)) ch.marks.push({ ...mark, at: c.ms });
  const apply = <T extends Pick<Item, 'ko' | 'read'>>(it: T): T => {
    const next = { ...it, ko: ko.value };
    if (read.value !== '' || it.read !== undefined) next.read = read.value;
    return next;
  };
  if (own && (ko.value !== own.ko || read.value !== (own.read ?? ''))) ch.items = [apply(own)];
  if (packs.length) ch.packs = packs.filter((p) => p.items.some((it) => it.id === itemId && (ko.value !== it.ko || read.value !== (it.read ?? '')))).map((p) => ({ ...p, items: p.items.map((it) => (it.id === itemId ? apply(it) : it)) }));
  if (ch.packs && !ch.packs.length) delete ch.packs;
  return ch;
}

/** 문장의 글·번역·읽기를 고친다. 예문은 variants, 대화의 줄은 그 묶음에 쓴다 */
export function fixLine(s: Snapshot, sentenceRef: string, patch: LinePatch, c: Clock): Changes {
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
    if (next === variant) return ch;
    ch.variants = [next];
    done(bare<LineFix>({ text: text.fix, ko: ko.fix, read: read.fix }), sentenceId(sentenceRef).kind === 'example' ? old.fix?.text?.old ?? variant.text : undefined);
    return ch;
  }
  const pack = s.packs.find((p) => dialogue(p) && sentenceRef.startsWith(`${p.id}/`));
  const line = pack?.lines.find((l) => lineRef(pack.id, l.id) === sentenceRef);
  // 대화의 줄은 글을 고치지 않는다: 줄에 걸린 모든 항목의 자리가 글에 묶여 있다
  if (!pack || !line || patch.text !== undefined) return ch;
  if (patch.read && (!line.read || patch.read.length !== line.read.length)) return ch;
  const ko = put(old.fix?.ko, line.ko, patch.ko?.trim(), c.ms);
  const read = put(old.fix?.read, joined(line.read), patch.read ? joined(patch.read) : undefined, c.ms);
  if (ko.value === line.ko && read.value === joined(line.read)) return ch;
  ch.packs = [{ ...pack, lines: pack.lines.map((l) => (l === line ? { ...l, ko: ko.value, ...(l.read ? { read: parts(read.value) } : {}) } : l)) }];
  done(bare<LineFix>({ text: old.fix?.text, ko: ko.fix, read: read.fix }));
  return ch;
}

/** 고침 하나를 버린다: 자료의 값(old)으로 되돌린다 */
export function unfix(s: Snapshot, target: { itemId: string; field: keyof Fix } | { sentenceRef: string; field: keyof LineFix }, c: Clock): Changes {
  if ('itemId' in target) {
    const f = s.marks.find((m) => m.itemId === target.itemId)?.fix?.[target.field];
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
  const f = s.flags.find((x) => x.sentenceRef === target.sentenceRef)?.fix?.[target.field];
  if (!f) return emptyChanges();
  return fixLine(s, target.sentenceRef, target.field === 'read' ? { read: parts(f.old) } : { [target.field]: f.old }, c);
}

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
  const langOf = (id: string): FixRow['lang'] => items.get(id)?.lang ?? (id.startsWith('zh:') ? 'zh-TW' : 'en');
  for (const m of s.marks) {
    const head = { id: m.itemId, lang: langOf(m.itemId), lemma: items.get(m.itemId)?.lemma ?? '' };
    for (const field of ['ko', 'read'] as const) {
      const f = m.fix?.[field];
      if (f) rows.push({ ...head, field, old: f.old, now: f.v, at: f.at, ...flagsOf(f) });
    }
    if (m.attrs?.tw?.by === 'user') rows.push({ ...head, field: 'tw', old: '', now: m.attrs.tw.v, at: m.at });
  }
  const variants = new Map(s.variants.map((v) => [v.id, v]));
  const lines = new Map(s.packs.flatMap((p) => p.lines.map((l) => [lineRef(p.id, l.id), { text: l.text, lang: p.lang }] as const)));
  for (const f of s.flags) {
    const v = variants.get(f.sentenceRef);
    const kind = sentenceId(f.sentenceRef);
    const line = lines.get(f.sentenceRef);
    const id = v?.item ?? (kind.kind === 'other' ? f.sentenceRef : kind.item);
    const text = v?.text ?? line?.text ?? '';
    const of = f.of ?? f.fix?.text?.old ?? text;
    const head = { id, lang: line?.lang ?? langOf(id), lemma: items.get(id)?.lemma ?? '', ref: f.sentenceRef, of };
    for (const field of ['text', 'ko', 'read'] as const) {
      const x = f.fix?.[field];
      if (x) rows.push({ ...head, field: `ex.${field}`, old: x.old, now: x.v, at: x.at, ...flagsOf(x) });
    }
    if (!f.resolved) rows.push({ ...head, field: 'ex.removed', old: text, now: '', at: f.at });
  }
  return rows;
}

/** 내보내는 표(CSV). 첫 줄은 칸의 이름이다 */
export function fixCsv(rows: FixRow[], tz: number): string {
  const cell = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
  const date = (ms: number) => { const n = String(ymd(studyDay({ ms, tz }))); return `${n.slice(0, 4)}-${n.slice(4, 6)}-${n.slice(6, 8)}`; };
  return [['id', 'lang', 'lemma', 'field', 'ref', 'old', 'now', 'date', 'of'], ...rows.map((r) => [r.id, r.lang, r.lemma, r.field, r.ref ?? '', r.old, r.now, date(r.at), r.of ?? ''])].map((row) => row.map(cell).join(',')).join('\n');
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
    const next = { ...it, ...(f.ko ? { ko: f.ko.v } : {}), ...(f.read ? { read: f.read.v } : {}) };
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
