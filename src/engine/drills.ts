// 채점하는 연습(0.8.0, DESIGN 7장): 성조, 배열, 빈칸. 맞힌 것은 어떤 카드도 움직이지 않고(원칙 5), 틀린 성조만 그 단어의 말하기 쪽에 적는다.
// 빈칸은 알아보기(읽기 카드)와 다른 기술이고 배열은 맞는 순서가 여럿일 수 있어 틀려도 기록만 한다
import type { Card, Changes, Clock, DayEvent, DayState, DayTones, Drill, DrillAnswer, DrillResult, DrillState, Filter, Item, Lang, LogEntry, Pack, Snapshot, Variant, Round } from './types.ts';
import { APP, PARAMS, REVIEW_STEP_MAX_SECS, STEP_MAX_SECS } from './constants.ts';
import { ymd } from './day.ts';
import { naturalDir } from './decks.ts';
import { act, nearly, typedBack, typedRight, unact } from './grading.ts';
import { isZh } from './libkeys.ts';
import { selection } from './notebook.ts';
import { blankRecord, cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { cutsOf } from './reading.ts';
import { buildIndex, usableSentences } from './sentences.ts';
import { keyOf, lineRef, sentenceId } from './util.ts';
import { numberTones, syllables } from './answers.ts';
export const DRILL = { round: 10, minPieces: 4, maxPieces: 9, minChunks: 3, dayTones: 3 };
const TONE: Record<string, number> = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };
const HAN = /[\u3400-\u9fff]/;
export function tonesOf(lemma: string, read: string): number[] | null {
  const syl = syllables(lemma, read);
  return syl ? syl.map((x) => [...x.normalize('NFD')].reduce((t, ch) => TONE[ch] ?? t, 5)) : null;
}
/** 성조 부호만 뗀 음절(ü는 그대로) */
const plain = (x: string): string => x.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').toLowerCase();
const norm = (x: string): string => x.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * 그 자리에서 소리 나는 성조. 바뀜은 뒤의 음절에 달려 있다: 3성 앞의 3성은 2성, 不은 4성 앞에서 2성이고 그 밖에는 4성,
 * 一은 4성 앞에서 2성, 1·2·3성 앞에서 4성, 끝과 第一, 이어 읽는 수와 날짜(一月, 一號, 十一, 一九九九)에서는 1성. 뒤가 경성이면 낱말 파일에 적힌 대로다
 */
function spokenTones(chars: string[], tones: number[]): number[] {
  return tones.map((t, i) => {
    const next = tones[i + 1];
    if (chars[i] === '不') return next === 4 ? 2 : next === undefined || next === 5 ? t : 4;
    if (chars[i] === '一') {
      if (next === undefined || chars[i - 1] === '第' || /[一二三四五六七八九〇零十月號]/.test(chars[i + 1] ?? '')) return 1;
      return next === 5 ? t : next === 4 ? 2 : 4;
    }
    return t === 3 && next === 3 ? 2 : t;
  });
}

/** 맞을 수 없는 순서: 문장을 끝내는 부호가 원래보다 많이 가운데에 있거나, 쉼표 같은 부호로 끝난다. 그 밖의 다른 순서가 맞는지는 모른다 */
const ENDS = /[。！？.!?][”’"')」』]*$/;
const GOES_ON = /[，、；：,;:]$/;
function isBroken(got: (string | undefined)[], right: string[]): boolean {
  const inside = (list: (string | undefined)[]) => list.slice(0, -1).filter((x) => ENDS.test(x ?? '')).length;
  return inside(got) > inside(right) || (GOES_ON.test(got.at(-1) ?? '') && !GOES_ON.test(right.at(-1)!));
}

export function markDrill(drill: Drill, a: DrillAnswer): DrillResult {
  if (drill.kind === 'tone') {
    const got = a.kind === 'tone' ? a.tones : [];
    const chars = [...drill.word].filter((ch) => HAN.test(ch));
    const spoken = spokenTones(chars, drill.tones);
    // 맞는 것은 셋: 낱말 파일의 읽기, 본래 성조로 적은 것(一 yī, 不 bù), 그 자리에서 소리 나는 것
    const fits = (i: number): boolean => got[i] === drill.tones[i] || got[i] === spoken[i] || (chars[i] === '一' && got[i] === 1) || (chars[i] === '不' && got[i] === 4);
    const wrong = drill.tones.findIndex((_, i) => !fits(i));
    const ok = wrong < 0 && got.length === drill.tones.length;
    const syl = syllables(drill.word, drill.read);
    // 경성으로 적힌 음절(想不到의 不)은 이미 소리 나는 대로다
    const shown = drill.tones.map((t, i) => (t === 5 ? 5 : spoken[i]!));
    const said = syl && shown.some((x, i) => x !== drill.tones[i]) ? syl.map((x, i) => numberTones(`${plain(x)}${shown[i]}`)).join(' ') : undefined;
    return { ok, ...(ok ? {} : { wrongAt: wrong < 0 ? drill.tones.length : wrong }), right: drill.read, ...(said ? { spoken: said } : {}) };
  }
  if (drill.kind === 'order') {
    const got = a.kind === 'order' ? a.order.map((i) => drill.pieces[i]) : [];
    // 같은 조각끼리는 바꿔 놓아도 된다: 조각의 글로 견준다
    const wrong = drill.right.findIndex((x, i) => got[i] !== x);
    const ok = wrong < 0 && got.length === drill.right.length;
    return { ok, ...(ok ? {} : { wrongAt: wrong < 0 ? drill.right.length : wrong }), right: drill.right.join(isZh(drill.lang) ? '' : ' '), ...(!ok && isBroken(got, drill.right) ? { broken: true as const } : {}) };
  }
  const [said, right] = [a.kind === 'cloze' ? norm(a.text) : '', drill.right.map(norm)];
  return right.includes(said) ? { ok: true, right: drill.right[0]! } : { ok: right.some((x) => nearly(x, said)), right: drill.right[0]!, ...(right.some((x) => nearly(x, said)) ? { near: true as const } : {}) };
}

/** 문장부호만인 조각은 앞 조각에 붙인다 */
function piecesOf(seg: string[]): string[] {
  const out: string[] = [];
  for (const x of seg) {
    if (out.length && !/[\u3400-\u9fffA-Za-z0-9]/.test(x)) out[out.length - 1] += x;
    else out.push(x);
  }
  return out;
}

/** 시각에서 만든 차례로 섞는다(엔진은 난수를 직접 쓰지 않는다). 섞은 것이 원래와 같으면 한 칸 민다 */
function shuffle<T>(list: T[], seed: number): T[] {
  const out = [...list];
  let x = (seed % 2147483647) + 1;
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 48271) % 2147483647;
    const j = x % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out.every((v, i) => v === list[i]) && out.length > 1 ? [...out.slice(1), out[0]!] : out;
}

function toneDrill(item: Item, mode: 'hear' | 'see'): Drill | null {
  const syl = item.read ? syllables(item.lemma, item.read) : null;
  const tones = item.read ? tonesOf(item.lemma, item.read) : null;
  return syl && tones && item.read ? { kind: 'tone', itemId: item.id, mode, word: item.lemma, read: item.read, syllables: syl.map(plain), tones, ko: item.ko } : null;
}

/** 지금 필터의 결과로 만들 수 있는 문제 전부 */
function make(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): Drill[] {
  const today = todayOf(s, c);
  // 사용자가 복습에서 뺀 단어(쉬는 카드가 있다)와 대만에서 쓰지 않는 말로 적은 단어는 어느 연습에도 내지 않는다: 틀린 답이 그 단어를 복습으로 되돌려 놓는다
  const out0 = new Set([...s.cards.filter((k) => k.status === 'suspended').map((k) => k.itemId), ...s.marks.filter((m) => m.attrs?.tw?.by === 'user').map((m) => m.itemId)]);
  const rows = selection(s, recent, f, today).rows.filter((r) => !r.item.name && !out0.has(r.item.id));
  const started = startedPacks(s);
  const prog = new Map(s.progress.map((p) => [p.packId, p]));
  // 글은 읽은 줄만 쓴다: 읽는 중인 글의 뒤쪽 줄을 미리 보이지 않는다
  const readTo = (p: Pack): number => { const g = prog.get(p.id); return !g ? 0 : g.status === 'done' ? Infinity : g.para !== undefined ? g.para - 1 : g.step === 'READ' ? 0 : Infinity; };
  const texts = s.packs.filter((p) => p.source.type === 'pasted' && started.has(p.id)).map((p) => ({ ...p, lines: p.lines.filter((l) => (l.para ?? 1) <= readTo(p)) }));
  const off = new Set(s.flags.filter((x) => !x.resolved).map((x) => x.sentenceRef));
  const out: Drill[] = [];
  const langOf = (it: Item, pack?: Pack): Lang | undefined => it.lang ?? pack?.lang;
  const packOf = new Map(s.packs.flatMap((p) => (p.source.type === 'pasted' ? [] : p.items.map((it) => [it.id, p] as const))));
  if (kind === 'tone') {
    const listens = new Set(s.cards.filter((k) => k.dir === 'listen').map((k) => k.itemId));
    for (const r of rows) {
      const lang = langOf(r.item, packOf.get(r.item.id));
      const d = lang && isZh(lang) && r.item.kind !== 'pattern' ? toneDrill(r.item, listens.has(r.item.id) ? 'hear' : 'see') : null;
      // 같은 글자의 단어(뜻이 둘인 항목)는 한 판에 한 번만
      if (d && !out.some((x) => x.kind === 'tone' && d.kind === 'tone' && x.word === d.word)) out.push(d);
    }
  }
  if (kind === 'order') {
    // 중국어: 마친(시작한) 대화에서 그 단어가 든 줄이 먼저다(듣고 말해 본 문장). 없으면 낱말 파일의 예문 하나(4~9조각)
    const fits = (seg: string[] | undefined): seg is string[] => { const n = seg ? piecesOf(seg).length : 0; return n >= DRILL.minPieces && n <= DRILL.maxPieces; };
    const talks = s.packs.filter((p) => p.source.type !== 'pasted' && started.has(p.id) && isZh(p.lang)).sort((a, b) => Number(prog.get(b.id)?.status === 'done') - Number(prog.get(a.id)?.status === 'done'));
    const usedLines = new Set<string>();
    const lineOf = (id: string) => { for (const p of talks) for (const l of p.lines) { const ref = lineRef(p.id, l.id); if (!usedLines.has(ref) && !off.has(ref) && fits(l.seg) && l.spans.some((sp) => sp.item === id)) return { p, l, ref }; } return null; };
    const byItem = new Map<string, Variant[]>();
    for (const v of s.variants) if (v.seg && !off.has(v.id) && sentenceId(v.id).kind !== 'other') byItem.set(v.item, [...(byItem.get(v.item) ?? []), v]);
    for (const r of rows) {
      const lang = langOf(r.item, packOf.get(r.item.id));
      if (!lang || !isZh(lang)) continue;
      const talk = lineOf(r.item.id);
      if (talk) {
        usedLines.add(talk.ref);
        const right = piecesOf(talk.l.seg!);
        out.push({ kind: 'order', ref: talk.ref, itemId: r.item.id, lang, pieces: shuffle(right, c.ms + out.length), right, ko: talk.l.ko });
        continue;
      }
      const v = (byItem.get(r.item.id) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1)).find((x) => fits(x.seg));
      if (!v || !r.item.lang) continue;
      const right = piecesOf(v.seg!);
      out.push({ kind: 'order', ref: v.id, itemId: r.item.id, lang: r.item.lang, pieces: shuffle(right, c.ms + out.length), right, ko: v.ko });
    }
    // 영어: 내 글의 긴 문장을 끊어 읽기의 덩어리로
    for (const p of texts) for (const l of p.lines) {
      const cuts = off.has(lineRef(p.id, l.id)) ? [] : cutsOf(p.lang, l.text);
      const right = [0, ...cuts].map((a, i, all) => l.text.slice(a, all[i + 1] ?? l.text.length).trim());
      if (right.length >= DRILL.minChunks) out.push({ kind: 'order', ref: lineRef(p.id, l.id), itemId: '', lang: p.lang, pieces: shuffle(right, c.ms + out.length), right, ko: l.ko });
    }
  }
  if (kind === 'cloze') {
    // 영어: 찾아본 표현이 걸린 내 글의 줄(한 곳에 이어 쓰인 것). 단어는 내지 않는다(복습이 이미 문장 속에서 묻는다)
    for (const r of rows) {
      if (r.item.lang !== 'en' || r.item.kind !== 'expr') continue;
      for (const p of texts) {
        const l = p.lines.find((x) => !off.has(lineRef(p.id, x.id)) && x.spans.some((sp) => sp.item === r.item.id && sp.r.length === 1));
        const sp = l?.spans.find((x) => x.item === r.item.id && x.r.length === 1);
        if (!l || !sp) continue;
        const [a, b] = sp.r[0]!;
        const right = [l.text.slice(a, b), r.item.lemma].filter((x, i, all) => all.findIndex((y) => norm(y) === norm(x)) === i);
        out.push({ kind: 'cloze', ref: lineRef(p.id, l.id), itemId: r.item.id, before: l.text.slice(0, a), after: l.text.slice(b), right, ko: r.item.ko });
        break;
      }
    }
  }
  // 차례: 지난 판에 틀린 것 셋까지(다시 나온다), 아직 묻지 않은 것, 그다음은 가장 오래전에 물은 것부터. 같은 열 개만 되풀이하지 않는다
  const undone = new Set(recent.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : [])));
  const last = new Map<string, { ts: number; ok: boolean }>();
  for (const e of recent) {
    if (e.src !== 'drill' || e.drill?.kind !== kind || undone.has(e.id)) continue;
    const k = kind === 'order' ? e.sentenceRef ?? '' : e.itemId;
    if ((last.get(k)?.ts ?? -Infinity) <= e.ts) last.set(k, { ts: e.ts, ok: e.drill.ok });
  }
  const seen = (d: Drill) => last.get(d.kind === 'order' ? d.ref : d.itemId);
  const wrong = out.filter((d) => seen(d)?.ok === false).sort((a, b) => seen(a)!.ts - seen(b)!.ts).slice(0, 3);
  const rest = out.filter((d) => !wrong.includes(d));
  return [...wrong, ...rest.filter((d) => !seen(d)), ...rest.filter((d) => seen(d)).sort((a, b) => seen(a)!.ts - seen(b)!.ts)];
}

export function drillCount(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): number {
  return make(s, recent, f, kind, c).length;
}

export function startDrill(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock, o: { size?: Round } = {}): DrillState | null {
  const day = todayOf(s, c);
  const rec = s.days.find((r) => r.day === day);
  const drills = make(s, recent, f, kind, c).slice(0, o.size ?? DRILL.round);
  // 0.9.0부터 하루가 열려 있어도 시작한다: 연습의 변경은 열려 있는 하루에 접는다(applyToDay)
  if (!drills.length) return null;
  const ids = new Set(drills.map((d) => d.itemId));
  const items = Object.fromEntries(selection(s, recent, f, day).rows.filter((r) => ids.has(r.item.id)).map((r) => [r.item.id, r.item]));
  // 틀린 성조가 적힐 곳: 있는 말하기 카드, 없으면 말해 볼 문장이 있는 단어만 후보가 된다
  const cards: Record<string, Card> = {};
  const speak: Record<string, string> = {};
  if (kind === 'cloze') for (const k of cardsOn(s, day)) if (k.dir === 'read' && k.status === 'active' && ids.has(k.itemId)) cards[keyOf(k.itemId, 'read')] = k;
  if (kind === 'tone') {
    const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
    for (const k of cardsOn(s, day)) if (k.dir === 'produce' && ids.has(k.itemId)) cards[keyOf(k.itemId, 'produce')] = k;
    for (const id of ids) {
      const first = usableSentences({ itemId: id, dir: 'produce' } as Card, index)[0];
      if (first && !cards[keyOf(id, 'produce')] && !s.cards.some((k) => k.itemId === id && k.dir === 'produce')) speak[id] = first.ref;
    }
  }
  return { v: 1, kind, day, seq: 0, lastMs: c.ms, logBase: c.ms, logN: 0, drills, at: 0, results: [], cards, items, speak, record: rec ?? blankRecord(day), changes: emptyChanges(), secs: 0, looked: [], tally: { known: 0, missed: 0, added: 0, ok: 0, other: 0, stuck: 0 } };
}

export const drillOf = (p: DrillState): Drill | null => p.drills[p.at] ?? null;

/** 연습 하나의 기록 한 줄. grade는 적지 않는다 */
function drillLog(h: { day: number; logBase: number; logN: number; changes: Changes }, c: Clock, d: Drill, item: Item | undefined, res: DrillResult | null, said: string | undefined, undoes?: string): string {
  const dir = d.kind === 'tone' ? 'produce' : d.kind === 'cloze' ? 'read' : naturalDir(d.lang);
  h.changes.log.push({
    id: `${h.day}:${h.logBase}:${++h.logN}`, ts: c.ms, day: h.day, ymd: ymd(h.day), tz: c.tz, itemId: d.itemId, dir, kind: item?.kind ?? 'word',
    ...(res ? { src: 'drill' as const, drill: { kind: d.kind, ok: res.ok, ...(said !== undefined ? { said } : {}) } } : { src: 'undo' as const, undoes }), changed: false, first: false,
    ...(d.kind !== 'tone' ? { sentenceRef: d.ref } : {}), app: APP, params: PARAMS,
  });
  return `${h.day}:${h.logBase}:${h.logN}`;
}

export function answerDrill(p0: DrillState, a: DrillAnswer, c: Clock): DrillState {
  const d = drillOf(p0);
  if (!d || a.kind !== d.kind) return p0;
  const p: DrillState = structuredClone(p0);
  p.changes = emptyChanges();
  const res = markDrill(d, a);
  p.results.push(res);
  p.lastLog = drillLog(p, c, d, p.items[d.itemId], res, a.kind === 'cloze' ? a.text.trim() : undefined);
  if (d.kind === 'cloze' && res.ok) typedRight(p, c, d.itemId, res.near ? 2 : 3, d.ref); else delete p.typed;
  // 보고 누른 성조가 틀린 것은 말하기의 '막힘'이다: 말하기 카드가 있으면 몰랐음, 없으면(말해 볼 문장이 있을 때) 후보.
  // 듣고 누른 것은 기록만 한다: 잘못 들은 것은 잘못 말한 것이 아니고, 듣기 카드가 묻는 것(뜻을 알아듣기)과도 다르다
  if (d.kind === 'tone' && d.mode === 'see' && !res.ok && (p.cards[keyOf(d.itemId, 'produce')] || p.speak[d.itemId])) act(p, c, d.itemId, 'produce', p.speak[d.itemId], { ref: `drill:${p.logBase}:${p.at}` });
  p.at++;
  p.seq++;
  // 쓴 시간은 하루와 같이 센다: 답 하나에 복습 화면의 한도까지만(닫았다가 몇 시간 뒤에 이어 해도 그 사이를 세지 않는다)
  p.secs = (p.secs ?? 0) + Math.min(REVIEW_STEP_MAX_SECS, Math.max(0, (c.ms - p.lastMs) / 1000));
  p.lastMs = c.ms;
  return p;
}

/** 마지막 답을 거둔다(잘못 누름). 다음 답을 하기 전까지만이다. 카드는 전의 모습으로 돌아가고 기록에는 되돌림 줄이 더해진다 */
export function backDrill(p0: DrillState, c: Clock): DrillState {
  if (!p0.lastLog || p0.at < 1) return p0;
  const p: DrillState = structuredClone(p0);
  p.changes = emptyChanges();
  p.at--;
  p.results.pop();
  const d = p.drills[p.at]!;
  if (d.kind === 'tone') unact(p, c, keyOf(d.itemId, 'produce'), (x) => x.ref === `drill:${p.logBase}:${p.at}`);
  typedBack(p, c);
  drillLog(p, c, d, p.items[d.itemId], null, undefined, p.lastLog);
  delete p.lastLog;
  p.seq++;
  return p;
}

// ── 대화를 한 날의 끝: 그 대화의 단어 셋까지 ──────────────

/** 하루가 끝날 때(settle) 한 번 정한다: 오늘 한 중국어 대화의 단어 가운데 오늘 뜻을 연 것부터 셋까지 */
export function setTones(d: DayState): void {
  if (d.tones) return;
  // 오늘 한 중국어 대화 모두에서 고른다: 오늘 뜻을 연 단어가 먼저, 그다음은 대화에 적힌 차례. 같은 글자의 단어(뜻이 둘인 要)는 한 번만 묻는다
  const packs = d.touched.flatMap((id) => { const p = d.packs[id]; return p && p.kind === 'dialogue' && isZh(p.lang) ? [p] : []; });
  const words = packs.flatMap((p) => p.items.filter((it) => it.kind === 'word' && !it.name)).sort((a, b) => Number(d.looked.includes(b.id)) - Number(d.looked.includes(a.id)));
  const seen = new Set<string>();
  const drills = words.flatMap((it) => { const x = seen.has(it.lemma) ? null : toneDrill(it, 'see'); if (x) seen.add(it.lemma); return x ? [x] : []; }).slice(0, DRILL.dayTones);
  if (drills.length) d.tones = { pack: packs[0]!.id, drills, at: 0, results: [] } satisfies DayTones;
}

/** 지금 누를 성조. 완료 화면 앞에 묻는다. 누르지 않아도 하루는 마친 것이다 */
export function toneOf(d: DayState): Drill | null {
  return d.phase === 'done' && d.tones ? d.tones.drills[d.tones.at] ?? null : null;
}

/** 사건 `tones`: 채점하고 기록한다. 틀리면 그 단어의 말하기 쪽에 적는다(하루가 든 카드, 또는 그 대화에 말해 볼 줄이 있을 때의 후보) */
export function toneEvent(d: DayState, e: Extract<DayEvent, { type: 'tones' }>, c: Clock, stayMs: number): boolean {
  const t = d.tones;
  if (!t || d.phase !== 'done') return false;
  const key = (drill: Drill) => keyOf(drill.itemId, 'produce');
  if (e.back) {
    // 마지막 답을 거둔다(다음 답 전까지)
    if (!t.lastLog || t.at < 1) return false;
    t.at--;
    t.results.pop();
    const drill = t.drills[t.at]!;
    unact(d, c, key(drill), (x) => x.ref === `tone:${t.pack}:${t.at}`);
    drillLog(d, c, drill, d.items[drill.itemId], null, undefined, t.lastLog);
    delete t.lastLog;
    d.seq++;
    return true;
  }
  const drill = toneOf(d);
  if (!drill) return false;
  const res = markDrill(drill, { kind: 'tone', tones: e.tones });
  t.results.push(res);
  d.record.secs.tryout += Math.min(STEP_MAX_SECS, stayMs / 1000);
  t.lastLog = drillLog(d, c, drill, d.items[drill.itemId], res, undefined);
  if (!res.ok && !d.elsewhere?.includes(key(drill))) {
    // 그 단어가 든 대화(오늘 한 대화가 둘일 수 있다)에서 말해 볼 줄을 찾는다
    const pack = Object.values(d.packs).find((p) => p.lines.some((l) => l.spans.some((sp) => sp.item === drill.itemId && sp.cue)));
    const line = pack?.lines.find((l) => l.spans.some((sp) => sp.item === drill.itemId && sp.cue));
    if (d.cards[key(drill)] || line) act(d, c, drill.itemId, 'produce', line && pack ? lineRef(pack.id, line.id) : undefined, { ref: `tone:${t.pack}:${t.at}` });
  }
  t.at++;
  d.seq++;
  return true;
}

/** 다시 열 수 있는 것: 마친 대화와 다 읽은 글, 최근에 마친 것부터. 여는 화면은 일정과 기록을 건드리지 않는다 */
export function finished(s: Snapshot): { pack: Pack; endedDay: number }[] {
  const packs = new Map(s.packs.map((p) => [p.id, p]));
  return s.progress
    .flatMap((p) => { const pack = p.status === 'done' && p.endedDay !== undefined ? packs.get(p.packId) : undefined; return pack ? [{ pack, endedDay: p.endedDay! }] : []; })
    .sort((a, b) => b.endedDay - a.endedDay || (a.pack.id < b.pack.id ? -1 : 1));
}

// ── 연습 도중에 밖에서 생긴 변경 ────────────────────────────

/** 변경에 든 항목(저장된 것과 대화 묶음의 것) */
function changedItems(ch: Changes): Map<string, Item> {
  const out = new Map<string, Item>();
  for (const p of ch.packs ?? []) if (p.source.type !== 'pasted') for (const it of p.items) out.set(it.id, { ...it, lang: it.lang ?? p.lang });
  for (const it of ch.items ?? []) out.set(it.id, it);
  return out;
}

/** 아직 열린 성조 문제(at부터)를 고친 읽기로 다시 만든다. 바뀐 것이 없으면 null. 읽기를 음절로 나눌 수 없게 됐으면 그 문제는 뺀다 */
export function refreshTones(drills: Drill[], at: number, ch: Changes): Drill[] | null {
  const items = changedItems(ch);
  let touched = false;
  const out = drills.flatMap((d, i) => {
    const it = i >= at && d.kind === 'tone' ? items.get(d.itemId) : undefined;
    if (!it || d.kind !== 'tone' || (it.read === d.read && it.ko === d.ko)) return [d];
    touched = true;
    const next = toneDrill(it, d.mode);
    return next ? [next] : [];
  });
  return touched ? out : null;
}

/**
 * 진행 중인 연습에 밖의 변경을 접는다. 답한 문제는 그대로 두고 아직 열린 문제만 고친다:
 * 뺀(보류한) 단어, 제외했거나 지워진 문장, 지운 글의 문제는 빠지고, 고친 읽기·뜻·문장은 문제에 들어간다.
 * 연습이 든 말하기 카드는 밖의 것으로 바꾼다: 다음 답이 사용자가 그사이에 한 변경(보류, 다시 복습)을 덮지 않게.
 * 바뀐 것이 없으면 넘겨받은 것 그대로다
 */
export function foldDrill(p0: DrillState, ch: Changes): DrillState {
  const p: DrillState = structuredClone(p0);
  let touched = false;
  const mine = new Set(p.drills.map((d) => d.itemId));
  for (const k of ch.cards) {
    const own = k.dir === 'produce' ? p.kind === 'tone' : p.cards[keyOf(k.itemId, k.dir)] !== undefined;
    if (!own || !mine.has(k.itemId) || JSON.stringify(p.cards[keyOf(k.itemId, k.dir)]) === JSON.stringify(k)) continue;
    p.cards[keyOf(k.itemId, k.dir)] = k;
    if (k.dir === 'produce') delete p.speak[k.itemId];
    touched = true;
  }
  for (const k of ch.removedCards) if (p.cards[keyOf(k.itemId, k.dir)]) { delete p.cards[keyOf(k.itemId, k.dir)]; touched = true; }
  // 직전 답의 changes를 다시 써도 옛 사본이 덮지 않게 한다
  const fresh = new Map(ch.cards.map((k) => [keyOf(k.itemId, k.dir), k]));
  const gone = new Set(ch.removedCards.map((k) => keyOf(k.itemId, k.dir)));
  p.changes.cards = p.changes.cards.filter((k) => !gone.has(keyOf(k.itemId, k.dir))).map((k) => fresh.get(keyOf(k.itemId, k.dir)) ?? k);
  const items = changedItems(ch);
  for (const [id, it] of items) if (p.items[id] && JSON.stringify(p.items[id]) !== JSON.stringify(it)) { p.items[id] = it; touched = true; }
  // 열린 문제에서 뺄 것: 사용자가 뺀 단어, 제외한 문장, 지워진 문장과 글
  const erased = ch.erased ?? [];
  const held = new Set([...ch.cards.filter((k) => k.status === 'suspended' && k.heldBy === 'user').map((k) => k.itemId), ...erased]);
  // 사용자가 지운 단어: 틀린 답이 그 단어의 카드를 새로 만들지 않게 항목과 말해 볼 문장도 뺀다
  for (const id of erased) if (p.items[id]) { delete p.items[id]; delete p.speak[id]; touched = true; }
  const offRefs = new Set([...ch.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef), ...(ch.removedVariants ?? [])]);
  const texts = ch.removedPacks ?? [];
  const variants = new Map((ch.variants ?? []).map((v) => [v.id, v]));
  const lines = new Map((ch.packs ?? []).flatMap((pk) => pk.lines.map((l) => [lineRef(pk.id, l.id), l] as const)));
  const open = (refreshTones(p.drills, p.at, ch) ?? p.drills).flatMap((d, i): Drill[] => {
    if (i < p.at) return [d];
    const ref = d.kind === 'tone' ? undefined : d.ref;
    if ((d.itemId && held.has(d.itemId)) || (ref !== undefined && (offRefs.has(ref) || texts.some((id) => ref.startsWith(`${id}/`))))) return [];
    if (d.kind === 'order' && ref !== undefined) {
      // 고친 문장: 번역은 그대로 바꾸고, 조각이 달라졌으면(글을 고침) 그 문제는 뺀다
      const src = variants.get(ref) ?? lines.get(ref);
      if (!src) return [d];
      if (isZh(d.lang) && (!src.seg || piecesOf(src.seg).join('|') !== d.right.join('|'))) return [];
      return src.ko === d.ko ? [d] : [{ ...d, ko: src.ko }];
    }
    if (d.kind === 'cloze') {
      const it = items.get(d.itemId);
      return it && it.ko !== d.ko ? [{ ...d, ko: it.ko }] : [d];
    }
    return [d];
  });
  if (JSON.stringify(open) !== JSON.stringify(p.drills)) { p.drills = open; touched = true; }
  return touched ? p : p0;
}
