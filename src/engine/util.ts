import type { Card, CardKey, Changes, DayRecord, Flag, FlagChange, Group, Item, LibExample, Mark, Pack, PackProgress, Stage, Snapshot } from './types.ts';

/** 엔진이 스스로 만든 상태에서 꺼내는 값. 없으면 상태가 깨진 것이다 */
export function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error('하던 자리의 내용이 맞지 않음');
  return v;
}

export const cardKey = (k: CardKey): string => `${k.itemId}|${k.dir}`;
export const keyOf = (itemId: string, dir: CardKey['dir']): string => `${itemId}|${dir}`;
/** 북마크나 메모가 있는 항목 */
export const notedIn = (marks: Mark[]): string[] => marks.filter((m) => m.star || m.note).map((m) => m.itemId);
export const lineRef = (packId: string, lineId: string): string => `${packId}/${lineId}`;

/**
 * 문장의 제외와 되돌리기. 하루, 연습, 문제, 낱말 확인, 표현장이 모두 이것으로 만든다. 한 줄(Flag)에는 사용자가 고친 것(fix, of)과 별표가 함께 있으므로 줄을 통째로 쓰지 않는다:
 * 바꿀 칸(kind, at, resolved)만 보내고(patch), 입히는 것은 flagAfter 하나다. 하루나 판을 시작한 뒤에 고치거나 별표를 붙였어도 잃지 않는다. of는 줄이 없을 때만 적힌다
 */
export const flagPatch = (sentenceRef: string, resolved: boolean, { kind, at, of }: { kind: string; at: number; of?: string }): FlagChange =>
  ({ sentenceRef, at, kind, resolved, ...(of !== undefined && { of }), patch: true });
/** 변경의 줄을 있던 줄에 입힌 것. 저장 층, 화면의 사본, 변경을 하나로 모을 때(있던 것도 patch면 patch로 남는다)가 함께 쓴다 */
export function flagAfter(old: FlagChange | undefined, next: FlagChange): FlagChange {
  if (!next.patch || !old) return next;
  return { ...old, at: next.at, kind: next.kind, resolved: next.resolved, ...(old.of === undefined && next.of !== undefined && { of: next.of }) };
}
/** 별표를 붙인 예문이 자료에서 빠지거나 쓰지 않는 문장이 될 때 그 줄에 적어 두는 것(Flag.was) */
export const wasOf = (x: Pick<LibExample, 'ko' | 'seg' | 'read'>): NonNullable<Flag['was']> => ({ ko: x.ko ?? '', ...(x.seg && { seg: x.seg }), ...(x.read && { read: x.read }) });
/** 저장하는 모양 */
export const flagRow = ({ patch: _patch, ...row }: FlagChange): Flag => row;

/**
 * 문장의 ID가 무엇의 것인지 정하는 한 곳. 자료실의 예문 `v:<행의 ID>:<n>`(n은 자리, 또는 자리를 잃은 `kept-<n>`·`gone-<n>`),
 * 지운 글에서 남긴 문장 `v:<글>/<줄>:<항목>`, 그 밖(묶음의 줄 `<묶음>/<줄>`, 묶음이 준 교체 문장).
 * 행의 ID에는 빗금이 있을 수 있어(24/7) 빗금이나 쌍점으로 어림하지 않는다
 */
export function sentenceId(ref: string): { kind: 'example'; item: string; n: string } | { kind: 'own'; item: string } | { kind: 'kept'; line: string; item: string } | { kind: 'other' } {
  const ex = /^v:((?:en|zh):.+:u[wpg]\d+):(\d+|(?:gone|kept)-\d+)$/.exec(ref);
  if (ex) return { kind: 'example', item: ex[1]!, n: ex[2]! };
  // 사용자가 더했거나 받은 답에서 온 문장(0.7.0): 원본이 없다. 새 자료가 건드리지 않고 고친 것의 표에 나가지 않는다
  // ID는 `own:<항목>:<n>`이다. `v:`로 시작하면 안 된다: 0.5.1은 낱말 파일을 받을 때 `v:<행>:…` 가운데 파일에 없는 것을 지운다(되돌린 앱이나 옛 앱에 넣은 백업에서 사용자의 문장이 사라진다)
  const own = /^own:(.+):\d+$/.exec(ref);
  if (own) return { kind: 'own', item: own[1]! };
  const kept = /^v:([^:/]+\/[^:/]+):(.+)$/.exec(ref);
  return kept ? { kind: 'kept', line: kept[1]!, item: kept[2]! } : { kind: 'other' };
}

/**
 * 대화 묶음이 정의하는 항목(참은 묶음이다). 두 묶음이 같은 ID를 정의하면 판(rev)이 높은 쪽, 같으면 앞의 묶음의 것이다.
 * 붙여 넣은 글은 항목을 들지 않는다(0.6.0)
 */
export function packItems(packs: Pack[]): Map<string, Item & { lang: Pack['lang'] }> {
  const out = new Map<string, Item & { lang: Pack['lang'] }>();
  for (const p of packs) {
    if (p.source.type === 'pasted') continue;
    for (const it of p.items) {
      const old = out.get(it.id);
      if (!old || it.rev > old.rev) out.set(it.id, { ...it, lang: it.lang ?? p.lang });
    }
  }
  return out;
}

/** 묶음이 정의하는 항목: 대화는 묶음의 items, 붙여 넣은 글은 없다(옛 사본이 남아 있어도 읽지 않는다) */
export const ownItems = (p: Pack): Item[] => (p.source.type === 'pasted' ? [] : p.items);
/** 묶음에서 만나는 항목의 ID: 대화는 정의한 항목, 글은 줄에 걸린 자리의 ID(누르지 않은 밑줄은 항목이 아니므로 쓰는 쪽이 항목인지 본다) */
export const metIds = (p: Pack): string[] => (p.source.type === 'pasted' ? [...new Set(p.lines.flatMap((l) => l.spans.map((sp) => sp.item)))] : p.items.map((it) => it.id));

/** 다른 항목으로 합쳐진 항목이 가리키는 곳. 스스로를 가리키는 것(잘못된 기록)은 합쳐지지 않은 것으로 읽는다 */
export const aliasId = (it: Pick<Item, 'id' | 'aliasOf'> | undefined): string | undefined => (it?.aliasOf && it.aliasOf !== it.id ? it.aliasOf : undefined);

/** 글이나 대화의 줄에서 뜻을 찾아봐 생긴 카드인지. 덱의 낱말 확인과 '복습에 넣기'가 만든 것(pinned, 문장이 예문 `v:`)은 아니다 */
export const fromText = (card: Pick<Card, 'pinned' | 'srcRef'>): boolean => card.pinned !== true && card.srcRef !== undefined && !card.srcRef.startsWith('v:') && !card.srcRef.startsWith('own:');

/**
 * 복습한 카드(s가 있음)는 되살릴 수 없는 기록이다(10장). 지워도 되는 때는 같은 변경이 그 기억을 다른 카드로 옮길 때뿐이다:
 * carried에 적혀 있고, 옮겨 갈 카드가 이 변경에 기억과 함께 들어 있거나 이미 기억을 가진 채 저장되어 있으며, 그 복습 횟수가 지우는 카드보다 적지 않다.
 * 그렇지 않은 지움은 removedCards에서 빼고, 기억 있는 카드를 기억 없는 카드로 덮는 것은 cards에서 빼고(카드는 남는다) 그 열쇠를 돌려준다. 저장 층과 화면의 사본, 엔진이 모두 이것을 거친다
 */
/** 사용자가 직접 만든 항목의 id(뜻을 적어 넣은 단어, 받은 답으로 만든 단어): `<언어>:<열쇠>:m<시각>` */
export const OWN_ID = /:m[0-9a-z]+$/;

export function guardRemovals(stored: (key: string) => Card | undefined, ch: Pick<Changes, 'cards' | 'removedCards' | 'carried' | 'erased' | 'removedItems' | 'restarted'>): string[] {
  const struck: string[] = [];
  const gone = new Set(ch.removedCards.map(cardKey));
  // 사용자가 기록을 지우고 새로 시작한 말(restartWord, 0.11.0)의 카드는 기억 없는 카드가 되어도 된다. 저장 층의 '빈 카드로 덮지 않는다'도 같은 이름을 본다
  const coming = new Map(ch.cards.map((c) => [cardKey(c), c]));
  const ok = (k: CardKey): boolean => {
    if (stored(cardKey(k))?.s === undefined && coming.get(cardKey(k))?.s === undefined) return true;
    // 한 번도 복습하지 않은 카드(0.13.0: 낱말 확인이 짐작한 안정도로 만든 어려움과 아는 말 확인)는 잃을 기억이 없다
    if (stored(cardKey(k))?.reps === 0 && !coming.has(cardKey(k))) return true;
    // 같은 열쇠를 넣으면서 지우는 변경은 저장 순서에 따라 카드를 잃는다
    if (coming.has(cardKey(k))) return false;
    // 사용자가 이름으로 지운, 직접 만든 단어(removeWord): 같은 변경이 그 항목도 지우고, id가 직접 만든 것의 모양(`:m…`)일 때만. 다른 길은 이 표시를 쓰지 않는다
    if (ch.erased?.includes(k.itemId) && ch.removedItems?.includes(k.itemId) && OWN_ID.test(k.itemId)) return true;
    const to = ch.carried?.find((x) => cardKey(x.from) === cardKey(k))?.to;
    if (!to) return false;
    const target = coming.get(cardKey(to)) ?? (gone.has(cardKey(to)) ? undefined : stored(cardKey(to)));
    // 이어받는 쪽이 복습을 덜 했으면 기억을 잃는 것이다
    return target?.s !== undefined && target.reps >= (stored(cardKey(k))?.reps ?? 0);
  };
  const kept = ch.removedCards.filter((k) => ok(k) || (struck.push(cardKey(k)), false));
  if (struck.length) ch.removedCards = kept;
  // 기억이 있는 카드를 기억 없는 카드로 덮는 것도 같은 잃음이다(하루가 싣지 않은 카드 위에 새 후보를 쓰는 일)
  const blank = ch.cards.filter((c) => c.s === undefined && stored(cardKey(c))?.s !== undefined && !ch.restarted?.includes(c.itemId));
  if (blank.length) {
    ch.cards = ch.cards.filter((c) => !blank.includes(c));
    struck.push(...blank.map(cardKey));
  }
  return struck;
}

/** 과정: 언어와 묶음 종류의 조합 */
export const courseOf = (p: Pick<Pack, 'lang' | 'kind'>): string => `${p.lang}.${p.kind}`;

export function newProgress(packId: string): PackProgress {
  return { packId, status: 'new', step: 'D1', days: 0, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {} };
}

const LABEL = { D1: '처음 듣기', D2: '줄 보기', D3: '줄 따라 말하기', D4: '다시 듣기', D5: '이어 따라 말하기', R1: '역할 말하기', R2: '역할 말하기', NOW: '새 상황', READ: '읽기', CHUNK: '끊어 읽기' };

export function stepLabel(step: PackProgress['step']): string | null {
  return step === 'END' ? null : LABEL[step];
}

export function stageLabel(stage: Stage, pack: Pack): string {
  if (stage.sec === 'text') return LABEL[stage.kind];
  if (stage.kind === 'role') return LABEL.R1;
  if (stage.kind === 'again') return '다시 읽기';
  const t = (pack.tryouts ?? []).find((x) => x.id === stage.tryout);
  return t && t.when !== 'now' ? '지연 확인' : LABEL.NOW;
}

/** 같은 키는 마지막 값만 남긴다 */
export function lastByKey<T>(list: T[], key: (x: T) => string): T[] {
  const m = new Map<string, T>();
  for (const x of list) m.set(key(x), x);
  return [...m.values()];
}

/** 그날 그 덱이 한 것(0.9.0). 덱마다 적지 않은 기록(0.8.0까지)은 그날의 덱 하나로 읽는다. 그 덱을 하지 않은 날이면 undefined */
export const deckDay = (r: DayRecord, deckId: string): { checked: number; deckNew: number; by?: Partial<Record<Group, number>> } | undefined =>
  r.byDeck ? r.byDeck[deckId] : r.words === deckId ? { checked: r.checked ?? 0, deckNew: r.deckNew ?? 0 } : undefined;

/**
 * 그 변경으로 스스로는 더 묻지 않게 된 말(0.11.0): 다른 말로 합쳐졌거나 기본형을 고쳐 새 말이 된 것(다른 이름이 됨, 카드가 옮겨 감), 숨긴 것.
 * 열려 있는 하루, 연습, 플래시카드가 접을 때 이 말의 남은 화면과 장을 뺀다: 뒤의 답이 옛 ID의 카드나 기록을 만들지 않는다
 */
export function leftIds(ch: Pick<Changes, 'items' | 'carried' | 'marks'>): Set<string> {
  return new Set([...(ch.items ?? []).filter((it) => aliasId(it)).map((it) => it.id), ...(ch.carried ?? []).map((x) => x.from.itemId), ...ch.marks.filter((m) => m.off).map((m) => m.itemId)]);
}

/** 파일이 적어 온 태그(엑셀의 태그 열, `extra.tags`: 쉼표로 이은 글) */
export const fileTags = (item: Pick<Item, 'extra'> | undefined): string[] => [...new Set((item?.extra?.tags ?? '').split(/[,，]/).map((t) => t.trim()).filter(Boolean))];
/**
 * 그 말의 태그(0.11.0): 표시에 자기 태그가 있으면(빈 목록도) 그것이고, 없으면 파일의 태그다. 사용자가 처음 고칠 때 파일의 것이 표시로 옮겨 오고(tagItems)
 * 그 뒤로는 표시가 선다: 뗀 태그가 자료를 다시 받아도 돌아오지 않는다. 보이기, 조건, 태그의 수, 덱의 조건, 고친 것의 표가 모두 이것을 쓴다
 */
export const tagsFor = (mark: Pick<Mark, 'tags'> | undefined, item: Pick<Item, 'extra'> | undefined): string[] => mark?.tags ?? fileTags(item);
/** 아직 만나지 않은 행이 파일에서 적어 온 태그. 행은 Snapshot에 없으므로 저장 층이 파일을 받을 때 그 파일의 줄에 적어 둔다(Upload.tagged) */
export const taggedRow = (s: Pick<Snapshot, 'uploads'>, id: string): Pick<Item, 'extra'> | undefined => {
  const tags = s.uploads?.find((u) => u.tagged && Object.hasOwn(u.tagged, id))?.tagged![id];
  return tags === undefined ? undefined : { extra: { tags } };
};
/** 말이든 만나지 않은 행이든 id로 보는 그 태그 */
export const tagsAt = (s: Snapshot, id: string): string[] => tagsFor(s.marks.find((m) => m.itemId === id), s.items.find((it) => it.id === id) ?? packItems(s.packs).get(id) ?? taggedRow(s, id));
