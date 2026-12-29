// 엔진 창구의 형: 표현장과 연습(dayTypes.ts에서 갈라 냄)
import type { Card, Changes, DayRecord, Item, Lang, PlannedScreen, ReviewScreen, Group, Dir } from './types.ts';
import type { FlagWhy } from './quizTypes.ts';

// ── 표현장과 연습(5.16) ──────────────────────────────────

/** held: 보류. empty: 문장을 제외했거나 자료에서 빠져 쓸 문장이 없음. 저장된 카드는 그대로이고 문장이 생기면 돌아온다 */
export type Status = 'due' | 'waiting' | 'weak' | 'learning' | 'stable' | 'held' | 'empty' | 'none';

export type Filter = {
  q?: string;
  status?: Status[];
  kind?: Item['kind'][];
  dir?: Dir[];
  /** `<lang>.<kind>` */
  course?: string[];
  packs?: string[];
  level?: number[];
  /** 'tocfl:L1', 'hsk:3', 'cefr:B1', 'none' */
  exam?: string[];
  star?: boolean;
  noted?: boolean;
  recent?: 'met' | 'missed';
  /** 속성 이름 → 값. 0.2.0의 notebook()은 아래 셋을 보지 않는다 */
  attrs?: Record<string, string[]>;
  /** 쓰지 않는다. sure로 바뀌었다 */
  aiToo?: boolean;
  /** 확인된 값(공개 목록과 같음, 계산, 직접 고침)만 조건에 맞는 것으로 본다 */
  sure?: boolean;
  deck?: string;
  /** lost: 뜻을 찾아봤지만 복습에 오지 못하고 빠진 것만. 0.9.0: lang 그 언어의 것만, group 단어·구동사·표현, metToday 오늘 만난 것만 */
  lost?: boolean; lang?: Lang; group?: Group[]; metToday?: boolean;
  /**
   * 0.11.0. tags: 그 태그 가운데 하나라도(없는 것은 'none'). added: 넣은 날이 오늘, 7일, 30일 안. dup: 같은 단어가 둘 이상. wrong: 오답노트(어느 방향이든 마지막 답이 몰랐음).
   * off: 지운(숨긴) 말만 보인다(없으면 숨긴 말은 어디에도 나오지 않는다). not: 빼기. 같은 꼴의 조건이고, 그 조건에 맞는 말을 결과에서 뺀다(그 안의 칸끼리는 '또는')
   */
  tags?: string[]; added?: 'today' | '7' | '30'; dup?: boolean; wrong?: boolean; off?: boolean; not?: Omit<Filter, 'not' | 'q' | 'off'>;
  /** 0.13.0: 목록에서 넘긴 말만(카드 없이 아는 말 확인을 기다리는 말) */
  passed?: boolean;
  /** 0.12.0. 이 말들만(통계의 숫자를 눌러 연 말들의 연습). 다른 그룹과 달리 빈 목록이면 아무것도 맞지 않는다 */
  ids?: string[];
};

export type Row = {
  item: Item;
  /** 대표 상태 */
  status: Status;
  cards: { dir: Dir; status: Status; dueDay?: number }[];
  /** 가장 이른 기한 또는 확인일 */
  nextDay?: number;
  star: boolean;
  note?: string;
  metDay: number;
  missedDay?: number;
  /** 오늘 기한: 목록에서 뜻을 가림 */
  hideKo: boolean;
  /** 뜻을 찾아봤지만 복습에 오지 못하고 빠진 것(지금 카드가 없음) */
  lost?: boolean;
  /** 0.11.0: 태그, 계산된 답의 수와 그 가운데 몰랐음(정렬과 '자세히'가 쓴다. Snapshot.tally가 없으면 카드의 횟수) */
  tags?: string[]; reps?: number; miss?: number; passed?: number;
};

export type Facets = {
  packs: { id: string; title: string; n: number }[];
  levels: number[];
  exams: string[];
  courses: string[];
  /** 값이 있는 속성: 이름 → 값 → 전체 수와 확인된 값의 수 */
  attrs?: Record<string, Record<string, { all: number; sure: number }>>;
};

export type PracticeState = {
  v: 1;
  day: number;
  seq: number;
  lastMs: number;
  logBase: number;
  logN: number;
  kind: 'recall';
  /** 대상 전체의 화면. 한 번에 limit까지 보여 준다 */
  screens: PlannedScreen[];
  at: number;
  limit: number;
  stopped: boolean;
  dueIncluded: number;
  tally: { known: number; missed: number; counted: number };
  /** 카드가 없는데 틀린 항목 */
  missedNoCard: string[];
  /** 판정한 카드 가운데 내일 다시 묻는 것 */
  tomorrow: string[];
  heldNow?: string[];
  /** 카드가 없는 항목은 여기에만 있는 빈 카드로 다룬다(outside) */
  cards: Record<string, Card>;
  outside: string[];
  items: Record<string, Item>;
  record: DayRecord;
  changes: Changes;
};

export type PracticeStep =
  | { kind: 'review'; screen: ReviewScreen; index: number; total: number }
  | { kind: 'done'; summary: { known: number; missed: number; counted: number; tomorrow: number; held: Item[]; missedNoCard: Item[]; canMore: boolean } };

export type PracticeEvent = { at: number } & (
  | { type: 'review'; missed: string[]; /** 0.10.0: 두 번 누른 말(어려움). easy: 말 하나만 묻는 화면의 '쉬움'. button: 말 하나만 묻는 화면이 단추 넷으로 답함(그 화면만 보낸다. 알았음도 스스로 답한 것이 된다) */ hard?: string[]; easy?: boolean; button?: true; replayed: boolean; revealMs?: number; plays?: number }
  | { type: 'produce'; result: 'missed' | 'partly' | 'known' | 'easy' | 'other'; revealMs?: number; plays?: number }
  | { type: 'flag'; why?: FlagWhy }
  | { type: 'stop' }
  | { type: 'more' }
);
