import type { LangModule } from './types.ts';

const LETTER = /[\p{L}\p{N}]/u;
const PUNCT = /^[^\p{L}\p{N}]+$/u;

export const en: LangModule = {
  id: 'en',
  ttsLang: 'en-US',
  hasReading: false,
  isPunct: (t) => PUNCT.test(t),
  countTokens: (line) => line.text.split(/\s+/).filter((t) => LETTER.test(t)).length,
  // 기본형과 활용형의 대응은 확인하지 못한다. 낱말 경계만 본다
  matchItem(_item, text, r) {
    return r.every(([a, b]) => {
      if (a >= b || b > text.length) return false;
      const ch = (i: number) => text[i] ?? ' ';
      return LETTER.test(ch(a)) && LETTER.test(ch(b - 1)) && !LETTER.test(ch(a - 1)) && !LETTER.test(ch(b));
    });
  },
  hasTargetChars: (t) => /[A-Za-z]{2,}/.test(t),
};
