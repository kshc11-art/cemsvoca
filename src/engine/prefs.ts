// 0.11.0 설정의 묶음과 프리셋, 씨앗으로 섞기, 이름 붙인 조건. 형은 prefTypes.ts
import type { Changes, Clock, Filter, Lang, NamedFilter, Prefs, PrefsPatch, Preset, Snapshot } from './types.ts';
import { emptyChanges } from './plan.ts';

const SOUND = { rate: 0.88, en: 'US', zh: 'TW', auto: false } as const;
const LOOK = { pinyin: 'always', font: 'kai', size: 2, theme: 'auto', accent: 'green' } as const;

/**
 * 프리셋. 간단은 0.10.0의 모습 그대로다. 보통(기본)은 무작위가 켜져 있다: 복습은 섞어서, 연습과 플래시카드는 무작위, 문장은 무작위(바로 전의 것은 빼고).
 * 새 단어는 어느 프리셋에서도 덱의 순서다(급수와 빈도의 순서에 쓸모가 있다. 무작위는 고를 수 있다). 소리와 글자는 프리셋이 건드리지 않는다
 */
export const PRESETS: Record<Preset, Pick<Prefs, 'newPerDay' | 'order' | 'recentFirst' | 'show'>> = {
  simple: { newPerDay: 20, recentFirst: false, order: { review: 'urgent', practice: 'urgent', words: 'deck', dir: 'toKo', sentence: 'oldest' }, show: { tags: false, stats: 'off', streak: false, badge: false } },
  normal: { newPerDay: 20, recentFirst: false, order: { review: 'mixed', practice: 'random', words: 'deck', dir: 'toKo', sentence: 'random' }, show: { tags: true, stats: 'summary', streak: false, badge: false } },
  all: { newPerDay: 20, recentFirst: false, order: { review: 'mixed', practice: 'random', words: 'deck', dir: 'toKo', sentence: 'random' }, show: { tags: true, stats: 'all', streak: true, badge: true } },
};
export const PREFS = { newMin: 5, newMax: 40, block: 8, tagLen: 30, tagsPerItem: 12, pickMin: 5, pickMax: 200 };
/** 미리 정한 태그(옛 앱의 것) */
export const TAGS = ['중요', '암기필수', '어려움', '복습필요', '시험전', '회화', '업무'];

/** 설정을 다 채운 것. prefs가 없으면 보통(0.10.0에서 온 사람도). 칸이 빠진 옛 모양은 그 프리셋의 값으로 채운다 */
export function prefsOf(settings: Snapshot['settings']): Prefs {
  const p = settings.prefs;
  const base = PRESETS[p?.preset ?? 'normal'];
  const n = Math.round(p?.newPerDay ?? base.newPerDay);
  return {
    preset: p?.preset ?? 'normal', newPerDay: Math.max(PREFS.newMin, Math.min(PREFS.newMax, Number.isFinite(n) ? n : base.newPerDay)), recentFirst: p?.recentFirst ?? base.recentFirst,
    order: { ...base.order, ...p?.order }, sound: { ...SOUND, ...p?.sound }, look: { ...LOOK, ...p?.look }, show: { ...base.show, ...p?.show },
  };
}

const withSettings = (settings: Snapshot['settings']): Changes => ({ ...emptyChanges(), settings });

export function setPreset(s: Snapshot, preset: Preset, _c: Clock): Changes {
  const now = prefsOf(s.settings);
  return withSettings({ ...s.settings, prefs: { ...now, ...structuredClone(PRESETS[preset]), preset } });
}

export function setPrefs(s: Snapshot, patch: PrefsPatch, _c: Clock): Changes {
  const now = prefsOf(s.settings);
  const next: Prefs = { ...now, ...(patch.newPerDay !== undefined ? { newPerDay: patch.newPerDay } : {}), ...(patch.recentFirst !== undefined ? { recentFirst: patch.recentFirst } : {}), order: { ...now.order, ...patch.order }, sound: { ...now.sound, ...patch.sound }, look: { ...now.look, ...patch.look }, show: { ...now.show, ...patch.show } };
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
