// 고치기(0.6.0)의 창구(로드맵 6장 0.6.0). 저장, 화면, 도구가 이 형만 보고 서로 기다리지 않고 만든다. 만들어지면 규칙은 DESIGN으로 옮긴다.
// 참은 한 곳이다: 자료가 말하는 것은 자료실의 행과 묶음 파일, 사용자가 고친 것은 Mark.fix(항목)와 Flag.fix(문장).
// 저장된 항목과 문장은 언제나 '자료 + 고침'이고, 그것을 만드는 함수는 fixEntry(자료실)와 fixPack(대화) 둘뿐이다
import type { Card, Changes, Clock, Flag, Lang, Mark, Pack, Snapshot, Variant } from './types.ts';
import type { LibEntry } from './libraryTypes.ts';

/**
 * 고친 값 하나. v는 사용자의 값, old는 그때 자료가 말하던 값(엑셀로 돌려보낼 때와 새 자료를 견줄 때 쓴다).
 * changed: 새 자료가 old와도 v와도 다르게 바뀌었다(사용자의 값이 이기고 old는 새 자료의 값이 된다). gone: 그 항목이나 예문이 지금 자료에 없다
 */
export type Fixed = { v: string; old: string; at: number; changed?: true; gone?: true };

/** Mark.fix: 항목의 뜻과 읽기. '대만에서 쓰지 않는 말'은 고침이 아니라 속성이다(Mark.attrs.tw = other, 사용자의 값) */
export type Fix = { ko?: Fixed; read?: Fixed };

/** Flag.fix: 문장 하나의 글, 번역, 읽기. 읽기는 조각마다의 읽기를 엑셀의 모양으로 이은 것(readJoin, readSplit: 조각은 빈칸으로 나누고 조각 안의 빈칸은 `_`. 조각의 수는 그대로다). 대화의 줄은 글을 고치지 않는다 */
export type LineFix = { text?: Fixed; ko?: Fixed; read?: Fixed };

/** 사용자가 한 항목과 그 문장들에 대해 말한 것 전부. 저장 층이 표시 한 줄과 그 항목의 문장들의 Flag를 모아 준다 */
export type Own = { mark?: Mark; flags: Flag[] };

export type FixPatch = { ko?: string; read?: string; /** 대만에서 쓰지 않는 말. 참이면 속성을 적고 그 말의 카드를 쉬게 한다 */ tw?: boolean };
export type LinePatch = { text?: string; ko?: string; read?: string[] };

/** 고친 것 목록의 한 줄(화면)이자 내보내는 표의 한 줄. ref는 문장의 id(예문 `v:<항목>:<번호>`, 대화의 줄 `<묶음>/<줄>`) */
export type FixRow = {
  id: string;
  lang: Lang;
  lemma: string;
  field: 'ko' | 'read' | 'tw' | 'ex.text' | 'ex.ko' | 'ex.read' | 'ex.removed';
  ref?: string;
  old: string;
  now: string;
  at: number;
  changed?: true;
  gone?: true;
};

export type FixEngine = {
  /**
   * 자료실의 행에 사용자의 고침을 입힌 것. 앱이 쓰는 행은 모두 이것을 거친다: 올라올 때(promote의 입력), 덱의 다음 낱말, 뜻 찾기, 검색 결과.
   * 입힌 값은 고침의 v이고, 자료의 값이 v와 같으면 그대로다. 행의 예문 가운데 제외한 것(Flag)은 bad로 표시하지 않는다: 제외는 buildIndex가 본다
   */
  fixEntry(e: LibEntry, own: Own): LibEntry;
  /** 대화 묶음에 고침을 입힌 것(항목의 뜻과 읽기, 줄의 글·번역·읽기). 묶음을 가져올 때 저장 층이 부른다. 붙여 넣은 글에는 쓰지 않는다 */
  fixPack(pack: Pack, marks: Mark[], flags: Flag[]): Pack;
  /**
   * 새 자료가 왔을 때 고침의 상태를 정한다(로드맵의 표 네 줄): 자료의 값이 v와 같으면 그 고침을 지우고, old와 다르면 old를 새 값으로 바꾸고 changed,
   * 행이 없으면(e가 undefined) gone. 바뀐 것이 없으면 넘겨받은 것을 그대로 돌려준다. 저장 층은 돌려받은 표시와 Flag를 같은 저장에 넣는다.
   * 문장의 Flag는 자료가 말하는 그 문장(Flag.of)으로 새 자료에서 찾아 sentenceRef를 그 자리로 옮겨 돌려준다(넘겨준 것과 같은 순서다: 열쇠가 바뀐 줄은 저장 층이 옛 열쇠를 지운다).
   * 없어진 문장의 Flag는 어떤 예문도 갖지 못하는 열쇠(`v:<항목>:gone-<n>`)로 옮긴다. 자료가 스스로 대만에서 쓰지 않는 말이라고 하면 Mark.attrs.tw를 지운다
   */
  refix(e: LibEntry | undefined, own: Own): Own;
  /** 대화 묶음의 새 판이 왔을 때 같은 일. 바뀐 표시와 Flag만 돌려준다 */
  refixPack(pack: Pack, marks: Mark[], flags: Flag[]): { marks: Mark[]; flags: Flag[] };
  /** 항목의 뜻·읽기를 고치거나 '대만에서 쓰지 않는 말'로 적는다. 고침을 적고(Mark) 같은 값을 항목에 쓴다(자료실의 항목은 items, 대화의 항목은 그 묶음). 아직 올라오지 않은 자료실의 행이면 고침만 적는다(entry를 준다) */
  fixItem(s: Snapshot, itemId: string, patch: FixPatch, c: Clock, entry?: LibEntry): Changes;
  /** 문장의 글·번역·읽기를 고친다. 고침을 적고(Flag) 같은 값을 예문(variants)이나 대화의 줄(packs)에 쓴다. 글을 고치면 항목의 자리(r)를 다시 찾고, 찾지 못하면 고치지 않는다(빈 변경) */
  fixLine(s: Snapshot, sentenceRef: string, patch: LinePatch, c: Clock): Changes;
  /** 고침 하나를 버린다: 자료의 값(old)으로 되돌리고 그 칸의 고침을 지운다 */
  unfix(s: Snapshot, target: { itemId: string; field: keyof Fix } | { sentenceRef: string; field: keyof LineFix }, c: Clock): Changes;
  /** 고친 것과 제외한 문장을 모은 줄(목록과 내보내기) */
  fixRows(s: Snapshot): FixRow[];
  /** 내보내는 표(CSV, 첫 줄은 칸의 이름: id, lang, lemma, field, ref, old, now, date). 도구가 이 표를 엑셀 원본에 넣는다 */
  fixCsv(rows: FixRow[], tz: number): string;
  /**
   * 새 자료에서 예문이 바뀔 때 넣을 것, 지울 것, 따라가야 하는 카드. old는 그 항목의 저장된 문장 전부, next는 새 예문(고침을 입힌 것), cards는 그 항목의 카드.
   * 같은 글이면 같은 문장이다(자리가 옮겨 가도 카드의 srcRef가 따라간다). 새 자료에 없는 문장은 지우되 카드가 처음 만난 문장과,
   * 제외하지 않은 문장이 하나도 남지 않을 때의 전의 문장은 남긴다. 남기는 문장의 ID가 차지됐으면 `v:<항목>:kept-<n>`으로 옮긴다. 지운 글에서 남긴 문장은 remove에 들지 않는다
   */
  keepSentences(old: Variant[], next: Variant[], flags: Flag[], cards: Card[]): { put: Variant[]; remove: string[]; cards: Card[] };
  /** 조각마다의 읽기를 한 줄로, 그리고 되돌리기(엑셀의 모양). 앱, 내보내는 표, 도구가 이 둘만 쓴다 */
  readJoin(read: string[] | undefined): string;
  readSplit(v: string): string[];
  /**
   * 쓰던 글의 옮김(하루를 시작할 때 한 번, 두 번 해도 같다): 붙여 넣은 글이 들고 있던 항목의 사본 가운데 사전·직접 넣은 뜻과 카드나 표시가 있는 것은 items로 옮기고,
   * 나머지는 버리고, 글의 items를 비운다
   */
  tidyTexts(s: Snapshot): Changes;
};
