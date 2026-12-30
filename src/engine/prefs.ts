// 0.11.0 설정의 묶음과 프리셋, 씨앗으로 섞기, 이름 붙인 조건. 형은 prefTypes.ts
import type { Changes, Clock, Deck, Filter, Lang, NamedFilter, Order, Prefs, PracticePrefs, PrefsPatch, Preset, QuizKind, Snapshot } from './types.ts';
import { emptyChanges } from './plan.ts';

const SOUND = { rate: 1, en: 'US', zh: 'TW', auto: false } as const;
const LOOK = { pinyin: 'always', font: 'kai', size: 2, theme: 'auto', accent: 'green' } as const;

/** 순서의 기본: 무작위가 켜져 있다. 복습은 섞어서, 연습과 플래시카드는 무작위, 문장은 무작위(바로 전의 것은 빼고). 새 단어만 덱의 순서다(급수와 빈도의 순서에 쓸모가 있다) */
export const ORDER: Order = { review: 'mixed', practice: 'random', words: 'deck', dir: 'toKo', sentence: 'random' };

/** 프리셋은 보이는 것과 하루의 양만 놓는다. 순서, 소리, 글자는 건드리지 않는다: 순서는 복잡함이 아니다(2026.12.29. 무작위는 간단에서도 기본) */
const PRACTICE = { again: 1, auto: 0, hint: true, swipe: false, tones: true, skipLow: false, mixWrong: false, options: 5 } as const;
/** 프리셋이 놓는 연습의 종류(0.12.0): 간단은 새 종류 없음(0.11.0의 다섯), 보통은 고르기·쳐 넣기·받아쓰기, 모두는 연어·불변화사·양사·간체까지 */
const KINDS: Record<Preset, QuizKind[]> = {
  simple: [],
  normal: ['pickKo', 'pickWord', 'pickBlank', 'pickHear', 'spell', 'pinyin', 'dictate'],
  all: ['pickKo', 'pickWord', 'pickBlank', 'pickHear', 'spell', 'pinyin', 'dictate', 'colloc', 'particle', 'measure', 'script', 'write', 'collocType'],
};
/**
 * 그 프리셋이 앞 버전에서 놓던 목록. 저장된 목록이 이 가운데 하나와 같으면(차례는 상관없다) 손대지 않은 것이라 오늘의 목록을 쓴다. 손으로 바꾼 것은 `own`이 말한다(0.14.0부터 적음).
 * KINDS를 바꿀 때 바꾸기 전의 목록을 여기에 남긴다
 */
export const KINDS_BEFORE: Record<Preset, QuizKind[][]> = {
  simple: [],
  normal: [],
  all: [['pickKo', 'pickWord', 'pickBlank', 'pickHear', 'spell', 'pinyin', 'dictate', 'colloc', 'particle', 'measure', 'script']], // 0.12.0, 0.13.0
};
export const PRESETS: Record<Preset, Pick<Prefs, 'newPerDay' | 'recentFirst' | 'show' | 'practice' | 'goal'>> = {
  simple: { newPerDay: 20, recentFirst: false, show: { tags: false, stats: 'off', streak: false, badge: false, koFirst: false }, practice: { ...PRACTICE, kinds: KINDS.simple }, goal: { on: false, n: {} } },
  normal: { newPerDay: 20, recentFirst: false, show: { tags: true, stats: 'summary', streak: false, badge: false, koFirst: false }, practice: { ...PRACTICE, kinds: KINDS.normal }, goal: { on: false, n: {} } },
  all: { newPerDay: 20, recentFirst: false, show: { tags: true, stats: 'all', streak: true, badge: true, koFirst: false }, practice: { ...PRACTICE, kinds: KINDS.all, swipe: true }, goal: { on: true, n: { word: 20, phrasal: 10, expr: 10 } } },
};
export const PREFS = { newMin: 5, newMax: 40, block: 8, tagLen: 30, tagsPerItem: 12, pickMin: 5, pickMax: 200 };
/** 미리 정한 태그(옛 앱의 것) */
export const TAGS = ['중요', '암기필수', '헷갈림', '복습필요', '시험전', '회화', '업무'];

const same = (a: readonly QuizKind[], b: readonly QuizKind[]): boolean => a.length === b.length && a.every((k) => b.includes(k));
/** 연습의 칸. 앞 버전의 프리셋이 놓은 목록 그대로면 오늘의 목록 */
function practiceOf(p: Partial<PracticePrefs> | undefined, preset: Preset): PracticePrefs {
  const today = PRESETS[preset].practice;
  const old = p?.kinds && !p.own && KINDS_BEFORE[preset].some((list) => same(list, p.kinds!));
  return { ...today, ...p, ...(old ? { kinds: [...today.kinds] } : {}) };
}

/** 저장할 때: 종류의 목록이 프리셋의 오늘의 것과 다르면 손으로 바꾼 것이다. 새 종류만 끈 목록은 옛 목록과 같아 보이므로 적어 둔다 */
function owned({ own: _own, ...p }: PracticePrefs, preset: Preset): PracticePrefs {
  return same(p.kinds, PRESETS[preset].practice.kinds) ? p : { ...p, own: true };
}

/** 설정을 다 채운 것. prefs가 없으면 보통(0.10.0에서 온 사람도). 칸이 빠진 옛 모양은 그 프리셋의 값으로 채운다 */
export function prefsOf(settings: Snapshot['settings']): Prefs {
  const p = settings.prefs;
  const base = PRESETS[p?.preset ?? 'normal'];
  const n = Math.round(p?.newPerDay ?? base.newPerDay);
  return {
    preset: p?.preset ?? 'normal', newPerDay: Math.max(PREFS.newMin, Math.min(PREFS.newMax, Number.isFinite(n) ? n : base.newPerDay)), recentFirst: p?.recentFirst ?? base.recentFirst,
    order: { ...ORDER, ...p?.order }, sound: { ...SOUND, ...p?.sound }, look: { ...LOOK, ...p?.look }, show: { ...base.show, ...p?.show },
    // 0.11.0의 설정에는 연습과 목표의 칸이 없다: 그 프리셋의 값으로 채운다
    practice: practiceOf(p?.practice, p?.preset ?? 'normal'), goal: { ...base.goal, ...p?.goal, n: { ...base.goal.n, ...p?.goal?.n } },
  };
}

const withSettings = (settings: Snapshot['settings']): Changes => ({ ...emptyChanges(), settings });

export function setPreset(s: Snapshot, preset: Preset, _c: Clock): Changes {
  const now = prefsOf(s.settings);
  return withSettings({ ...s.settings, prefs: { ...now, ...structuredClone(PRESETS[preset]), preset } });
}

export function setPrefs(s: Snapshot, patch: PrefsPatch, _c: Clock): Changes {
  const now = prefsOf(s.settings);
  const next: Prefs = { ...now, ...(patch.newPerDay !== undefined ? { newPerDay: patch.newPerDay } : {}), ...(patch.recentFirst !== undefined ? { recentFirst: patch.recentFirst } : {}), order: { ...now.order, ...patch.order }, sound: { ...now.sound, ...patch.sound }, look: { ...now.look, ...patch.look }, show: { ...now.show, ...patch.show }, practice: owned({ ...now.practice, ...patch.practice }, now.preset), goal: { ...now.goal, ...patch.goal, n: { ...now.goal.n, ...patch.goal?.n } } };
  return withSettings({ ...s.settings, prefs: prefsOf({ ...s.settings, prefs: next }) });
}

/** 글자에서 씨앗을(FNV-1a) */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** 씨앗으로 섞기(mulberry32, Fisher-Yates). 같은 씨앗과 같은 목록이면 같은 차례다 */
export function shuffled<T>(list: T[], seed: number): T[] {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}

export function saveFilter(s: Snapshot, name: string, filter: Filter, c: Clock, lang?: Lang): Changes {
  const title = name.trim().slice(0, 30);
  if (!title) return emptyChanges();
  const { q: _q, ...kept } = filter;
  const old = (s.settings.filters ?? []).find((f) => f.name === title);
  const one: NamedFilter = { id: old?.id ?? `f${c.ms.toString(36)}`, name: title, ...(lang ? { lang } : {}), filter: kept, at: c.ms };
  return withSettings({ ...s.settings, filters: [...(s.settings.filters ?? []).filter((f) => f.name !== title), one] });
}

export function dropFilter(s: Snapshot, id: string, _c: Clock): Changes {
  if (!(s.settings.filters ?? []).some((f) => f.id === id)) return emptyChanges();
  return withSettings({ ...s.settings, filters: (s.settings.filters ?? []).filter((f) => f.id !== id) });
}

/**
 * 새 단어의 차례(저장 층이 덱의 다음 행을 읽을 때 쓴다). 설정이 덱의 순서면 덱이 정한 대로(무작위 덱은 그 씨앗), 무작위면 덱마다의 씨앗으로,
 * 새로 넣은 말 먼저면 나중에 올린 파일의 행부터(sort의 'newest') 그다음은 덱의 순서. 무작위의 차례는 행마다 seedOf(`${seed}:${id}`)가 작은 순서, 같으면 id 순서다:
 * 행이 빠지거나 들어와도 다른 행의 차례가 그대로다. picked가 있는 덱은 설정과 관계없이 그 행들만 그 차례로 낸다
 */
export function wordsOrder(deck: Pick<Deck, 'id' | 'sort' | 'seed' | 'picked'>, settings: Snapshot['settings']): { sort: string[]; seed?: number; picked?: string[] } {
  if (deck.picked) return { sort: deck.sort ?? ['file'], picked: deck.picked, ...(deck.seed !== undefined ? { seed: deck.seed } : {}) };
  const how = prefsOf(settings).order.words;
  const own = deck.sort ?? ['file'];
  if (own[0] === 'random' || how === 'random') return { sort: ['random'], seed: deck.seed ?? seedOf(deck.id) };
  return how === 'newest' ? { sort: ['newest', ...own] } : { sort: own };
}

/**
 * 덱의 하루 몫이 따를 것(0.11.0): 최대는 설정의 하루 새 카드(전의 고정값 20을 대신한다). 낱말 덱 하나만 켜져 있고 대화나 글의 과정이 꺼져 있으면
 * 그 덱의 몫은 설정의 수를 따른다(follow). 목표일을 정한 덱은 목표일의 셈이 먼저다(사용자가 손으로 정한 몫).
 * 과정이 함께 켜져 있거나 덱이 둘이면 전처럼 복습 시간으로 어림한다: 덱의 몫이 그날의 새 카드 줄에서 대화와 글에서 찾아본 말보다 앞서므로,
 * 몫을 설정의 수로 올리면 찾아본 말이 덱의 말 뒤에서 기다리다 빠진다(8.3, 로드맵 6장의 하루의 균형)
 */
export function shareOf(s: Pick<Snapshot, 'settings' | 'decks'>): { max: number; follow: boolean } {
  return { max: prefsOf(s.settings).newPerDay, follow: s.settings.courses.length === 0 && (s.decks ?? []).filter((d) => d.on && d.kind === 'words' && d.query).length === 1 };
}
