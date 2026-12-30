// 0.11.0의 창구: 설정(묶음과 프리셋), 순서와 씨앗, 조건(빼기, 이름 붙인 선택, 정렬), 말을 고치는 일(태그, 숨김, 합치기, 기본형, 기록 새로).
// 저장, 화면, 도구가 이 형만 보고 서로 기다리지 않고 만든다. 만들어지면 규칙은 DESIGN으로 옮긴다
import type { Card, Changes, Clock, Filter, Lang, LogEntry, Row, Snapshot } from './types.ts';
import type { LibEntry } from './libraryTypes.ts';
import type { Group } from './studyTypes.ts';
import type { QuizKind } from './quizTypes.ts';

// ── 설정 ────────────────────────────────────────────────

/** 프리셋: 간단, 보통(기본. 0.10.0에서 온 사람도 이것), 모두. 보이는 것과 하루의 양만 놓는다(순서, 소리, 글자는 건드리지 않는다) */
export type Preset = 'simple' | 'normal' | 'all';

/**
 * 순서. review: 급한 것부터, 섞어서(그날 낼 것을 급한 순서로 정한 뒤 여덟 화면씩의 칸 안에서 섞는다). practice(연습과 플래시카드 한 판): 급한 것부터, 약한 것부터, 무작위, 넣은 차례.
 * words(새 단어): 덱의 순서, 무작위, 새로 넣은 말 먼저. dir(플래시카드): 단어 → 뜻, 뜻 → 단어, 섞기. sentence(어떤 문장): 가장 오래 안 낸 것, 무작위(바로 전의 문장은 뺀다)
 */
export type Order = {
  review: 'urgent' | 'mixed';
  practice: 'urgent' | 'weak' | 'random' | 'added';
  words: 'deck' | 'random' | 'newest';
  dir: 'toKo' | 'fromKo' | 'mixed';
  sentence: 'oldest' | 'random';
};

/** 소리: 속도(0.7, 0.85, 1, 1.2. 기본은 1: 0.10.0까지의 빠르기)와 지역. auto: 카드가 바뀔 때 저절로 읽기(듣기 화면은 언제나 읽는다) */
export type SoundPrefs = { rate: 0.7 | 0.85 | 1 | 1.2; en: 'US' | 'GB' | 'AU'; zh: 'TW' | 'CN'; auto: boolean };
/** 글자와 모양: 병음(늘, 답을 본 뒤, 숨김), 한자 글꼴, 글자 크기(1 작게, 2, 3 크게), 밝게·어둡게, 강조색 */
export type LookPrefs = { pinyin: 'always' | 'after' | 'hidden'; font: 'kai' | 'sans'; size: 1 | 2 | 3; theme: 'auto' | 'light' | 'dark'; accent: 'green' | 'blue' | 'brown' | 'gray' };
/** 보이는 것. stats, streak, badge는 0.12.0의 화면이 읽는다(값은 지금부터 저장된다) */
/** koFirst(0.13.0, 뜻 바로 보기): 낱말 확인의 앞면에 뜻까지 한 번에 보인다. 기본은 가린다(뜻이 보이면 누구나 '알았다'고 한다) */
export type ShowPrefs = { tags: boolean; stats: 'off' | 'summary' | 'all'; streak: boolean; badge: boolean; koFirst: boolean };

/**
 * 설정의 새 칸(Settings.prefs). 없으면 보통이다(prefsOf가 채운다). preset: 마지막에 누른 프리셋. 그 뒤에 하나씩 바꾼 값은 그대로 저장되고 프리셋을 다시 눌러야 돌아간다.
 * newPerDay: 하루 새 카드(5~40). recentFirst: 연습 한 판에 새로 넣은 말(30일)을 먼저
 */
/**
 * own(0.14.0): kinds를 손으로 바꿔 프리셋의 것과 다르다. 없고 앞 버전의 프리셋이 놓던 목록과 같으면 오늘의 목록을 쓴다(prefs.ts의 KINDS_BEFORE).
 * 연습(0.12.0). kinds: 보일 새 종류(섞어서도 이 가운데서 고른다. 플래시카드, 뜻 떠올리기, 성조, 배열, 빈칸은 언제나 있다). again: 틀린 것을 판 끝에 다시 내는 횟수.
 * auto: 고르기에서 답을 보인 뒤 저절로 넘어가는 초(0이면 끔). hint: 쳐 넣기의 힌트 단추. swipe: 플래시카드를 밀어서 답하기. tones: 병음을 성조까지.
 * skipLow: 쳐 넣기와 받아쓰기에서 빈도가 드묾인 말을 뺀다(섞어서에서는 다른 종류로 묻는다). mixWrong: 한 판에 최근 틀린 것(마지막 답이 틀림)을 다섯마다 하나 섞는다. recentFirst(새로 넣은 말 먼저)와 다르다. options: 보기의 수
 */
export type PracticePrefs = { kinds: QuizKind[]; again: 0 | 1 | 2 | 3; auto: number; hint: boolean; swipe: boolean; tones: boolean; skipLow: boolean; mixWrong: boolean; options: 4 | 5; own?: true };
/** 일일 목표(0.12.0): 구분마다 하루에 새로 확인할 단어의 수. 하루 시간이 여전히 한도다 */
export type GoalPrefs = { on: boolean; n: Partial<Record<Group, number>> };
export type Prefs = { preset: Preset; newPerDay: number; order: Order; recentFirst: boolean; sound: SoundPrefs; look: LookPrefs; show: ShowPrefs; practice: PracticePrefs; goal: GoalPrefs };
/** 한 묶음만 바꿀 때: 묶음 안의 칸도 일부만 줄 수 있다 */
export type PrefsPatch = { newPerDay?: number; recentFirst?: boolean; order?: Partial<Order>; sound?: Partial<SoundPrefs>; look?: Partial<LookPrefs>; show?: Partial<ShowPrefs>; practice?: Partial<PracticePrefs>; goal?: Partial<GoalPrefs> };

// ── 조건과 정렬 ─────────────────────────────────────────

/** 표현장의 정렬 여덟: 기한, 최근, 가나다(중국어는 병음), 넣은 날, 틀린 비율, 맞힌 비율, 복습 횟수, 무작위(seed) */
export type Sort = 'due' | 'recent' | 'alpha' | 'added' | 'missRate' | 'hitRate' | 'reps' | 'random';
/** 이름 붙인 조건('내 선택'). Settings.filters에 여럿 둔다. 표현장, 연습의 대상, 덱의 조건이 함께 쓴다 */
export type NamedFilter = { id: string; name: string; lang?: Lang; filter: Filter; at: number };
/** 말마다의 답한 수(저장 층이 기록에서 세어 Snapshot.tally에 싣는다): n 계산된 답, miss 그 가운데 몰랐음. 없으면 정렬은 카드의 횟수로 어림한다 */
export type Tally = Record<string, { n: number; miss: number }>;

// ── 말을 고치는 일 ──────────────────────────────────────

/** 합치기의 기록(합쳐진 쪽의 Mark.merged). 풀 때 쓴다: 두 말의 그때 카드 */
export type Merged = { into: string; at: number; from: Card[]; kept: Card[] };
/** 못 하는 까닭: file 낱말 파일의 말, pack 대화나 글의 말(기본형은 원본에서 고친다), same 이미 그 기본형, taken 같은 기본형과 뜻의 말이 있다, lang 다른 언어, none 그런 말이 없다 */
export type Refused = { refused: 'file' | 'pack' | 'same' | 'taken' | 'lang' | 'none' };
/** 같은 단어의 모둠(합치기 화면): 기본형의 열쇠가 같은 만난 말 둘 이상(뜻이 여럿인 말, 읽기가 다른 말도 든다) */
export type DupGroup = { key: string; lang: Lang; rows: Row[] };

export type EditEngine = {
  /** 설정을 다 채운 것. prefs가 없으면 보통 */
  prefsOf(settings: Snapshot['settings']): Prefs;
  /** 프리셋을 누름: 그 프리셋의 값으로 모두 놓는다. 하루가 열려 있으면 다음 화면부터 따른다 */
  setPreset(s: Snapshot, preset: Preset, c: Clock): Changes;
  setPrefs(s: Snapshot, patch: PrefsPatch, c: Clock): Changes;
  /** 조건에 이름을 붙여 둔다(같은 이름이면 덮는다), 지운다 */
  saveFilter(s: Snapshot, name: string, filter: Filter, c: Clock, lang?: Lang): Changes;
  dropFilter(s: Snapshot, id: string, c: Clock): Changes;
  /** 씨앗으로 섞기. 같은 씨앗이면 같은 차례다. 엔진은 난수를 직접 쓰지 않는다 */
  shuffled<T>(list: T[], seed: number): T[];
  /** 글자에서 씨앗을(덱의 ID, 그날과 그 말) */
  seedOf(text: string): number;

  /** 태그를 달고 뗀다(여러 말에 한 번에). 태그는 앞뒤 빈칸을 떼고 30자까지, 말 하나에 12개까지 */
  tagItems(s: Snapshot, itemIds: string[], add: string[], remove: string[], c: Clock): Changes;
  /** 쓰인 태그와 그 수(미리 정한 것 TAGS가 앞) */
  tagList(s: Snapshot): { tag: string; n: number }[];
  /**
   * 지우기. 직접 만든 말은 removeWord와 같다(항목, 문장, 카드가 지워진다). 낱말 파일과 대화의 말은 숨긴다(Mark.off): 카드는 쉬는 카드로 남고,
   * 표현장, 덱, 연습, 검색에 나오지 않으며 고친 것의 표에 '지움'으로 나간다. 되살리면(unhide) 카드는 전의 간격 그대로 돌아온다. entry: 아직 만나지 않은 행
   */
  hideWord(s: Snapshot, itemId: string, c: Clock, entry?: LibEntry): Changes;
  unhideWord(s: Snapshot, itemId: string, c: Clock): Changes;
  /** 같은 단어의 모둠들 */
  duplicates(s: Snapshot, recent: LogEntry[], c: Clock): DupGroup[];
  /**
   * 합치기: from을 into로. 방향마다 기억은 더 많이 복습한 쪽이 남고, from의 예문과 북마크·메모·태그가 into로 온다. from은 into의 다른 이름이 된다(aliasOf).
   * 그때의 두 말의 카드를 Mark.merged에 적어 풀 수 있게 한다. 다른 언어끼리는 못 한다
   */
  mergeWords(s: Snapshot, fromId: string, intoId: string, c: Clock): Changes | Refused;
  /** 합치기를 푼다: 두 말의 카드가 합치기 전의 모습으로. 합친 뒤에 into가 복습한 것은 into에 남는다(기록은 그 ID대로다) */
  unmergeWord(s: Snapshot, fromId: string, c: Clock): Changes | Refused;
  /**
   * 기본형 고치기: 직접 만든 말만. 고친 기본형의 새 말을 만들고 옛 말은 그 다른 이름이 되며 카드의 기억이 옮겨 간다(Changes.carried).
   * 낱말 파일과 대화의 말은 받지 않는다(refused: 'file' | 'pack'): 기본형은 원본의 열쇠여서 원본에서 고친다
   */
  renameWord(s: Snapshot, itemId: string, lemma: string, c: Clock, read?: string): Changes | Refused;
  /**
   * 말 하나의 기록을 지우고 새로: 그 말의 카드가 모두 기억 없는 후보로 돌아간다(직접 넣은 후보라 빠지지 않는다). 지난 기록의 줄은 남고 방향마다 '새로' 한 줄(src 'reset')이 더해진다.
   * Changes.restarted에 그 말이 실린다: 저장의 '복습한 카드를 빈 카드로 덮지 않는다'는 검사가 이 이름의 카드만 받는다
   */
  restartWord(s: Snapshot, itemId: string, c: Clock): Changes;
};
