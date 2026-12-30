// 0.12.0 연습의 새 종류: 문제 만들기와 오답 보기(DESIGN 7장, 형은 quizTypes.ts). 채점은 quizmark.ts, 판을 이어 가는 일은 quizrun.ts
// 보기는 사용자의 자료에서만 뽑고 새로 짓지 않는다. 정답도 될 수 있는 말은 보기로 쓰지 않는다(alsoRight)
import type { ChoiceQuiz, Clock, Group, Item, Lang, LibEntry, LogEntry, Quiz, QuizFamily, QuizKind, QuizMode, QuizOption, QuizShow, QuizWant, Row, Select, Sentence, Snapshot, TypedQuiz } from './types.ts';
import { koPieces, sameMeaning } from './decks.ts';
import { freqOf, groupOf, isZh, libKey } from './libkeys.ts';
import { selection } from './notebook.ts';
import { selectFilter } from './parts.ts';
import { startedPacks, todayOf } from './plan.ts';
import { prefsOf, seedOf, shuffled } from './prefs.ts';
import { buildIndex, best } from './sentences.ts';
import { ordered } from './sorts.ts';
import { syllables } from './answers.ts';
import { tonesOf, plain } from './marks.ts';
import { typedForm } from './quizmark.ts';
import { aliasId } from './util.ts';

export const QUIZ_KINDS: Record<QuizKind, { family: QuizFamily; langs: Lang[] }> = {
  pickKo: { family: 'pick', langs: ['en', 'zh-TW'] }, pickWord: { family: 'pick', langs: ['en', 'zh-TW'] }, pickBlank: { family: 'pick', langs: ['en', 'zh-TW'] },
  pickHear: { family: 'hear', langs: ['en', 'zh-TW'] }, dictate: { family: 'hear', langs: ['en', 'zh-TW'] },
  spell: { family: 'type', langs: ['en'] }, pinyin: { family: 'type', langs: ['zh-TW'] }, write: { family: 'type', langs: ['en', 'zh-TW'] }, collocType: { family: 'type', langs: ['en', 'zh-TW'] },
  colloc: { family: 'pair', langs: ['en', 'zh-TW'] }, particle: { family: 'pair', langs: ['en'] }, measure: { family: 'pair', langs: ['zh-TW'] }, script: { family: 'pair', langs: ['zh-TW'] },
};
export const QUIZ = { writeHan: 6, shape: 20, mixEvery: 5, options: 5, least: 4, top: 8, pool: 40, particles: ['up', 'down', 'out', 'in', 'on', 'off', 'away', 'back', 'over', 'through', 'around', 'about', 'along', 'apart'] };
const CHOICE: QuizKind[] = ['pickKo', 'pickWord', 'pickBlank', 'pickHear', 'colloc', 'particle', 'measure', 'script'];

/** 보기의 재료 하나: 만난 말이거나 낱말 파일의 행 */
export type Cand = { id: string; lang: Lang; lemma: string; read?: string; ko: string; pos: string[]; group: Group; level?: string; freq?: string; extra?: Record<string, string>; alias?: string };

const LEVELS = ['cefr', 'tocfl', 'hsk'];
const posOf = (pos: string | undefined): string[] => (pos ?? '').split(/[,，、/]/).map((p) => p.trim()).filter(Boolean);
export function candOfItem(it: Item, lang: Lang): Cand {
  const level = LEVELS.flatMap((k) => (it.attrs?.[k] ? [`${k}:${it.attrs[k]!.v.split('|')[0]}`] : it.exam?.[k as 'cefr'] !== undefined ? [`${k}:${it.exam[k as 'cefr']}`] : []))[0];
  return { id: it.id, lang, lemma: it.lemma, ...(it.read ? { read: it.read } : {}), ko: it.ko, pos: posOf(it.pos), group: groupOf(it), ...(level ? { level } : {}), ...(it.attrs?.freq ? { freq: it.attrs.freq.v } : {}), ...(it.extra ? { extra: it.extra } : {}), ...(aliasId(it) ? { alias: aliasId(it)! } : {}) };
}
export function candOfEntry(e: LibEntry): Cand {
  const level = LEVELS.flatMap((k) => (e.attrs[k] ? [`${k}:${e.attrs[k]!.split('|')[0]}`] : []))[0];
  const freq = e.attrs.freq ?? freqOf(e.lang, e.z);
  return { id: e.id, lang: e.lang, lemma: e.lemma, ...(e.read ? { read: e.read } : {}), ko: e.ko, pos: posOf(e.pos), group: groupOf(e), ...(level ? { level } : {}), ...(freq ? { freq } : {}), ...(e.extra ? { extra: e.extra } : {}) };
}

const listed = (c: Cand): string[] => [c.extra?.syn, c.extra?.similar].flatMap((v) => (v ?? '').split(/[,，、;；]/).map((t) => t.trim().toLowerCase()).filter(Boolean));
/**
 * 그 보기가 정답도 될 수 있는가: 같은 말(같은 ID, 합쳐진 말, 같은 단어의 다른 뜻), 뜻이 겹치는 말, 비슷한 말·비슷한 표현의 칸에 서로 적힌 말, 간체가 같은 말.
 * 하나라도 맞으면 보기로 쓰지 않는다: 틀린 문제 하나가 보기 전체의 믿음을 깬다
 */
export function alsoRight(a: Cand, b: Cand): boolean {
  if (a.id === b.id || a.alias === b.id || b.alias === a.id) return true;
  const [pa, pb] = [prep(a), prep(b)];
  if (pa.key === pb.key || sameMeaning(a.ko, b.ko, pa.ko, pb.ko)) return true;
  if (pa.listed.includes(pb.low) || pb.listed.includes(pa.low)) return true;
  return a.extra?.simp !== undefined && a.extra.simp === b.extra?.simp;
}
/** 말마다 한 번만 셈해 두는 것(견줄 때마다 가르고 소문자로 바꾸지 않는다) */
type Prep = { low: string; key: string; ko: string[]; listed: string[]; colloc: string[]; tone: string; shape: string };
const PREP = new WeakMap<Cand, Prep>();
function prep(c: Cand): Prep {
  let p = PREP.get(c);
  if (!p) PREP.set(c, (p = { low: c.lemma.toLowerCase(), key: libKey(c.lang, c.lemma), ko: koPieces(c.ko), listed: listed(c), colloc: (c.extra?.colloc ?? '').split(/[,，、;；]/).map((x) => x.trim().toLowerCase()).filter(Boolean), tone: c.read ? (tonesOf(c.lemma, c.read) ?? []).join('') : '', shape: koShape(c.ko) }));
  return p;
}
/** 꼭 같아야 하는 것: 언어, 구분, 품사(둘 다 있으면 하나는 같고, 한쪽만 있으면 안 된다), 중국어는 글자 수 ±1 */
export function canPair(t: Cand, c: Cand): boolean {
  if (t.lang !== c.lang || t.group !== c.group) return false;
  if (t.pos.length && c.pos.length ? !t.pos.some((p) => c.pos.includes(p)) : t.pos.length !== c.pos.length) return false;
  return !isZh(t.lang) || Math.abs([...t.lemma].length - [...c.lemma].length) <= 1;
}
/** 차례대로 보며 서로 정답이 되지 않는 보기 n개가 모이면 멈춘다(점수를 매기지 않는다). 세기와, 점수로 뽑은 것이 모자랄 때 쓴다 */
export function fitting(t: Cand, list: Cand[], n: number, text: (c: Cand) => string, skip?: (c: Cand) => boolean): Cand[] {
  const out: Cand[] = [];
  const mine = text(t);
  for (const c of list) {
    if (out.length >= n) break;
    if (canPair(t, c) && text(c) !== mine && !skip?.(c) && !alsoRight(t, c) && !out.some((o) => text(o) === text(c) || alsoRight(o, c))) out.push(c);
  }
  return out;
}

const edits = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length]!;
};
const tonePattern = (c: Cand): string => prep(c).tone;
/** 뜻의 꼴(첫 조각의 끝): …다는 풀이말, …한·…운·…은·…는·…의·…적은 꾸미는 말, 그 밖은 이름. 꼴이 다르면 문법만으로 답이 좁혀진다 */
export const koShape = (ko: string): 'pred' | 'attr' | 'noun' => { const p = koPieces(ko)[0] ?? ''; return p.endsWith('다') ? 'pred' : /(한|운|은|는|의|적|적인)$/.test(p) ? 'attr' : 'noun'; };

/**
 * 오답 보기로서의 점수(옛 앱의 점수에서 시작, OLD_CEMS 3.2). 꼭 같아야 하는 것(언어, 구분, 품사가 둘 다 있으면 하나는 같음, 중국어는 글자 수 ±1)이 다르면 -1.
 * 급수 같음 +4, 빈도의 단계 같음 +3(옆 단계 +1). 영어: 닮은 철자(앞의 세 글자가 같거나 두 글자 이하로 다름) +3, 글자 수 차이 2 이하 +1, 주제 같음 +1.
 * 중국어: 같은 글자를 나눠 가짐 +4, 성조의 꼴이 같음 +3
 */
export function nearness(t: Cand, c: Cand, byMeaning = false): number {
  if (!canPair(t, c)) return -1;
  const [a, b] = [t.lemma.toLowerCase(), c.lemma.toLowerCase()];
  // 뜻이 보기일 때는 뜻의 꼴이 같은 것이 급수나 철자보다 먼저다(QUIZ.shape)
  let n = byMeaning && prep(t).shape === prep(c).shape ? QUIZ.shape : 0;
  if (t.level && t.level === c.level) n += 4;
  if (t.freq && c.freq) n += t.freq === c.freq ? 3 : Math.abs(Number(t.freq) - Number(c.freq)) === 1 ? 1 : 0;
  if (isZh(t.lang)) {
    if ([...a].some((ch) => b.includes(ch))) n += 4;
    if (tonePattern(t) && tonePattern(t) === tonePattern(c)) n += 3;
  } else {
    if ((a.length >= 4 && a.slice(0, 3) === b.slice(0, 3)) || (Math.abs(a.length - b.length) <= 2 && edits(a, b) <= 2)) n += 3;
    if (Math.abs(a.length - b.length) <= 2) n += 1;
    if (t.extra?.topic2 && t.extra.topic2 === c.extra?.topic2) n += 1;
  }
  return n;
}

/**
 * 오답 보기 n개: 정답도 될 수 있는 말과 글이 겹치는 것을 빼고, 점수 위쪽 여덟에서 씨앗으로 뽑는다(점수가 같으면 그 말의 씨앗 순서: 자료의 앞쪽만 나오지 않게).
 * text: 보기로 보일 글(뜻, 단어). 서로 정답이 될 수 있는 보기끼리도 함께 쓰지 않는다
 */
export function distract(target: Cand, cands: Cand[], n: number, seed: number, text: (c: Cand) => string, skip?: (c: Cand) => boolean, byMeaning = false): Cand[] {
  const fit = (skip ? cands.filter((c) => !skip(c)) : cands)
    .map((c) => ({ c, score: nearness(target, c, byMeaning), order: seedOf(`${seed}:${c.id}`) }))
    .filter((x) => x.score >= 0 && !alsoRight(target, x.c) && text(x.c) !== text(target))
    .sort((a, b) => b.score - a.score || a.order - b.order);
  const out: Cand[] = [];
  for (const x of shuffled(fit.slice(0, QUIZ.top), seed)) {
    if (out.length < n && !out.some((o) => text(o) === text(x.c) || alsoRight(o, x.c))) out.push(x.c);
  }
  for (const x of fit.slice(QUIZ.top)) if (out.length < n && !out.some((o) => text(o) === text(x.c) || alsoRight(o, x.c))) out.push(x.c);
  // 점수의 차례로는 모자라도 자료의 차례로는 모일 수 있다(서로 정답이 되는 말이 앞에 설 때): 세는 법과 같은 답이 되게 한다
  if (out.length < QUIZ.least - 1) { const plainOrder = fitting(target, cands, QUIZ.least - 1, text, skip); if (plainOrder.length > out.length) return plainOrder; }
  return out;
}

/** fit: 섞어서가 보는 그 말의 자리(카드에서 읽는다. 기한인지는 보지 않는다): none 카드가 없거나 기다림, weak 마지막 답이 몰랐음이거나 이어서 두 번 틀림, stable 간격 21일 이상, learning 그 밖 */
type Word = { cand: Cand; row: Row; sentence?: Sentence; fit: 'none' | 'weak' | 'learning' | 'stable' };
/** near: 그 말과 구분과 품사가 같은 재료(자료의 차례). count: 세기만 한다(보기를 다 뽑지 않는다). memo, phrasal, measures: 한 번 셈해 두는 것 */
type Ctx = { s: Snapshot; lang: Lang; cands: Cand[]; seed: number; options: number; tones: boolean; skipLow: boolean; near: (t: Cand) => Cand[]; count?: true; memo: Map<string, Cand[]>; phrasal?: Cand[]; measures?: string[] };

/** 보기를 섞어 문제로. 보기가 넷이 안 되면 null */
function choice(kind: QuizKind, w: Word, show: QuizShow, right: QuizOption | QuizOption[], wrong: QuizOption[], ctx: Ctx): ChoiceQuiz | null {
  const rights = Array.isArray(right) ? right : [right];
  if (rights.length + wrong.length < QUIZ.least) return null;
  const options = shuffled([...rights, ...wrong.slice(0, ctx.options - rights.length)], seedOf(`${ctx.seed}:${kind}:${w.cand.id}`));
  return { form: 'choice', kind, itemId: w.cand.id, lang: ctx.lang, show, options, right: rights.map((r) => options.indexOf(r)).sort((a, b) => a - b) };
}
/** 단어가 보기일 때(뜻은 답한 뒤에), 뜻이 보기일 때(단어와 읽기는 답한 뒤에) */
const wordOption = (c: Cand): QuizOption => ({ text: c.lemma, ...(c.read ? { read: c.read } : {}), ...(isZh(c.lang) ? { say: c.lemma } : {}), other: { text: c.ko } });
const koOption = (c: Cand): QuizOption => ({ text: c.ko, other: { text: c.lemma, ...(c.read ? { read: c.read } : {}) } });
/** 글에서 그 말이 선 자리의 앞뒤(영어는 낱말의 경계에서만) */
function around(text: string, word: string, lang: Lang): { before: string; after: string } | null {
  const at = isZh(lang) ? text.indexOf(word) : text.toLowerCase().search(new RegExp(`(?<![a-z])${word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`));
  return at < 0 ? null : { before: text.slice(0, at), after: text.slice(at + word.length) };
}
/** 서로 바꿔 써도 되는 양사의 짝: 하나가 적혀 있으면 다른 것을 오답으로 내지 않는다. 보기를 빼기만 한다(정답으로 치지는 않는다). 확실한 것만 둔다 */
const PAIRED = ['名位', '條根', '台臺輛', '間家'];
const parts = (v: string | undefined): string[] => (v ?? '').replace(/[（(].*?[）)]/g, '').split(/[、,，;；/／\s]+/).map((t) => t.trim()).filter(Boolean);

/** 문제 하나. 그 말로 그 종류의 문제를 만들 재료가 없으면 null */
export function makeQuiz(kind: QuizKind, w: Word, ctx: Ctx): Quiz | null {
  const { cand: t } = w;
  const seed = seedOf(`${ctx.seed}:${kind}:${t.id}`);
  const others = (text: (c: Cand) => string, name: string, skip?: (c: Cand) => boolean): Cand[] => {
    const list = ctx.near(t);
    if (!ctx.count) return distract(t, list, ctx.options - 1, seed, text, skip, name === 'ko');
    // 세기: 넉넉히 모이면 멈춘다. 모자랄 때만 만들 때와 같은 법으로 본다. 뜻이 보기인 종류끼리, 단어가 보기인 종류끼리 한 번만 센다
    const key = `${t.id}|${name}`;
    const had = skip ? undefined : ctx.memo.get(key);
    if (had) return had;
    const quick = fitting(t, list, QUIZ.least - 1, text, skip);
    // 모자라면: 쓸 수 있는 재료가 셋도 안 되면 어느 차례로도 모자란다. 셋은 되는데 서로 정답이 되어 모자란 때만 만들 때의 법으로 본다
    const usable = quick.length >= QUIZ.least - 1 ? [] : list.filter((c) => canPair(t, c) && text(c) !== text(t) && !skip?.(c) && !alsoRight(t, c));
    const got = usable.length < QUIZ.least - 1 ? quick : distract(t, usable, ctx.options - 1, seed, text);
    if (!skip) ctx.memo.set(key, got);
    return got;
  };
  const [byKo, byWord] = [() => others((c) => c.ko, 'ko'), () => others((c) => c.lemma, 'word')];
  const zh = isZh(ctx.lang);
  // 드문 말 빼기: 빈도가 드묾('4', 사용자가 고친 값이 먼저)인 말은 쳐 넣지 않는다. 고르기에는 그대로 나온다
  if (ctx.skipLow && t.freq === '4' && (QUIZ_KINDS[kind].family === 'type' || kind === 'dictate')) return null;
  switch (kind) {
    case 'pickKo': return choice(kind, w, { word: t.lemma, ...(t.read ? { read: t.read } : {}) }, koOption(t), byKo().map(koOption), ctx);
    case 'pickHear': return choice(kind, w, { say: t.lemma }, koOption(t), byKo().map(koOption), ctx);
    case 'pickWord': return choice(kind, w, { ko: t.ko }, wordOption(t), byWord().map(wordOption), ctx);
    case 'pickBlank': {
      const sen = w.sentence;
      const r = sen?.spans.find((sp) => sp.item === t.id)?.r[0];
      if (!sen || !r) return null;
      // 보기는 기본형이다: 문장에 쓰인 꼴(gave up)을 정답으로 두면 꼴이 답을 알려 준다
      return choice(kind, w, { before: sen.text.slice(0, r[0]), after: sen.text.slice(r[1]), ko: t.ko, ...(sen.ko ? { lineKo: sen.ko } : {}), ref: sen.ref }, wordOption(t), byWord().map(wordOption), ctx);
    }
    case 'colloc': {
      // 그 말이 다른 말과 함께 든 연어만 문제가 된다(낱말 하나뿐인 조각은 문맥이 아니다)
      const split = (v: string | undefined) => (v ?? '').split(/[,，、;；]/).map((p) => p.trim()).filter(Boolean);
      const phrases = split(t.extra?.colloc).flatMap((p) => { const x = p !== t.lemma ? around(p, t.lemma, ctx.lang) : null; return x && (x.before.trim() || x.after.trim()) ? [x] : []; });
      // 같은 빈칸을 가진 구를 셋까지 함께 보인다: 구가 많을수록 그 말 하나로 좁혀진다. 그 자리에 넣어 자기 연어가 되는 말은 보기가 아니다
      const lines = shuffled(phrases, seed).slice(0, 3);
      if (!lines.length) return null;
      const fits = (c: Cand) => { const own = prep(c).colloc; return own.length > 0 && lines.some((l) => own.includes(`${l.before}${c.lemma}${l.after}`.toLowerCase())); };
      const wrong = others((c) => c.lemma, 'colloc', fits);
      return choice(kind, w, { ...lines[0]!, lines, ko: t.ko }, wordOption(t), wrong.map(wordOption), ctx);
    }
    case 'particle': {
      const [verb, ...rest] = t.lemma.split(' ');
      if (zh || t.group !== 'phrasal' || !verb || !rest.length) return null;
      const mine = rest.join(' ');
      // 같은 동사와 붙어 같은 뜻의 구동사가 되는 불변화사는 보기에서 뺀다. 재료는 사용자의 구동사에 쓰인 것, 모자라면 옛 앱의 열넷
      const phrasal = (ctx.phrasal ??= ctx.cands.filter((c) => c.group === 'phrasal'));
      const same = new Set(phrasal.filter((c) => c.lemma.startsWith(`${verb} `) && sameMeaning(c.ko, t.ko)).map((c) => c.lemma.slice(verb.length + 1)));
      const used = [...new Set(phrasal.map((c) => c.lemma.split(' ').slice(1).join(' ')).filter(Boolean))];
      const pool = [...shuffled(used, seed), ...QUIZ.particles].filter((p, i, list) => p !== mine && !same.has(p) && list.indexOf(p) === i);
      return choice(kind, w, { before: `${verb} `, after: '', ko: t.ko }, { text: mine }, pool.map((text) => ({ text })), ctx);
    }
    case 'measure': {
      const mine = parts(t.extra?.measure);
      const ask = mine.filter((m) => m !== '個');
      if (!zh || !ask.length) return null;
      // 個는 대개 맞는 말이라 오답으로 쓰지 않는다. 적힌 양사는 모두 정답이다: 둘까지 보기에 넣고 둘 다 맞는 것으로 한다
      // 셀 때는 차례가 쓸모없다: 재료의 양사를 한 번만 모은다
      const pool = (ctx.count ? (ctx.measures ??= [...new Set(ctx.cands.flatMap((c) => parts(c.extra?.measure)))]) : [...new Set(shuffled(ctx.cands, seed).flatMap((c) => parts(c.extra?.measure)))]).filter((m) => m !== '個' && !mine.includes(m) && !PAIRED.some((g) => g.includes(m) && mine.some((x) => g.includes(x))));
      return choice(kind, w, { word: t.lemma, ...(t.read ? { read: t.read } : {}), ko: t.ko }, shuffled(ask, seed).slice(0, 2).map((text) => ({ text, say: text })), pool.map((text) => ({ text, say: text })), ctx);
    }
    case 'script': {
      const simp = t.extra?.simp;
      if (!zh || !simp || simp === t.lemma) return null;
      return choice(kind, w, { word: simp, ko: t.ko }, wordOption(t), byWord().filter((c) => c.extra?.simp !== simp).map(wordOption), ctx);
    }
    case 'spell': {
      if (zh) return null;
      const hint = t.lemma.split(' ').map((x) => x.charAt(0) + '_'.repeat(Math.max(0, x.length - 1))).join(' ');
      return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show: { ko: t.ko }, accept: [typedForm('en', kind, t.lemma)], answer: t.lemma, hint: { first: hint, length: t.lemma.replace(/\s/g, '').length } } satisfies TypedQuiz;
    }
    case 'pinyin': {
      const syl = zh && t.read ? syllables(t.lemma, t.read) : null;
      if (!syl) return null;
      return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show: { word: t.lemma, ko: t.ko }, accept: [typedForm('zh-TW', kind, t.read!, true, t.lemma)], answer: t.read!, hint: { first: plain(syl[0]!), length: syl.length }, tones: ctx.tones } satisfies TypedQuiz;
    }
    case 'write': {
      // 한국어를 보고 쓰기(0.14.0): 그 말의 좋은 예문(밋밋한 것, 번역 없는 것은 내지 않는다). 문장 하나에 답이 여럿일 수 있어 기록만 남는다
      const sen = w.sentence;
      if (!sen || !sen.ko || sen.dull) return null;
      if (!zh) return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show: { ko: sen.ko, ref: sen.ref }, accept: [typedForm('en', kind, sen.text)], answer: sen.text, hint: { first: sen.text.split(' ')[0] ?? '', length: sen.text.split(/\s+/).length } };
      // 중국어는 번체 입력이 짐이다: 여섯 글자까지의 문장만, 병음으로(글자로 쳐도 받는다)
      const han = [...sen.text].filter((ch) => /[\u3400-\u9fff]/.test(ch)).join('');
      const read = (sen.read ?? []).filter((x) => /\p{L}/u.test(x)).join(' ');
      const syl = read && han.length <= QUIZ.writeHan ? syllables(han, read) : null;
      if (!syl) return null;
      return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show: { ko: sen.ko, ref: sen.ref }, accept: [typedForm('zh-TW', kind, read, true, han), typedForm('zh-TW', kind, han, true, han)], answer: `${sen.text} ${read}`, hint: { first: plain(syl[0]!), length: syl.length }, tones: ctx.tones };
    }
    case 'collocType': {
      // 연어 쳐 넣기(0.14.0): 연어 고르기와 같은 빈칸, 답은 그 말(영어는 철자, 중국어는 병음이나 글자)
      const phrases = (t.extra?.colloc ?? '').split(/[,，、;；]/).map((p) => p.trim()).flatMap((p) => { const x = p && p !== t.lemma ? around(p, t.lemma, ctx.lang) : null; return x && (x.before.trim() || x.after.trim()) ? [x] : []; });
      const lines = shuffled(phrases, seed).slice(0, 3);
      if (!lines.length) return null;
      const show = { ...lines[0]!, lines, ko: t.ko };
      if (!zh) return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show, accept: [typedForm('en', kind, t.lemma)], answer: t.lemma, hint: { first: t.lemma.charAt(0), length: t.lemma.replace(/\s/g, '').length } };
      const syl = t.read ? syllables(t.lemma, t.read) : null;
      if (!syl) return null;
      return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show, accept: [typedForm('zh-TW', kind, t.read!, true, t.lemma), typedForm('zh-TW', kind, t.lemma, true, t.lemma)], answer: `${t.lemma} ${t.read}`, hint: { first: plain(syl[0]!), length: syl.length }, tones: ctx.tones };
    }
    case 'dictate': {
      if (!zh) return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show: { say: t.lemma, ko: t.ko }, accept: [typedForm('en', kind, t.lemma)], answer: t.lemma, hint: { first: t.lemma.charAt(0), length: t.lemma.replace(/\s/g, '').length } };
      const syl = t.read ? syllables(t.lemma, t.read) : null;
      if (!syl) return null;
      return { form: 'typed', kind, itemId: t.id, lang: ctx.lang, show: { say: t.lemma, ko: t.ko }, accept: [typedForm('zh-TW', kind, t.read!, true, t.lemma), typedForm('zh-TW', kind, t.lemma, true, t.lemma)], answer: `${t.lemma} ${t.read}`, hint: { first: plain(syl[0]!), length: syl.length }, tones: ctx.tones };
    }
  }
}

/**
 * 그 대상의 말들(급한 순서)과 보기의 재료. 플래시카드와 같은 말이 나온다: 이름, 사용자가 복습에서 뺀 말, 대만에서 쓰지 않는 말로 적은 말은 빠진다(숨긴 말은 selection이 뺀다).
 * 보기의 재료는 그 언어의 만난 말 모두와 저장 층이 준 행(pool)이다
 */
export function quizWords(s: Snapshot, recent: LogEntry[], sel: Select, pool: LibEntry[], day: number): { words: Word[]; cands: Cand[] } {
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const out = new Set([...s.cards.filter((k) => k.status === 'suspended' && k.heldBy === 'user').map((k) => k.itemId), ...s.marks.filter((m) => m.attrs?.tw?.by === 'user').map((m) => m.itemId)]);
  const langOf = (r: Row): Lang | undefined => r.item.lang ?? index.byItem[r.item.id]?.[0]?.lang;
  const rank = { due: 0, weak: 1, waiting: 2, learning: 3, none: 4, stable: 5, held: 6, empty: 7 };
  const cardsOf = new Map<string, typeof s.cards>();
  for (const k of s.cards) if (k.status === 'active' && k.s !== undefined) cardsOf.set(k.itemId, [...(cardsOf.get(k.itemId) ?? []), k]);
  const fitOf = (id: string): Word['fit'] => {
    const own = cardsOf.get(id) ?? [];
    if (!own.length) return 'none';
    if (own.some((k) => k.lastGrade === 1 || k.lapses >= 2)) return 'weak';
    return own.every((k) => (k.dueDay ?? 0) - (k.lastDay ?? 0) >= 21) ? 'stable' : 'learning';
  };
  const words = selection(s, recent, selectFilter(sel), day).rows
    .filter((r) => !r.item.name && !out.has(r.item.id) && langOf(r) !== undefined && isZh(langOf(r)!) === isZh(sel.lang))
    .sort((a, b) => rank[a.status] - rank[b.status] || a.metDay - b.metDay || (a.item.id < b.item.id ? -1 : 1))
    .map((row): Word => ({ cand: candOfItem(row.item, sel.lang), row, ...(best(index.byItem[row.item.id] ?? []) ? { sentence: best(index.byItem[row.item.id] ?? [])! } : {}), fit: fitOf(row.item.id) }));
  const met = selection(s, recent, { lang: sel.lang }, day).rows.filter((r) => !r.item.name).map((r) => candOfItem(r.item, sel.lang));
  const have = new Set(met.map((c) => c.id));
  return { words, cands: [...met, ...pool.filter((e) => e.lang === sel.lang && !have.has(e.id)).map(candOfEntry)] };
}

/** 판의 씨앗: 그날과 그 종류로 지금까지 답한 수(채점하는 연습과 같다). 답하기 전에는 미리 보기와 시작이 같은 판이다 */
export const quizSeed = (recent: LogEntry[], mode: QuizMode, day: number): number => seedOf(`quiz:${mode}:${day}:${recent.filter((e) => e.src === 'drill' && e.day === day && e.drill?.kind !== undefined && e.drill.kind in QUIZ_KINDS).length}`);

/** 그 말들을 설정의 순서로(연습의 순서와 같은 규칙) */
export function inOrder(s: Snapshot, recent: LogEntry[], words: Word[], seed: number, day: number): Word[] {
  const pr = prefsOf(s.settings);
  const lately = new Set(recent.filter((e) => e.src !== 'lookup' && e.src !== 'undo').map((e) => e.itemId));
  const list = ordered(words, pr.order.practice, seed, { weak: (w) => Number(w.row.status === 'weak') + (w.row.reps ? (w.row.miss ?? 0) / w.row.reps : 0), added: (w) => w.row.metDay, recent: (w) => lately.has(w.cand.id), ...(pr.recentFirst ? { first: (w: Word) => day - w.row.metDay < 30 } : {}) });  if (!pr.practice.mixWrong) return list;
  // 최근 틀린 것 섞기: 최근 기록에서 마지막 답이 틀림인 말을 다섯마다 하나씩 세운다. 그 밖의 말은 설정의 순서 그대로다
  const last = new Map<string, boolean>();
  for (const e of [...recent].sort((a, b) => a.ts - b.ts)) if (e.src !== 'undo' && e.src !== 'lookup' && (e.grade !== undefined || e.drill)) last.set(e.itemId, e.drill ? !e.drill.ok : e.grade === 1);
  const missed = list.filter((w) => last.get(w.cand.id));
  const rest = list.filter((w) => !last.get(w.cand.id));
  const out: Word[] = [];
  while (rest.length || missed.length) out.push(...(out.length % QUIZ.mixEvery === QUIZ.mixEvery - 1 && missed.length ? [missed.shift()!] : rest.length ? [rest.shift()!] : [missed.shift()!]));
  return out;
}

export function ctxOf(s: Snapshot, lang: Lang, cands: Cand[], seed: number): Ctx {
  const pr = prefsOf(s.settings).practice;
  // 구분과 품사로 갈라 둔다: 말마다 재료 전부를 보지 않는다
  const by = new Map<string, Cand[]>();
  for (const c of cands) for (const p of c.pos.length ? c.pos : ['']) by.set(`${c.group}|${p}`, [...(by.get(`${c.group}|${p}`) ?? []), c]);
  const near = (t: Cand): Cand[] => (t.pos.length <= 1 ? by.get(`${t.group}|${t.pos[0] ?? ''}`) ?? [] : [...new Set(t.pos.flatMap((p) => by.get(`${t.group}|${p}`) ?? []))]);
  return { s, lang, cands, seed, options: pr.options, tones: pr.tones, skipLow: pr.skipLow, near, memo: new Map() };
}

/**
 * 그 대상으로 만들 수 있는 문제의 수, 종류마다와 섞어서(한 번에 센다: 말과 재료를 한 번만 읽고 종류들이 나눠 쓴다).
 * 문제를 만들지 않는다: 보기가 넉넉히 모이면 멈춘다. 수는 만든 문제의 수와 같다
 */
export function quizCounts(s: Snapshot, recent: LogEntry[], sel: Select, c: Clock, pool: LibEntry[] = []): Record<QuizMode, number> {
  const { words, cands } = quizWords(s, recent, sel, pool, todayOf(s, c));
  const ctx: Ctx = { ...ctxOf(s, sel.lang, cands, 0), count: true };
  const kinds = (Object.keys(QUIZ_KINDS) as QuizKind[]).filter((k) => QUIZ_KINDS[k].langs.includes(sel.lang));
  const can = new Map(kinds.map((k) => [k, new Set(words.filter((w) => makeQuiz(k, w, ctx) !== null).map((w) => w.cand.id))]));
  const on = prefsOf(s.settings).practice.kinds;
  const mix = words.filter((w) => fitKinds({ item: w.row.item, status: w.fit, lang: sel.lang }, on, 0).some((k) => can.get(k)?.has(w.cand.id))).length;
  return { ...(Object.fromEntries((Object.keys(QUIZ_KINDS) as QuizKind[]).map((k) => [k, can.get(k)?.size ?? 0])) as Record<QuizKind, number>), mix };
}
export const quizCount = (s: Snapshot, recent: LogEntry[], sel: Select, mode: QuizMode, c: Clock, pool: LibEntry[] = []): number => quizCounts(s, recent, sel, c, pool)[mode];

/** 저장 층이 읽어 올 보기의 재료: 판에 들 말들의 구분, 품사('' 는 품사 없음), 급수(가까운 것부터: 많이 든 급수 먼저) */
export function quizWant(s: Snapshot, recent: LogEntry[], sel: Select, mode: QuizMode, size: number, c: Clock): QuizWant | null {
  if (mode !== 'mix' && !CHOICE.includes(mode)) return null;
  const day = todayOf(s, c);
  const { words } = quizWords(s, recent, sel, [], day);
  const picked = inOrder(s, recent, words, quizSeed(recent, mode, day), day).slice(0, size * 2);
  if (!picked.length) return null;
  const count = (xs: string[]) => [...new Set(xs)].sort((a, b) => xs.filter((x) => x === b).length - xs.filter((x) => x === a).length || (a < b ? -1 : 1));
  return { lang: sel.lang, pos: count(picked.flatMap((w) => (w.cand.pos.length ? w.cand.pos : ['']))), levels: count(picked.flatMap((w) => (w.cand.level ? [w.cand.level] : []))), group: count(picked.map((w) => w.cand.group)) as Group[], n: QUIZ.pool };
}


/**
 * 섞어서가 그 말에 해 볼 종류의 차례(쉬운 것에서 어려운 것으로. 앞의 것부터 만들어 보고 재료가 없으면 다음 것).
 * 카드가 없거나 기다리는 말: 알아보기(영어는 뜻 고르기, 중국어는 듣고 고르기). 약한 말: 빈칸 고르기(문맥의 도움).
 * 익히는 말: 단어 고르기와 쳐 넣기를 번갈아. 익은 말: 쳐 넣기와 짝(구동사는 불변화사, 양사가 있는 명사는 양사)을 번갈아.
 * 켜 둔 종류(Prefs.practice.kinds)에서만 고르고, 차례의 끝에는 켜 둔 고르기가 선다
 */
export function fitKinds(row: { item: Item; status: Row['status']; lang: Lang }, kinds: QuizKind[], n: number): QuizKind[] {
  const zh = isZh(row.lang);
  const type: QuizKind = zh ? 'pinyin' : 'spell';
  const know: QuizKind[] = zh ? ['pickHear', 'pickKo'] : ['pickKo', 'pickHear'];
  const pair: QuizKind[] = zh ? (row.item.extra?.measure ? ['measure'] : []) : groupOf(row.item) === 'phrasal' ? ['particle'] : [];
  const turn = <T>(a: T[], b: T[]): T[] => (n % 2 ? [...b, ...a] : [...a, ...b]);
  const want: QuizKind[] =
    row.status === 'none' || row.status === 'waiting' ? know
      : row.status === 'weak' ? ['pickBlank', ...know]
        : row.status === 'stable' ? turn<QuizKind>([type], pair)
          : turn<QuizKind>(['pickWord'], [type]);
  const rest: QuizKind[] = ['pickWord', 'pickBlank', ...know];
  return [...new Set([...want, ...rest])].filter((k) => kinds.includes(k) && QUIZ_KINDS[k].langs.includes(row.lang));
}
