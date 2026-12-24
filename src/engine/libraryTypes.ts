// 자료실, 올린 파일, 덱의 형(자료실과 덱 계획 17.1). 0.2.0에서는 자리만 두고 쓰지 않는다
import type { Filter } from './dayTypes.ts';
import type { Item, Lang } from './types.ts';

/** 속성 값과 출처. src: 공개 목록 이름, 파일 이름, 모델 이름 */
export type AttrValue = { v: string; by: 'source' | 'user' | 'ai'; src?: string };

export type DeckQuery = { lang: Lang; sheet?: string[]; kind?: Item['kind'][]; attrs?: Record<string, string[]>; upload?: string[] };

export type Deck = {
  id: string;
  name: string;
  kind: 'packs' | 'words' | 'filter';
  on: boolean;
  order: number;
  createdDay: number;
  /** packs */
  course?: string;
  packIds?: string[];
  /** words. sort의 문자열은 속성 이름 */
  query?: DeckQuery;
  sort?: ('file' | string)[];
  targetDay?: number;
  /** filter */
  filter?: Filter;
};

/** 올린 파일의 한 행 */
export type LibEntry = {
  id: string;
  rev: number;
  lang: Lang;
  kind: Item['kind'];
  lemma: string;
  /** 정리한 기본형: 사전 찾기와 맞추기에 쓴다 */
  key: string;
  read?: string;
  ko: string;
  pos?: string;
  note?: string;
  /** 출처는 Upload.sheets의 cols에 열 단위로 있다 */
  attrs: Record<string, string>;
  extra?: Record<string, string>;
  /** bad: 예문에 낱말이 없음 */
  ex: { text: string; ko?: string; bad?: boolean }[];
  /** 덱의 조건 검색에 쓰는 토막: `hsk:4`, `sheet:Idioms` */
  tags: string[];
  upload: string;
  /** 파일 안 순서 */
  n: number;
};

export type Upload = {
  id: string;
  name: string;
  bytes: number;
  sha256: string;
  at: number;
  lang: Lang;
  region?: 'TW' | 'CN';
  sheets: { name: string; kind: string; rows: number; cols: Record<string, { to: string; by: 'source' | 'user'; src?: string }> }[];
};
