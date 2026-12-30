// 종류마다 지우기와 모두 지우기(0.12.0). 백업은 store.ts의 prepareErase가 먼저 만든다: 백업을 만들지 않고 지우는 길은 없다.
import type { Card, Item, Mark, Pack, Settings, Variant } from '../engine/index.ts';
import { ask, ALL, type StoreName } from './db.ts';

/**
 * records: 학습 기록(카드, 기록, 하루, 대화와 글의 진행). 단어를 처음 만나는 때로 돌아간다. 직접 만든 말, 글에서 고른 말, 고침, 태그, 메모, 덱, 글, 단어 자료는 남는다.
 * words: 받거나 올린 단어 자료. 이미 만난 말과 그 카드는 남는다(파일 하나를 지우는 것과 같다). texts: 붙여 넣은 글. 그 글에서 배운 말과 문장은 남는다.
 * all: 모두. 화면과 하루의 설정, 비공개 저장소의 열쇠만 남는다
 */
export type Erase = 'records' | 'words' | 'texts' | 'all';

/** 지우는 데 여는 저장소 */
export const ERASED: Record<'records' | 'all', StoreName[]> = { records: ['packs', 'cards', 'progress', 'days', 'log', 'checks', 'items', 'variants', 'marks', 'running', 'settings'], all: ALL };
const read = <T>(tx: IDBTransaction, name: StoreName) => ask<T[]>(tx.objectStore(name).getAll());

/** 설정에서 남길 것: 지워진 것을 가리키는 칸을 뺀다. 자료를 받은 기록도 비운다: 남기면 '받음'으로 보여 다시 받으라고 하지 않는다 */
export function settingsLeft({ lastCourse: _c, notebook: _n, practice: _p, asked: _a, filters: _f, feed, ...rest }: Settings): Settings {
  return { ...rest, ...(feed && { feed: { ...(feed.repo !== undefined && { repo: feed.repo }), ...(feed.keyExpires !== undefined && { keyExpires: feed.keyExpires }), got: {} } }) };
}

/** 학습 기록만. day: 오늘의 학습일 */
export async function eraseRecords(tx: IDBTransaction, day: number): Promise<void> {
  const [items, variants, cards, marks] = [await read<Item>(tx, 'items'), await read<Variant>(tx, 'variants'), await read<Card>(tx, 'cards'), await read<Mark>(tx, 'marks')];
  for (const name of ['cards', 'progress', 'days', 'log', 'checks', 'running'] as const) tx.objectStore(name).clear();
  tx.objectStore('settings').delete('tally'); // 답한 수를 적어 둔 줄
  // 낱말 파일에서 올라온 말은 자료실로 돌아간다: 항목이 남아 있으면 덱이 '만난 말'로 보고 다시 묻지 않는다. 다른 것이 가리키는 말(합친 말, 문장을 더한 말, 글에 걸린 말)은 남긴다
  const used = new Set([
    ...items.flatMap((it) => (it.aliasOf ? [it.id, it.aliasOf] : [])), ...variants.filter((v) => v.id.startsWith('own:')).map((v) => v.item),
    ...(await read<Pack>(tx, 'packs')).flatMap((p) => p.lines.flatMap((l) => l.spans.map((sp) => sp.item))),
  ]);
  const goes = new Set(items.filter((it) => it.by === 'library' && !used.has(it.id)).map((it) => it.id));
  for (const id of goes) tx.objectStore('items').delete(id);
  for (const v of variants) if (goes.has(v.item)) tx.objectStore('variants').delete(v.id);
  // 낱말 확인의 목록에서 넘긴 표시도 학습의 기록이다
  for (const { passed, probed, ...it } of items) if (!goes.has(it.id) && (passed !== undefined || probed !== undefined)) tx.objectStore('items').put(it);
  // 남은 말의 카드는 처음 넣은 때처럼 기다린다. 대화의 말은 대화를 다시 하면 온다
  const stays = new Set(items.filter((it) => it.by && !goes.has(it.id) && !it.aliasOf).map((it) => it.id));
  const hidden = new Set(marks.filter((m) => m.off).map((m) => m.itemId));
  const again = cards.filter((k) => stays.has(k.itemId)).map(({ itemId, dir, srcRef }): Card => ({
    itemId, dir, ...(hidden.has(itemId) ? { status: 'suspended', heldBy: 'user' } : { status: 'candidate' }), priority: 2, pinned: true, evidenceAt: [day], ...(srcRef && { srcRef }), reps: 0, lapses: 0, shown: {},
  }));
  for (const card of again) tx.objectStore('cards').put(card);
  for (const { lost: _lost, off, merged, ...mark } of marks) {
    const live = again.filter((k) => k.itemId === mark.itemId).map((k) => k.dir);
    tx.objectStore('marks').put({ ...mark, ...(off && { off: { at: off.at, ...(live.length && { live }) } }), ...(merged && { merged: { ...merged, from: [], kept: [] } }) } satisfies Mark);
  }
}
