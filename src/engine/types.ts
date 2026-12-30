// 설계서 6.2, 6.3의 형. 날짜는 모두 학습일 번호(day.ts)이며 YYYYMMDD는 ymd()로 얻는다.

import type { Filter } from './noteTypes.ts';
import type { AttrValue } from './libraryTypes.ts';

export type Lang = 'zh-TW' | 'en';
export type PackKind = 'dialogue' | 'reading';
export type Dir = 'listen' | 'read' | 'produce';
/** 1 몰랐음, 2 어려움(맞혔지만 힘들었다), 3 알았음, 4 쉬움(0.10.0). 틀린 것은 언제나 1이다 */
export type Grade = 1 | 2 | 3 | 4;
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

export type Exam = { tocfl?: 'N1' | 'N2' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5'; hsk?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; cefr?: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' };

export type Item = {
  id: string;
  rev: number;
  kind: 'word' | 'expr' | 'pattern';
  lemma: string;
  read?: string;
  ko: string;
  pos?: string;
  note?: string;
  exam?: Exam;
  by?: string;
  aliasOf?: string;
  /** 인명·지명: 눌러서 뜻은 보지만 후보가 되지 않는다(5.9) */
  name?: boolean;
  /** 빈도, 우선순위, 격식 등 필터에 쓰는 속성 */
  attrs?: Record<string, AttrValue>;
  /** 표시만 하는 것: 영어 풀이, 비슷한 말 등 */
  extra?: Record<string, string>;
  /** 자료실에서 올라온 항목(by: 'library')의 언어, 올라온 학습일, 덱의 조건을 가리는 토막 */
  lang?: Lang;
  met?: number;
  /** 넘김(0.13.0): 낱말 확인의 목록에서 아는 말로 넘긴 학습일. 카드가 없다. 세 주 뒤부터 하루 둘까지 아는 말 확인으로 뽑히고 그때 지워진다 */
  passed?: number;
  /** 넘긴 말이 아는 말 확인으로 뽑힌 학습일(하루에 뽑는 수를 세는 데 쓴다) */
  probed?: number;
  tags?: string[];
  /** 뜻을 사전으로 확인하지 못함: 답 화면에 표시 */
  check?: boolean;
};

export type Variant = {
  id: string;
  item: string;
  text: string;
  /** 밋밋한 예문(0.13.0): 처음 묻는 문장으로 고르지 않는다 */
  dull?: true;
  /** 교재의 문장에서 온 예문(0.14.0) */
  tb?: true;
  seg?: string[];
  read?: string[];
  /** 올린 파일의 예문에는 번역이 없을 수 있다('') */
  ko: string;
  r: Range[];
  /** 이 문장에 함께 든 다른 항목과 그 자리(0.4.0). 있으면 그 항목들의 문장으로도 센다. 없는 옛 자료는 전과 같다 */
  more?: Span[];
  cueKo?: string;
  give?: Give[];
  origin?: 'maker' | 'ai' | 'user';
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
  /** 보류한 까닭: '몰랐음' 4회, 사용자가 뺌 */
  heldBy?: 'misses' | 'user';
  /** 보류한 학습일. 0.2.0의 기록에는 없고 그때는 lastDay로 본다 */
  heldDay?: number;
  /** 사람이 직접 넣은 후보(낱말 확인의 '몰랐음', 복습에 넣기). 카드가 될 때까지 지워지지 않는다 */
  pinned?: boolean;
  /** 아는 말 확인(0.13.0): 낱말 확인에서 '알았음'이라 한 학습일. 예정일에 한 번 묻고, 맞히면 카드가 없어지고 틀리면 새 카드로 다시 시작한다. 덱의 수에서는 아는 말이다 */
  probe?: number;
  /** 확인일: 예정일은 두고 상태를 바꾸지 않은 채 다시 묻는 날(8장) */
  checkDay?: number;
  /** 표현장에서 뜻을 본 학습일. 그날의 '알았음'은 2로 계산 */
  peekDay?: number;
};

/** 북마크, 메모(200자), 묶음의 항목에 붙인 속성(묶음을 다시 가져와도 남는다) */
export type Mark = { itemId: string; star?: boolean; note?: string; attrs?: Record<string, AttrValue>; at: number; /** 고친 뜻과 읽기(0.6.0). 문장의 고침은 Flag.fix */ fix?: Fix; /** 뜻을 찾아봤지만 14학습일 동안 카드가 되지 못해 빠진 후보(5.9) */ lost?: { day: number; dir: Dir; ref?: string }[];
  /** 0.11.0: 태그, 숨김(지운 낱말 파일·대화의 말. 카드는 쉬는 카드로 남는다), 합치기의 기록(합쳐진 쪽에) */
  /** off.live: 숨길 때 쉬고 있지 않던 카드의 방향(되살릴 때 이 카드들만 다시 복습에 온다) */
  tags?: string[]; off?: { at: number; live?: Dir[] }; merged?: Merged;
};

/** D1~D5는 5.7의 단계, R2·R1은 역할 말하기(둘째·첫째 화자), NOW는 새 상황 */
export type PackStep = 'D1' | 'D2' | 'D3' | 'R2' | 'D4' | 'D5' | 'R1' | 'NOW' | 'END' | 'READ' | 'CHUNK';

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
  /** 읽기(0.4.0): 뜻을 넣지 않고 표시만 한 곳, 첫 뜻이 아닌 뜻을 선택한 횟수, 단어 수 */
  unknown?: { line: string; r: Range; word: string }[];
  notFirst?: number;
  words?: number;
  /** 읽다 멈춘 글: 다음에 이어 읽을 문단. 끊어 읽을 문장(줄의 번호, 다 읽었을 때 정한다) */
  para?: number;
  chunks?: number[];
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
  /** '오늘 시작'을 누른 날. 연습만 한 날의 기록과 구분한다 */
  started?: boolean;
  /** 표현장의 연습: 하루 시간과 복습 상한 밖 */
  extra?: { secs: number; screens: number };
  /** 오늘 복습과 연습에서 낸 문장 */
  usedRefs?: string[];
  /** 그날의 글·대화 덱 */
  deck?: string;
  /** 그날의 낱말 덱과 그 덱에서 카드가 된 수, 확인한 수 */
  words?: string;
  deckNew?: number;
  checked?: number;
  /** 낱말 확인의 단추마다의 수(0.13.0): 몰랐음, 어려움, 알았음, 쉬움. 옛 사건(g 없음)은 적지 않는다 */
  checkBy?: [number, number, number, number];
  /** 그날의 낱말 확인을 마침(멈출 조건에 닿았거나 덱을 끔). 다시 시작해도 확인을 내지 않는다 */
  checkDone?: boolean;
  /** 0.9.0: 그날 마친 부분. 하나라도 있으면 학습한 날이다. done은 [오늘 시작]을 끝까지 한 날, 복습한 날은 parts에 'review' */
  parts?: PartId[];
  /**
   * 0.9.0: 그날 한 낱말 덱마다 확인한 수(구분마다는 by)와 카드가 된 수. 하루에 두 언어의 새 단어를 할 수 있어 덱마다 적는다.
   * words, checked, deckNew는 그대로 적는다(마지막에 한 덱, 그날의 합): 0.8.0이 읽는다. 이 칸이 없는 기록은 words의 덱 하나로 읽는다(deckDay)
   */
  byDeck?: Record<string, { checked: number; deckNew: number; by?: Partial<Record<Group, number>> }>;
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

/**
 * 문장 하나에 대해 사용자가 말한 것: 제외(resolved가 거짓이면 제외 중), 고친 글·번역·읽기(fix, 0.6.0).
 * of: 자료실의 예문이면 자료가 말하는 그 문장(0.6.0). 예문의 ID는 자리여서 새 자료에서 옮겨 가므로 이것으로 다시 찾는다.
 * 고칠 때는 엔진이 적고, 제외할 때와 옛 줄은 저장 층이 자료실의 행에서 채운다(of가 없는 자료실 예문의 줄).
 * Changes.flags의 줄은 언제나 그 문장의 줄 전체다(제외할 때도 고침과 of를 실어 쓴다): 저장은 열쇠로 덮어쓴다
 */
/** star(0.14.0): 예문 보관함의 별표. 별표만 있는 줄은 kind가 'star'이고 제외가 아니다(resolved) */
export type Flag = { sentenceRef: string; at: number; kind: string; resolved: boolean; fix?: LineFix; of?: string; star?: true;
  /** 별표를 붙인 예문이 자료에서 빠졌거나 틀림으로 판정되어 저장된 문장이 없을 때, 보관함에 보일 그 문장의 번역과 병음(0.14.0). 글은 of다. refix가 적고, 문장이 돌아오면 지운다 */
  was?: { ko: string; seg?: string[]; read?: string[] } };
/** 변경에 실린 줄 하나(0.14.0). patch: 제외와 되돌리기. 줄을 통째로 쓰지 않고 그 줄의 kind, at, resolved만 바꾼다(flagPatch가 만들고 flagAfter가 입힌다). 저장되는 줄에는 없다 */
export type FlagChange = Flag & { patch?: true };

export type Settings = {
  name?: string;
  /** 과정 ID는 courseOf(pack): `<lang>.<kind>` */
  courses: string[];
  /** 45와 60은 0.12.0부터 */
  minutes: 10 | 20 | 30 | 45 | 60;
  levels: Record<string, number>;
  lastCourse?: string;
  lastBackupAt?: number;
  /** sort: 표현장이 마지막에 쓴 정렬(여덟 가운데 하나, 0.11.0). 모르는 값이면 화면이 'due'로 읽는다 */
  notebook?: { filter: Filter; sort: Sort };
  ai?: { provider?: string; model?: string; key?: string };
  /** 자료 바로 받기(0.5.0)에서 받은 것과 마지막 목록. 형은 feedTypes.ts */
  feed?: FeedState;
  /** 모르는 말의 목록(0.7.0): 손으로 넣었지만 어디에서도 뜻을 찾지 못해 바깥 AI에 물을 말. 항목도 카드도 아니다. off: 글에서 표시만 한 단어를 물을 목록에서 뺀 것(글의 표시는 남는다) */
  asked?: { lang: Lang; word: string; off?: true }[];
  /** 0.9.0 내 조합: [오늘 시작]이 할 부분(평일, 주말). 없으면 모두. 순서는 언제나 복습, 새 단어, 대화나 글 */
  /** minutes(0.14.0): 내 조합으로 시작할 때 복습과 새 단어에 쓸 분. 없으면 하루 시간의 몫 그대로다. 글·대화는 한 편이 단위라 분으로 자르지 않는다 */
  mix?: { weekday: PartId[]; weekend: PartId[]; minutes?: { review?: number; words?: number } };
  /** 새 단어에서 낼 구분(언어마다. 없으면 모두)과, 연습이 마지막에 쓴 대상·종류·양 */
  groups?: Partial<Record<Lang, Group[]>>;
  /** kind에는 0.12.0부터 새 종류와 '섞어서'도 온다. 지금 없는 값이면 화면이 섞어서나 켜 둔 첫 종류로 바꾼다 */
  practice?: { kind: 'recall' | 'flash' | Drill['kind'] | QuizMode; select: Select; size: Round; dir?: FlashDir };
  /** 0.11.0: 설정의 묶음(없으면 보통, prefsOf)과 이름 붙인 조건 */
  prefs?: Prefs; filters?: NamedFilter[];
  /** 쓰지 않는다: 열쇠는 설정이 아니라 제 줄에 있다. 이 칸이 든 옛 모양이 와도 읽는 쪽이 뗀다 */
  secrets?: Secrets;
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
  /** undo: 잘못 선택한 뜻의 판정을 그날 되돌림(0.5.0). 그 줄은 undoes가 가리키는 줄을 없던 것으로 한다. 0.4.0까지의 앱은 이 줄을 건너뛰고 되돌린 판정을 곡선과 '최근에 틀린 것'에 그대로 보인다(카드는 맞다) */
  /** reset: 사용자가 그 말의 기록을 지우고 새로 시작함(0.11.0). 그 뒤의 줄만 지금의 카드를 말한다. 0.10.0까지의 앱은 이 줄을 모른다(등급이 없어 건너뛴다) */
  src: 'review' | 'lookup' | 'tryout' | 'other' | 'practice' | 'undo' | 'drill' | 'reset';
  /** 채점하는 연습의 기록(0.8.0). 이 줄에는 grade가 없다 */
  drill?: DrillLog;
  /** 이 줄이 되돌린 기록의 id */
  undoes?: string;
  /** 연습 판정 때 기한이 된 카드였는지 */
  due?: boolean;
  /** 뜻을 본 날이어서 3을 2로 낮춰 계산했는지 */
  peeked?: boolean;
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
  /** 0.12.0: 판 끝에 다시 낸 문제의 답(일정에 넣지 않는다. 통계의 종류마다의 수에서도 뺀다) */
  retry?: true;
  /** 아는 말 확인의 답(0.13.0). 실제 기억률에 넣지 않는다 */
  probe?: true;
  /** 0.10.0: 채점 규칙의 이름(RULE). 없는 줄은 0.9.0까지의 규칙이다: 읽기와 듣기는 1과 3(다시 들으면 2), 말하기는 1, 2, 3, 쉬움은 없다 */
  rule?: string;
  /** 0.10.0: 답한 방법과 그때의 목표 기억률 */
  how?: How;
  want?: number;
  app: string;
  params: string;
};

export type * from './dayTypes.ts';
export type * from './noteTypes.ts';
export type * from './libraryTypes.ts';
export type * from './readingTypes.ts';
export type * from './feedTypes.ts';
export type * from './fixTypes.ts';
export type * from './studyTypes.ts';
export type * from './prefTypes.ts';
export type * from './quizTypes.ts';
import type { FeedState, Secrets } from './feedTypes.ts';
import type { Fix, LineFix } from './fixTypes.ts';
import type { Merged, NamedFilter, Prefs, Sort } from './prefTypes.ts';
import type { Drill, DrillLog, FlashDir, Group, How, PartId, Round, Select } from './studyTypes.ts';
import type { QuizMode } from './quizTypes.ts';
