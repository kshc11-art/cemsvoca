// 자료실에서 올라오기, 덱의 수와 하루 몫, 덱 만들기(설계서 5.17, 자료실과 덱 계획 1.8, 1.9)
import type { AttrValue, Card, CardKey, Changes, Clock, Deck, DeckQuery, DeckStatus, DayRecord, Item, Lang, LibEntry, Mark, Snapshot, Variant, Fixed } from './types.ts';
import { NEW_CARDS_PER_DAY } from './constants.ts';
import { cardsOn, emptyChanges, startedPacks, textChoice, todayOf } from './plan.ts'; import { shareOf } from './prefs.ts';
import { findForm, freqOf, isZh, libKey, tonelessRead } from './libkeys.ts';
import { buildIndex, hasSentence, best } from './sentences.ts';
import { aliasId, cardKey, ownItems, packItems, deckDay } from './util.ts';
import { findInflected } from './forms.ts';

/** 낱말 덱이 켜진 날의 배분과 어림값(계획 1.9) */
export const WORDS = {
  /** 복습의 몫: 낱말 덱만 켠 날, 글·대화 덱과 함께인 날 */
  reviewAlone: 0.7,
  reviewWithText: 0.6,
  /** 글·대화 덱과 함께인 날 낱말 덱의 카드가 쓰는 복습 상한의 몫 */
  deckPart: 0.5,
  /** 복습 후 남은 시간 가운데 글·대화의 몫(30 대 10) */
  textPart: 0.75,
  /** 낱말 확인에 쓰는 시간: 하루 시간의 몫 */
  checkAlone: 0.3,
  checkWithText: 0.1,
  checkSecs: 6,
  /** 새 카드 하나가 하루에 만드는 복습 시간(초) */
  secsPerNew: 70,
  /** 몰랐음 비율을 믿기 시작하는 확인 수, 실제 속도로 예상하기 시작하는 날 수 */
  rateSample: 30,
  paceDays: 7,
  feed: 60,
};

export const isLib = (item: Item | undefined): boolean => item?.by === 'library';
export const naturalDir = (lang: Lang): 'listen' | 'read' => (isZh(lang) ? 'listen' : 'read');

/** 켜진 낱말 덱들. 언어마다 하나만 켠다(5.17) */
export function wordDecks(s: Snapshot): Deck[] {
  return (s.decks ?? []).filter((d) => d.on && d.kind === 'words' && d.query).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}

/** 켜진 낱말 덱 가운데 첫 것. 그날의 덱은 deckOfDay가 정한다 */
export function wordsDeck(s: Snapshot): Deck | undefined {
  return wordDecks(s)[0];
}

/**
 * 그날 새 낱말과 낱말 확인을 내는 덱(5.17): 켜진 덱이 하나면 그 덱. 언어마다 하나씩 둘이면 그날의 글·대화와 같은 언어의 덱,
 * 그 언어에 덱이 없으면 다른 덱. 글·대화가 없는 날은 지난 학습일에 쓰지 않은 덱(번갈아)
 */
export function deckOfDay(s: Snapshot, course: string | null): Deck | undefined {
  const on = wordDecks(s);
  if (on.length < 2) return on[0];
  if (course !== null) return on.find((d) => isZh(d.query!.lang) === isZh(course.split('.')[0] as Lang)) ?? on[0];
  const last = s.days.filter((r) => r.started && r.words !== undefined).sort((a, b) => b.day - a.day)[0]?.words;
  return on[(on.findIndex((d) => d.id === last) + 1) % on.length];
}

/** 자료실의 행을 항목과 교체 문장으로. src는 출처 이름(값마다의 출처가 없는 속성은 추정으로 본다) */
export function promote(e: LibEntry, src: string, day?: number): { item: Item; variants: Variant[] } {
  const attrs: Record<string, AttrValue> = {};
  for (const [name, v] of Object.entries(e.attrs)) attrs[name] = { v, by: e.by?.[name] ?? 'guess', src };
  // 빈도의 단계(0.11.0): 행의 z에서 계산한다
  const freq = attrs.freq ? undefined : freqOf(e.lang, e.z);
  if (freq) attrs.freq = { v: freq, by: 'calc', src };
  const item: Item = { id: e.id, rev: e.rev, kind: e.kind, lemma: e.lemma, ko: e.ko, by: 'library', lang: e.lang, tags: e.tags };
  if (e.read) item.read = e.read;
  if (e.pos) item.pos = e.pos;
  if (e.note) item.note = e.note;
  if (Object.keys(attrs).length) item.attrs = attrs;
  if (e.extra) item.extra = e.extra;
  if (e.check) item.check = true;
  if (day !== undefined) item.met = day;
  // 표현의 자리를 찾지 못한 예문은 문장으로 쓰지 않는다: 자리 없는 문장은 화면이 밑줄을 그을 수 없다. 번호는 예문의 순서 그대로다
  const variants = e.ex.flatMap((x, i): Variant[] => {
    const r = x.bad ? null : x.at ? [x.at] : findForm(e.lang, e.lemma, x.text) ?? findInflected(e.lang, e.lemma, x.text);
    return r?.length ? [{ id: `v:${e.id}:${i + 1}`, item: e.id, text: x.text, ko: x.ko ?? '', r, origin: x.ai ? 'ai' : 'user', ...(x.seg && x.read && { seg: x.seg, read: x.read }), ...(x.dull && { dull: true as const }), ...(x.tb && { tb: true as const }) }] : [];
  });
  return { item, variants };
}

/**
 * 이미 만난 낱말과 표현의 열쇠: 시작한 대화 묶음의 항목, 그리고 읽다가 사전에서 선택했거나 직접 넣은 뜻.
 * 같은 열쇠의 자료실 행은 덱에서 '만남'으로 센다(계획 1.8). 글에 밑줄만 그어지고 누르지 않은 표현은 만난 것이 아니다(0.6.0): 덱이 나중에 묻는다
 */
export function coveredKeys(s: Snapshot, lang: Lang): Set<string> {
  const started = startedPacks(s);
  const out = new Set<string>();
  for (const p of s.packs) {
    if (!started.has(p.id) || p.heldOut || isZh(p.lang) !== isZh(lang)) continue;
    for (const it of ownItems(p)) if (it.kind !== 'pattern' && !it.name) out.add(libKey(p.lang, it.lemma));
  }
  for (const it of s.items) if ((it.by === 'dict' || it.by === 'user') && it.lang && isZh(it.lang) === isZh(lang) && it.kind !== 'pattern') out.add(libKey(it.lang, it.lemma));
  return out;
}

type Members = { ids: string[]; keys: string[] };

/** 사용자가 '대만에서 쓰지 않는 말'로 적은 항목의 ID */
const notUsed = (s: Snapshot): string[] => s.marks.filter((m) => m.attrs?.tw?.by === 'user' && m.attrs.tw.v === 'other').map((m) => m.itemId);

/** 덱에서 아직 만나지 않은 행의 id(덱의 순서대로 n개). 저장 층이 이 id의 행을 Snapshot.feed에 싣는다 */
export function nextUnseen(s: Snapshot, deck: Deck, m: Members, n: number): string[] {
  // 만나기 전에 '대만에서 쓰지 않는 말'로 적은 행은 묻지 않는다(덱의 members는 자료 그대로다)
  const have = new Set([...s.items.map((it) => it.id), ...notUsed(s)]);
  const covered = deck.query ? coveredKeys(s, deck.query.lang) : new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < m.ids.length && out.length < n; i++) {
    if (!have.has(m.ids[i]!) && !covered.has(m.keys[i]!)) out.push(m.ids[i]!);
  }
  return out;
}

type Tally = { known: number; waiting: number; cards: number; held: number; empty: number };

function tallyOf(s: Snapshot, items: Item[], cards: Card[]): Tally {
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const by = new Map<string, Card[]>();
  for (const c of cards) by.set(c.itemId, [...(by.get(c.itemId) ?? []), c]);
  const t: Tally = { known: 0, waiting: 0, cards: 0, held: 0, empty: 0 };
  for (const it of items) {
    const own = (by.get(aliasId(it) ?? it.id) ?? []).filter((c) => c.probe === undefined);
    if (!own.length) t.known++;
    else if (!own.some((c) => hasSentence(c, index))) t.empty++;
    else if (own.some((c) => c.status === 'active')) t.cards++;
    else if (own.some((c) => c.status === 'candidate')) t.waiting++;
    else t.held++;
  }
  return t;
}

/** 확인한 낱말 가운데 몰랐던 비율. 확인이 30개가 되기 전에는 1로 본다 */
const rateOf = (t: Tally): number => {
  const missed = t.waiting + t.cards + t.held + t.empty;
  const checked = t.known + missed;
  return checked >= WORDS.rateSample ? missed / checked : 1;
};

/** 한 언어의 자료실 항목 전체로 본 수(하루를 시작할 때 쓴다. 덱의 정확한 수는 deckStatus) */
export function libTally(s: Snapshot, lang: Lang): Tally & { rate: number } {
  const t = tallyOf(s, s.items.filter((it) => isLib(it) && it.lang !== undefined && isZh(it.lang) === isZh(lang)), s.cards);
  return { ...t, rate: rateOf(t) };
}

/** 낱말 덱의 카드가 하루에 쓰는 복습 시간(초) */
export function deckReviewSecs(s: Snapshot, withText: boolean): number {
  const total = s.settings.minutes * 60;
  return withText ? total * WORDS.reviewWithText * WORDS.deckPart : total * WORDS.reviewAlone;
}

/** 하루의 새 카드 몫: 남은 추정 ÷ 목표일까지 남은 날. 목표일이 없으면 덱의 복습 시간에 들어가는 만큼, 덱 하나만 켜져 있으면(follow) 설정의 수. 최대는 설정의 하루 새 카드(max, 0.11.0. 전에는 20) */
export function quotaOf(x: { waiting: number; unseen: number; rate: number; targetDay?: number; today: number; reviewSecs: number; max?: number; follow?: boolean }): number {
  const [remain, max] = [x.waiting + x.unseen * x.rate, x.max ?? NEW_CARDS_PER_DAY];
  if (remain <= 0) return 0;
  const q = x.targetDay !== undefined ? Math.ceil(remain / Math.max(1, x.targetDay - x.today)) : x.follow ? max : Math.floor(x.reviewSecs / WORDS.secsPerNew);
  return Math.max(1, Math.min(max, q));
}

/** 최근에 실제로 카드가 된 수의 하루 평균. 덱을 한 날이 7일이 되기 전에는 복습 시간으로 어림한다 */
export function paceOf(days: DayRecord[], deckId: string, today: number, reviewSecs: number, max = NEW_CARDS_PER_DAY): number {
  const own = days.filter((r) => deckDay(r, deckId) !== undefined && r.day < today).sort((a, b) => b.day - a.day);
  const guess = Math.max(1, Math.min(max, Math.floor(reviewSecs / WORDS.secsPerNew)));
  if (own.length < WORDS.paceDays) return guess;
  const recent = own.slice(0, WORDS.paceDays);
  return Math.max(0.1, recent.reduce((n, r) => n + deckDay(r, deckId)!.deckNew, 0) / recent.length);
}

/** 남은 낱말이 모두 카드가 될 것으로 보는 날 */
export function finishOf(s: Snapshot, deck: Deck, remain: number, today: number, reviewSecs: number): number {
  return remain <= 0 ? today : today + Math.ceil(remain / paceOf(s.days, deck.id, today, reviewSecs, shareOf(s).max));
}

/** 남은 것이 없는 덱은 늦지 않는다 */
export function lateOf(deck: Deck, remain: number, finishDay: number): number {
  return remain <= 0 || deck.targetDay === undefined ? 0 : Math.max(0, finishDay - deck.targetDay);
}

/** 같은 말인지 가리는 표시: 열쇠, 성조 뺀 읽기, 뜻이 모두 같으면 같은 행이다 */
export const twinKey = (x: { lang?: Lang; lemma: string; read?: string; ko: string }): string => `${x.lang && isZh(x.lang) ? 'zh' : x.lang}|${libKey(x.lang ?? 'en', x.lemma)}|${tonelessRead(x.read)}|${x.ko.trim()}`;

/** 한 항목과 그 항목으로 합쳐진 항목들의 ID. 기록과 표시는 옛 ID로 남아 있으므로 읽을 때 함께 본다 */
export function idsOf(s: Snapshot, itemId: string): string[] {
  const root = aliasId(s.items.find((it) => it.id === itemId)) ?? itemId;
  return [root, ...s.items.filter((it) => aliasId(it) === root).map((it) => it.id)];
}

/** 덱의 수와 예상. m은 저장 층의 members(덱의 조건에 맞고 쓸 예문이 있는 행) */
export function deckStatus(s: Snapshot, deck: Deck, m: Members & { noExample: number }, c: Clock): DeckStatus {
  const today = todayOf(s, c);
  const byId = new Map(s.items.map((it) => [it.id, it]));
  const covered = deck.query ? coveredKeys(s, deck.query.lang) : new Set<string>();
  const own: Item[] = [];
  const off = new Set(notUsed(s));
  let unseen = 0;
  let met = 0;
  m.ids.forEach((id, i) => {
    const it = byId.get(id);
    if (it) own.push(it);
    else if (covered.has(m.keys[i]!) || off.has(id)) met++;
    else unseen++;
  });
  // 쉬어 가던 카드가 돌아올 날이 되었으면 복습 중으로 센다(5.9)
  const t = tallyOf(s, own, cardsOn(s, today));
  const reviewSecs = deckReviewSecs(s, textChoice(s).course !== null);
  const rate = rateOf(t);
  const remain = t.waiting + unseen * rate;
  const finishDay = finishOf(s, deck, remain, today, reviewSecs);
  return {
    total: m.ids.length, unseen, known: t.known + met, waiting: t.waiting, cards: t.cards, held: t.held, empty: t.empty, noExample: m.noExample,
    quota: quotaOf({ waiting: t.waiting, unseen, rate, targetDay: deck.targetDay, today, reviewSecs, ...shareOf(s) }),
    reviewSecs, finishDay: remain <= 0 ? null : finishDay,
    lateDays: lateOf(deck, remain, finishDay),
  };
}

const changesOf = (part: Partial<Changes>): Changes => ({ ...emptyChanges(), ...part });

/** 낱말 덱은 하나만 켠다: 켜는 덱이 낱말 덱이면 켜져 있던 다른 낱말 덱을 끈다 */
function withOthersOff(s: Snapshot, deck: Deck): Deck[] {
  if (!deck.on || deck.kind !== 'words') return [deck];
  // 같은 언어의 다른 낱말 덱만 끈다: 낱말 덱은 언어마다 하나다
  const zh = (d: Deck) => isZh(d.query?.lang ?? 'en');
  return [...(s.decks ?? []).filter((d) => d.id !== deck.id && d.on && d.kind === 'words' && zh(d) === zh(deck)).map((d) => ({ ...d, on: false })), deck];
}

/**
 * 낱말 덱의 조건에 빠질 것을 채운다: 대만에서 다른 말을 쓰는 행(`tw:other`)은 HSK 급수를 조건으로 한 덱에만 들어간다(5.17).
 * 화면은 낱말 수를 셀 때와 덱을 만들 때 같은 조건을 쓰도록 이것을 거친다. makeDeck도 거친다
 */
export function deckQuery(q: DeckQuery): DeckQuery {
  const hsk = Object.entries(q.attrs ?? {}).some(([name, values]) => name.startsWith('hsk') && values.length > 0);
  const not = new Set(q.not ?? []);
  if (hsk) not.delete('tw:other');
  else not.add('tw:other');
  const { not: _n, ...rest } = q;
  return not.size ? { ...rest, not: [...not].sort() } : rest;
}

export function makeDeck(s: Snapshot, d: Omit<Deck, 'id' | 'order' | 'createdDay'>, c: Clock): Changes {
  const all = s.decks ?? [];
  let id = `dk:${c.ms.toString(36)}`;
  while (all.some((x) => x.id === id)) id += 'x';
  const deck: Deck = { ...d, ...(d.kind === 'words' && d.query ? { query: deckQuery(d.query) } : {}), ...(d.sort?.[0] === 'random' && d.seed === undefined ? { seed: c.ms % 2147483647 } : {}), name: d.name.trim(), id, order: Math.max(-1, ...all.map((x) => x.order)) + 1, createdDay: todayOf(s, c) };
  return changesOf({ decks: withOthersOff(s, deck) });
}

export function setDeck(s: Snapshot, id: string, patch: Partial<Pick<Deck, 'name' | 'on' | 'targetDay' | 'order'>>, _c: Clock): Changes {
  const old = (s.decks ?? []).find((d) => d.id === id);
  if (!old) return changesOf({});
  const deck: Deck = { ...old, ...patch };
  // 목표일을 지울 때는 targetDay: undefined를 넘긴다
  if ('targetDay' in patch && patch.targetDay === undefined) delete deck.targetDay;
  if (patch.name !== undefined) deck.name = patch.name.trim() || old.name;
  return changesOf({ decks: withOthersOff(s, deck) });
}

/** 덱 삭제: 덱만 없어지고 그 덱에서 만난 항목, 카드, 기록은 남는다. 켜져 있던 덱이면 끈 것과 같다. 과정(대화)은 덱이 아니므로 지워지지 않는다 */
export function removeDeck(s: Snapshot, id: string): Changes {
  return changesOf((s.decks ?? []).some((d) => d.id === id) ? { removedDecks: [id] } : {});
}

/** 후보 한 장: 낱말 확인에서 몰랐거나 '복습에 넣기'를 한 자료실의 낱말(우선순위 2) */
export function libCandidate(itemId: string, dir: 'listen' | 'read', day: number, srcRef: string | undefined): Card {
  return { itemId, dir, status: 'candidate', priority: 2, pinned: true, evidenceAt: [day], srcRef, reps: 0, lapses: 0, shown: {} };
}

/** 검색에서 '복습에 넣기': 자료실의 행이 올라오고 후보가 된다. 쓸 예문이 없으면 항목만 생긴다 */
export function adopt(s: Snapshot, e: LibEntry, c: Clock): Changes {
  const today = todayOf(s, c);
  const src = (s.uploads ?? []).find((u) => u.id === e.upload)?.name ?? '';
  const have = s.items.find((it) => it.id === e.id);
  const { item, variants } = promote(e, src, have?.met ?? today);
  const dir = naturalDir(e.lang);
  const carded = cardsOn(s, today).some((k) => k.itemId === (have?.aliasOf ?? e.id));
  const cards = carded ? [] : [best(variants.filter((v) => !s.flags.some((f) => f.sentenceRef === v.id && !f.resolved))) ?? variants[0]].flatMap((v) => (v ? [libCandidate(e.id, dir, today, v.id)] : []));
  return changesOf(have ? { cards } : { items: [item], variants, cards });
}

/**
 * 덱에서 올라온 항목과 같은 말이 시작한 묶음에 있으면 묶음의 항목으로 합친다(계획 1.8).
 * 양쪽 다 그 열쇠의 뜻이 하나뿐일 때만, 중국어는 성조 뺀 읽기까지 같을 때만 합친다.
 */
/**
 * 두 뜻이 겹치는가: 쌍반점·쉼표·빗금으로 나눈 조각(괄호 안과 ~는 뺀다) 가운데 하나가 같거나, 두 글자 이상인 조각을 다른 쪽이 품는다.
 * 합칠지 정하는 데만 쓴다. 다르게 적힌 같은 뜻을 놓치면 카드가 둘이 되고, 다른 뜻을 같다고 하면 한 뜻을 다시 묻지 않게 된다: 놓치는 쪽이 덜 해롭다
 */
/** 자료가 말하는 뜻: 사용자가 고쳤으면 고치기 전의 값 */
const sourceKo = (s: Snapshot, it: Item): string => s.marks.find((m) => m.itemId === it.id)?.fix?.ko?.old ?? it.ko;

/** 뜻의 조각들(괄호 안과 빈칸을 떼고 쉼표에서 가른다) */
export const koPieces = (x: string): string[] => x.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/[;,/·|]/).map((p) => p.replace(/[~…\s.]/g, '')).filter(Boolean);
export function sameMeaning(a: string, b: string, pa = koPieces(a), pb = koPieces(b)): boolean {
  return pa.some((x) => pb.some((y) => x === y || (Math.min(x.length, y.length) >= 2 && (x.includes(y) || y.includes(x)))));
}

/**
 * 0.3.0은 뜻을 보지 않고 합쳤다. 대화의 항목으로 합쳐진 자료실의 말 가운데 뜻이 겹치지 않는 것은 푼다(8.4).
 * 기억은 나눌 수 없으므로 대화의 항목에 그대로 두고, 덱의 뜻은 직접 넣은 후보로 다시 묻는다(만난 것으로만 세면 다시 묻지 않는다).
 * 같은 행의 쌍둥이는 풀린 행을 가리킨다. 풀 것이 없으면 아무것도 돌려주지 않는다 */
export function undoMerges(s: Snapshot, day: number): { items: Item[]; cards: Card[] } {
  // 사용자가 손으로 합친 것(Mark.merged, 0.11.0)은 뜻이 달라도 풀지 않는다: 사용자가 정한 것이다
  const merged = s.items.filter((it) => isLib(it) && aliasId(it) && it.lang !== undefined && !s.marks.some((m) => m.itemId === it.id && m.merged));
  if (!merged.length) return { items: [], cards: [] };
  const libIds = new Set(s.items.filter((it) => isLib(it)).map((it) => it.id));
  const packItem = new Map<string, Item>();
  for (const [id, it] of packItems(s.packs)) if (!libIds.has(id) && !isLib(it)) packItem.set(id, it);
  const out = { items: [] as Item[], cards: [] as Card[] };
  const rootOf = new Map<string, string>();
  for (const it of [...merged].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const target = packItem.get(aliasId(it)!);
    // 사용자가 고친 뜻으로 견주지 않는다: 고침은 두 단어가 다르다는 근거가 아니다
    if (!target || sameMeaning(sourceKo(s, it), sourceKo(s, target))) continue;
    const root = rootOf.get(twinKey(it));
    if (root) {
      out.items.push({ ...it, aliasOf: root });
      continue;
    }
    rootOf.set(twinKey(it), it.id);
    const { aliasOf: _, ...free } = it;
    out.items.push(free);
    const first = best(s.variants.filter((v) => v.item === it.id).sort((a, b) => (a.id < b.id ? -1 : 1)));
    if (first && !s.cards.some((c) => c.itemId === it.id)) out.cards.push(libCandidate(it.id, naturalDir(it.lang!), day, first.id));
  }
  return out;
}

export function mergeAliases(s: Snapshot): { items: Item[]; cards: Card[]; removedCards: CardKey[]; marks: Mark[]; carried: { from: CardKey; to: CardKey }[] } {
  const none = { items: [] as Item[], cards: [] as Card[], removedCards: [] as CardKey[], marks: [] as Mark[], carried: [] as { from: CardKey; to: CardKey }[] };
  // 묶음 밖에서 온 항목(자료실, 사전, 직접 넣은 뜻)의 ID. 저장소의 items에는 내장 묶음과 가져온 묶음의 항목도 들어 있으므로 by로 가른다
  const own = new Set(s.items.filter((it) => isLib(it) || it.by === 'dict' || it.by === 'user').map((it) => it.id));
  const libs = s.items.filter((it) => isLib(it) && !aliasId(it) && it.lang !== undefined && it.kind !== 'pattern');
  if (!libs.length) return none;
  const started = startedPacks(s);
  const packSide = new Map<string, Item[]>();
  for (const p of s.packs) {
    if (!started.has(p.id) || p.heldOut) continue;
    for (const it of ownItems(p)) {
      // 합칠 곳은 묶음이 스스로 정의한 항목뿐이다. 자료실의 ID를 그대로 쓴 항목(글에 걸린 자료실의 말, 자료실의 ID로 만든 대화)은 같은 항목이지 다른 항목이 아니고,
      // 읽다가 사전에서 선택하거나 직접 넣은 뜻은 다른 뜻이다
      if (it.kind === 'pattern' || it.name || own.has(it.id) || isLib(it) || it.by === 'dict' || it.by === 'user') continue;
      const k = `${isZh(p.lang) ? 'zh' : p.lang}:${libKey(p.lang, it.lemma)}`;
      const list = packSide.get(k) ?? [];
      if (!list.some((x) => x.id === it.id)) packSide.set(k, [...list, it]);
    }
  }
  const libSide = new Map<string, Item[]>();
  for (const it of s.items) {
    // 같은 행의 쌍둥이(다른 자료실 항목으로 합쳐진 것)는 뜻의 수로 세지 않는다
    if (!isLib(it) || it.lang === undefined || it.kind === 'pattern' || (aliasId(it) && s.items.some((x) => x.id === aliasId(it) && isLib(x)))) continue;
    const k = `${isZh(it.lang) ? 'zh' : it.lang}:${libKey(it.lang, it.lemma)}`;
    libSide.set(k, [...(libSide.get(k) ?? []), it]);
  }
  const out = none;
  const byKey = new Map(s.cards.map((c) => [cardKey(c), c]));
  for (const lib of libs) {
    const k = `${isZh(lib.lang!) ? 'zh' : lib.lang}:${libKey(lib.lang!, lib.lemma)}`;
    const packs = packSide.get(k) ?? [];
    if (packs.length !== 1 || libSide.get(k)!.length !== 1) continue;
    const target = packs[0]!;
    if (target.id === lib.id) continue;
    if (isZh(lib.lang!) && tonelessRead(lib.read) !== tonelessRead(target.read)) continue;
    // 뜻이 다른 말은 합치지 않는다(자료실의 要 '원하다'와 대화의 要 '~해야 한다'): 합치면 한 뜻을 다시 묻지 않게 된다
    if (!sameMeaning(sourceKo(s, lib), sourceKo(s, target))) continue;
    out.items.push({ ...lib, aliasOf: target.id });
    // 이 항목으로 합쳐져 있던 쌍둥이도 묶음의 항목을 가리키게 한다
    for (const twin of s.items) if (twin.id !== lib.id && twin.aliasOf === lib.id) out.items.push({ ...twin, aliasOf: target.id });
    for (const card of s.cards.filter((x) => x.itemId === lib.id)) {
      out.removedCards.push({ itemId: card.itemId, dir: card.dir });
      const moved: Card = { ...card, itemId: target.id };
      out.carried.push({ from: { itemId: card.itemId, dir: card.dir }, to: { itemId: target.id, dir: card.dir } });
      const there = byKey.get(cardKey(moved));
      // 묶음 쪽에 그 방향의 카드가 있으면 기억 상태가 있는 쪽을 남긴다. 둘 다 있으면 더 많이 복습한 쪽, 같으면 묶음 쪽
      if (there && (there.s !== undefined || moved.s === undefined) && !(there.s !== undefined && moved.s !== undefined && moved.reps > there.reps)) {
        // 둘 다 후보이면 직접 넣은 표시와 앞선 순서를 잇는다: 잃으면 모른다고 한 말이 14일 뒤에 지워진다
        if (there.status !== 'candidate' || !moved.pinned) continue;
        const kept: Card = { ...there, pinned: true, priority: Math.min(there.priority ?? 3, moved.priority ?? 3) as Card['priority'], evidenceAt: [...new Set([...there.evidenceAt, ...moved.evidenceAt])].sort((a, b) => a - b) };
        byKey.set(cardKey(kept), kept);
        out.cards.push(kept);
        continue;
      }
      byKey.set(cardKey(moved), moved);
      out.cards.push(there ? { ...moved, evidenceAt: [...new Set([...there.evidenceAt, ...moved.evidenceAt])].sort((a, b) => a - b) } : moved);
    }
    // 북마크와 메모, 붙인 속성도 따라간다
    const from = s.marks.find((m) => m.itemId === lib.id);
    if (from) {
      const to = s.marks.find((m) => m.itemId === target.id);
      const note = [to?.note, from.note].filter((x): x is string => !!x).join(' / ');
      // 대화의 말에 적어 둔 것(고침, 빠진 기록)은 남긴다
      const mark: Mark = { ...to, itemId: target.id, at: Math.max(from.at, to?.at ?? 0) };
      if (from.star || to?.star) mark.star = true;
      if (note) mark.note = [...note].slice(0, 200).join('');
      if (from.attrs || to?.attrs) mark.attrs = { ...from.attrs, ...to?.attrs };
      // 덱의 단어를 고친 것은 대화의 단어로 따라간다(합쳐진 뒤에는 대화의 단어가 보인다). 대화의 단어에 이미 고침이 있으면 그것을 둔다
      const carry = (f: Fixed | undefined, cur: string): Fixed | undefined => (f && f.v !== cur ? { v: f.v, old: cur, at: f.at } : undefined);
      const fix = { ...(to?.fix?.ko ?? carry(from.fix?.ko, target.ko) ? { ko: to?.fix?.ko ?? carry(from.fix?.ko, target.ko)! } : {}), ...(to?.fix?.read ?? carry(from.fix?.read, target.read ?? '') ? { read: to?.fix?.read ?? carry(from.fix?.read, target.read ?? '')! } : {}) };
      if (Object.keys(fix).length) mark.fix = fix;
      out.marks.push(mark);
    }
  }
  return out;
}
