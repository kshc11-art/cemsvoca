// 설계서 6.2, 6.3의 형. 날짜는 모두 학습일 번호(day.ts)이며 YYYYMMDD는 ymd()로 얻는다.

export type Lang = 'zh-TW' | 'en';
export type PackKind = 'dialogue' | 'reading';
export type Dir = 'listen' | 'read' | 'produce';
export type Grade = 1 | 2 | 3;
export type Range = [number, number];

// ── 콘텐츠 ──────────────────────────────────────────────

export type Give = { text: string; read?: string; ko: string };
export type Span = { item: string; r: Range[]; cue?: string };

export type Line = {
  id: string;
  sp?: string;
  para?: number;
  text: string;
  seg?: string[];
  read?: string[];
  ko: string;
  cueKo?: string;
  spans: Span[];
  chunks?: number[];
  core?: Range[];
};

export type Item = {
  id: string;
  rev: number;
  kind: 'word' | 'expr' | 'pattern';
  lemma: string;
  read?: string;
  ko: string;
  pos?: string;
  note?: string;
  exam?: Record<string, unknown>;
  by?: string;
  aliasOf?: string;
  /** 인명·지명: 눌러서 뜻은 보지만 후보가 되지 않는다(5.9) */
  name?: boolean;
};

export type Variant = {
  id: string;
  item: string;
  text: string;
  seg?: string[];
  read?: string[];
  ko: string;
  r: Range[];
  cueKo?: string;
  give?: Give[];
  origin?: 'maker' | 'ai';
  model?: string;
  checked?: 'machine' | 'model2' | 'human';
};

export type Question = { id: string; qKo: string; options: string[]; answer: number };

export type Tryout = {
  id: string;
  when: 'now' | 'd3' | 'd14';
  promptKo: string;
  model: { text: string; seg?: string[]; read?: string[]; ko: string };
  items: string[];
  give?: Give[];
  accepted?: string[][];
};

export type Speaker = { id: string; name: string; roleKo: string };

export type Pack = {
  format: 'cems-pack-1';
  id: string;
  rev: number;
  lang: Lang;
  kind: PackKind;
  title: string;
  titleKo?: string;
  level: number;
  order?: number;
  source: { type: 'textbook' | 'ai' | 'pasted' | 'original'; private: boolean; name?: string; license?: string; model?: string; madeAt?: string };
  heldOut?: boolean;
  draft?: boolean;
  coverage: 'all' | 'selected';
  scene?: string;
  speakers?: Speaker[];
  lines: Line[];
  items: Item[];
  questions?: Question[];
  tryouts?: Tryout[];
  variants?: Variant[];
};

// ── 학습자 상태 ──────────────────────────────────────────

export type CardKey = { itemId: string; dir: Dir };

export type Card = CardKey & {
  status: 'candidate' | 'active' | 'suspended';
  priority?: 1 | 2 | 3;
  evidenceAt: number[];
  srcRef?: string;
  s?: number;
  d?: number;
  dueDay?: number;
  lastDay?: number;
  lastMs?: number;
  reps: number;
  /** 복습 구간에서 '몰랐음'으로 판정된 횟수(5.9의 보류 기준) */
  lapses: number;
  shown: Record<string, { day: number; n: number }>;
  lastRef?: string;
  lastGrade?: Grade;
  /** '다른 말로 함' 다음 복습: 앞면에 뜻 표시, '알았음'은 2로 기록 */
  hinted?: boolean;
};

/** D1~D5는 5.7의 단계, R2·R1은 역할 말하기(둘째·첫째 화자), NOW는 새 상황 */
export type PackStep = 'D1' | 'D2' | 'D3' | 'R2' | 'D4' | 'D5' | 'R1' | 'NOW' | 'END';

export type PackProgress = {
  packId: string;
  status: 'new' | 'known' | 'active' | 'done' | 'check';
  step: PackStep;
  /** D3~D5를 건너뛴 묶음(5.7) */
  short?: boolean;
  startedDay?: number;
  endedDay?: number;
  /** 마지막으로 이 묶음의 단계를 한 학습일 */
  lastDay?: number;
  /** 종료한 묶음을 마지막으로 다시 들은 학습일(5.10) */
  heardDay?: number;
  /** 이 묶음을 한 학습일 수 */
  days: number;
  firstListen?: { right: number; of: number };
  lookups: number;
  relookups: number;
  metTokens: number;
  tokens: number;
  wpm: number[];
  marked: Range[];
  tryouts: Record<string, { day: number; result: 'stuck' | 'other' | 'ok' }>;
  roles: Record<string, { day: number; ok: number; stuck: number }>;
};

export type Secs = { review: number; text: number; tryout: number };

export type DayRecord = {
  day: number;
  course: string | null;
  secs: Secs;
  /** 복습에서 판정한 항목 수 */
  reviewed: number;
  newCards: number;
  done: boolean;
  /** 복습 화면 수와 그 화면들의 조정 전 예상 시간(초): 5.1의 예상 시간 조정에 쓴다 */
  screens: number;
  est: number;
  /** 새 묶음 보류일(5.7) */
  hold: boolean;
};

export type CheckRecord = {
  day: number;
  course: string;
  packId: string;
  listen?: number;
  tiles?: number;
  wpm?: number;
  lookupPer100?: number;
  questions?: number;
};

export type Flag = { sentenceRef: string; at: number; kind: string; resolved: boolean };

export type Settings = {
  name?: string;
  /** 과정 ID는 courseOf(pack): `<lang>.<kind>` */
  courses: string[];
  minutes: 10 | 20 | 30;
  levels: Record<string, number>;
  lastCourse?: string;
  lastBackupAt?: number;
  ai?: { provider?: string; model?: string; key?: string };
};

export type LogEntry = {
  /** `<학습일>:<그날의 순번>`. 같은 기록을 두 번 써도 하나만 남게 하는 키 */
  id: string;
  ts: number;
  day: number;
  ymd: number;
  tz: number;
  itemId: string;
  dir: Dir;
  kind: Item['kind'];
  src: 'review' | 'lookup' | 'tryout' | 'other';
  screen?: number;
  targets?: number;
  hinted?: boolean;
  grade?: Grade;
  changed: boolean;
  first: boolean;
  elapsedDays?: number;
  elapsedMs?: number;
  sinceEvidenceDays?: number;
  sBefore?: number;
  dBefore?: number;
  rBefore?: number;
  sAfter?: number;
  dAfter?: number;
  dueDayAfter?: number;
  sentenceRef?: string;
  sentenceShown?: number;
  revealMs?: number;
  totalMs?: number;
  plays?: number;
  app: string;
  params: string;
};

// ── 엔진 창구 ────────────────────────────────────────────

export type Snapshot = {
  packs: Pack[];
  variants: Variant[];
  items: Item[];
  cards: Card[];
  progress: PackProgress[];
  days: DayRecord[];
  flags: Flag[];
  settings: Settings;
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
  /** 다음 기한(학습일). 화면에서 고른 판정에 맞는 값을 보여 준다 */
  ifKnown: number;
  ifPartly: number;
  ifMissed: number;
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
  settings: Partial<Settings> | null;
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
