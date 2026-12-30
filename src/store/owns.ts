// 사용자가 자료에 대해 한 말(표시와 Flag: 고침, 제외, 북마크, 메모)을 읽고 쓰는 한 곳. 무엇을 어떻게 고치는지는 엔진(fixes.ts)이 정한다.
import { fixEntry, sentenceId } from '../engine/index.ts';
import type { Fix, Flag, LibEntry, Mark, Own, Refixed, Variant } from '../engine/index.ts';
import { ask, type StoreName } from './db.ts';

/** 자료실의 예문을 가리키는 이름이면 그 행의 ID */
export const exampleOf = (ref: string | undefined): string | undefined => { const k = sentenceId(ref ?? ''); return k.kind === 'example' ? k.item : undefined; };

/** 고친 값을 읽는 데 필요한 자리 */
export const FIXED: StoreName[] = ['library', 'marks', 'flags'];
const isSaying = (f: Flag) => !f.resolved || f.fix !== undefined || f.star === true;

/**
 * 사용자가 자료실의 말들에 대해 한 말: 표시와, 그 예문의 제외와 고침. 한 말이 있는 것만. ids를 주면 그것만 읽는다.
 * stored: 그 말들의 저장된 문장. 더한 문장과 지운 글에서 남긴 문장(그 줄의 것도)의 제외를 함께 준다: 쓸 문장이 남았는지를 refix가 본다
 */
export async function ownsIn(tx: IDBTransaction, ids?: string[], stored: Variant[] = []): Promise<Map<string, Own>> {
  const [marks, flags] = [tx.objectStore('marks'), tx.objectStore('flags')];
  const out = new Map<string, Own>();
  const own = (id: string) => { const old = out.get(id) ?? { flags: [] }; out.set(id, old); return old; };
  const some = ids && ids.length <= 200 ? ids : null;
  const others = new Map<string, string[]>();
  for (const v of stored) {
    const k = sentenceId(v.id);
    for (const ref of k.kind === 'own' ? [v.id] : k.kind === 'kept' ? [v.id, k.line] : []) others.set(ref, [...(others.get(ref) ?? []), v.item]);
  }
  for (const m of some ? await Promise.all(some.map((id) => ask<Mark | undefined>(marks.get(id)))) : await ask<Mark[]>(marks.getAll())) if (m) own(m.itemId).mark = m;
  for (const f of (some ? await Promise.all(some.map((id) => ask<Flag[]>(flags.getAll(IDBKeyRange.bound(`v:${id}:`, `v:${id}:\uffff`))))) : [await ask<Flag[]>(flags.getAll())]).flat()) {
    if (!isSaying(f)) continue;
    const id = exampleOf(f.sentenceRef);
    for (const each of id ? [id] : others.get(f.sentenceRef) ?? []) own(each).flags.push(f);
  }
  return out;
}

/** 고친 뜻과 읽기만: 행의 ID → 고침. 행을 다 읽지 않고 찾거나 셀 때 쓴다 */
export const fixesIn = async (tx: IDBTransaction): Promise<Map<string, Fix>> =>
  new Map((await ask<Mark[]>(tx.objectStore('marks').getAll())).flatMap((m) => (m.fix ? [[m.itemId, m.fix] as const] : [])));

/** 읽은 행에 고침을 입힌다. library에는 언제나 자료 그대로 둔다. own은 그 행에 대해 사용자가 한 말 */
export async function withFixes(tx: IDBTransaction, rows: LibEntry[]): Promise<{ entry: LibEntry; own?: Own }[]> {
  const owns = await ownsIn(tx, rows.map((e) => e.id));
  return rows.map((e) => { const own = owns.get(e.id); return own ? { entry: fixEntry(e, own), own } : { entry: e }; });
}

/** 남은 말이 없는 줄은 두지 않는다 */
export function putMark(tx: IDBTransaction, mark: Mark): void {
  const { itemId, at: _at, ...said } = mark;
  if (Object.keys(said).length) tx.objectStore('marks').put(mark);
  else tx.objectStore('marks').delete(itemId);
}
export function putFlag(tx: IDBTransaction, flag: Flag): void {
  if (isSaying(flag)) tx.objectStore('flags').put(flag);
  else tx.objectStore('flags').delete(flag.sentenceRef);
}

/**
 * 고침을 버리거나 제외를 되돌려 남은 말이 없는데 문장(of)이 적혀 있는 줄을 지운다. 새 자료에서 예문의 자리가 옮겨 가기 전에 부른다:
 * 두면 그 자리에 온 다른 문장을 고칠 때 앞 문장의 줄에 적힌다
 */
export async function dropEmpty(tx: IDBTransaction): Promise<void> {
  const flags = tx.objectStore('flags');
  for (const f of await ask<Flag[]>(flags.getAll())) if (!isSaying(f) && f.of !== undefined) flags.delete(f.sentenceRef);
}

/** refix가 정한 것을 쓴다. 두 문장이 자리를 맞바꿀 수 있으므로 옛 열쇠를 지운 뒤에 쓴다 */
export function putOwn(tx: IDBTransaction, { marks, flags, dropFlags }: Pick<Refixed, 'marks' | 'flags' | 'dropFlags'>): void {
  for (const m of marks) putMark(tx, m);
  for (const ref of dropFlags) tx.objectStore('flags').delete(ref);
  for (const f of flags) putFlag(tx, f);
}
