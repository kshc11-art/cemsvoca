// 저장소에 넣은 변경을 화면이 들고 있는 사본에도 넣는다. 저장소처럼 키로 덮어쓴다.
import type { Changes, FlagChange, LogEntry, Snapshot } from '../engine/index.ts';
import { cardKey, flagAfter, flagRow, guardRemovals } from '../engine/index.ts';

export const NO_CHANGES: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };

function put<T>(list: T[], rows: T[], key: (row: T) => string | number): T[] {
  if (!rows.length) return list;
  const fresh = new Map(rows.map((row) => [key(row), row]));
  const kept = list.map((row) => {
    const next = fresh.get(key(row));
    fresh.delete(key(row));
    return next ?? row;
  });
  return [...kept, ...fresh.values()];
}

/** 문장의 줄은 덮어쓰지 않고 입힌다: 제외와 되돌리기는 바꿀 칸만 온다 */
function putFlags(list: FlagChange[], rows: FlagChange[]): FlagChange[] {
  return rows.reduce((all, row) => put(all, [flagAfter(all.find((f) => f.sentenceRef === row.sentenceRef), row)], (f) => f.sentenceRef), list);
}

export function applyChanges(s: Snapshot, ch: Changes): Snapshot {
  const byKey = new Map(s.cards.map((card) => [cardKey(card), card]));
  const safe = { cards: ch.cards, removedCards: ch.removedCards, carried: ch.carried, erased: ch.erased, removedItems: ch.removedItems, restarted: ch.restarted };
  guardRemovals((key) => byKey.get(key), safe);
  const gone = new Set(safe.removedCards.map(cardKey));
  return {
    ...s,
    packs: put(s.packs, ch.packs ?? [], (p) => p.id).filter((p) => !ch.removedPacks?.includes(p.id)),
    cards: put(s.cards, safe.cards, cardKey).filter((card) => !gone.has(cardKey(card))),
    progress: put(s.progress, ch.progress, (p) => p.packId),
    days: put(s.days, ch.day ? [ch.day] : [], (r) => r.day),
    flags: ch.flags.length ? putFlags(s.flags, ch.flags).map((f) => (f.patch ? flagRow(f) : f)) : s.flags,
    marks: put(s.marks, ch.marks, (m) => m.itemId),
    items: put(s.items, ch.items ?? [], (it) => it.id).filter((it) => !ch.removedItems?.includes(it.id)),
    variants: put(s.variants, ch.variants ?? [], (v) => v.id).filter((v) => !ch.removedVariants?.includes(v.id)),
    decks: put(s.decks ?? [], ch.decks ?? [], (d) => d.id).filter((d) => !ch.removedDecks?.includes(d.id)),
    settings: { ...s.settings, ...ch.settings },
  };
}

/** 이어서 만든 변경들을 하나로. 같은 열쇠는 나중 것이 남는다 */
export function mergeChanges(parts: Changes[]): Changes {
  function last<T>(pick: (ch: Changes) => T[] | undefined, key: (row: T) => string | number): T[] { return put([], parts.flatMap((ch) => pick(ch) ?? []), key); }
  const flat = <T,>(pick: (ch: Changes) => T[] | undefined): T[] => parts.flatMap((ch) => pick(ch) ?? []);
  const decks = last((ch) => ch.decks, (d) => d.id);
  const lists = { carried: flat((ch) => ch.carried), restarted: flat((ch) => ch.restarted), erased: flat((ch) => ch.erased), removedItems: flat((ch) => ch.removedItems), removedVariants: flat((ch) => ch.removedVariants) };
  const [items, variants, packs] = [last((ch) => ch.items, (x) => x.id), last((ch) => ch.variants, (x) => x.id), last((ch) => ch.packs, (x) => x.id)];
  return {
    ...NO_CHANGES, cards: last((ch) => ch.cards, cardKey), removedCards: last((ch) => ch.removedCards, cardKey), log: last((ch) => ch.log, (e) => e.id),
    ...Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length)), flags: putFlags([], parts.flatMap((ch) => ch.flags)), marks: last((ch) => ch.marks, (m) => m.itemId),
    ...(items.length && { items }), ...(decks.length && { decks }), ...(variants.length && { variants }), ...(packs.length && { packs }),
  };
}

/** 앞의 변경을 입힌 것 위에 다음 것을 만들어 하나로 모은다(같은 묶음을 두 번 고쳐도 앞의 것이 남는다) */
export function chain(s: Snapshot, makes: ((s: Snapshot) => Changes)[]): Changes {
  const parts: Changes[] = [];
  makes.reduce((at, make) => { const ch = make(at); parts.push(ch); return applyChanges(at, ch); }, s);
  return mergeChanges(parts);
}

export const addLog = (log: LogEntry[], ch: Changes): LogEntry[] => {
  const have = new Set(log.map((e) => e.id));
  const fresh = ch.log.filter((e) => !have.has(e.id));
  return fresh.length ? [...log, ...fresh] : log;
};
