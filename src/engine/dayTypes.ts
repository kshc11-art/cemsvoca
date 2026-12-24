// 엔진 창구의 형: 하루의 상태와 화면, 표현장과 연습
import type { Card, CardKey, DayRecord, Dir, Flag, Give, Item, Lang, LogEntry, Mark, Pack, PackProgress, Secs, Settings, Span, Tryout, Variant } from './types.ts';
import type { Deck, LibEntry } from './libraryTypes.ts';

// ── 엔진 창구 ────────────────────────────────────────────

export type Snapshot = {
  packs: Pack[];
  variants: Variant[];
  items: Item[];
  cards: Card[];
  progress: PackProgress[];
  days: DayRecord[];
  flags: Flag[];
  marks: Mark[];
  settings: Settings;
  decks?: Deck[];
  /** 켜진 낱말 덱마다 다음에 확인할 행과 수. 저장 층이 자료실에서 읽어 준다 */
  feed?: Record<string, LibEntry[]>;
  counts?: Record<string, { total: number; unseen: number }>;
};

/** tz: 분, 동쪽이 양수 */
export type Clock = { ms: number; tz: number };

/** 복습에 내는 문장: 묶음의 줄 또는 교체 문장 */
export type Sentence = {
  /** `packId/lineId` 또는 교체 문장 ID */
  ref: string;
  lang: Lang;
  text: string;
  seg?: string[];
  read?: string[];
  ko: string;
  spans: Span[];
  give?: Give[];
  variant: boolean;
};

export type ReviewTarget = {
  item: Item;
  card: Card;
  /** 다음에 묻는 날(학습일). 화면에서 고른 판정에 맞는 값을 보여 준다. 연습에서 카드가 없는 항목과 후보는 null */
  ifKnown: number | null;
  ifPartly: number | null;
  ifMissed: number | null;
  /** 지금 '몰랐음'이면 날짜가 정해지지 않고 쉬어 가게 됨(5.9). 이때 ifMissed는 null */
  heldIfMissed: boolean;
};

export type ReviewScreen = {
  id: string;
  dir: Dir;
  sentence: Sentence;
  targets: ReviewTarget[];
  /** 꺼내 쓰기의 상황 문구 */
  cue?: string;
  /** 꺼내 쓰기 앞면에 항목의 뜻을 함께 보여 줌(5.5) */
  hinted: boolean;
};

export type TryoutTarget = { item: Item; card: Card | null; ifOk: number | null; ifStuck: number | null };

export type Step =
  | { kind: 'review'; screen: ReviewScreen; index: number; total: number }
  | { kind: 'listen'; pack: Pack; again: boolean; replays: number }
  | { kind: 'questions'; pack: Pack }
  | { kind: 'lines'; pack: Pack; line: number }
  | { kind: 'shadow'; pack: Pack; line: number | 'all' }
  | { kind: 'role'; pack: Pack; speaker: string; line: number }
  | { kind: 'tryout'; pack: Pack; tryout: Tryout; targets: TryoutTarget[] }
  | { kind: 'done'; summary: DaySummary };

/** at: 이 사건을 보낸 화면의 DayState.seq. 다르면 아무 일도 일어나지 않는다 */
export type DayEvent = { at: number } & (
  | { type: 'review'; missed: string[]; replayed: boolean; revealMs?: number; plays?: number }
  | { type: 'produce'; result: 'missed' | 'partly' | 'known' | 'other'; revealMs?: number; plays?: number }
  | { type: 'lookup'; itemId: string; line: number; pos?: number }
  | { type: 'suspend'; itemId: string }
  | { type: 'flag' }
  | { type: 'answers'; picked: number[] }
  | { type: 'next' }
  | { type: 'role'; ok: boolean }
  | { type: 'tryout'; result: 'stuck' | 'other' | 'ok' }
  | { type: 'stop' }
  | { type: 'more' }
);

export type DaySummary = {
  known: number;
  missed: number;
  /** 오늘 후보가 된 항목 수 */
  added: number;
  newCards: number;
  packTitle: string | null;
  stepLabels: string[];
  minutes: number;
  secs: Secs;
  tryouts: { ok: number; other: number; stuck: number };
  /** 앞으로 14일의 날짜별 복습 항목 수 */
  forecast: { day: number; count: number }[];
  /** 오늘 '몰랐음'이 이어져 쉬어 가게 된 표현. forecast에는 들어 있지 않다 */
  held: Item[];
  tomorrowStep: string | null;
  /** 시작하지 않은 묶음이 없음(5.10의 '새 글 없음') */
  noNewPack: boolean;
  canMore: boolean;
};

/** 한 사건이 만든 변경. 모든 항목은 키로 덮어쓰는 완성된 값이어서 두 번 써도 같다 */
export type Changes = {
  cards: Card[];
  removedCards: CardKey[];
  progress: PackProgress[];
  day: DayRecord | null;
  log: LogEntry[];
  flags: Flag[];
  marks: Mark[];
  settings: Partial<Settings> | null;
  /** 자료실에서 올라온 항목과 예문, 덱의 변경 */
  items?: Item[];
  variants?: Variant[];
  decks?: Deck[];
};

export type PlannedScreen = {
  id: string;
  dir: Dir;
  sentence: Sentence;
  /** 카드 키(cardKey) 목록 */
  targets: string[];
  cue?: string;
  hinted: boolean;
  /** 조정 전 예상 시간(초) */
  est: number;
};

export type Stage =
  | { sec: 'text'; kind: 'D1' | 'D2' | 'D3' | 'D4' | 'D5'; pack: string; replay: boolean }
  | { sec: 'tryout'; kind: 'role'; pack: string; speaker: string; step: 'R1' | 'R2' }
  | { sec: 'tryout'; kind: 'tryout'; pack: string; tryout: string };

export type DayState = {
  v: 1;
  day: number;
  tz: number;
  course: string | null;
  /** 화면이 바뀔 때마다 1씩 는다 */
  seq: number;
  lastMs: number;
  phase: 'review' | 'lesson' | 'done';
  more: boolean;
  hold: boolean;
  /** 7일 이상 쉬고 돌아온 날 */
  back: boolean;
  /** 초 단위: 하루 시간, 복습 상한 */
  total: number;
  cap: number;
  scale: number;
  screens: PlannedScreen[];
  screenAt: number;
  reviewClosed: boolean;
  stages: Stage[];
  stageAt: number;
  doneStages: number[];
  /** 오늘 묶음을 마친 후 이어서 시작한 묶음을 하는 중 */
  extra: boolean;
  /** 단계 안의 위치(줄 번호, D1은 0 듣기 · 1 질문) */
  pos: number;
  /** 오늘 시작할 수 있는 다음 묶음 */
  nextPack: string | null;
  packLeft: number;
  /** 시작할 때의 과정 후보 수 */
  cand0: number;
  /** 보류가 연속 2일을 채워 후보 수와 관계없이 새 묶음을 시작하는 날 */
  holdOver: boolean;
  packs: Record<string, Pack>;
  items: Record<string, Item>;
  cards: Record<string, Card>;
  /** 쓸 문장이 남지 않아 예정에 세지 않는 카드(6.4) */
  noSentence: string[];
  /** 쓸 문장이 하나뿐인 카드와 그 문장. 그 문장이 오늘 신고되면 예정에서 뺀다 */
  sole?: Record<string, string>;
  /** 오늘 쉬어 가게 된 표현 */
  heldToday?: string[];
  progress: Record<string, PackProgress>;
  /** 이전 묶음에서 이미 만난 항목(재조회율) */
  met: string[];
  looked: string[];
  touched: string[];
  doneLabels: string[];
  tally: { known: number; missed: number; added: number; ok: number; other: number; stuck: number };
  /** 오늘 다루지 않는 카드의 날짜별 기한 수(내일부터 14일) */
  others: number[];
  /** 기록 ID의 앞부분: 하루를 시작한 시각 */
  logBase: number;
  logN: number;
  record: DayRecord;
  changes: Changes;
};

// ── 표현장과 연습(5.16) ──────────────────────────────────

export type Status = 'due' | 'waiting' | 'weak' | 'learning' | 'stable' | 'held' | 'none';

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
  /** AI가 추정한 속성도 포함 */
  aiToo?: boolean;
  deck?: string;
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
};

export type Facets = { packs: { id: string; title: string; n: number }[]; levels: number[]; exams: string[]; courses: string[] };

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
  | { type: 'review'; missed: string[]; replayed: boolean; revealMs?: number; plays?: number }
  | { type: 'produce'; result: 'missed' | 'partly' | 'known' | 'other'; revealMs?: number; plays?: number }
  | { type: 'flag' }
  | { type: 'stop' }
  | { type: 'more' }
);
