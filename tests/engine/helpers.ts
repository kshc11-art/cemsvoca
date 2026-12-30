import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { builtinPacks } from '../../src/content/index.ts';
import type { Card, Changes, CheckStep, Clock, DayEvent, DayState, DrillAnswer, DrillState, QuizAnswer, QuizState, FlashState, Grade, HomeRow, LibEntry, Lang, LibFile, LogEntry, Pack, ReadStep, Snapshot, Step } from '../../src/engine/index.ts';
import { applyToDay, cardKey, checkEnd, checkOf, dispatch, flagAfter, flagRow, makeDeck, readOf, startDay, stepOf } from '../../src/engine/index.ts';
import { planText } from '../../src/engine/reading.ts';
import { DAY_MS } from '../../src/engine/day.ts';

// 시험에서만 쓰는 고정 난수(mulberry32)
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TZ = 540;
export const ZH = 'zh-TW.dialogue';

export function fixture(name: string): Pack {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
}

/** 내장 묶음 4편의 사본 */
export function builtin(): Pack[] {
  return structuredClone(builtinPacks);
}

/** 학습일 day의 현지 09시에서 secs초 지난 시각 */
export function at(day: number, secs = 0): Clock {
  return { ms: day * DAY_MS + 9 * 3_600_000 - TZ * 60_000 + secs * 1000, tz: TZ };
}

export type World = { s: Snapshot; log: LogEntry[] };

/**
 * 저장소에서 읽은 것과 같은 모양의 처음 상태(loadSnapshot). 대화의 항목은 묶음에만 있고, items는 자료실과 사전에서 올라온 것과 직접 넣은 뜻의 자리다.
 * tests/store/store.test.ts가 실제 저장소의 것과 칸마다 같은지 본다
 */
export function world(packs: Pack[], minutes: 10 | 20 | 30 | 45 | 60 = 20): World {
  return {
    s: { packs, variants: [], items: [], cards: [], progress: [], days: [], flags: [], marks: [], decks: [], uploads: [], settings: { courses: [ZH], minutes, levels: {} } },
    log: [],
  };
}

/** 저장소가 하는 일: 키로 덮어쓰기. 두 번 써도 같다 */
export function save(w: World, ch: Changes): void {
  const s = w.s;
  const cards = new Map(s.cards.map((c) => [cardKey(c), c]));
  // 복습한 카드(s가 있음)는 그 기억을 이어받는 카드가 같은 변경에 있을 때만 지울 수 있다. 엔진의 guardRemovals와 따로 쓴 검사다
  for (const k of ch.removedCards) {
    const old = cards.get(cardKey(k));
    if (old?.s === undefined || (old.reps === 0 && !ch.cards.some((c) => cardKey(c) === cardKey(k)))) continue; // 한 번도 복습하지 않은 카드(0.13.0의 어려움과 아는 말 확인)
    // 사용자가 이름으로 지운, 직접 만든 단어
    if (ch.erased?.includes(k.itemId) && ch.removedItems?.includes(k.itemId) && s.items.find((it) => it.id === k.itemId)?.by === 'user') continue;
    const to = ch.carried?.find((x) => cardKey(x.from) === cardKey(k))?.to;
    const heir = to && (ch.cards.find((c) => cardKey(c) === cardKey(to)) ?? cards.get(cardKey(to)));
    if (!heir || heir.s === undefined || heir.reps < old.reps || ch.cards.some((c) => cardKey(c) === cardKey(k))) throw new Error(`복습한 카드를 잃는 변경: ${cardKey(k)}`);
  }
  // 기억이 있는 카드를 기억 없는 카드로 덮는 것도 같은 잃음이다
  // 사용자가 기록을 지우고 새로 시작한 말(restartWord)만은 받는다
  for (const c of ch.cards) if (c.s === undefined && cards.get(cardKey(c))?.s !== undefined && !ch.restarted?.includes(c.itemId)) throw new Error(`복습한 카드를 빈 카드로 덮는 변경: ${cardKey(c)}`);
  for (const c of ch.cards) cards.set(cardKey(c), c);
  for (const k of ch.removedCards) cards.delete(cardKey(k));
  s.cards = [...cards.values()];
  const prog = new Map(s.progress.map((p) => [p.packId, p]));
  for (const p of ch.progress) prog.set(p.packId, p);
  s.progress = [...prog.values()];
  if (ch.day) s.days = [...s.days.filter((r) => r.day !== ch.day!.day), ch.day];
  const flags = new Map(s.flags.map((f) => [f.sentenceRef, f]));
  for (const f of ch.flags) flags.set(f.sentenceRef, flagRow(flagAfter(flags.get(f.sentenceRef), f)));
  s.flags = [...flags.values()];
  const marks = new Map(s.marks.map((m) => [m.itemId, m]));
  for (const m of ch.marks) marks.set(m.itemId, m);
  s.marks = [...marks.values()];
  const byId = <T extends { id: string }>(old: T[], add: T[] | undefined): T[] => {
    const m = new Map(old.map((x) => [x.id, x]));
    for (const x of add ?? []) m.set(x.id, x);
    return [...m.values()];
  };
  s.items = byId(s.items, ch.items);
  s.variants = byId(s.variants, ch.variants);
  if (ch.removedItems) s.items = s.items.filter((it) => !ch.removedItems!.includes(it.id));
  if (ch.removedVariants) s.variants = s.variants.filter((v) => !ch.removedVariants!.includes(v.id));
  if (ch.packs) s.packs = byId(s.packs, structuredClone(ch.packs));
  if (ch.removedPacks) s.packs = s.packs.filter((p) => !ch.removedPacks!.includes(p.id));
  if (ch.decks) s.decks = byId(s.decks ?? [], ch.decks);
  if (ch.removedDecks) s.decks = (s.decks ?? []).filter((d) => !ch.removedDecks!.includes(d.id));
  if (ch.settings) s.settings = { ...s.settings, ...ch.settings };
  const log = new Map(w.log.map((e) => [e.id, e]));
  for (const e of ch.log) log.set(e.id, e);
  w.log = [...log.values()];
}

type Bare = DayEvent extends infer E ? (E extends unknown ? Omit<E, 'at'> : never) : never;
/** 읽기 단계의 학습자: before는 뜻 선택과 뜻 입력, e는 다 읽음이나 다음 */
export type Reader = (r: ReadStep, d: DayState) => { before?: Bare[]; e: Bare; secs: number };
/** 아무것도 누르지 않고 분당 150단어로 읽는다 */
export const plainReader: Reader = (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 20 } : { e: { type: 'read', activeMs: r.words * 400 }, secs: r.words * 0.4 });
/** after: 뜻을 연 뒤, 화면의 사건 앞에 보낼 사건(되돌리기, 다시 열기) */
export type Move = { e: Bare; secs: number; lookups?: { itemId: string; pos?: number }[]; after?: Bare[] };
export type Learner = (step: Step, d: DayState) => Move;

export type DayRun = { d: DayState; steps: Step[]; refs: string[]; reviewSecsAtLastScreenStart: number; reads: ReadStep[] };

/** 하루를 처음부터 완료까지: 화면마다 learner가 정한 사건을 보낸다 */
export function runDay(w: World, day: number, learner: Learner, o: { start?: (s: Snapshot, c: Clock) => DayState; roundTrip?: boolean; from?: number; check?: (k: CheckStep, d: DayState) => boolean | 1 | 2 | 3 | 4; checkSecs?: number; read?: Reader; afterStart?: (d: DayState) => Changes | undefined } = {}): DayRun {
  let t = o.from ?? 0;
  let d = o.start ? o.start(w.s, at(day, t)) : startDay(w.s, at(day, t));
  save(w, d.changes);
  // 하루를 연 뒤에 밖에서 생긴 변경(글 넣기 등): 저장하고 열려 있는 하루에 접는다
  const outside = o.afterStart?.(d);
  if (outside) {
    save(w, outside);
    d = applyToDay(d, outside);
    save(w, d.changes);
  }
  const steps: Step[] = [];
  const reads: ReadStep[] = [];
  const refs: string[] = [];
  let lastStart = 0;
  for (let guard = 0; guard < 2000; guard++) {
    // 낱말 확인은 Step에 없다: 먼저 보고, 있으면 알았음·몰랐음을 보낸다
    // 낱말 확인의 끝(0.13.0): [다음]을 보낸다
    if (checkEnd(d)) { d = dispatch(d, { type: 'next', at: d.seq }, at(day, t)); save(w, d.changes); continue; }
    const k = checkOf(d);
    if (k) {
      t += o.checkSecs ?? 6;
      const ans = o.check ? o.check(k, d) : true;
      d = dispatch(d, typeof ans === 'number' ? { type: 'check', known: ans >= 3, g: ans, at: d.seq } : { type: 'check', known: ans, at: d.seq }, at(day, t));
      save(w, d.changes);
      if (o.roundTrip) d = JSON.parse(JSON.stringify(d));
      continue;
    }
    // 읽기 단계도 Step에 없다: 읽는 사람이 뜻을 선택하고 다 읽음이나 다음을 보낸다
    const r = readOf(d);
    if (r) {
      reads.push(r);
      const move = (o.read ?? plainReader)(r, d);
      for (const e of move.before ?? []) {
        d = dispatch(d, { ...e, at: d.seq } as DayEvent, at(day, t));
        save(w, d.changes);
      }
      t += move.secs;
      d = dispatch(d, { ...move.e, at: d.seq } as DayEvent, at(day, t));
      save(w, d.changes);
      if (o.roundTrip) d = JSON.parse(JSON.stringify(d));
      continue;
    }
    const step = stepOf(d);
    steps.push(step);
    if (d.struck?.length) throw new Error(`복습한 카드를 지우려다 막힘: ${d.struck}`);
    if (step.kind === 'done') return { d, steps, refs, reviewSecsAtLastScreenStart: lastStart, reads };
    if (step.kind === 'review') {
      refs.push(step.screen.sentence.ref);
      lastStart = d.record.secs.review;
    }
    const move = learner(step, d);
    for (const l of move.lookups ?? []) {
      d = dispatch(d, { type: 'lookup', at: d.seq, itemId: l.itemId, pos: l.pos, line: step.kind === 'lines' ? step.line : 0 }, at(day, t));
      save(w, d.changes);
    }
    for (const e of move.after ?? []) {
      const next = dispatch(d, { ...e, at: d.seq } as DayEvent, at(day, t));
      if (next !== d) save(w, next.changes);
      d = next;
    }
    t += move.secs;
    d = dispatch(d, { ...move.e, at: d.seq } as DayEvent, at(day, t));
    save(w, d.changes);
    if (o.roundTrip) d = JSON.parse(JSON.stringify(d));
  }
  throw new Error('하루가 끝나지 않음');
}

/** 모든 것을 아는 학습자: 아무것도 누르지 않고 모두 맞힌다 */
export const ace: Learner = (step) => {
  switch (step.kind) {
    case 'review': return step.screen.dir === 'produce' ? { e: { type: 'produce', result: 'known' }, secs: 15 } : { e: { type: 'review', missed: [], replayed: false }, secs: 10 };
    case 'questions': return { e: { type: 'answers', picked: (step.pack.questions ?? []).map((q) => q.answer) }, secs: 20 };
    case 'role': return { e: { type: 'role', ok: true }, secs: 10 };
    case 'tryout': return { e: { type: 'tryout', result: 'ok' }, secs: 20 };
    default: return { e: { type: 'next' }, secs: 15 };
  }
};

/** 초급 학습자: 줄 보기에서 처음 보는 낱말을 모두 누른다 */
export function beginner(seen: Set<string>): Learner {
  return (step, d) => {
    if (step.kind !== 'lines') return ace(step, d);
    const line = step.pack.lines[step.line];
    const lookups = line!.spans
      .filter((sp) => d.items[sp.item]?.kind === 'word' && !seen.has(sp.item))
      .map((sp) => ({ itemId: sp.item, pos: sp.r[0]![0] }));
    for (const l of lookups) seen.add(l.itemId);
    return { e: { type: 'next' }, secs: 20, lookups };
  };
}

export const cardOf = (w: World, itemId: string, dir: Card['dir']): Card | undefined => w.s.cards.find((c) => c.itemId === itemId && c.dir === dir);

/** 한 화면씩 손으로 보내는 하루 */
export function open(w: World, day: number, from = 0) {
  let t = from;
  let d = startDay(w.s, at(day, t));
  save(w, d.changes);
  const api = {
    get d() { return d; },
    get step() { return stepOf(d); },
    /** 밖에서 고친 상태로 바꾼다 */
    replace(next: DayState) { d = next; },
    /** 사건을 보낸다. 반영되었으면 참 */
    send(e: Bare, secs = 5): boolean {
      t += secs;
      const n = dispatch(d, { ...e, at: d.seq } as DayEvent, at(day, t));
      const changed = n !== d;
      d = n;
      if (changed) save(w, d.changes);
      return changed;
    },
    /** 조건에 맞는 화면이 나올 때까지 learner로 진행 */
    until(pred: (s: Step) => boolean, learner: Learner = ace): Step {
      for (let i = 0; i < 2000; i++) {
        const s = stepOf(d);
        if (pred(s) || s.kind === 'done') return s;
        const m = learner(s, d);
        for (const l of m.lookups ?? []) api.send({ type: 'lookup', itemId: l.itemId, pos: l.pos, line: s.kind === 'lines' ? s.line : 0 }, 0);
        api.send(m.e, m.secs);
      }
      throw new Error('화면이 나오지 않음');
    },
    finish(learner: Learner = ace): Step { return api.until((s) => s.kind === 'done', learner); },
  };
  return api;
}

export const blankProgress = (packId: string, o: Partial<Snapshot['progress'][number]> = {}): Snapshot['progress'][number] => ({
  packId, status: 'new', step: 'D1', days: 0, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, ...o,
});

export const dayRec = (day: number, o: Partial<Snapshot['days'][number]> = {}): Snapshot['days'][number] => ({
  day, course: ZH, secs: { review: 0, text: 0, tryout: 0 }, reviewed: 0, newCards: 0, done: true, screens: 0, est: 0, hold: false, ...o,
});

/** 하다 만 하루: 그때 저장되어 있던 것 모두(s, log)와 하던 하루(day), 이어서 보낸 사건과 때(events), 그렇게 마친 뒤의 것(end) */
export type LeftDay = { s: Snapshot; log: LogEntry[]; day: DayState; events: [Bare, number][]; end: { s: Snapshot; log: LogEntry[]; day: DayState } };
/** 내보낸 0.8.0이 저장한, 하다 만 하루 넷(만드는 법은 fixtures/makedays.ts). 다음 버전이 이어 하면 0.8.0과 같은 카드와 기록이 나와야 한다 */
export const leftDays = (): { version: string; libs: LibFile[]; days: Record<'복습' | '대화' | '글' | '더 하기', LeftDay> } =>
  JSON.parse(brotliDecompressSync(readFileSync(new URL('./fixtures/days-0.8.0.json.br', import.meta.url))).toString());

/**
 * 내보낸 버전(0.9.0부터 0.12.0까지)이 저장한 기기 하나(만드는 법은 fixtures/makedays.ts): 모든 방향의 복습한 카드(기한인 것, 기한 전인 것, 쉬는 것), 복습·연습·플래시카드의 기록,
 * 복습하다 만 하루(day)와 넘기다 만 플래시카드(flash). events를 차례로 보내면(연습의 변경은 하루에, 하루의 변경은 연습에 접으며) end가 된다.
 * 0.10.0의 것에는 등급 넷, 고친 뜻·읽기·예문·대화의 줄, 대만에서 안 쓰는 말(Mark.attrs), 북마크와 메모, 직접 만든 단어, 두 행이 모두 복습 중인 같은 단어, 대화의 말로 합쳐진 단어(aliasOf), 내 조합도 있다.
 * 0.11.0의 것은 여섯 주다(37일, 쉰 날 있음): 간격이 7일을 넘었다가 틀린 말, 방향마다 등급 넷, 태그(엑셀에 적힌 것도), 숨긴 말, 손으로 합친 말, 새로 시작한 말, 고친 품사·풀이·분류, 이름 붙인 조건, 바꾼 설정, 뽑아 둔 덱이 더 있다.
 * tone(0.11.0만): 같은 자리에서 플래시카드 대신 성조 연습을 넷 하다 만 갈래. events를 같은 법으로 보내면 end가 된다.
 * 0.12.0의 것에는 새 종류의 연습(고르기, 쳐 넣기, 듣기, 섞어서)과 넷째 주에 받은 더 큰 낱말 파일(영어 54행, 중국어 28행. 예문이 하나에서 셋)이 더 있다. quiz: 섞어서 푸는 판을 넷 하다 만 갈래.
 * words(0.12.0만): 그 언어의 낱말 확인만 열어 셋을 답하고 만 하루(몰랐음, 알았음, 알았음). events를 하루에 보내면 end가 된다. 전에 알았음이라 해 카드가 없는 말이 있다.
 * views는 그때(ms) 그 버전이 보이던 것: 카드마다의 기억 곡선, 최근 틀림, 단어마다의 상태, 덱의 수, 홈의 줄
 */
/** 같은 자리에서 다른 연습을 하다 만 갈래 */
type Aside<P, A> = { s: Snapshot; log: LogEntry[]; day: DayState; practice: P; events: (['drill', A, number] | ['day', Bare, number])[]; end: { s: Snapshot; log: LogEntry[]; day: DayState; practice: P } };
export type KeptRecord = {
  version: string; libs: LibFile[]; s: Snapshot; log: LogEntry[]; day: DayState; flash: FlashState;
  events: (['flash', { known: boolean; g?: Grade } | { back: true }, number] | ['day', Bare, number])[];
  end: { s: Snapshot; log: LogEntry[]; day: DayState; flash: FlashState };
  tone?: Aside<DrillState, DrillAnswer>;
  quiz?: Aside<QuizState, QuizAnswer>;
  /** 화자가 셋인 대화의 역할 말하기에서 둘째 화자의 첫 줄을 말하고 만 하루 */
  role?: { s: Snapshot; log: LogEntry[]; day: DayState };
  words?: Record<Lang, { s: Snapshot; log: LogEntry[]; day: DayState; events: ['day', Bare, number][]; end: { s: Snapshot; log: LogEntry[]; day: DayState } }>;
  views: { ms: number; curves: Record<string, { status: string; dueDay: number | null; s: number | null; intervals: number[]; reviews: { day: number; grade: number }[]; points: number } | null>; missed: string[]; status: Record<string, string>; decks: Snapshot['status']; home: HomeRow[] };
};
export const keptRecord = (version: '0.9.0' | '0.10.0' | '0.11.0' | '0.12.0' | '0.13.0' = '0.9.0'): KeptRecord => JSON.parse(brotliDecompressSync(readFileSync(new URL(`./fixtures/record-${version}.json.br`, import.meta.url))).toString());

const CH = '乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥天地玄黃宇宙洪荒日月盈昃辰宿列張寒來暑往秋收冬藏';
export const enRow = (i: number): LibEntry => ({ id: `en:word${i}:uw1`, rev: 1, lang: 'en', kind: 'word', lemma: `lantern${i}`, key: `lantern${i}`, ko: `등불 ${i}`, attrs: {}, tags: ['sheet:word'], upload: 'u1', n: i, ex: [{ text: `The lantern${i} stood by the gate.`, ko: '번역' }] });
export const zhRow = (i: number): LibEntry => ({ id: `zh:甲${i}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma: `${CH[i % 40]}${CH[Math.floor(i / 40)]}甲`, key: `${CH[i % 40]}${CH[Math.floor(i / 40)]}甲`, read: 'jiǎ yǐ', ko: `뜻 ${i}`, attrs: {}, tags: ['sheet:word'], upload: 'u1', n: i, ex: [{ text: `這個${CH[i % 40]}${CH[Math.floor(i / 40)]}甲很好。`, ko: '번역', seg: ['這個', `${CH[i % 40]}${CH[Math.floor(i / 40)]}甲`, '很', '好', '。'] }] });
export const STORY = (n: number) => `The old harbour number ${n} was quiet that morning, and nobody on the long grey quay had anything to say about the weather. By noon the harbour was full of boats again.`;

/** 두 과정(중국어 대화, 영어 글)과 두 덱이 켜진 세계. 낱말은 지어낸 것이다. 며칠 배운 뒤다: 기한인 카드, 하다 만 대화, 읽을 글, 새 단어가 모두 있다 */
export function bothWorld(DAY: number, minutes: 10 | 20 | 30 | 45 | 60 = 30): World {
  const w = world(builtin(), minutes);
  w.s.settings.courses = [ZH, 'en.reading'];
  save(w, makeDeck(w.s, { name: '영어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY - 9)));
  save(w, makeDeck(w.s, { name: '중국어', kind: 'words', on: true, query: { lang: 'zh-TW' } }, at(DAY - 9, 1)));
  const feed = () => {
    const [en, zh] = w.s.decks!;
    const unmet = (rows: LibEntry[]) => rows.filter((e) => !w.s.items.some((it) => it.id === e.id));
    w.s.feed = { [en!.id]: unmet(Array.from({ length: 200 }, (_, i) => enRow(i))), [zh!.id]: unmet(Array.from({ length: 200 }, (_, i) => zhRow(i))) };
    w.s.counts = { [en!.id]: { total: 200, unseen: w.s.feed[en!.id]!.length }, [zh!.id]: { total: 200, unseen: w.s.feed[zh!.id]!.length } };
  };
  const seen = new Set<string>();
  for (let i = 0; i < 6; i++) {
    if (i % 2 === 0) w.s.packs.push(...planText(STORY(i), '', w.s, at(DAY - 8 + i, 2)).packs);
    feed();
    runDay(w, DAY - 8 + i, beginner(seen), { check: (k) => k.index % 5 !== 0 });
  }
  w.s.packs.push(...planText(STORY(9), '', w.s, at(DAY - 1, 2)).packs);
  feed();
  return w;
}

/**
 * 순서의 설정을 0.10.0까지의 모습으로(급한 것부터, 가장 오래 안 낸 문장). 차례나 낼 문장을 값으로 고정해 둔 시험이 쓴다.
 * 설정이 없는 세계는 0.11.0부터 섞어서 복습하고 문장을 무작위로 낸다
 */
export function steady<T extends { s: Snapshot }>(w: T): T {
  w.s.settings = { ...w.s.settings, prefs: { order: { review: 'urgent', practice: 'urgent', words: 'deck', dir: 'toKo', sentence: 'oldest' } } as Snapshot['settings']['prefs'] };
  return w;
}
