// 0.11.0 말을 고치는 일: 태그, 숨김(지우기), 같은 단어 합치기와 풀기, 기본형, 기록 새로. 칸의 고침은 fixes.ts와 cells.ts
import type { Card, Changes, Clock, DupGroup, Item, LibEntry, LogEntry, Mark, Refused, Snapshot } from './types.ts';
import { APP, PARAMS } from './constants.ts';
import { ymd } from './day.ts';
import { libKey } from './libkeys.ts';
import { dupKey, langOfItem } from './sorts.ts';
import { selection } from './notebook.ts';
import { emptyChanges, todayOf } from './plan.ts';
import { PREFS, TAGS } from './prefs.ts';
import { OWN_ID, aliasId, fileTags, packItems, taggedRow, tagsFor } from './util.ts';
import { removeWord } from './words.ts';

const markOf = (s: Snapshot, itemId: string, at: number): Mark => s.marks.find((m) => m.itemId === itemId) ?? { itemId, at };
const clean = (tags: string[]): string[] => [...new Set(tags.map((t) => t.trim().slice(0, PREFS.tagLen)).filter(Boolean))];
const without = <T extends object, K extends keyof T>(x: T, key: K): Omit<T, K> => { const { [key]: _, ...rest } = x; return rest; };

/** 태그를 달고 뗀다. 말 하나에 12개까지(넘는 것은 달지 않는다) */
export function tagItems(s: Snapshot, itemIds: string[], add: string[], remove: string[], c: Clock): Changes {
  const ch = emptyChanges();
  const [plus, minus, packs] = [clean(add), new Set(clean(remove)), packItems(s.packs)];
  for (const id of new Set(itemIds)) {
    const old = markOf(s, id, c.ms);
    // 처음 고칠 때 파일의 태그가 표시로 옮겨 온다. 파일에 태그가 있는 말은 비운 목록도 남긴다(뗀 태그가 돌아오지 않게)
    const item = s.items.find((it) => it.id === id) ?? packs.get(id) ?? taggedRow(s, id);
    const base = tagsFor(old, item);
    const tags = [...new Set([...base.filter((t) => !minus.has(t)), ...plus])].slice(0, PREFS.tagsPerItem);
    if (JSON.stringify(tags) === JSON.stringify(base) && (old.tags !== undefined || !plus.length && !minus.size)) continue;
    ch.marks.push(tags.length || fileTags(item).length ? { ...old, tags, at: c.ms } : { ...without(old, 'tags'), at: c.ms });
  }
  return ch;
}

/** 쓰인 태그와 그 수. 미리 정한 것이 앞(쓰이지 않았어도 나온다), 그다음은 많이 쓰인 순서 */
export function tagList(s: Snapshot): { tag: string; n: number }[] {
  const n = new Map<string, number>(TAGS.map((t) => [t, 0]));
  const marks = new Map(s.marks.map((m) => [m.itemId, m]));
  const items = new Map<string, Item>([...packItems(s.packs), ...s.items.filter((it) => !aliasId(it)).map((it) => [it.id, it] as const)]);
  // 만난 말도 만나지 않은 행도 같은 규칙이다(표시, 없으면 파일의 것). 다른 말로 합쳐진 말의 행은 세지 않는다
  const joined = new Set(s.items.filter((it) => aliasId(it)).map((it) => it.id));
  const unmet = (s.uploads ?? []).flatMap((u) => Object.keys(u.tagged ?? {})).filter((id) => !joined.has(id));
  for (const id of new Set([...items.keys(), ...marks.keys(), ...unmet])) if (!marks.get(id)?.off) for (const t of tagsFor(marks.get(id), items.get(id) ?? taggedRow(s, id))) n.set(t, (n.get(t) ?? 0) + 1);
  const rows = [...n].map(([tag, count]) => ({ tag, n: count }));
  return [...rows.filter((r) => TAGS.includes(r.tag)), ...rows.filter((r) => !TAGS.includes(r.tag)).sort((a, b) => b.n - a.n || (a.tag < b.tag ? -1 : 1))];
}

/** 그 말과, 그 말이 다른 이름으로 가진 말들(합쳐진 낱말 파일의 행) */
const family = (s: Snapshot, itemId: string): string[] => [itemId, ...s.items.filter((it) => aliasId(it) === itemId).map((it) => it.id)];

/**
 * 지우기. 직접 만든 말은 removeWord다. 그 밖의 말은 숨긴다: 그 말과 그 말이 가진 다른 이름의 표시에 off를 적고(저장 층은 off가 적힌 id의 행을 어디에도 내지 않는다),
 * 쉬고 있지 않던 카드를 쉬게 한다. 기억은 그대로다. entry: 아직 만나지 않은 행은 표시만 적는다
 */
export function hideWord(s: Snapshot, itemId: string, c: Clock, entry?: LibEntry): Changes {
  const own = s.items.find((it) => it.id === itemId);
  if (own?.by === 'user' && OWN_ID.test(itemId)) return removeWord(s, itemId, c);
  const ch = emptyChanges();
  if (!own && !packItems(s.packs).has(itemId) && entry?.id !== itemId) return ch;
  const ids = family(s, itemId);
  const live = s.cards.filter((k) => ids.includes(k.itemId) && k.status !== 'suspended');
  for (const id of ids) {
    const old = markOf(s, id, c.ms);
    if (old.off) continue;
    const dirs = live.filter((k) => k.itemId === id).map((k) => k.dir);
    ch.marks.push({ ...old, off: { at: c.ms, ...(dirs.length ? { live: dirs } : {}) }, at: c.ms });
  }
  ch.cards.push(...live.map((k): Card => ({ ...k, status: 'suspended', heldBy: 'user' })));
  return ch;
}

/** 되살리기: 숨길 때 쉬고 있지 않던 카드가 전의 간격 그대로 돌아온다(기한이 지났으면 오늘 기한이다) */
export function unhideWord(s: Snapshot, itemId: string, c: Clock): Changes {
  const ch = emptyChanges();
  for (const id of family(s, itemId)) {
    const m = s.marks.find((x) => x.itemId === id);
    if (!m?.off) continue;
    ch.marks.push({ ...without(m, 'off'), at: c.ms });
    for (const k of s.cards) {
      if (k.itemId !== id || k.status !== 'suspended' || k.heldBy !== 'user' || !m.off.live?.includes(k.dir)) continue;
      ch.cards.push({ ...without(without(k, 'heldBy'), 'heldDay'), status: k.s === undefined ? 'candidate' : 'active' });
    }
  }
  return ch;
}

const langOf = langOfItem;

/** 같은 단어의 모둠: 기본형의 열쇠가 같은 만난 말 둘 이상. 숨긴 말과 이미 합쳐진 말은 들지 않는다 */
export function duplicates(s: Snapshot, recent: LogEntry[], c: Clock): DupGroup[] {
  const groups = new Map<string, DupGroup>();
  for (const row of selection(s, recent, {}, todayOf(s, c)).rows) {
    if (row.item.name) continue;
    const key = dupKey(row.item);
    const g = groups.get(key) ?? { key, lang: langOf(row.item), rows: [] };
    g.rows.push(row);
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.rows.length > 1).sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** 더 많이 복습한 쪽(기억이 있는 쪽, 횟수, 같으면 남는 쪽) */
const stronger = (a: Card, b: Card): Card => (b.s !== undefined && (a.s === undefined || b.reps > a.reps) ? b : a);

/**
 * 합치기: from이 into의 다른 이름이 된다. from은 items에 있는 말이어야 한다(낱말 파일, 사전, 직접 만든 말. 대화의 말은 into로만 된다: refused 'pack').
 * 방향마다 기억은 더 많이 복습한 쪽이 into의 카드로 남고, 북마크·메모·태그가 into로 온다. 예문은 다른 이름을 따라 into의 문장이 된다(buildIndex).
 * 그때의 두 말의 카드를 from의 표시에 적어 둔다(풀 때 쓴다). 하루를 시작할 때 뜻이 다른 합치기를 푸는 손질(undoMerges)은 이 표시가 있는 말을 건드리지 않는다
 */
export function mergeWords(s: Snapshot, fromId: string, intoId: string, c: Clock): Changes | Refused {
  const from = s.items.find((it) => it.id === fromId);
  const into = s.items.find((it) => it.id === intoId) ?? packItems(s.packs).get(intoId);
  if (!into || (!from && !packItems(s.packs).has(fromId))) return { refused: 'none' };
  if (!from) return { refused: 'pack' };
  if (fromId === intoId || aliasId(from) === intoId) return { refused: 'same' };
  if (langOf(from) !== langOf(into)) return { refused: 'lang' };
  const ch = emptyChanges();
  const [mine, theirs] = [s.cards.filter((k) => k.itemId === fromId), s.cards.filter((k) => k.itemId === intoId)];
  for (const k of mine) {
    const other = theirs.find((x) => x.dir === k.dir);
    const keep = other ? stronger(other, k) : k;
    if (keep !== other) ch.cards.push({ ...keep, itemId: intoId });
    ch.removedCards.push({ itemId: fromId, dir: k.dir });
    (ch.carried ??= []).push({ from: { itemId: fromId, dir: k.dir }, to: { itemId: intoId, dir: k.dir } });
  }
  ch.items = [{ ...from, aliasOf: intoId }];
  // from을 다른 이름으로 가졌던 말들도 into를 따른다
  for (const it of s.items) if (aliasId(it) === fromId) ch.items.push({ ...it, aliasOf: intoId });
  const [a, b] = [markOf(s, fromId, c.ms), markOf(s, intoId, c.ms)];
  const tags = clean([...(b.tags ?? []), ...(a.tags ?? [])]).slice(0, PREFS.tagsPerItem);
  const note = [b.note, a.note].filter(Boolean).join(' / ').slice(0, 200);
  ch.marks.push({ ...b, ...(a.star || b.star ? { star: true } : {}), ...(note ? { note } : {}), ...(tags.length ? { tags } : {}), at: c.ms });
  ch.marks.push({ ...a, merged: { into: intoId, at: c.ms, from: mine, kept: theirs }, at: c.ms });
  return ch;
}

/**
 * 합치기를 푼다. from의 카드는 합치기 전의 모습으로 돌아온다. into의 카드는 합친 뒤에 더 복습했으면 지금의 것을 두고, 아니면 합치기 전의 모습으로
 * (합치기 전에 카드가 없던 방향은 카드가 없어진다: 그 기억은 from으로 돌아갔다). into로 건너간 북마크·메모·태그는 into에 남는다
 */
export function unmergeWord(s: Snapshot, fromId: string, c: Clock): Changes | Refused {
  const from = s.items.find((it) => it.id === fromId);
  const m = s.marks.find((x) => x.itemId === fromId);
  if (!from || !m?.merged || aliasId(from) !== m.merged.into) return { refused: 'none' };
  const ch = emptyChanges();
  const { into, from: mine, kept } = m.merged;
  ch.items = [without(from, 'aliasOf')];
  ch.cards.push(...mine);
  for (const k of mine) {
    const now = s.cards.find((x) => x.itemId === into && x.dir === k.dir);
    const before = kept.find((x) => x.dir === k.dir);
    const top = Math.max(k.reps, before?.reps ?? 0);
    if (!now || now.reps > top) continue;
    if (before) { if (JSON.stringify(before) !== JSON.stringify(now)) ch.cards.push(before); continue; }
    ch.removedCards.push({ itemId: into, dir: k.dir });
    (ch.carried ??= []).push({ from: { itemId: into, dir: k.dir }, to: { itemId: fromId, dir: k.dir } });
  }
  ch.marks.push({ ...without(m, 'merged'), at: c.ms });
  return ch;
}

/**
 * 기본형 고치기: 직접 만든 말만. 고친 기본형의 새 말을 만들고(새 ID) 옛 말은 그 다른 이름이 되며, 카드의 기억과 북마크·메모·태그가 옮겨 간다.
 * 옛 말에 딸린 문장은 다른 이름을 따라 새 말의 문장이 된다. 낱말 파일과 대화의 말은 받지 않는다: 기본형이 원본의 열쇠다
 */
export function renameWord(s: Snapshot, itemId: string, lemma: string, c: Clock, read?: string): Changes | Refused {
  const old = s.items.find((it) => it.id === itemId);
  if (!old) return { refused: packItems(s.packs).has(itemId) ? 'pack' : 'none' };
  if (old.by !== 'user' || !OWN_ID.test(itemId)) return { refused: 'file' };
  const [lang, word] = [langOf(old), lemma.trim()];
  if (!word || (word === old.lemma && (read === undefined || read.trim() === (old.read ?? '')))) return { refused: 'same' };
  const key = libKey(lang, word);
  if (s.items.some((it) => it.id !== itemId && !aliasId(it) && langOf(it) === lang && libKey(lang, it.lemma) === key && it.ko === old.ko)) return { refused: 'taken' };
  const id = `${lang}:${key}:m${c.ms.toString(36)}`;
  const ch = emptyChanges();
  const fresh: Item = { ...old, id, lemma: word, ...(read?.trim() ? { read: read.trim() } : {}) };
  ch.items = [fresh, { ...old, aliasOf: id }, ...s.items.filter((it) => aliasId(it) === itemId).map((it) => ({ ...it, aliasOf: id }))];
  for (const k of s.cards.filter((x) => x.itemId === itemId)) {
    ch.cards.push({ ...k, itemId: id });
    ch.removedCards.push({ itemId, dir: k.dir });
    (ch.carried ??= []).push({ from: cardKeyOf(k), to: { itemId: id, dir: k.dir } });
  }
  const m = s.marks.find((x) => x.itemId === itemId);
  if (m) ch.marks.push({ ...m, itemId: id, at: c.ms });
  return ch;
}
const cardKeyOf = (k: Card) => ({ itemId: k.itemId, dir: k.dir });

/**
 * 말 하나의 기록을 지우고 새로: 그 말의 카드가 모두 기억 없는, 직접 넣은 후보가 된다(처음 문장은 그대로). 지난 기록의 줄은 남고 방향마다 '새로' 한 줄이 더해진다.
 * Changes.restarted에 그 말을 싣는다: 복습한 카드를 빈 카드로 덮지 않는다는 검사(guardRemovals, 저장 층)가 이 이름의 카드만 받는다
 */
export function restartWord(s: Snapshot, itemId: string, c: Clock): Changes {
  const ch = emptyChanges();
  const cards = s.cards.filter((k) => k.itemId === itemId && (k.s !== undefined || k.status === 'suspended'));
  if (!cards.length) return ch;
  const day = todayOf(s, c);
  const kind = (s.items.find((it) => it.id === itemId) ?? packItems(s.packs).get(itemId))?.kind ?? 'word';
  ch.restarted = [itemId];
  cards.forEach((k, i) => {
    const blank: Card = { itemId, dir: k.dir, status: 'candidate', priority: 2, pinned: true, evidenceAt: [day], ...(k.srcRef ? { srcRef: k.srcRef } : {}), reps: 0, lapses: 0, shown: {} };
    ch.cards.push(blank);
    ch.log.push({ id: `${day}:${c.ms}:r${i + 1}`, ts: c.ms, day, ymd: ymd(day), tz: c.tz, itemId, dir: k.dir, kind, src: 'reset', changed: true, first: false, sBefore: k.s, dBefore: k.d, app: APP, params: PARAMS });
  });
  return ch;
}
