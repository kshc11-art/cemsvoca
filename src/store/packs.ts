// 묶음 넣기(설계서 6.4). 콘텐츠만 바꾸고 카드, 진행, 기록은 건드리지 않는다.
import { checkFile, checkPack } from '../engine/index.ts';
import type { CheckError, Item, Lang, Pack } from '../engine/index.ts';
import { ask } from './db.ts';

/** 저장소의 항목에는 색인에 쓰는 언어가 붙는다. 묶음의 항목은 묶음에 언어가 있어 떼고, 묶음 밖의 것(자료실, 사전, 직접 넣은 뜻)은 그대로 넘긴다 */
export type ItemRow = Item & { lang: Lang };
export const itemOf = ({ lang, ...item }: ItemRow): Item => (item.by ? { ...item, lang } : item);

export type PackReport = {
  /** 파일에서 읽지 못했으면 null */
  id: string | null;
  title: string | null;
  /** same: 이미 있는 판. older: 있는 것보다 낮은 판이라 거절. failed: 검사(7.4)를 통과하지 못함 */
  result: 'added' | 'replaced' | 'same' | 'older' | 'failed';
  errors: CheckError[];
};
export type ImportResult =
  | { ok: true; packs: PackReport[]; /** K15 */ warnings: string[] }
  | { ok: false; error: 'not-json' | 'format' };

/** 묶음 하나 또는 여러 묶음 파일의 묶음들 */
export function packsIn(text: string): unknown[] | 'not-json' | 'format' {
  let file: { format?: unknown; packs?: unknown } | null;
  try {
    file = JSON.parse(text);
  } catch {
    return 'not-json';
  }
  if (file?.format === 'cems-pack-1') return [file];
  return file?.format === 'cems-bundle-1' && Array.isArray(file.packs) ? file.packs : 'format';
}

async function put(tx: IDBTransaction, pack: Pack): Promise<void> {
  tx.objectStore('packs').put(pack);
  const items = tx.objectStore('items');
  for (const item of pack.items) {
    const old = await ask<ItemRow | undefined>(items.get(item.id));
    // 자료실, 사전, 직접 넣은 뜻으로 만난 항목(by)의 정의는 그쪽 것이다(DESIGN 4.6). 덮으면 만난 날과 합쳐진 곳까지 없어진다
    if (!old || (!old.by && item.rev >= old.rev)) items.put({ ...item, lang: pack.lang });
  }
}

/** 내장 묶음: 없거나 더 높은 판일 때만 */
export async function putNewer(tx: IDBTransaction, packs: Pack[]): Promise<void> {
  for (const pack of packs) {
    const old = await ask<Pack | undefined>(tx.objectStore('packs').get(pack.id));
    if (!old || pack.rev > old.rev) await put(tx, pack);
  }
}

const orderOf = (json: unknown) => {
  const order = (json as Partial<Pack> | null)?.order;
  return typeof order === 'number' ? order : 0;
};
const str = (value: unknown) => (typeof value === 'string' ? value : null);

/** 가져온 묶음: 순서대로 검사해 통과한 것만 넣는다. 앞 묶음의 항목은 아는 것으로 본다 */
export async function putChecked(tx: IDBTransaction, packs: unknown[]): Promise<ImportResult> {
  const revs = new Map((await ask<Pack[]>(tx.objectStore('packs').getAll())).map((p) => [p.id, p.rev]));
  const before = (await ask<ItemRow[]>(tx.objectStore('items').getAll())).map(itemOf);
  const known = [...before];
  const good: Pack[] = [];
  const reports: PackReport[] = [];
  for (const json of [...packs].sort((a, b) => orderOf(a) - orderOf(b))) {
    const { id, title, rev } = (json ?? {}) as Partial<Pack>;
    const report = (result: PackReport['result'], errors: CheckError[] = []) => reports.push({ id: str(id), title: str(title), result, errors });
    const have = typeof id === 'string' ? revs.get(id) : undefined;
    if (have !== undefined && typeof rev === 'number' && rev <= have) {
      report(rev === have ? 'same' : 'older');
      continue;
    }
    const checked = checkPack(json, known);
    if (!checked.ok) {
      report('failed', checked.errors);
      continue;
    }
    await put(tx, checked.pack);
    report(have === undefined ? 'added' : 'replaced');
    revs.set(checked.pack.id, checked.pack.rev);
    known.push(...checked.pack.items);
    good.push(checked.pack);
  }
  return { ok: true, packs: reports, warnings: checkFile(good, before).warnings };
}
