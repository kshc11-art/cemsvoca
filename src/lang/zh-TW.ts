import type { LangModule } from './types.ts';

const PUNCT = /^[\p{P}\p{S}\s]+$/u;
const HAN = /\p{Script=Han}/u;

/** 문형의 고정 부분: `…`로 나눈 조각 */
export function fixedParts(lemma: string): string[] {
  return lemma.split('…').map((p) => p.trim()).filter((p) => p !== '');
}

export const zhTW: LangModule = {
  id: 'zh-TW',
  ttsLang: 'zh-TW',
  hasReading: true,
  isPunct: (t) => PUNCT.test(t),
  countTokens: (line) => (line.seg ?? []).filter((t) => !PUNCT.test(t)).length,
  matchItem(item, text, r) {
    const parts = item.kind === 'pattern' ? fixedParts(item.lemma) : [item.lemma];
    return parts.length === r.length && parts.every((p, i) => text.slice(r[i]?.[0], r[i]?.[1]) === p);
  },
  hasTargetChars: (t) => HAN.test(t),
};
