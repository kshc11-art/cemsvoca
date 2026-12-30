// 고치기의 화면이 쓰는 셈: 한 화면에서 고친 것을 모아 한 번의 변경으로 만든다. 고치는 규칙과 적는 자리는 엔진(fixes.ts)이 정한다.
import { fixItem, fixLine, idsOf, renameWord, lineSentence, packItems, promote, unflag } from '../engine/index.ts';
import type { Changes, Clock, FixPatch, Item, Lang, LibEntry, Pack, Sentence, Snapshot, Span, Variant } from '../engine/index.ts';
import { type CellId, markOf, sourceOf, valueOf } from './cells.ts';
import { applyChanges, mergeChanges, NO_CHANGES } from './changes.ts';
import { itemLang } from './format.ts';

/** 기본형을 고칠 수 있는 말인가: 직접 만든 말만. 엔진에 빈 이름을 물어 '같음'이면 그렇다 */
export const canRename = (s: Snapshot, id: string, c: Clock): boolean => { const x = renameWord(s, id, '', c); return 'refused' in x && x.refused === 'same'; };

/** 고치는 중인 값. 고친 칸만 들어 있다. entry: 아직 만나지 않은 자료실의 단어를 고칠 때 그 행. also: 고친 단어마다 다른 문장도 함께 고칠지(정하지 않았으면 placesOf의 처음 값) */
export type Draft = {
  ref?: string; entry?: LibEntry; text?: string; ko?: string; read?: string[];
  items: Record<string, FixPatch>;
  /** 직접 만든 말의 고친 기본형 */
  lemma?: { id: string; v: string };
  also?: Record<string, boolean>;
};

export type FixSentence = { ref: string; /** 대화의 줄은 글을 고치지 않는다 */ isLine: boolean; lang: Lang; text: string; ko: string; seg?: string[]; read?: string[]; spans: Span[] };

const promoted = (entry: LibEntry): Variant[] => promote(entry, '').variants;
const isDialogue = (p: Pack) => p.source.type !== 'pasted';
/** 고칠 수 있는 항목 모두: 자료실과 사전에서 온 것, 대화의 것 */
export function itemsOf(s: Snapshot): Map<string, Item> {
  const out = new Map<string, Item>(packItems(s.packs.filter(isDialogue)));
  for (const it of s.items) if (it.by) out.set(it.id, it);
  return out;
}

/** 고칠 수 있는 문장. 붙여 넣은 글의 문장은 사용자의 글이라 여기에 없다. entry: 아직 만나지 않은 자료실의 단어(예문이 저장되어 있지 않다) */
export function sentenceAt(s: Snapshot, ref: string, entry?: LibEntry): FixSentence | null {
  const v = s.variants.find((x) => x.id === ref);
  if (v) return { ref, isLine: false, lang: itemLang({ id: v.item, lang: s.items.find((it) => it.id === v.item)?.lang }), text: v.text, ko: v.ko, seg: v.seg, read: v.read, spans: [{ item: v.item, r: v.r }, ...(v.more ?? [])] };
  const x = entry && promoted(entry).find((y) => y.id === ref);
  if (x) return { ref, isLine: false, lang: entry.lang, text: x.text, ko: x.ko, seg: x.seg, read: x.read, spans: [{ item: entry.id, r: x.r }] };
  const pack = s.packs.find((p) => isDialogue(p) && ref.startsWith(`${p.id}/`));
  const line = pack?.lines.find((l) => `${pack.id}/${l.id}` === ref);
  return pack && line ? { ref, isLine: true, lang: pack.lang, text: line.text, ko: line.ko, seg: line.seg, read: line.read, spans: line.spans } : null;
}

/** 그 말이 쓰인 문장 모두: 시작한 묶음의 줄과 예문. 제외한 것도 든다. 엔진의 memoryOf는 카드가 있을 때만 준다 */
export function sentencesOf(s: Snapshot, item: Item, entry?: LibEntry): Sentence[] {
  const started = s.packs.filter((p) => s.progress.some((x) => x.packId === p.id && x.status !== 'new'));
  const own = s.variants.filter((v) => idsOf(s, item.id).includes(v.item));
  return [
    ...started.flatMap((p) => p.lines.filter((l) => l.spans.some((sp) => sp.item === item.id)).map((l) => lineSentence(p, l))),
    ...(own.length || !entry ? own : promoted(entry)).map((v): Sentence => ({ ref: v.id, lang: entry?.lang ?? itemLang(item), text: v.text, ko: v.ko, spans: [], variant: true })),
  ];
}

/** 제외한 문장인지: 되돌릴 것이 있으면 그렇다. 지운 글에서 남긴 문장이 그 줄의 제외를 따르는 것까지 엔진이 정한다 */
export const isOut = (s: Snapshot, ref: string): boolean => unflag(s, ref).flags.length > 0;

/** 저장된 항목이거나, 아직 만나지 않은 행 */
export const itemIn = (s: Snapshot, d: Pick<Draft, 'entry'>, id: string): Item | LibEntry | undefined => itemsOf(s).get(id) ?? (d.entry?.id === id ? d.entry : undefined);

const same = (a = '', b = '') => a.replace(/[\s'’]/g, '').toLowerCase() === b.replace(/[\s'’]/g, '').toLowerCase();
/** 한 글자는 문장마다 읽기가 다르다(了, 得, 還). 두 글자부터는 같은 말이면 읽기도 같다 */
const isWhole = (text: string) => [...text].length > 1;

function setRead(s: Snapshot, d: Draft, id: string, value: string): Draft {
  const { read: _r, ...rest } = d.items[id] ?? {};
  const { [id]: _i, ...others } = d.items;
  const next = value === (itemIn(s, d, id)?.read ?? '') ? rest : { ...rest, read: value };
  return { ...d, items: Object.keys(next).length ? { ...others, [id]: next } : others };
}
function setPieces(base: FixSentence, d: Draft, at: number[], value: string): Draft {
  const { read: _r, ...rest } = d;
  const read = (d.read ?? base.read!).map((x, i) => (at.includes(i) ? value : x));
  return read.every((x, i) => x === base.read![i]) ? rest : { ...rest, read };
}

/** 누른 조각에 걸린 표현 */
export function under(base: FixSentence, i: number): string[] {
  const from = base.seg!.slice(0, i).join('').length;
  const to = from + base.seg![i]!.length;
  return base.spans.filter((sp) => sp.r.some(([a, b]) => a < to && from < b)).map((sp) => sp.item);
}
/** 한 글자의 조각에 걸린 표현(읽기가 같던 것). 같은 글자라도 뜻마다 읽기가 달라 표현은 켜야 함께 바뀐다. 두 글자부터는 묻지 않아 null */
export function wordOf(s: Snapshot, d: Draft, i: number): { ids: string[]; isOn: boolean } | null {
  const base = sentenceAt(s, d.ref!, d.entry)!;
  const text = base.seg![i]!;
  if (isWhole(text)) return null;
  const ids = under(base, i).filter((id) => { const it = itemIn(s, d, id); return it?.lemma === text && same(it.read, base.read![i]); });
  return ids.length ? { ids, isOn: ids.every((id) => d.items[id]?.read !== undefined) } : null;
}
export function withWord(s: Snapshot, d: Draft, i: number, isOn: boolean): Draft {
  const now = d.read?.[i];
  return (wordOf(s, d, i)?.ids ?? []).reduce((out, id) => setRead(s, out, id, isOn && now !== undefined ? now : itemIn(s, d, id)!.read ?? ''), d);
}

/** 문장의 조각 하나의 읽기. 같은 읽기로 적혀 있던 그 말의 표현도 따라간다(한 글자는 켠 때만) */
export function withPiece(s: Snapshot, d: Draft, i: number, value: string): Draft {
  const base = sentenceAt(s, d.ref!, d.entry)!;
  const [text, old] = [base.seg![i]!, base.read![i]!];
  const at = base.seg!.flatMap((x, k) => (k === i || (isWhole(text) && x === text && same(base.read![k], old)) ? [k] : []));
  let out = setPieces(base, d, at, value);
  if (isWhole(text)) for (const it of itemsOf(s).values()) { if (it.lemma === text && same(it.read, old)) out = setRead(s, out, it.id, value); }
  else if (wordOf(s, d, i)?.isOn) out = withWord(s, out, i, value !== old);
  return out;
}
/** 표현의 읽기. 보고 있는 문장에 같은 읽기로 적힌 그 말도 따라간다 */
export function withItemRead(s: Snapshot, d: Draft, id: string, value: string): Draft {
  const item = itemIn(s, d, id);
  if (!item) return d;
  const base = d.ref === undefined ? null : sentenceAt(s, d.ref, d.entry);
  const at = base?.read ? base.seg!.flatMap((x, k) => (x === item.lemma && same(base.read![k], item.read) ? [k] : [])) : [];
  const out = at.length ? setPieces(base!, d, at, value) : d;
  return setRead(s, out, id, value);
}

export type Place = { text: string; old: string; now: string; refs: string[]; isOn: boolean };
/** 고친 단어마다, 같은 말이 고치기 전의 읽기로 적힌 다른 문장들 */
export function placesOf(s: Snapshot, d: Draft): Place[] {
  const words = new Map<string, { old: string; now: string }>();
  const base = d.ref === undefined ? null : sentenceAt(s, d.ref, d.entry);
  if (base?.read) d.read?.forEach((now, i) => { if (now !== base.read![i]) words.set(base.seg![i]!, { old: base.read![i]!, now }); });
  for (const [id, { read }] of Object.entries(d.items)) { const it = itemIn(s, d, id); if (it && read !== undefined && !words.has(it.lemma)) words.set(it.lemma, { old: it.read ?? '', now: read }); }
  // 읽기가 없던 단어에 새로 넣는 것은 다른 문장의 읽기를 고치는 일이 아니다
  for (const [text, { old }] of words) if (!old) words.delete(text);
  if (!words.size) return [];
  const all = [
    ...s.variants.map((v) => ({ ref: v.id, seg: v.seg, read: v.read })),
    ...s.packs.filter(isDialogue).flatMap((p) => p.lines.map((l) => ({ ref: `${p.id}/${l.id}`, seg: l.seg, read: l.read }))),
  ];
  return [...words].map(([text, { old, now }]) => ({
    text, old, now, isOn: d.also?.[text] ?? isWhole(text),
    refs: all.filter((x) => x.ref !== d.ref && x.read && x.seg?.some((t, i) => t === text && same(x.read![i], old))).map((x) => x.ref),
  })).filter((p) => p.refs.length > 0);
}

/** 사용자가 '대만에서 쓰지 않는 말'로 적어 두었는지 */
export const isTw = (s: Snapshot, id: string): boolean => s.marks.find((m) => m.itemId === id)?.attrs?.tw?.by === 'user';

// ── 말의 칸(0.11.0) ──

/** 아직 만나지 않은 행도 항목의 모양으로 본다 */
export function wordIn(s: Snapshot, d: Pick<Draft, 'entry'>, id: string): Item | undefined {
  const it = itemsOf(s).get(id);
  return it ?? (d.entry?.id === id ? promote(d.entry, '').item : undefined);
}
const spotOf = (id: CellId): ['extra' | 'attrs', string] | null => (id.startsWith('x.') ? ['extra', id.slice(2)] : id.startsWith('a.') ? ['attrs', id.slice(2)] : null);
/** 고치는 중인 값. 손대지 않은 칸은 undefined */
export function draftOf(d: Draft, itemId: string, id: CellId): string | undefined {
  if (id === 'lemma') return d.lemma?.v;
  const patch = d.items[itemId];
  const spot = spotOf(id);
  if (spot) return patch?.[spot[0]]?.[spot[1]];
  return id === 'tw' ? (patch?.tw === undefined ? undefined : patch.tw ? 'other' : '') : patch?.[id as 'ko' | 'read' | 'pos'];
}
/** 칸 하나를 적는다. 저장된 값과 같아지면 고친 것이 아니다 */
export function withCell(s: Snapshot, d: Draft, itemId: string, id: CellId, value: string): Draft {
  if (id === 'read') return withItemRead(s, d, itemId, value);
  const item = wordIn(s, d, itemId);
  if (id === 'lemma') { const { lemma: _l, ...rest } = d; return value === item?.lemma ? rest : { ...rest, lemma: { id: itemId, v: value } }; }
  const isSame = item !== undefined && value === valueOf(item, markOf(s, itemId), id);
  const { ...patch } = d.items[itemId] ?? {};
  const spot = spotOf(id);
  if (spot) {
    const { [spot[1]]: _v, ...cells } = patch[spot[0]] ?? {};
    const next = isSame ? cells : { ...cells, [spot[1]]: value };
    if (Object.keys(next).length) patch[spot[0]] = next; else delete patch[spot[0]];
  } else if (id === 'tw') { if (isSame) delete patch.tw; else patch.tw = value !== ''; }
  else if (isSame) delete patch[id as 'ko' | 'pos'];
  else patch[id as 'ko' | 'pos'] = value;
  const { [itemId]: _p, ...others } = d.items;
  return { ...d, items: Object.keys(patch).length ? { ...others, [itemId]: patch } : others };
}
/** 칸 하나의 지금: 고치는 중이면 그 값. isChanged: 자료의 값과 다름(직접 만든 말은 저장된 값과 다름) */
export function cellAt(s: Snapshot, d: Draft, item: Item, id: CellId): { now: string; source: string; isChanged: boolean } {
  const mark = markOf(s, item.id);
  const [now, source] = [draftOf(d, item.id, id) ?? valueOf(item, mark, id), sourceOf(item, mark, id)];
  return { now, source, isChanged: now.trim() !== source.trim() };
}

/** 실제로 달라진 칸만. 처음 값과 같게 되돌린 것과 빈 뜻은 고친 것이 아니다. 자료의 값으로 되돌린 속성은 빈 글로 보낸다: 사용자의 값을 거둔다 */
function realOf(s: Snapshot, d: Draft): { base: FixSentence | null; line: { text?: string; ko?: string; read?: string[] }; items: [id: string, patch: Draft['items'][string]][]; lemma?: { id: string; v: string } } {
  const base = d.ref === undefined ? null : sentenceAt(s, d.ref, d.entry);
  const [text, ko] = [d.text?.trim(), d.ko?.trim()];
  const line = base ? { ...(text !== undefined && text !== base.text && { text }), ...(ko !== undefined && ko !== base.ko && { ko }), ...(d.read && { read: d.read }) } : {};
  const items = Object.entries(d.items).flatMap(([id, patch]): [string, typeof patch][] => {
    const it = itemIn(s, d, id);
    const word = wordIn(s, d, id);
    const mark = markOf(s, id);
    const cells = (kind: 'extra' | 'attrs') => Object.fromEntries(Object.entries(patch[kind] ?? {}).flatMap(([name, value]): [string, string][] => {
      const cell: CellId = `${kind === 'extra' ? 'x' : 'a'}.${name}`;
      if (!word || value.trim() === valueOf(word, mark, cell)) return [];
      return [[name, kind === 'attrs' && value === sourceOf(word, mark, cell) ? '' : value.trim()]];
    }));
    const [extra, attrs, pos] = [cells('extra'), cells('attrs'), patch.pos?.trim()];
    const mean = patch.ko?.trim();
    const real = { ...(mean && mean !== it?.ko && { ko: mean }), ...(patch.read !== undefined && patch.read !== (it?.read ?? '') && { read: patch.read }), ...(patch.tw !== undefined && patch.tw !== isTw(s, id) && { tw: patch.tw }), ...(pos !== undefined && pos !== (word?.pos ?? '') && { pos }), ...(Object.keys(extra).length && { extra }), ...(Object.keys(attrs).length && { attrs }) };
    return Object.keys(real).length ? [[id, real]] : [];
  });
  const v = d.lemma?.v.trim();
  return { base, line, items, ...(v && v !== wordIn(s, d, d.lemma!.id)?.lemma && { lemma: { id: d.lemma!.id, v } }) };
}
/** 저장하지 않고 닫은 것을 다시 연다. 그 사이에 조각의 수가 달라진 읽기와 없어진 단어는 버린다. 남는 것이 없으면 blank 그대로 */
export function revived(s: Snapshot, blank: Draft, kept: Partial<Draft> | null): Draft {
  if (!kept || typeof kept !== 'object') return blank;
  const base = blank.ref === undefined ? null : sentenceAt(s, blank.ref, blank.entry);
  const { text, ko, read, also, lemma } = kept;
  const next: Draft = {
    ...blank, ...(base && { ...(text !== undefined && { text }), ...(ko !== undefined && { ko }), ...(read && read.length === base.read?.length && { read }) }), ...(also && { also }), ...(lemma && wordIn(s, blank, lemma.id) && { lemma }),
    items: Object.fromEntries(Object.entries(kept.items ?? {}).filter(([id]) => itemIn(s, blank, id))),
  };
  return hasFix(s, next) ? next : blank;
}

/** 저장할 칸의 수 */
export function countFix(s: Snapshot, d: Draft): number {
  const { line, items, lemma } = realOf(s, d);
  return Number(lemma !== undefined) + Object.keys(line).length + items.reduce((n, [, { extra, attrs, ...rest }]) => n + Object.keys(rest).length + Object.keys(extra ?? {}).length + Object.keys(attrs ?? {}).length, 0);
}

/** 저장할 것이 있는지. 누를 때마다 보므로 변경을 만들지 않고 안다 */
export function hasFix(s: Snapshot, d: Draft): boolean {
  const { line, items, lemma } = realOf(s, d);
  return lemma !== undefined || Object.keys(line).length > 0 || items.length > 0;
}

/** 모아 둔 것을 한 번의 변경으로. 고친 것이 없으면 NO_CHANGES, 고친 글에 그 말이 없으면 'word', 고친 기본형의 말이 이미 있으면 'taken'(둘 다 하나도 저장하지 않는다) */
export function fixChanges(s: Snapshot, d: Draft, c: Clock): Changes | 'word' | 'taken' {
  const { base, line: { text, ...line }, items, lemma } = realOf(s, d);
  const parts: Changes[] = [];
  let now = s;
  const add = (ch: Changes) => { parts.push(ch); now = applyChanges(now, ch); };
  if (base && text !== undefined) {
    const ch = fixLine(now, base.ref, { text }, c, d.entry);
    // 사용자가 더한 문장에는 원본이 없어 표시가 없다. 문장도 표시도 없으면 그 말이 없는 글이다
    if (!ch.flags.length && !ch.variants?.length) return 'word';
    add(ch);
  }
  if (base && Object.keys(line).length) add(fixLine(now, base.ref, line, c, d.entry));
  for (const [id, patch] of items) add(fixItem(now, id, patch, c, d.entry));
  const places = placesOf(s, d).filter((p) => p.isOn);
  for (const ref of new Set(places.flatMap((p) => p.refs))) {
    const { seg, read: was } = sentenceAt(now, ref)!;
    const read = was!.map((x, i) => places.find((p) => p.text === seg![i] && same(x, p.old))?.now ?? x);
    add(fixLine(now, ref, { read }, c));
  }
  if (lemma) {
    const ch = renameWord(now, lemma.id, lemma.v, c);
    if (!('refused' in ch)) add(ch); else if (ch.refused !== 'same') return 'taken';
  }
  return parts.length ? mergeChanges(parts) : NO_CHANGES;
}

/** 복습에서 제외한 연어. 저장된 문장이 아니라 그 말의 연어 칸의 몇째 조각이다(`c:<항목>:<차례>`) */
export function outPhrases(s: Snapshot, item: Item): { ref: string; text: string }[] {
  const parts = (item.extra?.colloc ?? '').split(/[,，、;；]/).map((p) => p.trim());
  return s.flags.flatMap((f) => { const at = !f.resolved && f.sentenceRef.startsWith(`c:${item.id}:`) ? Number(f.sentenceRef.slice(item.id.length + 3)) : 0; return parts[at - 1] ? [{ ref: f.sentenceRef, text: parts[at - 1]! }] : []; });
}
