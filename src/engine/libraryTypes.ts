// 자료실, 올린 파일, 덱의 형(자료실과 덱 계획 17.1). 0.2.0에서는 자리만 두고 쓰지 않는다
import type { Filter } from './noteTypes.ts';
import type { Group, Item, Lang, QuizWant, Snapshot } from './types.ts';

/**
 * 값의 출처. source: 공개 목록과 같은 값, calc: 공개 값에서 규칙으로 계산, user: 앱에서 직접 고친 값,
 * guess: 파일에 있으나 근거 목록이 없는 값, ai: 앱이 AI로 추정한 값. 확인된 값은 source, calc, user다
 */
export type AttrBy = 'source' | 'calc' | 'user' | 'guess' | 'ai';

/** 속성 값과 출처. src: 공개 목록 이름, 계산 규칙 이름, 파일 이름, 모델 이름 */
export type AttrValue = { v: string; by: AttrBy; src?: string };

/** 덱에 들어가는 예문. ai: AI가 쓴 예문(화면에 표시) */
export type LibExample = {
  text: string;
  ko?: string;
  ai?: boolean;
  bad?: boolean;
  /** 밋밋한 예문(0.13.0, 자료의 판정): 처음 묻는 문장으로 고르지 않는다. 순서와 문장의 ID는 그대로다 */
  dull?: true;
  /** 글은 좋지만 그 말이 이 행과 다른 뜻이나 품사로 쓰인 예문(0.13.0): 그 말의 문장이 되지 않는다(카드, 빈칸, 보기, 첫 만남). 파일에서는 언제나 bad와 함께 온다(0.12.0도 그 문장을 쓰지 않게). 낱말 확인의 '다른 예문' 아래에만 번역과 함께 보인다 */
  other?: true;
  /** other인 예문에서 그 말의 실제 뜻(예: '동사: 반박하다'). 예문 옆에 보인다 */
  otherKo?: string;
  /** 교재의 문장을 이 말의 예문으로 붙인 것(0.14.0, 도구의 matchSentences). ref는 교재 문장의 ID. 비공개 저장소의 파일에만 있다 */
  tb?: true;
  ref?: string;
  /** 예문 속 기본형의 자리. 없으면 엔진이 찾는다 */
  at?: [number, number];
  /** 중국어 예문의 단어 나눔과 단어마다의 병음(0.4.0). seg를 이으면 text이고 문장부호의 병음은 빈 글자다 */
  seg?: string[];
  read?: string[];
};

/** not: 빼는 토막(예: `tw:other`). sure: 확인된 값(AttrBy의 source, calc, user)만 조건에 맞는 것으로 본다 */
/** 0.11.0: tags 그 태그가 달린 행만(태그는 Mark에 있어 저장 층이 표시와 맞춘다). 숨긴 말(Mark.off)의 행은 어느 덱에도, 검색에도, 수에도 들지 않는다 */
export type DeckQuery = { lang: Lang; sheet?: string[]; kind?: Item['kind'][]; attrs?: Record<string, string[]>; upload?: string[]; not?: string[]; sure?: boolean; tags?: string[] };

export type Deck = {
  id: string;
  name: string;
  kind: 'packs' | 'words' | 'filter';
  on: boolean;
  order: number;
  createdDay: number;
  /** packs */
  course?: string;
  packIds?: string[];
  /** words. sort의 문자열은 속성 이름 */
  query?: DeckQuery;
  sort?: ('file' | string)[];
  /** 0.13.0: 목록(아는 단어 먼저 빼기)에서 모른다고 누른 행의 ID, 누른 차례. 새 단어가 이 말들을 가장 먼저 가져온다(저장 층이 읽어 주는 행의 맨 앞에 싣는다). 만난 말은 건너뛴다 */
  first?: string[];
  /**
   * 0.11.0: sort가 ['random']이면 행마다의 씨앗 `seedOf(`${seed}:${id}`)`가 작은 차례(같으면 id 순). 행 하나가 빠지거나 들어와도 다른 행의 차례는 그대로다.
   * picked: 무작위로 뽑아 고정한 덱(5~200). 덱을 만들 때 그 차례의 앞 pick개의 id를 넣는다. 이 덱은 이 행들만, 이 차례로 낸다(지워졌거나 없어진 행은 빠진다)
   */
  seed?: number; pick?: number; picked?: string[];
  targetDay?: number;
  /** 낱말 덱의 카드 방향. 없으면 영어 read, 중국어 listen */
  dir?: 'listen' | 'read';
  /** filter */
  filter?: Filter;
};

/** 올린 파일의 한 행 */
export type LibEntry = {
  id: string;
  rev: number;
  lang: Lang;
  kind: Item['kind'];
  lemma: string;
  /** 정리한 기본형: 사전 찾기와 맞추기에 쓴다 */
  key: string;
  read?: string;
  ko: string;
  pos?: string;
  note?: string;
  /** 값. 출처는 by에 값마다 있고, 없으면 Upload.sheets의 cols에 있는 열의 출처다 */
  attrs: Record<string, string>;
  by?: Record<string, AttrBy>;
  extra?: Record<string, string>;
  /** 쓸 수 있는 예문만 담는다. 비어 있으면 덱에 들어가지 않고 사전으로만 쓴다 */
  ex: LibExample[];
  /** 덱의 조건 검색에 쓰는 토막: `hsk:4`, `kind:expr`, `use:deck`, `tw:other`. 확인된 값은 `cefr:B2`와 `cefr!:B2` 둘 다 */
  tags: string[];
  /** 뜻 번호(1부터). 2 이상은 같은 기본형의 다른 뜻 */
  sense?: number;
  /** 뜻을 사전으로 확인하지 못함: 답 화면에 표시 */
  check?: boolean;
  /** 빈도 값(영어 Zipf, 중국어 대만 말뭉치 빈도). 같은 우선순위 안의 순서 */
  z?: number;
  /** 정리본에서 온 행. 엑셀로 다시 올린 같은 ID의 행이 덮지 못한다 */
  clean?: boolean;
  /** 내용의 확인값(엔진의 sumOf). 다시 올릴 때 같은지 바뀌었는지를 가린다 */
  sum?: string;
  upload: string;
  /** 파일 안 순서 */
  n: number;
};

/** 속성 이름 → 화면 이름과 값의 순서, 출처 이름 */
export type AttrLabels = Record<string, { label: string; values: string[]; src?: string }>;

export type Upload = {
  id: string;
  name: string;
  bytes: number;
  sha256: string;
  at: number;
  lang: Lang;
  region?: 'TW' | 'CN';
  /** 정리본이 준 속성의 화면 이름과 값의 순서. 덱의 순서와 필터의 표시에 쓴다 */
  attrs?: AttrLabels;
  /** 0.11.0: 태그가 적힌 행의 id → 적힌 글(extra.tags). 저장 층이 파일을 받을 때 적는다: 만나지 않은 행의 태그를 엔진이 이것으로 안다(taggedRow) */
  tagged?: Record<string, string>;
  /** 지금 자료실에 있는 행의 수. 저장하지 않고 Snapshot을 읽을 때 저장 층이 센다. sheets의 rows는 파일의 줄 수다 */
  stored?: number;
  sheets: { name: string; kind: string; rows: number; cols: Record<string, { to: string; by: AttrBy; src?: string }> }[];
};

// ── 0.3.0의 창구(자료실과 덱 계획 3장). 엔진, 저장, 화면이 이 형만 보고 따로 만든다 ──

export type Table = { name: string; rows: string[][] };

export type ColumnUse = 'id' | 'lemma' | 'read' | 'ko' | 'ex' | 'exKo' | 'attr' | 'extra' | 'star' | 'tags' | 'ignore';

export type Recognized = {
  sheet: string;
  kind: 'word' | 'phrase' | 'pattern' | 'zh' | 'skip';
  /** 0부터 센 머리글 줄 */
  headerRow: number;
  cols: { name: string; to: ColumnUse; key?: string }[];
};

export type UploadProblem = 'no-lemma' | 'no-meaning' | 'duplicate-key' | 'too-long' | 'error-value' | 'frame-example' | 'placeholder-example' | 'fragment-example' | 'example-without-word' | 'no-example' | 'in-clean';

export type UploadPlan = {
  entries: LibEntry[];
  upload: Upload;
  /** 다시 올린 파일에서 없어진 행 */
  removed: string[];
  counts: { rows: number; added: number; changed: number; same: number; skipped: number; deckable: number };
  problems: { sheet: string; row: number; kind: UploadProblem }[];
};

/** 정리본 파일(.cemslib): gzip으로 누른 JSON 하나 */
export type LibFile = {
  format: 'cems-lib-1';
  lang: Lang;
  name: string;
  madeAt: string;
  attrs: AttrLabels;
  /** 0.11.0: 원본에서 다른 행에 합쳐 없앤 행: 없앤 행의 id → 합친 행의 id. 저장 층이 만난 말의 카드를 합친 행의 말로 옮긴다. 0.10.0까지의 앱은 이 칸을 모르고 지나친다 */
  merged?: Record<string, string>;
  entries: Omit<LibEntry, 'upload' | 'n' | 'clean' | 'sum'>[];
};

export type DeckStatus = {
  total: number;
  unseen: number;
  /** 확인했고 카드가 없음 */
  known: number;
  waiting: number;
  cards: number;
  held: number;
  /** 카드나 후보이지만 문장을 제외했거나 자료에서 빠져 물을 문장이 없음 */
  empty: number;
  /** 조건에 맞지만 쓸 예문이 없어 덱에 들어가지 않은 수 */
  noExample: number;
  /** 오늘의 새 카드 몫과 덱이 쓰는 복습 시간(초) */
  quota: number;
  reviewSecs: number;
  finishDay: number | null;
  lateDays: number;
};

/** 자료실에 이미 있는 행의 요약. 다시 올릴 때 엔진이 같음, 바뀜, 없어짐을 가리는 데 쓴다 */
export type Known = { rev: number; clean: boolean; sum?: string; upload?: string };

/** 저장 층이 자료실에 대해 하는 일 전부. 화면과 엔진은 library 저장소를 직접 읽지 않는다 */
export type LibraryStore = {
  readTable(bytes: Uint8Array, fileName: string): Promise<Table[]>;
  readLibFile(bytes: Uint8Array): Promise<LibFile>;
  /** 이미 있는 행의 id → rev, 정리본 여부, 내용의 확인값, 올린 파일의 id */
  known(lang: Lang): Promise<Record<string, Known>>;
  /** 언어가 둘인 파일은 계획이 둘이다. 함께 저장되거나 전혀 저장되지 않는다 */
  save(...plans: UploadPlan[]): Promise<void>;
  saveLibFile(file: LibFile, bytes: number, sha256: string, at: number): Promise<{ added: number; changed: number; same: number }>;
  /** 기본형 열쇠(여러 후보)로 찾기. 열쇠의 수에 한도가 없다(글 한 편의 phraseKeysOf, 단어 넣기의 200줄) */
  lookup(lang: Lang, keys: string[]): Promise<LibEntry[]>;
  search(lang: Lang | null, q: string, limit: number): Promise<LibEntry[]>;
  /**
   * 예문 보관함(sentenceBank의 extra)에 넣을 행(0.14.0): 아직 만나지 않은 말 가운데, 쓸 예문의 글이나 번역이나 병음에 q가 든 것. 맞는 규칙은 보관함과 같고(lineFinder) 짧은 문장이 먼저이며 limit은 행의 수다.
   * 고침을 입혀 준다. 숨긴 말, 쓰지 않는 예문, 제외한 문장은 보지 않는다. q가 비어 있으면 빈 목록이되 그 언어의 문장을 미리 읽어 둔다(보관함을 열 때 부른다)
   */
  searchLines(lang: Lang, q: string, limit: number): Promise<LibEntry[]>;
  /** 덱의 조건에 맞는 행의 id, 열쇠, 급수(순서대로. 급수는 Filter.exam의 모양 'tocfl:L1', 없으면 ''), 쓸 예문이 없어 빠진 수 */
  members(deck: Deck): Promise<{ ids: string[]; keys: string[]; levels: string[]; noExample: number }>;
  entries(ids: string[]): Promise<LibEntry[]>;
  /**
   * 플래시카드에 쓸, 아직 만나지 않은 단어의 행(flashWant가 준 조건. null이면 빈 목록): 쓸 예문이 있는 것을 덱의 순서로, 덱이 없으면 우선순위로 want.n개까지, 고침을 입혀.
   * 읽기만 한다. 어느 것이 만나지 않은 것인지는 덱의 새 단어와 같은 규칙(nextUnseen)이다
   */
  flashRows(s: Snapshot, want: { query: DeckQuery; deck: string | null; n: number; group?: Group[] } | null): Promise<LibEntry[]>;
  /** 위와 같은 조건과 규칙으로 센 수(n과 상관없이 모두). 화면이 열릴 때 구분마다 부른다: 행을 읽지 않는다 */
  flashCount(s: Snapshot, want: { query: DeckQuery; deck: string | null; n: number; group?: Group[] } | null): Promise<number>;
  /**
   * 오답 보기의 재료(0.12.0, quizWant가 준 것. null이면 빈 목록): 품사마다(group이 있으면 구분과 품사의 짝마다) n개까지, 고침을 입혀.
   * levels는 토막의 모양('cefr:B1')이고 앞의 급수부터 채우며, 모자라면 그 언어의 나머지 행에서. pos의 ''는 품사가 없는 행이다. 숨긴 말과 다른 말로 합쳐진 말의 행은 내지 않는다.
   * 씨앗이 같으면 같은 행, 같은 차례다. 뜻이 정답과 겹치는지는 보지 않는다
   */
  quizRows(s: Snapshot, want: QuizWant | null, seed: number): Promise<LibEntry[]>;
  /**
   * 답 화면의 비슷한 말·반대말·격식의 짝의 뜻을, 하루나 한 판의 단어들에 대해 한 번에 찾는다: 항목의 ID → 짝의 글자 → 뜻(고친 것).
   * usesOf(item, lang, (t) => got[item.id]?.[t])로 넘긴다. 같은 글자의 뜻이 여럿이면 어느 것인지 아는 때만 준다(서로 짝으로 적었거나, 비슷한 말인데 뜻이 겹치는 것이 하나). 모르면 뺀다
   */
  partnersOf(items: Pick<Item, 'id' | 'lang' | 'lemma' | 'ko' | 'kind' | 'extra' | 'attrs'>[]): Promise<Record<string, Record<string, string>>>;
  /** 언어와 구분마다, 쓸 예문이 있는 행의 수(Snapshot.groups). 낱말 파일이 없으면 undefined */
  groups(): Promise<Snapshot['groups']>;
  /** 물은 단어 가운데 중국어의 글자가 하나라도 든 행 모두(mainlandReads에 넘긴다: 읽기마다의 수를 세므로 일부만 주면 안 된다). 읽기는 고친 것 */
  readingsOf(asked: { lang: Lang; word: string }[]): Promise<{ lemma: string; read?: string; extra?: Record<string, string> }[]>;
  /** 값이 있는 속성과 값별 수 */
  facets(q: DeckQuery): Promise<Record<string, Record<string, { all: number; sure: number }>>>;
  uploads(): Promise<Upload[]>;
  removeUpload(id: string): Promise<void>;
};
