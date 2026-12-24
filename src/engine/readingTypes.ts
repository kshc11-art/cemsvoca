// 0.4.0의 창구: 내 글 읽기, 사전, 고치기, 모르는 단어(로드맵 6장 0.4.0). 아직 쓰는 코드가 없다.
// 엔진, 저장과 자료, 화면이 이 형만 보고 서로 기다리지 않고 만든다. 만들어지면 규칙은 DESIGN으로 옮긴다
import type { Card, Changes, Clock, Item, Lang, Mark, Pack, Range, Snapshot, Variant } from './types.ts';
import type { LibEntry } from './libraryTypes.ts';

// ── 글 넣기 ────────────────────────────────────────────────

/** 붙여 넣은 글을 나눈 결과. 600단어를 넘으면 문단 경계에서 여러 편이 된다 */
export type TextPlan = {
  /** 저장할 초안 묶음(kind 'reading', draft, source.type 'pasted'). 줄은 문장 하나, para는 문단 번호 */
  packs: Pack[];
  words: number;
  /** 받지 않은 까닭: 글자가 없음, 너무 짧음(20단어 미만), 영어가 아님, 너무 김(6,000단어 초과) */
  problem?: 'empty' | 'short' | 'not-english' | 'long';
};

/**
 * 글의 문장에서 찾은 것: 만난 항목과 자료실의 여러 단어 표현. 초안 묶음의 Line.spans와 Pack.items가 된다.
 * 단어는 누를 때 항목이 된다. 표현은 넣을 때 밑줄이 그어진다
 */
export type Found = { line: string; r: Range[]; itemId?: string; entry?: LibEntry };

// ── 뜻 찾기 ────────────────────────────────────────────────

/** 공개 사전의 한 낱말. ko는 보여 줄 순서대로. base: 파생형이 가리키는 바탕말 */
export type DictEntry = { key: string; ko: string[]; base?: string };

/** 누른 자리에서 보여 줄 뜻 하나. from: 내 것(묶음과 올라온 항목), 자료실, 사전, 바탕말의 사전 뜻 */
export type Sense = {
  from: 'mine' | 'library' | 'dict' | 'dict-base';
  /** 기본형과 뜻. 표현이면 글에서의 자리 전체 */
  lemma: string;
  ko: string;
  kind: Item['kind'];
  r: Range[];
  itemId?: string;
  entry?: LibEntry;
};

/** 뜻 풍선에 보일 것: 표현이 먼저, 그 아래 단어. 세 개까지 보이고 나머지는 more */
export type Lookup = { word: string; keys: string[]; senses: Sense[]; more: Sense[] };

/** 저장 층이 뜻 찾기에 주는 것. 사전은 앱 파일이고 첫 글자별 조각을 처음 쓸 때 읽는다(통신 없이) */
export type DictStore = {
  /** 열쇠 후보(활용 꼬리를 뗀 것들)로 사전을 찾는다 */
  dict(keys: string[]): Promise<DictEntry[]>;
};

// ── 읽기의 하루 ────────────────────────────────────────────

/** 읽기 단계. READ 시간 재며 읽기, CHUNK 끊어 읽기, AGAIN 다시 읽기(써 보기의 몫) */
export type ReadStage =
  | { sec: 'text'; kind: 'READ'; pack: string }
  | { sec: 'text'; kind: 'CHUNK'; pack: string }
  | { sec: 'tryout'; kind: 'AGAIN'; pack: string };

export type ReadStep =
  /** para: 이어 읽을 문단. secs: 이 글에 이미 쓴 읽기 시간 */
  | { kind: 'read'; pack: Pack; again: boolean; para: number; secs: number; lastWpm: number | null }
  /** 끊어 읽을 문장(최대 3개)과 덩어리의 경계(글자 위치) */
  | { kind: 'chunk'; pack: Pack; line: number; cuts: number[]; index: number; total: number };

export type ReadEvent =
  /** 뜻을 고름: 그 뜻이 항목이 되고 그 문장과 함께 후보가 된다 */
  | { type: 'pick'; line: number; sense: Sense }
  /** 뜻을 직접 넣음. ko가 비면 표시만 남긴다(모르는 단어) */
  | { type: 'gloss'; line: number; r: Range; lemma: string; ko: string }
  /** 다 읽음. activeMs: 화면을 떠난 시간과 뜻을 보던 시간을 뺀 읽기 시간 */
  | { type: 'read'; activeMs: number; para: number }
  /** 끊는 자리를 옮김 */
  | { type: 'cut'; line: number; cuts: number[] }
  | { type: 'next' };

// ── 고치기 ────────────────────────────────────────────────

/** 고친 값 하나. old는 고치기 전의 값(원본 엑셀로 돌려보낼 때 쓴다) */
export type Fixed = { v: string; old: string; at: number };

/** Mark.fix: 뜻, 읽기, 예문(교체 문장 id → 글, 번역, 읽기). 자료를 다시 가져와도 남는다 */
export type Fix = { ko?: Fixed; read?: Fixed; ex?: Record<string, { text?: Fixed; ko?: Fixed; read?: Fixed }> };

export type FixPatch = { ko?: string; read?: string; ex?: { ref: string; text?: string; ko?: string; read?: string } };

/** 고친 것을 모은 한 줄. 원본을 고치는 쪽(비공개 저장소의 library/README.md)에 넘긴다 */
export type FixRow = { id: string; lang: Lang; lemma: string; field: 'ko' | 'read' | 'ex.text' | 'ex.ko' | 'ex.read' | 'ex.removed'; ref?: string; old: string; now: string; at: number };

// ── 모르는 단어 ────────────────────────────────────────────

/** 뜻을 찾지 못해 표시만 한 곳 */
export type Unknown = { lang: Lang; word: string; key: string; packId: string; line: string; sentence: string; r: Range };

export type AnswerPlan = { found: { key: string; word: string; ko: string }[]; missing: string[]; extra: string[] };

// ── 엔진이 내보낼 함수(0.4.0에서 만든다) ───────────────────

export type ReadingEngine = {
  /** 글을 문단, 문장으로 나누고 600단어 이하의 초안 묶음으로 */
  planText(text: string, title: string, s: Snapshot, c: Clock): TextPlan;
  /** 글의 활용형에서 기본형의 열쇠 후보(꼬리 규칙과 불규칙 목록). 앞의 것이 더 그럴듯하다 */
  lemmaKeys(lang: Lang, word: string): string[];
  /** 누른 자리의 앞뒤 5단어에서 여러 단어 표현의 열쇠 후보(긴 것부터) */
  phraseKeys(lang: Lang, text: string, at: number): { key: string; r: Range[] }[];
  /** 만난 항목과 자료실의 표현을 새 글의 문장에서 찾는다(읽을수록 문장이 는다) */
  findInText(pack: Pack, s: Snapshot, phrases: LibEntry[]): Found[];
  /** 누른 자리의 뜻: 내 것 → 자료실 → 사전 → 바탕말의 사전 뜻 */
  lookup(pack: Pack, line: number, at: number, s: Snapshot, lib: LibEntry[], dict: DictEntry[]): Lookup;
  /** 긴 문장(20단어 이상)의 끊는 자리: 쉼표, 접속사, 관계사, 전치사 앞 */
  cutsOf(lang: Lang, text: string): number[];
  /** 글을 지움: 카드가 처음 만난 문장은 교체 문장으로 남긴다 */
  removeText(s: Snapshot, packId: string, c: Clock): Changes;
  /** 뜻, 읽기, 예문을 고침. 항목과 교체 문장을 고치고 Mark.fix에 적는다 */
  fixItem(s: Snapshot, itemId: string, patch: FixPatch, c: Clock): Changes;
  /** 자료를 다시 가져온 후: 적어 둔 고침을 다시 입힌다. 원본이 같은 값이 되었으면 그 고침을 지운다 */
  reapplyFixes(items: Item[], variants: Variant[], marks: Mark[]): { items: Item[]; variants: Variant[]; marks: Mark[] };
  /** 고친 것과 제외한 문장을 모은 줄 */
  fixRows(s: Snapshot): FixRow[];
  /** 모르는 단어의 목록과 바깥 AI에 붙여 넣을 글 */
  unknowns(s: Snapshot): Unknown[];
  askText(list: Unknown[], withSentences: boolean): string;
  /** 붙여 넣은 답을 읽는다: `단어<탭 또는 : 또는 - >뜻` 한 줄에 하나 */
  planAnswer(list: Unknown[], text: string): AnswerPlan;
  /** 답을 넣음: 뜻이 생긴 단어는 항목(by 'asked')과 그날의 후보가 된다 */
  applyAnswer(s: Snapshot, plan: AnswerPlan, c: Clock): Changes;
};

/** 새 카드와 낱말 확인이 그날 어느 덱의 것인지(로드맵 6장 0.4.0의 '하루의 균형') */
export type DeckOfDay = (s: Snapshot, course: string | null, day: number) => string | undefined;

/** 카드의 문장에 든 읽기 표시가 맞는지 등은 화면이 정한다. 엔진은 Card의 방향만 본다 */
export type ReadCard = Card & { dir: 'read' };
