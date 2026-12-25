// 사용자가 자료에 대해 한 말(표시와 Flag: 고침, 제외, 북마크, 메모)을 읽고 쓰는 한 곳. 무엇을 어떻게 고치는지는 엔진(fixes.ts)이 정한다.
import { fixEntry } from '../engine/index.ts';
import type { Flag, LibEntry, Mark, Own } from '../engine/index.ts';
import { ask, type StoreName } from './db.ts';

/** 자료실의 예문을 가리키는 이름(`v:<행>:<번호>`)이면 그 행의 ID. 지운 글에서 남긴 문장(`v:<글>/<줄>:<항목>`)과 대화의 줄은 아니다. 행의 ID에 빗금이 들 수 있다(24/7) */
export const exampleOf = (ref: string | undefined): string | undefined => /^v:((?:en|zh):.+:u[wpg]\d+):(?:\d+|(?:gone|kept)-\d+)$/.exec(ref ?? '')?.[1];

/** 고친 값을 읽는 데 필요한 자리 */
export const FIXED: StoreName[] = ['library', 'marks', 'flags'];
const isSaying = (f: Flag) => !f.resolved || f.fix !== undefined;

/** 사용자가 자료실의 말들에 대해 한 말: 표시와, 그 예문의 제외와 고침. 한 말이 있는 것만. ids를 주면 그것만 읽는다 */
export async function ownsIn(tx: IDBTransaction, ids?: string[]): Promise<Map<string, Own>> {
  const [marks, flags] = [tx.objectStore('marks'), tx.objectStore('flags')];
  const out = new Map<string, Own>();
  const own = (id: string) => { const old = out.get(id) ?? { flags: [] }; out.set(id, old); return old; };
  const some = ids && ids.length <= 200 ? ids : null;
  for (const m of some ? await Promise.all(some.map((id) => ask<Mark | undefined>(marks.get(id)))) : await ask<Mark[]>(marks.getAll())) if (m) own(m.itemId).mark = m;
  for (const f of (some ? await Promise.all(some.map((id) => ask<Flag[]>(flags.getAll(IDBKeyRange.bound(`v:${id}:`, `v:${id}:\uffff`))))) : [await ask<Flag[]>(flags.getAll())]).flat()) {
    const id = isSaying(f) ? exampleOf(f.sentenceRef) : undefined;
    if (id) own(id).flags.push(f);
  }
  return out;
}

/** 읽은 행에 고침을 입힌다. library에는 언제나 자료 그대로 둔다 */
export async function withFixes(tx: IDBTransaction, rows: LibEntry[]): Promise<LibEntry[]> {
  const owns = await ownsIn(tx, rows.map((e) => e.id));
  return rows.map((e) => { const own = owns.get(e.id); return own ? fixEntry(e, own) : e; });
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

/** 바뀐 표시와 Flag만 쓴다. 문장이 다른 자리로 옮겨 갔으면 옛 열쇠를 지운다 */
export function putOwn(tx: IDBTransaction, old: Own, next: Own): void {
  if (next.mark && next.mark !== old.mark) putMark(tx, next.mark);
  // 두 문장이 자리를 맞바꿀 수 있으므로 옛 열쇠를 모두 지운 뒤에 쓴다
  old.flags.forEach((f, i) => { if (next.flags[i] !== f) tx.objectStore('flags').delete(f.sentenceRef); });
  next.flags.forEach((f, i) => { if (f !== old.flags[i]) putFlag(tx, f); });
}
