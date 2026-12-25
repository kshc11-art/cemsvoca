// 묶음 넣기(설계서 6.4). 콘텐츠만 바꾸고 카드, 진행, 기록은 건드리지 않는다.
import { checkFile, checkPack, fixPack, refixPack } from '../engine/index.ts';
import type { CheckError, Flag, Item, Lang, Mark, Pack } from '../engine/index.ts';
import { ask, type StoreName } from './db.ts';
import { putFlag, putMark } from './owns.ts';

/** 묶음 밖의 항목(자료실, 사전, 직접 넣은 뜻). 색인에 쓰는 언어가 붙는다 */
export type ItemRow = Item & { lang: Lang };
/**
 * 대화의 항목은 묶음에만 있다. 0.5.0까지는 items에도 넣었다(by가 없는 줄). 그 줄은 지우지 않고 두며 아무도 읽지 않는다:
 * 두 곳에 있으면 한쪽만 고쳐지거나 한쪽만 새 판이 된다
 */
export const itemsIn = async (tx: IDBTransaction): Promise<ItemRow[]> => (await ask<ItemRow[]>(tx.objectStore('items').getAll())).filter((item) => item.by);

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


/**
 * 대화의 새 판을 넣는 한 길(가져오기, 받기, 앱에 든 대화). 사용자의 고침을 새 판과 견주고(refixPack), 저장하는 묶음은 '새 판 + 고침'이다(fixPack).
 * 여러 묶음을 차례로 넣으면 앞 묶음이 바꾼 고침을 다음 묶음이 본다
 */
async function putPacks(tx: IDBTransaction): Promise<(pack: Pack) => void> {
  const marks = new Map((await ask<Mark[]>(tx.objectStore('marks').getAll())).map((m) => [m.itemId, m]));
  const flags = new Map((await ask<Flag[]>(tx.objectStore('flags').getAll())).map((f) => [f.sentenceRef, f]));
  return (pack) => {
    const changed = refixPack(pack, [...marks.values()], [...flags.values()]);
    for (const m of changed.marks) { putMark(tx, m); marks.set(m.itemId, m); }
    for (const f of changed.flags) { putFlag(tx, f); flags.set(f.sentenceRef, f); }
    tx.objectStore('packs').put(fixPack(pack, [...marks.values()], [...flags.values()]));
  };
}

/** 대화를 넣을 때 여는 저장소 */
export const PACK_STORES: StoreName[] = ['packs', 'items', 'marks', 'flags'];

/** 내장 묶음: 없거나 더 높은 판일 때만 */
export async function putNewer(tx: IDBTransaction, packs: Pack[]): Promise<void> {
  const put = await putPacks(tx);
  for (const pack of packs) {
    const old = await ask<Pack | undefined>(tx.objectStore('packs').get(pack.id));
    if (!old || pack.rev > old.rev) put(pack);
  }
}

const orderOf = (json: unknown) => {
  const order = (json as Partial<Pack> | null)?.order;
  return typeof order === 'number' ? order : 0;
};
const str = (value: unknown) => (typeof value === 'string' ? value : null);

/** 가져온 묶음: 순서대로 검사해 통과한 것만 넣는다. 앞 묶음의 항목은 아는 것으로 본다 */
export async function putChecked(tx: IDBTransaction, packs: unknown[]): Promise<ImportResult> {
  const stored = await ask<Pack[]>(tx.objectStore('packs').getAll());
  const revs = new Map(stored.map((p) => [p.id, p.rev]));
  const before: Item[] = [...stored.flatMap((p) => p.items), ...(await itemsIn(tx))];
  const known = [...before];
  const put = await putPacks(tx);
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
    put(checked.pack);
    report(have === undefined ? 'added' : 'replaced');
    revs.set(checked.pack.id, checked.pack.rev);
    known.push(...checked.pack.items);
    good.push(checked.pack);
  }
  return { ok: true, packs: reports, warnings: checkFile(good, before).warnings };
}
