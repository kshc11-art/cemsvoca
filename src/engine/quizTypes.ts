// 0.12.0의 창구: 연습의 새 종류(고르기, 쳐 넣기, 받아쓰기, 연어, 불변화사, 양사, 간체·번체, 섞어서)와 통계.
// 저장, 화면이 이 형만 보고 서로 기다리지 않고 만든다. 만들어지면 규칙은 DESIGN으로 옮긴다(계획은 ROADMAP 6장 0.12.0)
import type { Card, Changes, Clock, DayRecord, Dir, DrillState, FlashState, Group, Item, Lang, LibEntry, LogEntry, PracticeState, Select, Snapshot, Status, Use } from './types.ts';

// ── 문제 ────────────────────────────────────────────────

/**
 * 새 종류. 고르기: pickKo 단어를 보고 뜻, pickWord 뜻을 보고 단어, pickBlank 예문의 빈칸, pickHear 소리를 듣고 뜻. colloc 연어의 빈칸, particle 구동사의 불변화사(영어),
 * measure 양사(중국어), script 간체를 보고 번체(중국어). 쳐 넣기: spell 뜻을 보고 철자(영어), pinyin 글자를 보고 병음(중국어), dictate 듣고 쳐 넣기
 */
/** 0.14.0: write 한국어를 보고 문장 쓰기, collocType 연어의 빈칸을 쳐 넣기. 둘 다 기록만 남는다 */
export type QuizKind = 'pickKo' | 'pickWord' | 'pickBlank' | 'pickHear' | 'colloc' | 'particle' | 'measure' | 'script' | 'spell' | 'pinyin' | 'dictate' | 'write' | 'collocType';
/** 판의 종류: 하나의 종류, 또는 섞어서(말의 상태에 맞는 종류를 문제마다 고른다) */
export type QuizMode = QuizKind | 'mix';
/** 화면의 갈래(연습 화면이 종류를 묶어 보인다). 고르기, 쳐 넣기, 듣기, 짝(연어·불변화사·양사·간체) */
export type QuizFamily = 'pick' | 'type' | 'hear' | 'pair';

/**
 * 문제에 보이는 것(있는 것만 그린다). word 단어(글자), read 병음, ko 뜻, before·after 빈칸의 앞뒤 글(문장이나 연어), lineKo 그 문장의 번역(답한 뒤에),
 * say 들려줄 글(듣는 문제는 이것만 있고 글자는 답한 뒤에 보인다), ref 그 문장
 */
/** lines: 연어의 문제에서 같은 빈칸을 가진 구들(셋까지). before와 after는 그 첫 줄이다 */
export type QuizShow = { word?: string; read?: string; ko?: string; before?: string; after?: string; lineKo?: string; say?: string; ref?: string; lines?: { before: string; after: string }[] };

/** 고르는 문제. options: 보기(다섯, 재료가 모자라면 넷). right: 맞는 보기의 번호들(양사는 여럿일 수 있다). 오답 보기는 정답도 될 수 있는 말을 쓰지 않는다(quiz.ts) */
/** 보기. other: 그 보기가 무엇인지(답한 뒤에 보인다). 뜻이 보기면 그 단어와 읽기, 단어가 보기면 그 뜻. 불변화사와 양사에는 없다 */
export type QuizOption = { text: string; read?: string; say?: string; other?: { text: string; read?: string } };
export type ChoiceQuiz = { form: 'choice'; kind: QuizKind; itemId: string; lang: Lang; show: QuizShow; options: QuizOption[]; right: number[] };
/**
 * 쳐 넣는 문제. accept: 받는 답(맞추어 견줄 꼴로 바꾼 것. 화면은 쓰지 않는다). answer: 답으로 보일 글. hint: 첫 글자(중국어는 첫 음절)와 글자 수.
 * tones: 병음에서 성조까지 맞아야 하는가(설정). 거짓이면 성조 없이 같아도 맞고, 답에는 성조를 보인다
 */
export type TypedQuiz = { form: 'typed'; kind: QuizKind; itemId: string; lang: Lang; show: QuizShow; accept: string[]; answer: string; hint: { first: string; length: number }; tones?: boolean };
export type Quiz = ChoiceQuiz | TypedQuiz;

/** 답. ms: 문제가 뜬 뒤 답하기까지(기록에 남는다). hinted: 힌트를 봄 */
export type QuizAnswer = { form: 'choice'; pick: number; ms?: number } | { form: 'typed'; text: string; hinted?: boolean; ms?: number };
/**
 * 채점. near: 한 글자 실수(영어의 쳐 넣기. ok는 참). tone: 병음은 맞고 성조만 틀림(ok는 거짓). right: 보일 정답.
 * counted: 이 답이 일정에 한 일. none 기록만, miss 그 카드의 몰랐음, right 맞힘(알았음), hard 맞힘(어려움: 한 글자 실수나 힌트), block 말하기 쪽의 막힘(틀린 병음).
 * 카드가 없거나 오늘 이미 계산했으면 none이다. again: 판 끝에 다시 나올 문제
 */
/** next: 계산된 답이면 그 카드를 다음에 묻는 날 */
export type QuizResult = { ok: boolean; near?: true; tone?: true; right: string; counted: 'none' | 'miss' | 'right' | 'hard' | 'block'; again?: true; next?: number; /** 문장 쓰기(영어): 정답의 낱말마다 친 답에 있었는가 */ diff?: { text: string; ok: boolean }[] };

/**
 * 진행 중인 판. 연습과 같은 자리 하나에 저장한다(kind: 'quiz'). quiz: 이 판의 문제. retry: 다시 낼 문제의 번호(판 끝에 quiz의 뒤에 붙는다).
 * tries: 문제마다 다시 낸 횟수. first: 처음 낸 문제의 수(그 뒤는 다시 낸 것). uses: 답 화면의 쓰임 줄의 재료(문제의 번호마다)
 */
export type QuizState = {
  v: 1; kind: 'quiz'; mode: QuizMode; day: number; seq: number; lastMs: number; logBase: number; logN: number; secs: number;
  quiz: Quiz[]; at: number; results: QuizResult[]; first: number; tries: Record<number, number>; uses: Use[][];
  /** again: 틀린 것을 다시 내는 횟수(판을 시작할 때의 설정). refs: 말마다의 첫 문장(복습에 넣을 때의 처음 문장). added: [복습에 넣기]로 넣은 말 */
  again: number; refs: Record<string, string>; added: string[];
  /** 섞어서의 판: 문제의 번호마다, 다시 낼 때 쓸 다른 종류의 문제(같은 말을 같은 종류로 잇달아 묻지 않는다). 없으면 같은 문제를 다시 낸다 */
  spare?: Record<number, Quiz>;
  cards: Record<string, Card>; items: Record<string, Item>; speak: Record<string, string>; record: DayRecord; changes: Changes;
  /** 마지막 답을 거둘 때 쓰는 것 */
  undo?: Record<string, { before: Card | null; after: Card; log?: string }>; lastLog?: string;
};

/** 판의 끝: 문제 수(처음 낸 것), 맞힌 수, 다시 낸 수, 쓴 초, 일정에 계산된 답의 수, 카드 없이 틀린 말(복습에 넣기를 권한다) */
export type QuizEnd = { asked: number; right: number; retried: number; secs: number; counted: number; missedNoCard: { itemId: string; word: string; ko: string }[] };

/** 연습의 자리 하나에 저장되는 것들(진행 중인 연습은 종류를 가리지 않고 하나다) */
export type AnyPractice = PracticeState | DrillState | FlashState | QuizState;

export type QuizWant = { lang: Lang; pos: string[]; levels: string[]; group?: Group[]; n: number };

export type QuizEngine = {
  /** 종류의 갈래와, 그 언어에 있는 종류(영어에는 양사와 간체가 없고 중국어에는 불변화사와 철자가 없다) */
  QUIZ_KINDS: Record<QuizKind, { family: QuizFamily; langs: Lang[] }>;
  /** 그 대상으로 만들 수 있는 문제의 수(종류마다. 섞어서는 대상의 말 수). pool 없이 센 수라 보기가 모자라 빠질 문제까지 든다 */
  quizCount(s: Snapshot, recent: LogEntry[], sel: Select, mode: QuizMode, c: Clock): number;
  /**
   * 오답 보기의 재료로 저장 층이 읽어 올 것(고르는 종류가 든 판만. 아니면 null. 저장 층의 `library.quizRows(s, want, seed)`가 받는다).
   * levels: 행의 토막의 꼴(`cefr:B1`, `tocfl:L1`), 가까운 급수부터. pos: 그 가운데 하나라도 맞는 행('' 는 품사가 없는 행). group: 구분(단어, 구동사, 표현)마다.
   * n: 구분과 품사의 짝마다 읽을 수. 숨긴 말과 다른 말로 합쳐진 행은 오지 않는다. 그 보기가 정답도 되는지는 엔진이 가린다
   */
  quizWant(s: Snapshot, recent: LogEntry[], sel: Select, mode: QuizMode, size: number, c: Clock): QuizWant | null;
  /** 한 판(10, 20, 30). pool: quizWant로 읽은 행. 순서는 설정을 따르고(채점하는 연습과 같은 규칙) 씨앗은 그날과 그 종류로 답한 수다. 만들 것이 없으면 null */
  startQuiz(s: Snapshot, recent: LogEntry[], sel: Select, mode: QuizMode, o: { size: number }, pool: LibEntry[], c: Clock): QuizState | null;
  /** 지금 문제(다 했으면 null)와 그 문제가 다시 낸 것인지 */
  quizOf(p: QuizState): Quiz | null;
  isRetry(p: QuizState): boolean;
  /** 채점하고 다음으로. 결과는 p.results의 마지막. 틀린 문제는 설정의 횟수만큼 판 끝에 다시 붙는다(다시 낸 답은 일정에 넣지 않는다) */
  answerQuiz(p: QuizState, a: QuizAnswer, c: Clock): QuizState;
  /** 마지막 답을 거둔다(다음 답 전까지): 카드는 전의 모습으로, 다시 붙은 문제는 떨어진다 */
  backQuiz(p: QuizState, c: Clock): QuizState;
  /** 채점만(저장하지 않는다. counted는 언제나 none) */
  markQuiz(q: Quiz, a: QuizAnswer): QuizResult;
  quizEnd(p: QuizState): QuizEnd;
  /**
   * 신고(문장 제외, 물음이 모호함): 방금 답한 문제면 그 답을 거두고(카드는 전의 모습), 그 문제를 판에서 뺀다. 아직 답하지 않았으면 지금 문제를 뺀다.
   * 문장이 있는 문제(빈칸)면 그 문장이 제외된다(Flag.kind에 이유)
   */
  flagQuiz(p: QuizState, why: FlagWhy, c: Clock): QuizState;
  /** [복습에 넣기]: 카드 없이 틀린 말을 직접 넣은 후보로(플래시카드의 것과 같다) */
  quizAdd(p: QuizState, ids: string[], c: Clock): QuizState;
  /** 섞어서가 그 말에 고르는 종류들(앞의 것부터 해 본다. 재료가 없으면 다음 것). 상태와 켜 둔 종류로 정한다. n: 판 안의 차례(번갈아 낼 때 쓴다) */
  fitKinds(row: { item: Item; status: Status; lang: Lang }, kinds: QuizKind[], n: number): QuizKind[];
  /** 친 답을 견줄 꼴로: 영어는 소문자·문장부호·관사를 떼고, 병음은 성조 숫자로 맞춘다(tones가 거짓이면 성조를 뗀다) */
  typedForm(lang: Lang, kind: QuizKind, text: string, tones?: boolean): string;
};

// ── 통계 ────────────────────────────────────────────────

/** 기간: 지난 7·30·90일, 전체(0) */
export type StatsSpan = 7 | 30 | 90 | 0;
/** 실제 기억률: 기한에 물은 복습(처음 묻는 것과 그날의 둘째 답은 뺀다)에서 맞힌 비율. want 목표, guess 그때 엔진이 어림한 평균. grades 등급 1~4의 수 */
export type Kept = { dir: Dir; n: number; right: number; want: number; guess: number | null; grades: [number, number, number, number] };
export type Stats = {
  span: StatsSpan; from: number; to: number;
  /** 기간의 합과 앞 기간(같은 길이)의 합. days 학습한 날, secs 쓴 초(하루와 연습), answers 답한 수, newCards 새 카드 */
  sum: { days: number; secs: number; answers: number; newCards: number }; before: { days: number; secs: number; answers: number; newCards: number } | null;
  kept: Kept[];
  /** 자꾸 잊는 말(열 개까지): miss 틀린 수, lost 간격이 7일을 넘었다가 다시 틀린 수 */
  hard: { itemId: string; lemma: string; ko: string; lang: Lang; miss: number; lost: number; /** 마지막 일곱 답(오래된 것부터): 맞았는가 */ last: boolean[] }[];
  /** 앞으로 30일: 날마다의 복습 수와 어림한 초. overdue 오늘까지 밀린 수 */
  /** ids: 그 수의 말들(누르면 그 말들을 연다) */
  ahead: { day: number; n: number; secs: number; ids: string[] }[]; overdue: number; overdueIds: string[];
  /** 12주 달력(84일, 오래된 날부터): 쓴 초. streak 지금과 가장 긴 연속일 */
  calendar: { day: number; secs: number }[]; streak: { now: number; best: number };
  /** 연습의 종류마다: 푼 수, 맞힌 수, 쓴 초(다시 낸 답은 뺀다). recognise·recall 알아보기(고르기)와 떠올리기(쳐 넣기, 말하기)의 맞힌 비율(다섯 미만이면 null) */
  kinds: { kind: string; lang: Lang; n: number; right: number; secs: number }[]; recognise: number | null; recall: number | null;
  /** 분포: 상태마다, 간격의 구간마다(3일 미만, 7일 미만, 30일 미만, 그 위)의 말 수 */
  spread: { lang: Lang; status: Partial<Record<Status, number>>; s: [number, number, number, number]; sIds: [string[], string[], string[], string[]] }[];
  /** 최근 판(여덟까지, 새 것부터): 기록의 줄을 판으로 묶은 것 */
  rounds: { at: number; kind: string; lang: Lang | null; n: number; right: number; secs: number }[];
  /** 제안(넷까지). 화면이 글로 바꾼다 */
  /** 0.14.0 주와 달의 막대(오래된 것부터): 최근 12주(오늘로 끝나는 7일씩)와 최근 6달(ym은 202612 꼴). 학습한 날, 쓴 초, 답한 수. 기간(span)과 관계없이 언제나 같은 길이다 */
  bars: { weeks: { from: number; to: number; days: number; secs: number; answers: number }[]; months: { ym: number; days: number; secs: number; answers: number }[] };
  /** 통계가 본 언어(없으면 둘 다) */
  lang?: Lang;
  tips: ({ tip: 'overdue'; n: number } | { tip: 'kind'; kind: string; share: number } | { tip: 'gap'; recognise: number; recall: number } | { tip: 'kept'; dir: Dir; share: number; want: number })[];
};

/** 일일 목표의 오늘: 구분마다 새로 확인한 단어의 수와 목표 */
export type GoalRow = { group: Group; done: number; goal: number };

export type StatsEngine = {
  /** 통계. log는 기록 전체(저장 층이 준다). 읽기만 한다: 되돌린 줄과 '새로' 줄 앞의 것은 그 말의 수에서 빠진다 */
  statsOf(s: Snapshot, log: LogEntry[], span: StatsSpan, c: Clock, lang?: Lang): Stats;
  /** 일일 목표가 켜져 있으면 오늘의 줄들, 아니면 빈 줄 */
  goalOf(s: Snapshot, c: Clock): GoalRow[];
  /** 단어와 학습 기록의 표(CSV. 첫 줄은 칸의 이름: id, lang, lemma, read, ko, tags, status, dir, due, interval, reps, miss, last, met) */
  recordsCsv(s: Snapshot, c: Clock): string;
  /** 제외한 문장과 그 이유를 모은 글(복사용): 이유, 문장, 그 말 */
  flagReport(s: Snapshot): string;
  /** 아이콘의 숫자: 오늘 기한인 말의 수(99까지) */
  badgeOf(s: Snapshot, c: Clock): number;
};

/** 문장을 제외하는 이유(0.12.0): 답이 틀림, 어색한 문장, 모호한 물음. Flag.kind에 적힌다. 0.11.0까지의 줄은 'odd' */
export type FlagWhy = 'answer' | 'odd' | 'vague';
