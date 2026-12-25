// 0.7.0 단어(단어 넣기, 모르는 단어, 말하기로 넘어가기, 보이는 수)와 0.8.0 채점하는 연습·다시 열기의 형. 규칙은 docs/ROADMAP.md 6장.
// 형만 있다. 함수는 아직 없다
import type { Card, Changes, Clock, DayRecord, DayState, Deck, DictEntry, Filter, Item, Lang, LibEntry, LogEntry, Pack, Range, Snapshot } from './types.ts';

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
export type DrillResult = { ok: boolean; wrongAt?: number; right: string; spoken?: string; broken?: true };

/**
 * 연습 하나의 기록(LogEntry에 실린다: `src: 'drill'`, `drill`). grade는 적지 않는다: 판정을 읽는 곳(기억 곡선, 최근 틀림의 옛 코드)이 건너뛴다.
 * 성조와 빈칸, 중국어 예문의 배열은 그 단어의 것이다(itemId). 영어 글의 덩어리 배열은 단어가 없어 itemId가 ''이고 sentenceRef로 그 문장을 가리킨다.
 * 틀린 성조가 말하기 카드를 움직였으면 그 판정은 따로 한 줄(지금의 'lookup'과 같은 줄)로 적힌다
 */
export type DrillLog = { kind: Drill['kind']; ok: boolean; said?: string };

/**
 * 진행 중인 연습. 지금의 연습(PracticeState, kind가 'recall')과 같은 자리 하나에 저장한다: 진행 중인 연습은 종류를 가리지 않고 하나다.
 * cards: 틀린 성조가 적힐 말하기 카드(있는 것만). speak: 카드가 없어도 말하기 후보가 될 수 있는 단어와 그 처음 문장(말해 볼 문장이 있다)
 */
export type DrillState = {
  v: 1; kind: Drill['kind']; day: number; seq: number; lastMs: number; logBase: number; logN: number;
  drills: Drill[]; at: number; results: DrillResult[];
  cards: Record<string, Card>; items: Record<string, Item>; speak: Record<string, string>; record: DayRecord; changes: Changes;
  /** 마지막 답을 거둘 때 쓰는 것(그날의 선택과 되돌릴 모습, 하루의 것과 같다)과 그 답의 기록 */
  looked: string[]; acts?: DayState['acts']; undo?: DayState['undo']; tally: DayState['tally']; lastLog?: string;
  /** 이 판에 쓴 시간(초): 답 하나에 60초까지만 센다. 영수증은 이것을 쓴다(시작과 마지막 답의 시각의 차가 아니다) */
  secs: number;
};

/** 대화를 한 날의 끝에 그 대화의 단어 셋까지 성조를 누른다(중국어). 하루 안에 있어 하루와 함께 저장된다 */
export type DayTones = { pack: string; drills: Drill[]; at: number; results: DrillResult[]; lastLog?: string };

export type DrillEngine = {
  /** 지금 필터의 결과로 만들 수 있는 문제의 수(종류마다) */
  drillCount(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): number;
  /** 한 번에 10문제. 만들 것이 없거나 하루가 진행 중이면 null */
  startDrill(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): DrillState | null;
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
