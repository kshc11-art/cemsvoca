// 엔진 창구의 형: 하루의 상태와 화면, 표현장과 연습
import type { Card, CardKey, DayRecord, Dir, Flag, Give, Item, Lang, LogEntry, Mark, Pack, PackProgress, Secs, Settings, Span, Tryout, Variant } from './types.ts';
import type { Deck, DeckStatus, LibEntry, Upload } from './libraryTypes.ts';
import type { Act, Sense } from './readingTypes.ts';
import type { DayParts, DayTones, Group, LineFix, Use } from './types.ts';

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
  /**
   * 켜진 낱말 덱의 deckStatus. 화면의 접착이 싣는다. 덱 시트, 홈, 하루가 하루 몫과 늦은 날을 여기서 함께 읽는다.
   * 없으면 하루와 홈은 언어 전체의 수로 어림한다
   */
  status?: Record<string, DeckStatus>; /** 0.9.0: 낱말 파일의 구분마다의 수(쓸 예문이 있는 행). 저장 층이 싣는다 */ groups?: Partial<Record<Lang, Partial<Record<Group, number>>>>;
  /** 속성 값의 출처 이름을 읽는 데 쓴다 */
  uploads?: Upload[];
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
  /** 이 문장에 사용자가 적어 둔 고침과 of(Flag). 제외할 때 그 줄을 지우지 않고 함께 쓴다 */
  own?: Pick<Flag, 'fix' | 'of'>;
};

export type ReviewTarget = {
  item: Item;
  card: Card;
  /** 다음에 묻는 날(학습일). 화면에서 고른 판정에 맞는 값을 보여 준다. 연습에서 카드가 없는 항목과 후보는 null */
  ifKnown: number | null;
  ifPartly: number | null;
  ifMissed: number | null;
  /** 지금 '몰랐음'이면 날짜가 정해지지 않고 쉬어 가게 됨(5.9). 이때 ifMissed는 null */
  heldIfMissed: boolean; /** 0.10.0: '쉬움'의 날. 쉬움을 낼 수 없는 화면(말을 여럿 묻는 화면, 뜻을 함께 보인 화면)과 카드 없는 항목은 null. ifPartly가 '어려움'의 날이다 */ ifEasy: number | null; /** 답 화면에 보일 쓰임 줄의 재료(모두). 화면은 pickUses로 셋까지 고른다 */ uses: Use[];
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

/**
 * 낱말 덱의 낱말 확인: 예문 속 낱말을 보고 알았음 또는 몰랐음. ifMissed는 몰랐을 때 처음 묻는 날.
 * Step에 넣지 않고 checkOf()로 준다: phase가 'check'인 동안 stepOf()는 쓸 수 없다
 */
export type CheckStep = { kind: 'check'; deck: Pick<Deck, 'id' | 'name' | 'dir'>; entry: LibEntry; item: Item; sentence: Sentence; index: number; total: number; ifMissed: number };

/** at: 이 사건을 보낸 화면의 DayState.seq. 다르면 아무 일도 일어나지 않는다 */
export type DayEvent = { at: number } & (
  | { type: 'review'; missed: string[]; /** 0.10.0: 두 번 누른 말(어려움). easy: 말 하나만 묻는 화면의 '쉬움'. button: 말 하나만 묻는 화면이 단추 넷으로 답함(그 화면만 보낸다. 알았음도 스스로 답한 것이 된다) */ hard?: string[]; easy?: boolean; button?: true; replayed: boolean; revealMs?: number; plays?: number }
  | { type: 'produce'; result: 'missed' | 'partly' | 'known' | 'easy' | 'other'; revealMs?: number; plays?: number }
  | { type: 'lookup'; itemId: string; line: number; pos?: number }
  | { type: 'suspend'; itemId: string }
  | { type: 'flag' }
  | { type: 'answers'; picked: number[] }
  | { type: 'next' }
  | { type: 'role'; ok: boolean }
  | { type: 'tryout'; result: 'stuck' | 'other' | 'ok' }
  | { type: 'check'; known: boolean } | { type: 'tones'; tones: number[]; back?: true }
  /** 읽기(0.4.0). pick: 뜻을 선택함(rank는 보인 순서, 0이 첫 뜻). gloss: 뜻을 직접 넣음, ko가 비면 표시만.
   * read: 다 읽음. activeMs는 화면을 떠난 시간과 뜻 풍선이 열린 시간을 뺀 읽은 시간, upTo는 멈춘 문단(그 문단까지 읽음) */
  | { type: 'pick'; line: number; sense: Sense; rank?: number }
  | { type: 'gloss'; line: number; r: [number, number]; lemma: string; ko: string }
  /** 뜻을 열어 봄. 선택하지 않고 닫아도 찾아본 수에 든다(카드는 되지 않는다). word: 누른 단어의 자리 */
  | { type: 'open'; line: number; word: [number, number] }
  /** 그 자리에서 오늘 선택한 뜻이나 표시를 거둠. 그 말의 마지막 선택이면 카드도 선택 전으로 돌아간다(5.4). 거둘 것이 있는지는 canTakeBack */
  | { type: 'unpick'; line: number; word: [number, number] }
  /** 잘못 연 뜻을 되돌림(대화의 줄 보기와 복습 화면에서 연 것. 읽는 글은 unpick이 함께 한다). 그날, 그 뒤에 다른 판정이 없을 때만 */
  | { type: 'undo'; itemId: string; dir: Dir }
  | { type: 'read'; activeMs: number; upTo?: number }
  | { type: 'stop' } | { type: 'more' }
  | { type: 'leave' } // 0.9.0: 지금 부분을 그 자리에 두고 홈으로. 다른 부분으로 옮기기([다른 것 하기])와 남은 부분을 차례로([오늘 시작])는 사건이 아니라 startPart다(저장된 것에서 다시 짠다)
);

export type DaySummary = {
  known: number;
  missed: number;
  /** 오늘 후보가 된 항목 수 */
  added: number;
  newCards: number;
  packTitle: string | null;
  stepLabels: string[];
  /** 오늘 다룬 묶음마다의 제목과 단계. 한 묶음을 마치고 다음 묶음을 시작한 날은 둘이다 */
  packs?: { id: string; title: string; stepLabels: string[] }[];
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
  /** 읽은 날: 오늘 읽은 글마다 단어 수, 분당 단어 수(재지 못했으면 null), 그 글의 지난 속도, 100단어당 뜻을 연 수 */
  reading?: { packId: string; title: string; again: boolean; words: number; wpm: number | null; lastWpm: number | null; per100: number | null }[];
  /** 오늘 아침 14학습일이 지나 빠진 후보의 수. 표현장의 '빠진 것'에서 되돌린다 */
  fellOut?: number;
};

/** 한 사건이 만든 변경. 모든 항목은 키로 덮어쓰는 완성된 값이어서 두 번 써도 같다 */
export type Changes = {
  cards: Card[];
  removedCards: CardKey[];
  /** 지우는 카드의 기억을 이어받는 카드. 복습한 카드는 여기에 적혀야만 지워진다(guardRemovals) */
  carried?: { from: CardKey; to: CardKey }[];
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
  /** 바뀐 묶음(읽는 글의 줄에 걸린 것, 붙여 넣은 글)과 지울 묶음 */
  packs?: Pack[];
  removedPacks?: string[];
  /** 거둔 뜻(0.4.0): 오늘 읽다가 올라온 자료실의 행을 거두면 그 항목과 예문을 지운다 */
  removedItems?: string[];
  removedVariants?: string[];
  /** 지운 덱의 id(항목, 카드, 기록은 그대로다). erased: 사용자가 이름으로 지운, 직접 만든 단어(removeWord). 복습한 카드도 지워진다(guardRemovals) */
  removedDecks?: string[]; erased?: string[];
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
  /** 읽기: 시간 재며 읽기, 끊어 읽기, 다시 읽기(써 보기의 몫) */
  | { sec: 'text'; kind: 'READ' | 'CHUNK'; pack: string; replay: false }
  | { sec: 'tryout'; kind: 'again'; pack: string }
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
  phase: 'review' | 'check' | 'lesson' | 'done';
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
  /** 낱말 덱의 낱말 확인(5.17). 켜진 낱말 덱이 없으면 없다 */
  check?: DayCheck;
  /** 오늘 한 단계의 이름을 묶음마다(하루에 한 묶음을 마치고 다음 묶음을 시작할 수 있다) */
  doneBy?: Record<string, string[]>;
  /** 오늘 읽은 것(영수증). lookups는 그 글에서 지금까지 뜻을 연 수 */
  read?: { packId: string; again: boolean; words: number; wpm: number | null; lastWpm: number | null; lookups: number }[];
  /** 오늘 아침 14학습일이 지나 빠진 후보의 수 */
  fellOut?: number;
  /**
   * 잘못 연 뜻 되돌리기(0.5.0): 오늘 뜻을 열거나 선택해 카드가 바뀌기 전의 모습(없었으면 null)과 바뀐 뒤의 모습, 그때 적힌 기록의 id.
   * 그날 안에, 카드가 그 바뀐 모습 그대로일 때만(그 뒤에 다른 판정이 없을 때) 되돌리고, 기억이 바뀌었으면 기록에 되돌림 한 줄(src 'undo')을 더한다
   */
  undo?: Record<string, { before: Card | null; after: Card; log?: string; items?: string[]; variants?: string[] }>;
  /**
   * 오늘 한 선택들(0.5.0): 어느 자리에서 어느 카드에 한 것인지 하나씩 적는다. 자리는 읽는 글이면 줄과 범위, 대화의 줄과 복습 화면이면 그 문장이다.
   * 카드에 한 일(undo)은 그날의 첫 선택이 하고, 그 카드의 마지막 선택을 거둘 때 되돌린다. 다른 자리의 선택이 서 있으면 카드는 그대로다
   */
  acts?: Act[];
  /** 하루 도중에 지운 글에서 저장소에 남긴 항목과 문장의 id */
  kept?: string[];
  /** 아직 읽지 않은 글(오늘 시작한 것은 뺀다). 영수증의 '다음 학습'이 센다 */
  unread?: string[];
  /** 하루가 열려 있는 동안 지운 글. 복습 화면이 그 글의 문장을 들고 있을 수 있다: 거기서 뜻을 열면 그 문장을 교체 문장으로 남긴다 */
  gone?: string[];
  /** 저장되어 있지만 오늘의 하루가 싣지 않은 카드의 열쇠. 이 열쇠에는 카드를 가져오지 않고는 쓰지 않는다(putCard) */
  elsewhere?: string[];
  /** 복습한 카드를 지우려다 막힌 것(guardRemovals). 비어 있어야 한다: 시험은 이것이 생기면 실패한다 */
  struck?: string[];
  /** 0.4.0의 하루가 남긴 것(오늘 올라온 자료실의 행과 그 예문). 지금은 undo의 items와 variants에 적는다. 그 하루를 이어 하다 거둘 때만 읽는다 */
  raised?: Record<string, string[]>;
  tones?: DayTones; /* 그날 대화의 단어 셋까지의 성조(0.8.0). 완료 화면 앞에 묻는다 */ had?: string[]; // 하루를 시작할 때 있던 묶음과 글의 ID: 밖의 변경에 실려 온 글이 새 글인지는 이것으로 안다(하루가 싣지 않았다는 것으로 알지 않는다)
  /** noted: 북마크나 메모를 남긴 항목(뜻을 거두어도 지우지 않는다). parts: 0.9.0의 부분. 없으면 옛 하루(차례로 모두) */
  noted?: string[]; parts?: DayParts;
  /** 복습 후 남은 시간 가운데 글·대화의 몫. 없으면 2/3 */
  textPart?: number;
};

export type DayCheck = {
  deck: Pick<Deck, 'id' | 'name' | 'dir'>;
  lang: Lang;
  /** 출처 이름: 올라온 항목의 속성에 붙는다 */
  src: string;
  feed: LibEntry[];
  at: number;
  /** 오늘의 새 카드 몫, 기다리는 후보 수, 확인에 쓸 시간과 쓴 시간(초) */
  quota: number;
  pending: number;
  /** 기다리는 후보가 이 수에 닿으면 확인을 멈춘다: 실제로 카드가 되는 속도의 2배. 없으면 몫의 2배 */
  limit?: number;
  /** 열쇠, 읽기, 뜻이 같은 다른 행: 앞의 행을 확인하면 함께 만난 것이 된다 */
  twins?: Record<string, LibEntry[]>;
  /** 확인할 행에 입혀져 있는 고침(행의 ID나 예문의 ID → 고침). 하루 도중에 고치거나 버리면 applyToDay가 행을 다시 맞춘다 */
  fixes?: Record<string, LineFix>;
  budget: number;
  secs: number;
};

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
  | { type: 'flag' }
  | { type: 'stop' }
  | { type: 'more' }
);
