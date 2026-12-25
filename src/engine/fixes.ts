// 고치기(0.6.0, DESIGN 9.7): 저장된 항목과 문장은 '자료 + 고침'이다. 자료가 말하는 것은 자료실의 행과 대화 묶음,
// 사용자가 고친 것은 Mark.fix(항목)와 Flag.fix(문장) 한 곳에만 있고, 둘을 합치는 함수는 fixEntry와 fixPack뿐이다
import type { Card, Changes, Clock, Fix, Fixed, FixPatch, FixRow, Flag, Item, LibEntry, LineFix, LinePatch, Mark, Own, Pack, Range, Snapshot, Variant } from './types.ts';
import { findForm } from './libkeys.ts';
import { findInflected } from './forms.ts';
import { emptyChanges } from './plan.ts';
import { lineRef } from './util.ts';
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

/** 자료에서 없어진 문장의 Flag가 갖는 열쇠: 어떤 예문도 이 열쇠를 갖지 못한다 */
const goneRef = (id: string, taken: Set<string>): string => { for (let n = 1; ; n++) if (!taken.has(`v:${id}:gone-${n}`)) return `v:${id}:gone-${n}`; };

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

/** 새 자료(고침을 입히기 전의 행)가 왔을 때 고침의 상태. 바뀐 것이 없으면 넘겨받은 것 그대로다 */
export function refix(e: LibEntry | undefined, own: Own): Own {
  let mark = own.mark;
  if (mark?.fix) {
    const fix = bare<Fix>({ ko: settle(mark.fix.ko, e?.ko), read: settle(mark.fix.read, e ? e.read ?? '' : undefined) });
    if (!same(fix, mark.fix)) {
      const { fix: _f, ...rest } = mark;
      mark = fix ? { ...rest, fix } : rest;
    }
  }
  // 문장의 Flag: 자료가 말하는 그 문장(of)을 새 자료에서 찾아 열쇠를 그 자리로 옮긴다. 원본이 고친 글이 되었으면 그 글로 찾는다. 없으면 gone의 열쇠로 옮긴다
  const id = e?.id ?? own.mark?.itemId;
  const mine = (f: Flag) => id !== undefined && f.sentenceRef.startsWith(`v:${id}:`);
  const taken = new Set<string>();
  const flags = own.flags.map((f) => {
    if (!mine(f)) return f;
    const at = e ? e.ex.findIndex((x, n) => (f.of !== undefined ? x.text === f.of || x.text === f.fix?.text?.v : exRef(e.id, n) === f.sentenceRef)) : -1;
    const x = at >= 0 ? e!.ex[at] : undefined;
    const fix = f.fix ? bare<LineFix>({ text: settle(f.fix.text, x?.text), ko: settle(f.fix.ko, x ? x.ko ?? '' : undefined), read: settle(f.fix.read, x ? joined(x.read) : undefined) }) : undefined;
    const ref = x ? exRef(e!.id, at) : /:gone-\d+$/.test(f.sentenceRef) ? f.sentenceRef : goneRef(id!, new Set([...own.flags.map((y) => y.sentenceRef), ...taken]));
    taken.add(ref);
    const of = x ? x.text : f.of;
    if (ref === f.sentenceRef && same(fix, f.fix) && of === f.of) return f;
    const { fix: _f, of: _o, ...rest } = f;
    return { ...rest, sentenceRef: ref, ...(of !== undefined ? { of } : {}), ...(fix ? { fix } : {}) };
  });
  // 자료가 스스로 '대만에서 쓰지 않는 말'이라고 하면 사용자의 표시는 지운다(한 곳에만 둔다)
  if (mark?.attrs?.tw?.by === 'user' && e && (e.attrs.tw === mark.attrs.tw.v || e.tags.includes('tw:other'))) {
    const { tw: _t, ...attrs } = mark.attrs;
    const { attrs: _a, ...rest } = mark;
    mark = Object.keys(attrs).length ? { ...rest, attrs } : rest;
  }
  return mark === own.mark && flags.every((f, i) => f === own.flags[i]) ? own : { ...(mark ? { mark } : {}), flags };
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
const withFix = <T extends { fix?: object }>(row: T, fix: object | undefined): T => {
  const { fix: _f, ...rest } = row;
  return (fix ? { ...rest, fix } : rest) as T;
};

/** 항목의 뜻·읽기를 고치거나 '대만에서 쓰지 않는 말'로 적는다 */
export function fixItem(s: Snapshot, itemId: string, patch: FixPatch, c: Clock, entry?: LibEntry): Changes {
  const ch = emptyChanges();
  const own = s.items.find((it) => it.id === itemId && it.by);
  const packs = own ? [] : s.packs.filter((p) => dialogue(p) && p.items.some((it) => it.id === itemId && !it.by));
  const item: Pick<Item, 'ko' | 'read'> | undefined = own ?? packs[0]?.items.find((it) => it.id === itemId) ?? (entry?.id === itemId ? entry : undefined);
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
  if (packs.length && (ko.value !== item.ko || read.value !== (item.read ?? ''))) ch.packs = packs.map((p) => ({ ...p, items: p.items.map((it) => (it.id === itemId ? apply(it) : it)) }));
  if (same(ch, emptyChanges())) return ch;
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
    done(bare<LineFix>({ text: text.fix, ko: ko.fix, read: read.fix }), /^v:.+:\d+$/.test(sentenceRef) && !sentenceRef.includes('/') ? old.fix?.text?.old ?? variant.text : undefined);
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

/** 고친 것과 제외한 문장을 모은 줄: 항목의 뜻, 읽기, 대만에서 안 씀, 그리고 문장의 글, 번역, 읽기, 제외 */
export function fixRows(s: Snapshot): FixRow[] {
  const items = new Map<string, Item & { lang: FixRow['lang'] }>();
  for (const p of s.packs) for (const it of p.items) items.set(it.id, { ...it, lang: it.lang ?? p.lang });
  for (const it of s.items) if (it.lang) items.set(it.id, { ...it, lang: it.lang });
  const rows: FixRow[] = [];
  const flagsOf = (x: Fixed) => ({ ...(x.changed ? { changed: true as const } : {}), ...(x.gone ? { gone: true as const } : {}) });
  for (const m of s.marks) {
    const it = items.get(m.itemId);
    const head = { id: m.itemId, lang: it?.lang ?? (m.itemId.startsWith('zh') ? 'zh-TW' as const : 'en' as const), lemma: it?.lemma ?? '' };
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
    const it = v ? items.get(v.item) : undefined;
    const line = lines.get(f.sentenceRef);
    const head = { id: v?.item ?? f.sentenceRef, lang: it?.lang ?? line?.lang ?? ('en' as const), lemma: it?.lemma ?? '', ref: f.sentenceRef };
    for (const field of ['text', 'ko', 'read'] as const) {
      const x = f.fix?.[field];
      if (x) rows.push({ ...head, field: `ex.${field}`, old: x.old, now: x.v, at: x.at, ...flagsOf(x) });
    }
    if (!f.resolved) rows.push({ ...head, field: 'ex.removed', old: v?.text ?? line?.text ?? '', now: '', at: f.at });
  }
  return rows;
}

/** 내보내는 표(CSV). 첫 줄은 칸의 이름이다 */
export function fixCsv(rows: FixRow[], tz: number): string {
  const cell = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
  const date = (ms: number) => { const n = String(ymd(studyDay({ ms, tz }))); return `${n.slice(0, 4)}-${n.slice(4, 6)}-${n.slice(6, 8)}`; };
  return [['id', 'lang', 'lemma', 'field', 'ref', 'old', 'now', 'date'], ...rows.map((r) => [r.id, r.lang, r.lemma, r.field, r.ref ?? '', r.old, r.now, date(r.at)])].map((row) => row.map(cell).join(',')).join('\n');
}

/**
 * 새 자료에서 예문이 바뀔 때 넣을 것, 지울 것, 따라가야 하는 카드. old는 그 항목의 저장된 문장 전부, next는 새 자료의 예문(고침을 입힌 것)이다.
 * 같은 글이면 같은 문장이다(자리가 옮겨 가도): 카드의 처음 문장(srcRef)은 그 문장의 새 ID를 따라간다.
 * 새 자료에 없는 문장은 지우되, 카드가 처음 만난 문장과, 제외하지 않은 문장이 하나도 남지 않게 될 때의 전의 문장은 남긴다.
 * 남기는 문장의 ID를 새 예문이 차지했으면 어떤 예문도 갖지 못하는 ID(`v:<항목>:kept-<n>`)로 옮긴다. 지운 글에서 남긴 문장은 건드리지 않는다
 */
export function keepSentences(old: Variant[], next: Variant[], flags: Flag[], cards: Card[]): { put: Variant[]; remove: string[]; cards: Card[] } {
  const example = (v: Variant) => /^v:.+:(\d+|kept-\d+)$/.test(v.id) && !v.id.includes('/');
  const excluded = new Set(flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
  const byText = new Map(next.map((v) => [v.text, v]));
  const ids = new Set(next.map((v) => v.id));
  const moved = new Map<string, string>();
  const lost: Variant[] = [];
  for (const v of old.filter(example)) {
    const now = byText.get(v.text);
    if (now) moved.set(v.id, now.id);
    else lost.push(v);
  }
  const needed = new Set(cards.map((c) => c.srcRef));
  const noneUsable = !next.some((v) => !excluded.has(v.id));
  const taken = new Set([...old.map((v) => v.id), ...ids]);
  const kept: Variant[] = [];
  for (const v of lost) {
    if (!needed.has(v.id) && !(noneUsable && !excluded.has(v.id))) continue;
    let id = v.id;
    if (ids.has(id)) {
      for (let n = 1; ; n++) if (!taken.has(`v:${v.item}:kept-${n}`)) { id = `v:${v.item}:kept-${n}`; break; }
      taken.add(id);
      moved.set(v.id, id);
    } else moved.set(v.id, id);
    kept.push(id === v.id ? v : { ...v, id });
  }
  const put = [...next, ...kept];
  const stay = new Set(put.map((v) => v.id));
  return {
    put,
    remove: old.filter((v) => example(v) && !stay.has(v.id)).map((v) => v.id),
    cards: cards.flatMap((c) => { const to = c.srcRef === undefined ? undefined : moved.get(c.srcRef); return to !== undefined && to !== c.srcRef ? [{ ...c, srcRef: to }] : []; }),
  };
}
