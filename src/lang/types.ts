import type { Item, Range } from '../engine/types.ts';

/** 설계서 6.5. 엔진은 언어를 모르고 이 모듈만 부른다 */
export type LangModule = {
  id: string;
  ttsLang: string;
  hasReading: boolean;
  isPunct(token: string): boolean;
  countTokens(line: { text: string; seg?: string[] }): number;
  /** K6의 병음 표 대조. 표가 정해지기 전에는 없음(11장) */
  checkReading?(token: string, read: string): boolean;
  /** 범위의 글자가 항목과 맞는지 */
  matchItem(item: Pick<Item, 'kind' | 'lemma'>, text: string, r: Range[]): boolean;
  /** 상황 문구에 있으면 안 되는 목표 언어 글자 */
  hasTargetChars(text: string): boolean;
};
