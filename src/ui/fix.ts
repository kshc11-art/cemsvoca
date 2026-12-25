// 고치기의 화면이 쓰는 셈: 한 화면에서 고친 것을 모아 한 번의 변경으로 만든다. 고치는 규칙과 적는 자리는 엔진(fixes.ts)이 정한다.
import { fixItem, fixLine, packItems } from '../engine/index.ts';
import type { Changes, Clock, Item, Lang, LibEntry, Pack, Snapshot, Span } from '../engine/index.ts';
import { applyChanges, mergeChanges, NO_CHANGES } from './changes.ts';

/** 고치는 중인 값. 고친 칸만 들어 있다. also: 고친 단어마다 다른 문장도 함께 고칠지(정하지 않았으면 placesOf의 처음 값) */
export type Draft = {
  ref?: string; text?: string; ko?: string; read?: string[];
  items: Record<string, { ko?: string; read?: string; tw?: boolean }>;
  also?: Record<string, boolean>;
};

export type FixSentence = { ref: string; /** 대화의 줄은 글을 고치지 않는다 */ isLine: boolean; lang: Lang; text: string; ko: string; seg?: string[]; read?: string[]; spans: Span[] };

const isDialogue = (p: Pack) => p.source.type !== 'pasted';
/** 고칠 수 있는 항목 모두: 자료실과 사전에서 온 것, 대화의 것 */
export function itemsOf(s: Snapshot): Map<string, Item> {
  const out = new Map<string, Item>(packItems(s.packs.filter(isDialogue)));
  for (const it of s.items) if (it.by) out.set(it.id, it);
  return out;
}

/** 고칠 수 있는 문장. 붙여 넣은 글의 문장은 사용자의 글이라 여기에 없다 */
export function sentenceAt(s: Snapshot, ref: string): FixSentence | null {
  const v = s.variants.find((x) => x.id === ref);
  if (v) return { ref, isLine: false, lang: itemsOf(s).get(v.item)?.lang ?? (v.item.startsWith('zh:') ? 'zh-TW' : 'en'), text: v.text, ko: v.ko, seg: v.seg, read: v.read, spans: [{ item: v.item, r: v.r }, ...(v.more ?? [])] };
  const pack = s.packs.find((p) => isDialogue(p) && ref.startsWith(`${p.id}/`));
  const line = pack?.lines.find((l) => `${pack.id}/${l.id}` === ref);
  return pack && line ? { ref, isLine: true, lang: pack.lang, text: line.text, ko: line.ko, seg: line.seg, read: line.read, spans: line.spans } : null;
}

const same = (a = '', b = '') => a.replace(/[\s'’]/g, '').toLowerCase() === b.replace(/[\s'’]/g, '').toLowerCase();
/** 한 글자는 문장마다 읽기가 다르다(了, 得, 還). 두 글자부터는 같은 말이면 읽기도 같다 */
const isWhole = (text: string) => [...text].length > 1;

function setRead(s: Snapshot, d: Draft, id: string, value: string): Draft {
  const { read: _r, ...rest } = d.items[id] ?? {};
  const { [id]: _i, ...others } = d.items;
  const next = value === (itemsOf(s).get(id)?.read ?? '') ? rest : { ...rest, read: value };
  return { ...d, items: Object.keys(next).length ? { ...others, [id]: next } : others };
}
function setPieces(base: FixSentence, d: Draft, at: number[], value: string): Draft {
  const { read: _r, ...rest } = d;
  const read = (d.read ?? base.read!).map((x, i) => (at.includes(i) ? value : x));
  return read.every((x, i) => x === base.read![i]) ? rest : { ...rest, read };
}

/** 문장의 조각 하나의 읽기. 같은 읽기로 적혀 있던 그 말의 표현도 따라간다 */
export function withPiece(s: Snapshot, d: Draft, i: number, value: string): Draft {
  const base = sentenceAt(s, d.ref!)!;
  const [text, old] = [base.seg![i]!, base.read![i]!];
  const at = base.seg!.flatMap((x, k) => (k === i || (isWhole(text) && x === text && same(base.read![k], old)) ? [k] : []));
  let out = setPieces(base, d, at, value);
  for (const it of itemsOf(s).values()) if (it.lemma === text && same(it.read, old)) out = setRead(s, out, it.id, value);
  return out;
}
/** 표현의 읽기. 보고 있는 문장에 같은 읽기로 적힌 그 말도 따라간다 */
export function withItemRead(s: Snapshot, d: Draft, id: string, value: string, entry?: LibEntry): Draft {
  const item = itemsOf(s).get(id) ?? (entry?.id === id ? entry : undefined);
  if (!item) return d;
  const base = d.ref === undefined ? null : sentenceAt(s, d.ref);
  const at = base?.read ? base.seg!.flatMap((x, k) => (x === item.lemma && same(base.read![k], item.read) ? [k] : [])) : [];
  const out = at.length ? setPieces(base!, d, at, value) : d;
  return setRead(s, out, id, value);
}

export type Place = { text: string; old: string; now: string; refs: string[]; isOn: boolean };
/** 고친 단어마다, 같은 말이 고치기 전의 읽기로 적힌 다른 문장들 */
export function placesOf(s: Snapshot, d: Draft): Place[] {
  const words = new Map<string, { old: string; now: string }>();
  const base = d.ref === undefined ? null : sentenceAt(s, d.ref);
  if (base?.read) d.read?.forEach((now, i) => { if (now !== base.read![i]) words.set(base.seg![i]!, { old: base.read![i]!, now }); });
  const items = itemsOf(s);
  for (const [id, { read }] of Object.entries(d.items)) { const it = items.get(id); if (it && read !== undefined && !words.has(it.lemma)) words.set(it.lemma, { old: it.read ?? '', now: read }); }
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

/** 모아 둔 것을 한 번의 변경으로. 고친 것이 없으면 NO_CHANGES, 고친 글에 그 말이 없으면 null(하나도 저장하지 않는다) */
export function fixChanges(s: Snapshot, d: Draft, c: Clock, entry?: LibEntry): Changes | null {
  const parts: Changes[] = [];
  let now = s;
  const add = (ch: Changes) => { parts.push(ch); now = applyChanges(now, ch); };
  const base = d.ref === undefined ? null : sentenceAt(s, d.ref);
  const text = d.text?.trim();
  if (base && text !== undefined && text !== base.text) {
    const ch = fixLine(now, base.ref, { text }, c);
    if (!ch.variants?.length) return null;
    add(ch);
  }
  const ko = d.ko?.trim();
  if (base && ((ko !== undefined && ko !== base.ko) || d.read)) add(fixLine(now, base.ref, { ...(ko !== undefined && { ko }), ...(d.read && { read: d.read }) }, c));
  const items = itemsOf(s);
  for (const [id, patch] of Object.entries(d.items)) {
    const it = items.get(id) ?? (entry?.id === id ? entry : undefined);
    const mean = patch.ko?.trim();
    const real = { ...(mean && mean !== it?.ko && { ko: mean }), ...(patch.read !== undefined && patch.read !== (it?.read ?? '') && { read: patch.read }), ...(patch.tw !== undefined && { tw: patch.tw }) };
    if (Object.keys(real).length) add(fixItem(now, id, real, c, entry));
  }
  const places = placesOf(s, d).filter((p) => p.isOn);
  for (const ref of new Set(places.flatMap((p) => p.refs))) {
    const { seg, read: was } = sentenceAt(now, ref)!;
    const read = was!.map((x, i) => places.find((p) => p.text === seg![i] && same(x, p.old))?.now ?? x);
    add(fixLine(now, ref, { read }, c));
  }
  return parts.length ? mergeChanges(parts) : NO_CHANGES;
}
