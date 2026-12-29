// 0.7.0 단어(단어 넣기, 모르는 단어, 말하기로 넘어가기, 보이는 수)와 0.8.0 채점하는 연습·다시 열기의 형. 규칙은 docs/ROADMAP.md 6장.
// 형만 있다. 함수는 아직 없다
import type { Card, Changes, Clock, DayRecord, DayState, Deck, DeckQuery, DictEntry, Dir, Filter, Grade, Item, Lang, LibEntry, LogEntry, Pack, PackStep, Range, Snapshot, Stage } from './types.ts';
import type { QuizKind } from './quizTypes.ts';

// ── 0.7.0 ① 단어 넣기 ────────────────────────────────────────

/**
 * 붙여 넣은 한 줄: `단어`, `단어: 뜻`, `단어<탭>뜻`. 언어는 글자로 정한다(한자가 있으면 중국어). raw는 적은 그대로의 줄.
 * doubt: 가르고도 단어나 뜻에 병음이나 괄호가 남은 줄. 화면은 이 줄을 미리 고르지 않는다.
 * read: 중국어 단어 뒤에 적어 온 병음(성조 부호가 있고 음절 수가 글자 수와 같을 때만). 그 단어가 직접 넣은 뜻이 될 때 읽기가 된다.
 * 바깥 AI에 물을 단어의 목록에서는 두 가지다: 뜻을 모르는 단어(ko 없음), 뜻은 아는데 물을 문장이 없는 단어(ko와 itemId가 있다)
 */
export type WordLine = { lang: Lang; word: string; ko?: string; itemId?: string; raw?: string; read?: string; doubt?: true };

/** 한 줄에서 선택할 수 있는 것. 위에서부터 보인다: 적어 온 뜻, 내 것, 낱말 파일, 사전 */
export type WordChoice =
  /** 줄에 적어 온 뜻(직접 넣은 뜻이 된다) */
  | { from: 'typed'; ko: string }
  /** 이미 만난 말. card가 참이면 더 할 일이 없다('있음') */
  | { from: 'mine'; item: Item; card: boolean }
  /** 낱말 파일의 행(저장 층이 고침을 입혀 준 것). usable: 쓸 예문이 있다 */
  | { from: 'library'; entry: LibEntry; usable: boolean }
  /** 사전의 뜻(영어). 넣으면 `by: 'dict'`인 항목이 된다 */
  | { from: 'dict'; newId: string; lemma: string; ko: string; band?: number };

/** 내 글에서 그 말이 든 줄(영어): 넣을 때 그 자리에 건다. 문장의 사본은 만들지 않는다 */
export type WordPlace = { packId: string; line: string; r: Range[] };

export type WordHit = {
  line: WordLine;
  /** 찾은 꼴: 적은 꼴과 다른 기본형으로 찾았을 때(ran → run). 같으면 없다 */
  found?: string;
  choices: WordChoice[];
  /** 읽기 시작한 글에서 찾은 줄, 두 줄까지 */
  places: WordPlace[];
};

/** 바깥 AI의 답 한 줄: `말 | 읽기 | 뜻 | 예문 | 예문의 번역`. dropped는 읽을 때 걸러 낸 칸과 이유 */
export type Answer = {
  /** 문장을 기다리던 단어의 답이면 그 항목. 넣을 때 문장만 더하고 뜻은 사용자의 것을 둔다 */
  itemId?: string;
  word: string;
  lang: Lang;
  ko: string;
  read?: string;
  ex?: { text: string; ko?: string; r: Range[] };
  dropped: ('read: 음절 수' | 'read: 성조 없음' | 'ex: 그 말 없음' | 'ex: 간체' | 'ko: 다른 뜻')[];
  /** 'ko: 다른 뜻'일 때 AI가 적은 뜻. 미리 보기는 이것을 보이고 그 줄을 켜 두지 않는다(다른 뜻의 문장이 사용자의 뜻에 붙는다) */
  said?: string;
  /** 대륙의 읽기로 보이는 글자들(읽기는 받는다. 미리 보기에 '대만 읽기 확인'으로 보인다) */
  twCheck?: string;
};

/** 글자 → 대만 읽기와 다른 대륙 읽기들(`qi1`: 성조 없는 음절 + 성조 번호). mainlandReads가 낱말 파일의 줄에서 만든다 */
export type MainlandReads = Record<string, string[]>;

/**
 * 붙여 넣은 답을 읽은 것. 미리 보기는 셋을 모두 보인다: 넣을 답, 답이 오지 않은 단어, 넣지 못한 줄과 그 까닭
 * (묻지 않은 단어, 같은 단어의 답이 더 있음, 어느 뜻인지 모름, 뜻 없음)
 */
export type AnswerSheet = { answers: Answer[]; missing: WordLine[]; extra: { raw: string; why: string }[] };

/** 급수의 표 한 줄(덱 시트). 칸을 더하면 total이다 */
export type LevelRow = { level: string; total: number; stable: number; learning: number; waiting: number; weak: number; unseen: number };

export type WordsEngine = {
  /** 붙여 넣은 글을 줄로. 빈 줄과 겹친 말은 빼고 200줄까지 */
  parseWords(text: string): WordLine[];
  /** 저장 층이 낱말 파일과 사전에서 찾을 열쇠: 줄마다 한 묶음, 줄과 같은 순서(사전은 어디에도 없는 단어만 바탕말로 다시 찾는다) */
  wordKeys(lines: WordLine[]): { lang: Lang; keys: string[] }[];
  /** 줄마다 선택할 것을 찾는다. lib과 dict는 wordKeys로 찾아 온 것. choices가 비면 모르는 단어이다 */
  findWords(lines: WordLine[], s: Snapshot, lib: LibEntry[], dict: DictEntry[]): WordHit[];
  /**
   * 선택 하나를 넣는다: 항목(필요하면), 직접 넣은 후보(방향은 언어를 따름), 내 글의 줄에 거는 자리.
   * sentence: 사용자가 함께 적은 문장(그 말이 들어 있어야 한다. 없으면 문장만 받지 않는다)
   */
  takeWord(s: Snapshot, hit: WordHit, choice: number, c: Clock, sentence?: { text: string; ko?: string }): Changes;
  /**
   * 여럿을 한 변경으로(200개까지): 앞의 것을 넣은 모습 위에 다음 것을 넣는다. 한 목록에 같은 단어의 두 뜻, 같은 기본형으로 닿는 두 줄(ran, run),
   * 쌍둥이 행이 있어도 항목과 카드는 겹치지 않는다. 진행 중인 하루에는 이 변경 하나를 applyToDay에 넘긴다
   */
  takeWords(s: Snapshot, picks: { hit: WordHit; choice: number; sentence?: { text: string; ko?: string } }[], c: Clock): Changes;
  /** 표현 자세히의 [문장 더하기]: 그 말이 든 문장을 교체 문장으로. 그 말이 없으면 빈 변경 */
  addSentence(s: Snapshot, itemId: string, sentence: { text: string; ko?: string }, c: Clock): Changes;
  /**
   * 사용자가 더했거나 바깥 AI의 답에서 받은 문장을 지운다(ID가 `own:<항목>:<n>`인 것만. sentenceId의 종류 'own').
   * 이 문장들은 앱과 백업에만 있다: 새 자료(refix)가 건드리지 않고, 고친 것의 표에 나가지 않으며, 고치면 문장을 바로 바꾸고 고침을 적지 않는다(원본이 없다)
   */
  removeSentence(s: Snapshot, sentenceRef: string, c: Clock): Changes;
  /** 직접 만든 단어(`by: 'user'`)를 지운다: 더한 문장, 카드(복습한 것도), 표시, 글의 자리까지 한 변경. 기록(log)은 남는다. 화면이 한 번 묻는다 */
  removeWord(s: Snapshot, itemId: string, c: Clock): Changes;

  // ── ② 모르는 단어 ──
  /** 뜻을 모르는 단어를 목록에 더하고 빼기(`Settings.asked`) */
  askLater(s: Snapshot, lines: WordLine[], on: boolean): Changes;
  /**
   * 바깥 AI에 물을 단어: 뜻을 모르는 단어(적어 둔 것과 글에서 뜻 없이 표시만 한 것), 그리고 뜻은 있는데 물을 문장이 없어 기다리는 단어(ko와 itemId가 있다).
   * 뒤의 것은 저장하지 않고 카드와 문장에서 그때그때 센다. 화면은 itemId가 있는 줄의 수를 '문장을 기다리는 단어'로 보인다
   */
  unknownWords(s: Snapshot): WordLine[];
  /**
   * 바깥 AI에 붙여 넣을 글: 고정된 물음과 단어들. 문장은 넣지 않는다. 뜻을 아는 단어는 `단어 = 뜻`으로 보내 그 뜻으로 쓰인 문장을 청한다.
   * 보내는 뜻은 사전의 것, 사용자가 적은 것, 사용자의 낱말 파일의 것뿐이다(교재 묶음의 단어는 목록에 들지 않는다)
   */
  askFor(lines: WordLine[]): string;
  /** 붙여 넣은 답을 읽는다. 묻지 않은 말과 뜻이 빈 줄은 버린다 */
  /** mainland: 물은 중국어 단어의 글자들에 대한 대륙 읽기의 표(없으면 표시하지 않는다) */
  readAnswer(text: string, asked: WordLine[], mainland?: MainlandReads): AnswerSheet;
  /** rows: 물은 단어의 글자가 든 낱말 파일의 줄 전부(고침을 입히지 않은 것이어도 된다). 저장 층이 한 번에 찾아 준다 */
  mainlandReads(rows: { lemma: string; read?: string; extra?: Record<string, string> }[]): MainlandReads;
  /** 미리 보기에서 남긴 답을 넣는다: `by: 'user'`에 출처 '받은 답', 예문은 `origin: 'ai'`. 넣은 말은 목록에서 빠진다 */
  takeAnswers(s: Snapshot, answers: Answer[], c: Clock): Changes;

  // ── ③ 말하기로 넘어가기(중국어). startDay가 부른다 ──
  /** 익은 듣기 카드의 말하기 후보, n개까지 */
  toSpeak(s: Snapshot, day: number, n: number): Card[];

  // ── ④ 보이는 수 ──
  /** levels: 덱의 낱말마다의 급수(저장 층이 ids와 같은 순서로 준다. 없으면 '') */
  /** levels의 값은 저장 층이 정한 이름 그대로다(`cefr:B1`, `tocfl:L1`, `hsk:3`, 없으면 ''). 표의 줄은 그 이름의 순서다 */
  levelTable(s: Snapshot, deck: Deck, m: { ids: string[]; keys: string[]; levels: string[] }, c: Clock): LevelRow[];

  /** 병음을 글자마다의 음절로. 나눌 수 없거나 글자 수와 다르면 null(0.8.0의 성조도 쓴다) */
  syllables(lemma: string, read: string): string[] | null;
};

// ── 0.8.0 채점하는 연습 ────────────────────────────────────

/** 문제 하나. 답(tones, right)이 함께 들어 있다: 화면은 답하기 전에 보이지 않는다 */
export type Drill =
  /**
   * 성조(중국어): 단어를 듣거나(hear: 글자와 병음을 보이지 않는다) 보고(see: 글자와 성조 없는 병음) 음절마다 성조(1~4, 경성 5)를 누른다.
   * syllables는 성조 부호를 뗀 음절, tones는 낱말 파일의 읽기대로의 성조
   */
  | { kind: 'tone'; itemId: string; mode: 'hear' | 'see'; word: string; read: string; syllables: string[]; tones: number[]; ko: string }
  /** 배열: 중국어는 예문의 조각(문장부호는 앞 조각에 붙는다), 영어는 내 글의 긴 문장의 덩어리. pieces는 섞은 것, right는 원래 순서 */
  | { kind: 'order'; ref: string; itemId: string; lang: Lang; pieces: string[]; right: string[]; ko: string }
  /** 빈칸(영어): 내 글의 문장에서 찾아본 표현을 지운 것. right는 받는 답(글에 쓰인 꼴과 기본형) */
  | { kind: 'cloze'; ref: string; itemId: string; before: string; after: string; right: string[]; ko: string };

/** order의 답은 pieces의 번호를 놓은 순서 */
export type DrillAnswer = { kind: 'tone'; tones: number[] } | { kind: 'order'; order: number[] } | { kind: 'cloze'; text: string };
/** wrongAt: 처음 어긋난 자리(음절, 조각). right: 보여 줄 정답 */
/** spoken: 성조에서, 적힌 것과 소리 나는 것이 다를 때의 소리 나는 읽기(nǐhǎo → ní hǎo) */
/** broken: 배열에서, 문장부호로 보아 맞을 수 없는 순서. 없으면 다른 순서가 맞는지 기계가 모른다 */
/** near: 빈칸에서, 한두 글자만 다른 답(0.10.0). ok는 참이고 '어려움'으로 계산한다 */
export type DrillResult = { ok: boolean; wrongAt?: number; right: string; spoken?: string; broken?: true; near?: true };

/**
 * 연습 하나의 기록(LogEntry에 실린다: `src: 'drill'`, `drill`). grade는 적지 않는다: 판정을 읽는 곳(기억 곡선, 최근 틀림의 옛 코드)이 건너뛴다.
 * 성조와 빈칸, 중국어 예문의 배열은 그 단어의 것이다(itemId). 영어 글의 덩어리 배열은 단어가 없어 itemId가 ''이고 sentenceRef로 그 문장을 가리킨다.
 * 틀린 성조가 말하기 카드를 움직였으면 그 판정은 따로 한 줄(지금의 'lookup'과 같은 줄)로 적힌다
 */
/** g: 0.10.0의 플래시카드에서 카드가 없는 단어에 답한 등급(일정에 쓰이지 않는다. 카드가 있는 단어의 답은 복습과 같은 줄로 적힌다) */
/** 0.12.0: kind에 새 종류(QuizKind). pick: 고른 보기의 글, near·hinted: 한 글자 실수와 힌트 */
export type DrillLog = { kind: Drill['kind'] | 'flash' | QuizKind; ok: boolean; said?: string; g?: Grade; pick?: string; near?: true; hinted?: true };

/**
 * 진행 중인 연습. 지금의 연습(PracticeState, kind가 'recall')과 같은 자리 하나에 저장한다: 진행 중인 연습은 종류를 가리지 않고 하나다.
 * cards: 틀린 성조가 적힐 말하기 카드(있는 것만). speak: 카드가 없어도 말하기 후보가 될 수 있는 단어와 그 처음 문장(말해 볼 문장이 있다)
 */
export type DrillState = {
  v: 1; kind: Drill['kind']; day: number; seq: number; lastMs: number; logBase: number; logN: number;
  drills: Drill[]; at: number; results: DrillResult[];
  cards: Record<string, Card>; items: Record<string, Item>; speak: Record<string, string>; record: DayRecord; changes: Changes;
  /** 마지막 답을 거둘 때 쓰는 것(그날의 선택과 되돌릴 모습, 하루의 것과 같다)과 그 답의 기록 */
  looked: string[]; acts?: DayState['acts']; undo?: DayState['undo']; tally: DayState['tally']; lastLog?: string; /** 0.10.0: 마지막에 맞게 쳐 넣은 빈칸이 바꾼 읽기 카드(거둘 때 쓴다) */ typed?: { key: string; before: Card; after: Card; log: string };
  /** 이 판에 쓴 시간(초): 답 하나에 60초까지만 센다. 영수증은 이것을 쓴다(시작과 마지막 답의 시각의 차가 아니다) */
  secs: number;
};

/** 대화를 한 날의 끝에 그 대화의 단어 셋까지 성조를 누른다(중국어). 하루 안에 있어 하루와 함께 저장된다 */
export type DayTones = { pack: string; drills: Drill[]; at: number; results: DrillResult[]; lastLog?: string };

export type DrillEngine = {
  /** 지금 필터의 결과로 만들 수 있는 문제의 수(종류마다) */
  drillCount(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): number;
  /**
   * 한 판(기본 10, o.size로 10, 20, 30). 만들 것이 없으면 null. 0.9.0부터 하루가 열려 있어도 시작한다:
   * 연습과 플래시카드가 만든 변경은 저장한 뒤 열려 있는 하루에 접는다(applyToDay)
   */
  startDrill(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock, o?: { size?: Round }): DrillState | null;
  /** 지금 문제. 다 했으면 null */
  drillOf(p: DrillState): Drill | null;
  /** 채점하고 다음으로. 맞힌 것은 기록만, 성조를 틀리면 그 단어의 말하기 쪽에 적는다. 결과는 p.results의 마지막 */
  answerDrill(p: DrillState, a: DrillAnswer, c: Clock): DrillState;
  /** 마지막 답을 거둔다(다음 답 전까지): 카드는 전의 모습으로 돌아가고 그 문제를 다시 낸다. 거둘 것이 없으면 넘겨받은 것 그대로. 하루의 끝에서는 사건 `{ type: 'tones', tones: [], back: true }` */
  backDrill(p: DrillState, c: Clock): DrillState;
  /** 채점만(저장하지 않는다) */
  markDrill(drill: Drill, a: DrillAnswer): DrillResult;
  /** 하루의 끝의 성조: 지금 누를 문제. 없으면 null. 답은 사건 `{ type: 'tones', tones }`로 보낸다. 화면은 완료 화면 앞에 이것을 먼저 본다 */
  toneOf(d: DayState): Drill | null;
  /** 읽기의 음절마다의 성조(1~4, 경성 5). 음절로 나눌 수 없으면 null */
  tonesOf(lemma: string, read: string): number[] | null;
  /** 다시 열 수 있는 것: 마친 대화와 다 읽은 글, 최근에 마친 것부터 */
  finished(s: Snapshot): { pack: Pack; endedDay: number }[];
};

// ── 0.9.0 부분으로 시작하기 ────────────────────────────────

/**
 * 하루의 부분. 'review' 복습, `words:<lang>` 새 단어(그 언어의 켜진 덱의 단어 확인), `text:<과정>` 대화나 글(과정은 courseOf: `zh-TW.dialogue`, `en.reading`).
 * 연습은 하루 밖이라 부분이 아니다(홈의 줄에는 있다)
 */
export type PartId = 'review' | `words:${Lang}` | `text:${string}`;
/** 단어, 구동사, 표현(표현, 숙어, 연어). 낱말 파일의 시트 이름(`sheet:` 태그)에서 온다. 중국어에는 구동사가 없다. 대화와 글에서 온 것은 kind로 가른다 */
export type Group = 'word' | 'phrasal' | 'expr';
/** 한 번에 선택하는 것: 기한, 약함, 최근 틀림(7일), 북마크, 오늘 넣은 단어 */
export type Quick = 'due' | 'weak' | 'missed' | 'star' | 'today';
export type Round = 10 | 20 | 30;
export type FlashDir = 'toKo' | 'fromKo';

// ── 0.10.0 채점 넷과 카드 뒷면 ────────────────────────────────

/** 답한 방법(기록에 남는다): 단추, 한 번 누름(몰랐음), 두 번 누름(어려움), 누르지 않음(알았음), 쳐 넣음 */
export type How = 'button' | 'tap' | 'twice' | 'untouched' | 'typed';
/** 문장 화면에서 말 하나의 세 모습: 누르지 않음 → 한 번 누름 → 두 번 누름 → 누르지 않음. 사건에는 missed와 hard로 실린다 */
export type WordMark = 'known' | 'missed' | 'hard';
/**
 * 등급마다 다음에 묻는 날(학습일). null: 그 등급을 낼 수 없거나 날이 정해지지 않는다. held: 지금 몰랐음이면 쉬어 간다(이때 1은 null).
 * moves: 이 답이 일정을 바꾼다. 거짓이면 기록만 남는다(카드가 없거나 후보다, 오늘 이미 계산했다)
 */
export type NextDays = { 1: number | null; 2: number | null; 3: number | null; 4: number | null; held: boolean; moves: boolean };
/** 플래시카드의 앞면: 글자, 소리(듣기 카드의 단어. 글자는 눌러야 보인다), 뜻 */
export type Front = 'word' | 'sound' | 'ko';
/** 쓰임 줄의 종류: 함께 쓰는 말, 비슷한 말, 반대말, 양사, 글자 그대로의 뜻, 격식 있는 말, 흔한 오류, 쓰임, 대만에서 쓰는 말, 영어 풀이 */
export type UseKind = 'colloc' | 'near' | 'opposite' | 'measure' | 'literal' | 'formal' | 'error' | 'usage' | 'tw' | 'gloss';
/**
 * 답 화면과 카드 뒷면의 한 줄. 낱말 파일의 칸(Item.extra)에서 엔진이 고른다. parts: 그 줄의 조각(연어 하나, 비슷한 말 하나)과 아는 뜻.
 * say: 조각을 그 언어의 소리로 들을 수 있다(그 언어의 말로만 된 조각). note: 설명이 섞인 줄이라 조각으로 나누지 않고 적힌 대로 보인다.
 * wrong: 흔한 오류에서, 틀린 꼴이라고 확실히 읽힌 줄(`*틀린 꼴 (X)`). 조각의 text가 틀린 꼴(줄을 그어 보인다), right가 적혀 있던 맞는 꼴. 그렇게 읽히지 않는 오류 칸은 note다
 */
export type Use = { kind: UseKind; parts: { text: string; ko?: string; right?: string }[]; say: boolean; note?: true; wrong?: true };

/**
 * 플래시카드 한 장: 앞은 단어(dir 'toKo'. 중국어는 번체, 병음은 화면이 켜고 끈다)나 뜻(dir 'fromKo'), 누르면 뒤. 뒤에는 언제나 예문이 있다:
 * 쓸 예문이 없는 단어는 플래시카드에 나오지 않는다(원칙 4). fresh: 아직 만나지 않은 낱말 파일의 단어. 저장소에 없고 [복습에 넣기]를 할 때만 올라온다
 */
export type Flash = {
  itemId: string; lang: Lang; word: string; read?: string; ko: string; sentence: { ref: string; text: string; ko: string; read?: string[]; r: Range[] }; fresh?: true;
  /** 0.10.0: 앞면(없는 옛 판은 dir로 정한다)과 뒷면의 쓰임 줄의 재료. card: 이 답이 적힐 카드의 방향(카드가 없으면 없다) */
  front?: Front; uses?: Use[]; card?: Dir;
  /** 0.11.0: 방향을 섞은 판에서 이 장의 방향. 있으면 판의 방향(FlashState.dir)보다 먼저다 */
  dir?: FlashDir;
};

/**
 * 진행 중인 플래시카드. 연습과 같은 자리 하나에 저장한다(kind로 가른다: 'recall', 성조·배열·빈칸, 'flash').
 * known: 장마다의 답. 알았음은 기록만 남는다. 몰랐음은 기한이 된 카드에만 '몰랐음'으로 반영한다(뜻 떠올리기 연습과 같다)
 * fresh: 아직 만나지 않은 단어의 낱말 파일 행(판이 들고 있을 뿐 저장소에 없다). added: [복습에 넣기]로 넣은 단어
 */
export type FlashState = {
  v: 1; kind: 'flash'; dir: FlashDir; day: number; seq: number; lastMs: number; logBase: number; logN: number; secs: number;
  flash: Flash[]; at: number; known: boolean[]; /** 0.10.0: 장마다의 등급. known은 2 이상이면 참으로 함께 적는다(0.9.0이 읽는다). moved: 그 답이 카드를 바꿨는가. cleared: 이 판이 답한 기한 카드의 수 */ grades?: Grade[]; moved?: boolean[]; cleared?: number;
  cards: Record<string, Card>; items: Record<string, Item>; fresh: Record<string, LibEntry>; added: string[];
  record: DayRecord; changes: Changes; undo?: DayState['undo']; lastLog?: string;
};

/**
 * 연습과 플래시카드의 대상. group이 비면 모두. quick과 filter는 만난 단어 가운데서 고른다(filter는 표현장의 조건 그대로).
 * fresh: 아직 만나지 않은 단어(플래시카드만). deck이 있으면 그 덱의 조건과 순서, 없으면 그 언어의 낱말 파일 전체에서 group으로
 */
export type Select = { lang: Lang; group?: Group[]; quick?: Quick; filter?: Filter; fresh?: true; deck?: string };

/** 홈의 한 줄. count: 지금 있는 수, done: 오늘 한 수, minutes: 예상 시간(연습은 0) */
export type HomeRow = { count: number; done: number; minutes: number } & (
  /** state: none 오늘 할 것이 없다, open 아직, begun 하다 만 것, done 오늘 마침 */
  | { part: 'review'; id: 'review'; state: PartState; /** 가장 오래 밀린 날수(0이면 밀린 것 없음) */ overdueDays: number; /** 기한인 것 가운데 말하기 */ speak: number; /** 카드가 되기를 기다리는 후보 */ waiting: number }
  /** count는 오늘의 몫. groups: 구분마다 남은 수(left), 오늘 확인한 수(today), 배운 수(learned: 만난 것)와 모두(total). blocked: 기다리는 후보가 한도에 닿아 멈춤('복습 n개가 먼저'의 n) */
  | { part: 'words'; id: `words:${Lang}`; state: PartState; lang: Lang; deck: { id: string; name: string } | null; groups: { group: Group; left: number; today: number; learned: number; total: number }[]; blocked?: number }
  /** pack: 오늘 할 대화나 글과 그 단계(이어 하는 것이면 begun). again: 다시 듣기나 다시 읽기뿐인 날 */
  | { part: 'text'; id: `text:${string}`; state: PartState; course: string; lang: Lang; pack: { id: string; title: string; step: PackStep | null; again: boolean } | null }
  /** 연습: 만난 단어의 수와 빠른 선택마다의 수(언어마다). 하루가 열려 있어도 시작한다 */
  | { part: 'practice'; quick: { lang: Lang; pick: Quick; count: number }[] }
);
export type PartState = 'none' | 'open' | 'begun' | 'done';

/**
 * 홈이 보이는 오늘. rows는 보이는 순서(복습, 새 단어, 대화, 글, 연습). all: [오늘 시작]이 차례로 할 부분(내 조합에서 오늘 할 것이 있는 것, 따로 마친 것은 뺀다)과 그 예상 시간.
 * used와 limit: 오늘 쓴 분과 하루 시간. running: 열려 있는 하루가 서 있는 부분(홈의 '이어 하기')
 */
export type Home = { day: number; rows: HomeRow[]; all: { parts: PartId[]; minutes: number }; used: number; limit: number; running: PartId | null; weekend: boolean };

/** 오늘의 하루 안에서 부분이 서 있는 모습. only: 부분 하나만 하려고 연 하루(그 부분이 끝나면 완료 화면이 아니라 홈). 없으면 [오늘 시작] */
export type DayParts = { order: PartId[]; done: PartId[]; begun: PartId[]; at: PartId | null; only?: true; /** order가 내 조합으로 줄어 있다 */ mix?: true; /** 하다가 다른 부분으로 옮긴 대화나 글의 자리(단계와 그 안의 줄). 같은 날 그 단계로 돌아오면 그 자리에서 잇는다 */ places?: Record<string, { stage: Stage; pos: number }> };

export type PartsEngine = {
  /** 홈의 줄. running은 열려 있는 오늘의 하루(없으면 null). 수는 저장된 것과 열려 있는 하루에서 한곳으로 센다 */
  home(s: Snapshot, running: DayState | null, recent: LogEntry[], c: Clock): Home;
  /**
   * 부분 하나를 시작하거나 이어 한다. part가 'all'이면 남은 부분을 차례로([오늘 시작]: startDay(s, c)와 같되 열려 있는 하루를 넘겨받는다).
   * running(열려 있는 오늘의 하루)이 그 부분에 서 있으면 그 자리에서 잇고, 아니면 저장된 것에서 하루를 다시 짠다: 하루 기록은 이어지고 오늘의 선택과 되돌리기를 넘겨받는다.
   * 다른 부분으로 옮기는 것([다른 것 하기])도 이것이다: 사건이 아니다. 부르기 전에 running의 변경이 저장되어 있어야 한다.
   * 하루는 학습일에 하나다: 돌려준 것을 저장하고 화면은 지금처럼 stepOf로 읽는다. 따로 연 부분이 끝나면 phase가 'done'이고 parts.only가 참이다(완료한 날로 적지 않는다).
   * o.group: 새 단어를 그 구분에서만 낸다('구동사 3개 시작'). 시작할 것이 없으면 null
   */
  startPart(s: Snapshot, running: DayState | null, part: PartId | 'all', c: Clock, o?: { group?: Group }): DayState | null;
  /** [다른 것 하기]에 보일 부분: 오늘 아직 마치지 않았고 지금 서 있지 않은 것. `{ type: 'leave' }`는 그 자리에 두고 홈으로 간다 */
  othersOf(s: Snapshot, d: DayState, c: Clock): PartId[];
  /** 하루가 서 있는 부분. 마쳤으면 null */
  partOf(d: DayState): PartId | null;
  /** 그 단어의 구분 */
  groupOf(x: Pick<Item, 'kind' | 'attrs'> | Pick<LibEntry, 'kind' | 'tags'>): Group;
  /** 대상을 표현장의 조건으로(만난 단어). 연습의 수와 시작(drillCount, startDrill, practicePreview, startPractice)에 그대로 넣는다 */
  selectFilter(sel: Select): Filter;
  /** 구분마다, 빠른 선택마다의 수(만난 단어) */
  selectCounts(s: Snapshot, recent: LogEntry[], lang: Lang, c: Clock): { group: Group; all: number; quick: Record<Quick, number> }[];
  /**
   * 플래시카드에 쓸, 아직 만나지 않은 단어를 저장 층이 읽어 올 조건(sel.fresh일 때만. 아니면 null). 저장 층은 이 조건의 행 가운데
   * 만나지 않았고 예문이 있는 것을 덱의 순서대로 n개까지 읽어 startFlash에 준다. 읽기만 한다: 저장소에 올리지 않는다
   */
  flashWant(s: Snapshot, sel: Select, size: Round): { query: DeckQuery; deck: string | null; n: number; group?: Group[] } | null;
  /** 그 대상이 주는 장의 수(만난 단어, 예문이 있는 것). 만나지 않은 단어의 수는 저장 층이 센다 */
  flashCount(s: Snapshot, recent: LogEntry[], sel: Select, c: Clock): number;
  /** 끝난 판에서 몰랐음이라 한 장만으로 새 판. 없거나 판이 끝나지 않았으면 null */
  flashAgain(p: FlashState, c: Clock): FlashState | null;
  /** 플래시카드 한 판. 만난 단어는 sel의 조건으로 고르고, sel.fresh면 rows(flashWant로 읽은 행)에서 만든다. 만들 것이 없으면 null */
  startFlash(s: Snapshot, recent: LogEntry[], sel: Select, o: { size: Round; dir: FlashDir | 'mixed' }, rows: LibEntry[], c: Clock): FlashState | null;
  /** 지금 장(다 넘겼으면 null), 답하기, 마지막 답 거두기(다음 답 전까지) */
  flashOf(p: FlashState): Flash | null;
  /** g: 등급. saw: 소리가 앞면인 장에서 답하기 전에 글자를 봄(3과 4가 2로 적힌다) */
  answerFlash(p: FlashState, g: Grade, c: Clock, o?: { saw?: boolean; revealMs?: number }): FlashState;
  /** 지금 장의 단추 넷에 보일 날 */
  flashNext(p: FlashState): NextDays;
  /** 판의 끝: 오늘 남은 복습(이 판의 앞과 뒤. s는 이 판의 변경을 저장한 뒤의 것)과 장마다의 등급, 다음에 묻는 날(카드가 없으면 null), 그 답이 일정을 바꿨는가 */
  flashEnd(s: Snapshot, p: FlashState, c: Clock): { left: { before: number; after: number }; cards: { itemId: string; word: string; grade: Grade; next: number | null; moved: boolean }[] };
  /** 항목의 칸에서 쓰임 줄의 재료를 모두 뽑는다. koOf: 비슷한 말·반대말의 뜻을 아는 대로 준다(만난 말, 저장 층이 찾은 낱말 파일의 행) */
  usesOf(item: Pick<Item, 'extra'>, lang: Lang, koOf?: (lemma: string) => string | undefined): Use[];
  /** 보일 줄 셋까지. 몰랐을 때는 헷갈리는 말과 주의할 것이 먼저, 알았을 때는 함께 쓰는 말이 먼저 */
  pickUses(uses: Use[], after: 'ok' | 'miss'): Use[];
  backFlash(p: FlashState, c: Clock): FlashState;
  /** 판이 끝난 뒤: 아직 복습에 없는 '몰랐음' 단어(낼 수 있는 것) */
  flashMissed(p: FlashState): { itemId: string; word: string; ko: string }[];
  /** [복습에 넣기]: 고른 것을 올려(만나지 않은 단어는 이때 처음 저장소에 온다) 직접 넣은 후보로 만든다. 하루 20개와 복습에서만 카드가 되는 규칙은 그대로다 */
  flashAdd(p: FlashState, ids: string[], c: Clock): FlashState;
};
