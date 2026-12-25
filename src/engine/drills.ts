// 채점하는 연습(0.8.0, DESIGN 7장): 성조, 배열, 빈칸. 맞힌 것은 어떤 카드도 움직이지 않고(원칙 5), 틀린 성조만 그 단어의 말하기 쪽에 적는다.
// 빈칸은 알아보기(읽기 카드)와 다른 기술이고 배열은 맞는 순서가 여럿일 수 있어 틀려도 기록만 한다
import type { Card, Changes, Clock, DayEvent, DayState, DayTones, Drill, DrillAnswer, DrillResult, DrillState, Filter, Item, Lang, LogEntry, Pack, Snapshot, Variant } from './types.ts';
import { APP, PARAMS, STEP_MAX_SECS } from './constants.ts';
import { ymd } from './day.ts';
import { naturalDir } from './decks.ts';
import { evidence } from './grading.ts';
import { isZh } from './libkeys.ts';
import { selection } from './notebook.ts';
import { blankRecord, cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { cutsOf } from './reading.ts';
import { buildIndex, usableSentences } from './sentences.ts';
import { keyOf, lineRef, sentenceId } from './util.ts';
import { syllables } from './answers.ts';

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

export function markDrill(drill: Drill, a: DrillAnswer): DrillResult {
  if (drill.kind === 'tone') {
    const got = a.kind === 'tone' ? a.tones : [];
    const chars = [...drill.word].filter((ch) => HAN.test(ch));
    // 낱말 파일의 읽기대로가 맞고, 소리 나는 대로도 맞다: 3성 앞의 3성은 2성, 一은 1·2·4성, 不은 2·4성
    const fits = (i: number): boolean => {
      const want = drill.tones[i]!;
      const also = chars[i] === '一' ? [1, 2, 4] : chars[i] === '不' ? [2, 4] : want === 3 && drill.tones[i + 1] === 3 ? [2] : [];
      return got[i] === want || also.includes(got[i]!);
    };
    const wrong = drill.tones.findIndex((_, i) => !fits(i));
    const ok = wrong < 0 && got.length === drill.tones.length;
    return { ok, ...(ok ? {} : { wrongAt: wrong < 0 ? drill.tones.length : wrong }), right: drill.read };
  }
  if (drill.kind === 'order') {
    const got = a.kind === 'order' ? a.order.map((i) => drill.pieces[i]) : [];
    // 같은 조각끼리는 바꿔 놓아도 된다: 조각의 글로 견준다
    const wrong = drill.right.findIndex((x, i) => got[i] !== x);
    const ok = wrong < 0 && got.length === drill.right.length;
    return { ok, ...(ok ? {} : { wrongAt: wrong < 0 ? drill.right.length : wrong }), right: drill.right.join(isZh(drill.lang) ? '' : ' ') };
  }
  const said = a.kind === 'cloze' ? norm(a.text) : '';
  return { ok: drill.right.some((x) => norm(x) === said), right: drill.right[0]! };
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
  const rows = selection(s, recent, f, today).rows.filter((r) => !r.item.name);
  const started = startedPacks(s);
  const texts = s.packs.filter((p) => p.source.type === 'pasted' && started.has(p.id));
  const off = new Set(s.flags.filter((x) => !x.resolved).map((x) => x.sentenceRef));
  const out: Drill[] = [];
  const langOf = (it: Item, pack?: Pack): Lang | undefined => it.lang ?? pack?.lang;
  const packOf = new Map(s.packs.flatMap((p) => (p.source.type === 'pasted' ? [] : p.items.map((it) => [it.id, p] as const))));
  if (kind === 'tone') {
    const listens = new Set(s.cards.filter((k) => k.dir === 'listen').map((k) => k.itemId));
    for (const r of rows) {
      const lang = langOf(r.item, packOf.get(r.item.id));
      const d = lang && isZh(lang) && r.item.kind !== 'pattern' ? toneDrill(r.item, listens.has(r.item.id) ? 'hear' : 'see') : null;
      if (d) out.push(d);
    }
  }
  if (kind === 'order') {
    // 중국어: 그 단어의 예문 하나(4~9조각)
    const byItem = new Map<string, Variant[]>();
    for (const v of s.variants) if (v.seg && !off.has(v.id) && sentenceId(v.id).kind !== 'other') byItem.set(v.item, [...(byItem.get(v.item) ?? []), v]);
    for (const r of rows) {
      const v = (byItem.get(r.item.id) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1)).find((x) => { const n = piecesOf(x.seg!).length; return n >= DRILL.minPieces && n <= DRILL.maxPieces; });
      if (!v || !r.item.lang || !isZh(r.item.lang)) continue;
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
  return out;
}

export function drillCount(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): number {
  return make(s, recent, f, kind, c).length;
}

export function startDrill(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): DrillState | null {
  const day = todayOf(s, c);
  const rec = s.days.find((r) => r.day === day);
  const drills = make(s, recent, f, kind, c).slice(0, DRILL.round);
  // 하루가 진행 중이면 시작하지 않는다(지금의 연습과 같다)
  if (!drills.length || (rec?.started === true && !rec.done)) return null;
  const ids = new Set(drills.map((d) => d.itemId));
  const items = Object.fromEntries(selection(s, recent, f, day).rows.filter((r) => ids.has(r.item.id)).map((r) => [r.item.id, r.item]));
  // 틀린 성조가 적힐 곳: 있는 말하기 카드, 없으면 말해 볼 문장이 있는 단어만 후보가 된다
  const cards: Record<string, Card> = {};
  const speak: Record<string, string> = {};
  if (kind === 'tone') {
    const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
    for (const k of cardsOn(s, day)) if (k.dir === 'produce' && ids.has(k.itemId)) cards[keyOf(k.itemId, 'produce')] = k;
    for (const id of ids) {
      const first = usableSentences({ itemId: id, dir: 'produce' } as Card, index)[0];
      if (first && !cards[keyOf(id, 'produce')] && !s.cards.some((k) => k.itemId === id && k.dir === 'produce')) speak[id] = first.ref;
    }
  }
  return { v: 1, kind, day, seq: 0, lastMs: c.ms, logBase: c.ms, logN: 0, drills, at: 0, results: [], cards, items, speak, record: rec ?? blankRecord(day), changes: emptyChanges() };
}

export const drillOf = (p: DrillState): Drill | null => p.drills[p.at] ?? null;

/** 연습 하나의 기록 한 줄. grade는 적지 않는다 */
function drillLog(h: { day: number; logBase: number; logN: number; changes: Changes }, c: Clock, d: Drill, item: Item | undefined, res: DrillResult, said: string | undefined): void {
  const dir = d.kind === 'tone' ? 'produce' : d.kind === 'cloze' ? 'read' : naturalDir(d.lang);
  h.changes.log.push({
    id: `${h.day}:${h.logBase}:${++h.logN}`, ts: c.ms, day: h.day, ymd: ymd(h.day), tz: c.tz, itemId: d.itemId, dir, kind: item?.kind ?? 'word',
    src: 'drill', drill: { kind: d.kind, ok: res.ok, ...(said !== undefined ? { said } : {}) }, changed: false, first: false,
    ...(d.kind !== 'tone' ? { sentenceRef: d.ref } : {}), app: APP, params: PARAMS,
  });
}

export function answerDrill(p0: DrillState, a: DrillAnswer, c: Clock): DrillState {
  const d = drillOf(p0);
  if (!d || a.kind !== d.kind) return p0;
  const p: DrillState = structuredClone(p0);
  p.changes = emptyChanges();
  const res = markDrill(d, a);
  p.results.push(res);
  drillLog(p, c, d, p.items[d.itemId], res, a.kind === 'cloze' ? a.text.trim() : undefined);
  // 틀린 성조는 말하기의 '막힘'이다: 말하기 카드가 있으면 몰랐음, 없으면(말해 볼 문장이 있을 때) 후보
  if (d.kind === 'tone' && !res.ok && (p.cards[keyOf(d.itemId, 'produce')] || p.speak[d.itemId])) {
    const board = { ...p, tally: { known: 0, missed: 0, added: 0, ok: 0, other: 0, stuck: 0 } };
    evidence(board, c, d.itemId, 'produce', 3, p.speak[d.itemId], 'lookup');
    p.logN = board.logN;
    delete p.speak[d.itemId];
  }
  p.at++;
  p.seq++;
  p.lastMs = c.ms;
  return p;
}

// ── 대화를 한 날의 끝: 그 대화의 단어 셋까지 ──────────────

/** 하루가 끝날 때(settle) 한 번 정한다: 오늘 한 중국어 대화의 단어 가운데 오늘 뜻을 연 것부터 셋까지 */
export function setTones(d: DayState): void {
  if (d.tones) return;
  const pack = d.touched.map((id) => d.packs[id]).find((p) => p && p.kind === 'dialogue' && isZh(p.lang));
  if (!pack) return;
  const words = pack.items.filter((it) => it.kind === 'word' && !it.name).sort((a, b) => Number(d.looked.includes(b.id)) - Number(d.looked.includes(a.id)));
  const drills = words.flatMap((it) => { const x = toneDrill(it, 'see'); return x ? [x] : []; }).slice(0, DRILL.dayTones);
  if (drills.length) d.tones = { pack: pack.id, drills, at: 0, results: [] } satisfies DayTones;
}

/** 지금 누를 성조. 완료 화면 앞에 묻는다. 누르지 않아도 하루는 마친 것이다 */
export function toneOf(d: DayState): Drill | null {
  return d.phase === 'done' && d.tones ? d.tones.drills[d.tones.at] ?? null : null;
}

/** 사건 `tones`: 채점하고 기록한다. 틀리면 그 단어의 말하기 쪽에 적는다(하루가 든 카드, 또는 그 대화에 말해 볼 줄이 있을 때의 후보) */
export function toneEvent(d: DayState, e: Extract<DayEvent, { type: 'tones' }>, c: Clock, stayMs: number): boolean {
  const drill = toneOf(d);
  const t = d.tones;
  if (!drill || !t) return false;
  const res = markDrill(drill, { kind: 'tone', tones: e.tones });
  t.results.push(res);
  t.at++;
  d.record.secs.tryout += Math.min(STEP_MAX_SECS, stayMs / 1000);
  drillLog(d, c, drill, d.items[drill.itemId], res, undefined);
  const key = keyOf(drill.itemId, 'produce');
  if (!res.ok && !d.elsewhere?.includes(key)) {
    const pack = d.packs[t.pack];
    const line = pack?.lines.find((l) => l.spans.some((sp) => sp.item === drill.itemId && sp.cue));
    if (d.cards[key] || line) evidence(d, c, drill.itemId, 'produce', 3, line && pack ? lineRef(pack.id, line.id) : undefined, 'lookup');
  }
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
