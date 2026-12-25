// 0.7.0 단어(말 넣기, 모르는 말, 말하기로 넘어가기, 보이는 수)와 0.8.0 채점하는 연습·다시 열기의 형. 규칙은 docs/ROADMAP.md 6장.
// 형만 있다. 함수는 아직 없다
import type { Card, Changes, Clock, Deck, DictEntry, Filter, Item, Lang, LibEntry, LogEntry, Pack, Range, Snapshot } from './types.ts';

// ── 0.7.0 ① 말 넣기 ────────────────────────────────────────

/** 붙여 넣은 한 줄: `말`, `말: 뜻`, `말<탭>뜻`. 언어는 글자로 정한다(한자가 있으면 중국어) */
export type WordLine = { lang: Lang; word: string; ko?: string };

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
  choices: WordChoice[];
  /** 읽기 시작한 글에서 찾은 줄, 두 줄까지 */
  places: WordPlace[];
};

/** 바깥 AI의 답 한 줄: `말 | 읽기 | 뜻 | 예문 | 예문의 번역`. dropped는 읽을 때 걸러 낸 칸과 이유 */
export type Answer = {
  word: string;
  lang: Lang;
  ko: string;
  read?: string;
  ex?: { text: string; ko?: string; r: Range[] };
  dropped: ('read: 음절 수' | 'ex: 그 말 없음')[];
};

/** 급수의 표 한 줄(덱 시트). 칸을 더하면 total이다 */
export type LevelRow = { level: string; total: number; stable: number; learning: number; waiting: number; weak: number; unseen: number };

export type WordsEngine = {
  /** 붙여 넣은 글을 줄로. 빈 줄과 겹친 말은 빼고 200줄까지 */
  parseWords(text: string): WordLine[];
  /** 저장 층이 낱말 파일과 사전에서 찾을 열쇠(언어마다) */
  wordKeys(lines: WordLine[]): { lang: Lang; keys: string[] }[];
  /** 줄마다 선택할 것을 찾는다. lib과 dict는 wordKeys로 찾아 온 것. choices가 비면 모르는 말이다 */
  findWords(lines: WordLine[], s: Snapshot, lib: LibEntry[], dict: DictEntry[]): WordHit[];
  /**
   * 선택 하나를 넣는다: 항목(필요하면), 직접 넣은 후보(방향은 언어를 따름), 내 글의 줄에 거는 자리.
   * sentence: 사용자가 함께 적은 문장(그 말이 들어 있어야 한다. 없으면 문장만 받지 않는다)
   */
  takeWord(s: Snapshot, hit: WordHit, choice: number, c: Clock, sentence?: { text: string; ko?: string }): Changes;
  /** 표현 자세히의 [문장 더하기]: 그 말이 든 문장을 교체 문장으로. 그 말이 없으면 빈 변경 */
  addSentence(s: Snapshot, itemId: string, sentence: { text: string; ko?: string }, c: Clock): Changes;

  // ── ② 모르는 말 ──
  /** 모르는 말의 목록에 더하고 빼기(`Settings.asked`). 글에서 뜻 없이 표시만 한 말은 저장하지 않고 unknownWords가 함께 낸다 */
  askLater(s: Snapshot, lines: WordLine[], on: boolean): Changes;
  unknownWords(s: Snapshot): WordLine[];
  /** 바깥 AI에 붙여 넣을 글: 고정된 물음과 말들. 문장은 넣지 않는다 */
  askFor(lines: WordLine[]): string;
  /** 붙여 넣은 답을 읽는다. 묻지 않은 말과 뜻이 빈 줄은 버린다 */
  readAnswer(text: string, asked: WordLine[]): Answer[];
  /** 미리 보기에서 남긴 답을 넣는다: `by: 'user'`에 출처 '받은 답', 예문은 `origin: 'ai'`. 넣은 말은 목록에서 빠진다 */
  takeAnswers(s: Snapshot, answers: Answer[], c: Clock): Changes;

  // ── ③ 말하기로 넘어가기(중국어). startDay가 부른다 ──
  /** 익은 듣기 카드의 말하기 후보, n개까지 */
  toSpeak(s: Snapshot, day: number, n: number): Card[];

  // ── ④ 보이는 수 ──
  /** levels: 덱의 낱말마다의 급수(저장 층이 ids와 같은 순서로 준다. 없으면 '') */
  levelTable(s: Snapshot, deck: Deck, m: { ids: string[]; keys: string[]; levels: string[] }, c: Clock): LevelRow[];

  /** 병음을 글자마다의 음절로. 나눌 수 없거나 글자 수와 다르면 null(0.8.0의 성조도 쓴다) */
  syllables(lemma: string, read: string): string[] | null;
};

// ── 0.8.0 채점하는 연습(윤곽) ──────────────────────────────

export type Drill =
  /** 성조(중국어): 낱말을 듣거나(hear) 보고(see) 음절마다 성조(1~4, 경성 5)를 누른다 */
  | { kind: 'tone'; itemId: string; mode: 'hear' | 'see'; word: string; syllables: string[] }
  /** 배열: 중국어는 예문의 조각, 영어는 긴 문장의 덩어리. pieces는 섞은 것 */
  | { kind: 'order'; ref: string; lang: Lang; pieces: string[]; ko: string }
  /** 빈칸(영어): 내 글의 문장에서 찾아본 표현을 지운 것 */
  | { kind: 'cloze'; ref: string; itemId: string; before: string; after: string; ko: string };

export type DrillAnswer = { kind: 'tone'; tones: number[] } | { kind: 'order'; order: number[] } | { kind: 'cloze'; text: string };
/** wrongAt: 처음 어긋난 자리 */
export type DrillResult = { ok: boolean; wrongAt?: number; right: string };

export type DrillState = { v: 1; day: number; kind: Drill['kind']; drills: Drill[]; at: number; results: DrillResult[]; changes: Changes };

export type DrillEngine = {
  /** 지금 필터의 결과로 만들 수 있는 문제의 수 */
  drillCount(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): number;
  startDrill(s: Snapshot, recent: LogEntry[], f: Filter, kind: Drill['kind'], c: Clock): DrillState | null;
  /** 채점하고 다음으로. 맞힌 것은 기록만, 성조를 틀리면 그 말의 말하기 쪽에 적는다 */
  answerDrill(p: DrillState, a: DrillAnswer, c: Clock): DrillState;
  /** 다시 열 수 있는 것: 마친 대화와 다 읽은 글 */
  finished(s: Snapshot): { pack: Pack; endedDay: number }[];
};
