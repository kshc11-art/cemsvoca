// 0.14.0 자료를 문장으로: 교재 문장을 단어에 맞추기(도구가 부른다), 예문 보관함, 문장의 별표
import type { Changes, Clock, Flag, Lang, LibEntry, LibExample, Snapshot } from './types.ts';
import { isZh } from './libkeys.ts';
import { plain } from './marks.ts';
import { emptyChanges, startedPacks } from './plan.ts';
import { lineRef, packItems, sentenceId } from './util.ts';

export const MATCH = { perWord: 3, maxChars: 25 };
/** 교재의 문장 하나: 조각(seg를 이으면 text)과 조각마다의 병음(문장부호는 빈 글자), 번역, 권 */
export type BookSentence = { id: string; text: string; seg: string[]; read?: string[]; ko: string; vol: number };

const bare = (x: string | undefined): string => plain((x ?? '').toLowerCase()).replace(/[^a-zü]/g, '');

/** 문장 하나를 찾는 모양으로: 소문자의 글과 번역, 성조와 빈칸을 뺀 병음(중국어). 저장 층은 낱말 파일의 문장을 이 모양으로 들고 있는다(LibraryStore.searchLines) */
export type LineLook = { text: string; ko: string; sound: string };
export const lookOf = (x: Pick<LibExample, 'text' | 'ko' | 'read'>): LineLook => ({ text: x.text.toLowerCase(), ko: (x.ko ?? '').toLowerCase(), sound: x.read ? bare(x.read.join('')) : '' });
/** 찾는 말의 규칙 하나: 글, 번역, 병음(두 글자부터) 가운데 하나에 들어 있으면 맞는다. 보관함과 저장 층이 함께 쓴다 */
export function lineFinder(lang: Lang, query: string): (x: LineLook) => boolean {
  const q = query.trim().toLowerCase();
  const want = bare(q);
  const bySound = isZh(lang) && want.length > 1 && /^[a-zü\s\d]+$/.test(plain(q));
  return (x) => !q || x.text.includes(q) || x.ko.includes(q) || (bySound && x.sound.includes(want));
}

/**
 * 교재 문장을 낱말 파일의 행에 맞춘다(중국어. 영어에는 교재가 없다). 행의 ID → 붙일 예문.
 * - 글자가 아니라 조각으로 맞춘다: 조각 하나가 그 말과 같을 때만(글자가 걸치기만 한 말에는 붙지 않는다). 읽기가 둘 다 있고 다르면 다른 말이다(성조까지 본다).
 * - 번역이 있고 25자 이하인 문장만. 그 행에 이미 있는 글은 붙이지 않는다.
 * - 단어마다 셋까지: 낮은 권 먼저(사용자의 자리에 가까운 것), 조각이 적은 것 먼저, 그다음 ID.
 * 붙인 예문에는 교재라는 표시(tb)와 문장의 ID(ref), 그 말의 자리(at)가 실린다. 새로 짓는 것이 없다
 */
export function matchSentences(rows: Pick<LibEntry, 'id' | 'lemma' | 'read' | 'ex'>[], book: BookSentence[]): Record<string, LibExample[]> {
  const byLemma = new Map<string, typeof rows>();
  for (const r of rows) byLemma.set(r.lemma, [...(byLemma.get(r.lemma) ?? []), r]);
  const found = new Map<string, { s: BookSentence; at: number }[]>();
  for (const s of book) {
    if (!s.ko.trim() || [...s.text].length > MATCH.maxChars || s.seg.join('') !== s.text) continue;
    const seen = new Set<string>();
    s.seg.forEach((piece, i) => {
      for (const r of byLemma.get(piece) ?? []) {
        if (seen.has(r.id) || (r.read && s.read?.[i] && r.read.toLowerCase().replace(/\s/g, '') !== s.read[i]!.toLowerCase().replace(/\s/g, ''))) continue;
        if (r.ex.some((x) => x.text === s.text)) continue;
        seen.add(r.id);
        found.set(r.id, [...(found.get(r.id) ?? []), { s, at: i }]);
      }
    });
  }
  const out: Record<string, LibExample[]> = {};
  for (const [id, list] of found) {
    out[id] = list
      .sort((a, b) => a.s.vol - b.s.vol || a.s.seg.length - b.s.seg.length || (a.s.id < b.s.id ? -1 : 1))
      .slice(0, MATCH.perWord)
      .map(({ s, at }): LibExample => {
        const start = s.seg.slice(0, at).join('').length;
        return { text: s.text, ko: s.ko, at: [start, start + s.seg[at]!.length], seg: s.seg, ...(s.read ? { read: s.read } : {}), tb: true, ref: s.id };
      });
  }
  return out;
}

/** 보관함의 한 줄. from: example 만난 말의 예문, textbook 교재 문장에서 온 예문, line 대화의 줄, text 내 글의 문장, file 아직 만나지 않은 낱말 파일의 예문 */
export type BankHit = { ref: string; lang: Lang; text: string; ko: string; seg?: string[]; read?: string[]; itemId?: string; word?: string; from: 'example' | 'textbook' | 'line' | 'text' | 'file'; star: boolean; ai?: true };

/**
 * 예문 보관함: 찾고 듣는 곳. 만난 말의 예문, 시작한 대화의 줄(중국어), 내 글의 문장(영어), 그리고 저장 층이 찾아 준 낱말 파일의 행(extra)의 예문.
 * 내 글은 아직 열지 않았어도 나온다(사용자가 넣은 자료다). 대화는 시작한 것만이다: 앞으로 나올 것을 미리 보이지 않는다.
 * q는 글(대소문자를 보지 않는다), 번역, 성조와 빈칸을 뺀 병음 가운데 하나에 들어 있으면 맞는다. 내 글에는 문장의 번역이 없으므로 그 문장에 걸린 말(뜻을 고른 단어, 찾아낸 표현)의 뜻으로 맞춘다.
 * 제외한 문장과 쓰지 않는 예문(bad)은 없다. 다만 별표를 붙인 뒤에 자료에서 빠지거나 틀림으로 판정된 것은 남는다(Flag.was).
 * 차례: 별표 → 만난 말의 것 → 짧은 것. 찾을 때만 부른다(하루의 계산에 싣지 않는다)
 */
export function sentenceBank(s: Snapshot, o: { lang: Lang; q?: string; from?: BankHit['from'][]; star?: boolean; limit?: number }, extra: LibEntry[] = []): { hits: BankHit[]; total: number } {
  const zh = isZh(o.lang);
  const flags = new Map(s.flags.map((f) => [f.sentenceRef, f]));
  const out = (ref: string) => flags.get(ref)?.resolved === false;
  const items = new Map([...packItems(s.packs), ...s.items.map((it) => [it.id, it] as const)]);
  const match = lineFinder(o.lang, o.q ?? '');
  const hits: BankHit[] = [];
  const had = new Set<string>();
  const want = (h: Omit<BankHit, 'star'>) => (!o.from || o.from.includes(h.from)) && (!o.star || flags.get(h.ref)?.star === true);
  /** gloss: 번역이 없는 문장을 한국어로 찾는 데 쓰는 뜻 */
  const add = (h: Omit<BankHit, 'star'>, gloss?: () => string) => {
    if (had.has(h.ref) || out(h.ref)) return;
    had.add(h.ref);
    if (want(h) && match(lookOf(h.ko || !gloss ? h : { ...h, ko: gloss() }))) hits.push({ ...h, star: flags.get(h.ref)?.star === true });
  };
  for (const v of s.variants) {
    const it = items.get(v.item);
    const lang = it?.lang ?? (v.item.startsWith('zh') ? 'zh-TW' : 'en');
    if (isZh(lang) !== zh) continue;
    add({ ref: v.id, lang, text: v.text, ko: v.ko, ...(v.seg ? { seg: v.seg } : {}), ...(v.read ? { read: v.read } : {}), itemId: v.item, ...(it ? { word: it.lemma } : {}), from: v.tb ? 'textbook' : 'example', ...(v.origin === 'ai' ? { ai: true as const } : {}) });
  }
  const started = startedPacks(s);
  for (const p of s.packs) {
    const isMine = p.source.type === 'pasted';
    if (isZh(p.lang) !== zh || (!started.has(p.id) && !isMine) || p.heldOut) continue;
    for (const l of p.lines) add({ ref: lineRef(p.id, l.id), lang: p.lang, text: l.text, ko: l.ko, ...(l.seg ? { seg: l.seg } : {}), ...(l.read ? { read: l.read } : {}), from: isMine ? 'text' : 'line' }, () => l.spans.map((sp) => items.get(sp.item)?.ko ?? '').join('\n'));
  }
  for (const e of extra) {
    if (isZh(e.lang) !== zh) continue;
    e.ex.forEach((x, i) => { if (!x.bad) add({ ref: `v:${e.id}:${i + 1}`, lang: e.lang, text: x.text, ko: x.ko ?? '', ...(x.seg ? { seg: x.seg } : {}), ...(x.read ? { read: x.read } : {}), itemId: e.id, word: e.lemma, from: items.has(e.id) ? (x.tb ? 'textbook' : 'example') : 'file', ...(x.ai ? { ai: true as const } : {}) }); });
  }
  // 별표를 붙였는데 저장된 문장이 없는 것: 자료에서 빠졌거나 쓰지 않는 문장이 되었다
  for (const f of s.flags) {
    const k = f.star && f.was && f.of !== undefined ? sentenceId(f.sentenceRef) : undefined;
    if (k?.kind !== 'example' || k.item.startsWith('zh:') !== zh) continue;
    const it = items.get(k.item);
    const [text, ko] = [f.fix?.text?.v ?? f.of!, f.fix?.ko?.v ?? f.was!.ko];
    add({ ref: f.sentenceRef, lang: zh ? 'zh-TW' : 'en', text, ko, ...(text === f.of && f.was!.seg ? { seg: f.was!.seg } : {}), ...(text === f.of && f.was!.read ? { read: f.was!.read } : {}), itemId: k.item, ...(it ? { word: it.lemma } : {}), from: it ? 'example' : 'file' });
  }
  const rank = (h: BankHit) => (h.star ? 0 : h.from === 'file' ? 2 : 1);
  const all = hits.sort((a, b) => rank(a) - rank(b) || a.text.length - b.text.length || (a.ref < b.ref ? -1 : 1));
  return { hits: all.slice(0, o.limit ?? 50), total: all.length };
}

/** 문장의 별표. 그 문장의 줄(Flag)에 적는다: 제외나 고침이 있던 줄이면 그대로 두고 별표만 더하거나 뗀다. text는 자료가 말하는 글(자료를 다시 받아도 따라간다) */
export function starSentence(s: Snapshot, ref: string, text: string, on: boolean, c: Clock): Changes {
  const ch = emptyChanges();
  const old = s.flags.find((f) => f.sentenceRef === ref);
  if (!old && !on) return ch;
  const { star: _s, ...rest } = old ?? ({ sentenceRef: ref, at: c.ms, kind: 'star', resolved: true, of: text } satisfies Flag);
  ch.flags.push(on ? { ...rest, star: true } : rest);
  return ch;
}
