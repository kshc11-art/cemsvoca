// 자료실(자료실과 덱 계획 3장의 LibraryStore). 행은 library에, 올린 파일은 uploads에 있고 엔진에 넘기는 Snapshot에는 행을 싣지 않는다.
// 덱의 조건은 tags 색인으로 찾는다. 한 번 읽은 것은 이 창이 들고 있다가 자료실이 바뀌면 버린다.
import { byFirst, cardKey, fileTags, freqOf, groupOf, guardRemovals, isSure, libKey, lineFinder, lookOf, mergeWords, nextUnseen, promote, refix, seedOf, sumOf, tagsFor, usesOf, wasOf, wordsOrder } from '../engine/index.ts';
import { coveredKeys, sameMeaning } from '../engine/decks.ts';
import type { Card, Deck, DeckQuery, Flag, Group, Item, Known, Lang, LibEntry, LibFile, LibraryStore, LineLook, Mark, Snapshot, Upload, UploadPlan, Variant } from '../engine/index.ts';
import { ask, LONG_WORK_MS, type StoreName } from './db.ts';
import { readLibFile } from './libfile.ts';
import { dropEmpty, exampleOf, FIXED, fixesIn, ownsIn, putFlag, putMark, putOwn, withFixes } from './owns.ts';
import { readTable } from './table.ts';

/** 정리본은 속성의 화면 이름과 값의 순서를 함께 둔다 */
export type LibUpload = Upload & { attrs?: LibFile['attrs'] };

export type LibraryOptions = {
  run: <T>(mode: IDBTransactionMode, names: StoreName[], work: (tx: IDBTransaction) => Promise<T>, limitMs?: number) => Promise<T>;
  /** 저장은 다른 저장과 함께 부른 순서대로 */
  inOrder: <T>(job: () => Promise<T>) => Promise<T>;
};

const USABLE = 'use:deck';
/** 속성이 아닌 토막. kind와 sheet는 덱의 조건이므로 facets에 함께 준다 */
const NOT_FACETS = new Set(['lang', 'use', 'tw', 'tag']);
const SEARCH_KEEP = 200;
/** 구분마다의 수를 적어 두는 줄의 이름(settings 저장소) */
const GROUPS = 'groups';
/** 누른 자리 하나의 열쇠는 많아야 3백 개다 */
const MANY_KEYS = 1000;
/** 한 언어의 행을 모두 훑을 때 한 번에 읽는 수. 한 열쇠의 행(뜻마다 하나)보다 훨씬 많아야 한다 */
const BATCH = 1000;
/** 오답 보기의 재료: 한 번에 읽는 행과, 한 판에 읽는 행의 한도. 드문 품사(전치사)를 찾아 파일을 다 읽지 않는다 */
const QUIZ_STEP = 150;
const QUIZ_READS = 800;

/** 순서를 정하는 데 필요한 것만 */
type Light = Pick<LibEntry, 'key' | 'attrs' | 'z' | 'n' | 'upload'>;
/** 덱에 무엇이 드는지를 정하는 칸 */
type Playing = Partial<Pick<Deck, 'query' | 'sort' | 'seed' | 'pick' | 'picked'>>;
/** 행 하나의 쓸 예문들: 찾는 모양과 문장의 번호 */
type Lines = { id: string; lines: (LineLook & { ref: string; size: number })[] };
type Folded = { id: string; lang: Lang; lemma: string; read: string; ko: string; rest: string; rank: number };
type Cache = { stamp: string; pool: Map<string, string>; tags: Map<string, Set<string>>; light: Map<string, Light>; names: string[] | null; search: Folded[] | null; lines: Map<Lang, Lines[]>; groups: Map<string, Group> | null; marked: Map<string, LibEntry | undefined>; bands: Map<Lang, Map<string, Set<string>>>; /** 파일이 적어 온 태그 → 행(Upload.tagged) */ tagged: Map<string, Set<string>> | null; /** 읽어 본 행의 품사 */ pos: Map<string, string> };
/**
 * 지금의 표시(Mark)를 입혀 본 자료실. 지운(숨긴) 말은 어느 토막에도 없고, 태그는 `tag:<이름>`(표시에 있으면 표시, 없으면 파일의 것: 엔진의 tagsFor), 사용자가 고친 분류의 값은 그 값의 토막이다(엔진의 attrsOf처럼 표시가 이긴다).
 * rows: 분류의 값을 고친 행. names: 자료에는 없고 표시에서만 온 토막
 */
type Seen = { off: Set<string>; rows: Map<string, LibEntry>; names: string[]; having: (tag: string, lang: Lang) => Promise<Set<string>> };

/** 성조, 띄어쓰기, 대소문자 없이 찾는다. ü는 u로도 v로도 찾는다(표현장의 검색과 같은 규칙) */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, '').toLowerCase().replace(/v/g, 'u');

export function createLibrary({ run, inOrder }: LibraryOptions): { library: LibraryStore; resettle: (tx: IDBTransaction) => Promise<void> } {
  let cache: Cache | null = null;

  const uploadsIn = async (tx: IDBTransaction) => (await ask<LibUpload[]>(tx.objectStore('uploads').getAll())).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));

  /** 들고 있는 것이 지금의 자료실과 같은지 올린 파일의 목록으로 본다. 다른 창이 바꾼 것도 이때 안다. */
  async function fresh(tx: IDBTransaction): Promise<{ held: Cache; uploads: LibUpload[] }> {
    const uploads = await uploadsIn(tx);
    const stamp = JSON.stringify(uploads.map((u) => [u.id, u.at, u.sha256]));
    if (cache?.stamp !== stamp) cache = { stamp, pool: new Map(), tags: new Map(), light: new Map(), names: null, search: null, lines: new Map(), groups: null, marked: new Map(), bands: new Map(), tagged: null, pos: new Map() };
    return { held: cache, uploads };
  }
  const reading = <T>(work: (tx: IDBTransaction, held: Cache, seen: Seen, uploads: LibUpload[]) => Promise<T>) =>
    run('readonly', [...FIXED, 'uploads'], async (tx) => {
      const { held, uploads } = await fresh(tx);
      return work(tx, held, await seenIn(tx, held, uploads), uploads);
    }, LONG_WORK_MS);

  /** 토막 하나가 붙은 행(자료 그대로). 같은 id의 글자는 하나만 둔다. 빈도의 단계는 행의 토막에 없으므로 z에서 온 것을 더한다 */
  async function indexed(tx: IDBTransaction, held: Cache, tag: string, lang?: Lang): Promise<Set<string>> {
    const name = lang && isBand(tag) ? `${tag}\u0000${lang}` : tag;
    let ids = held.tags.get(name);
    if (!ids) {
      const keys = (await ask(tx.objectStore('library').index('tags').getAllKeys(IDBKeyRange.only(tag)))) as string[];
      ids = new Set([...keys.map((id) => pooled(held, id)), ...(name === tag ? [] : (await bandsIn(tx, held, lang!)).get(tag.replace('!', '')) ?? [])]);
      held.tags.set(name, ids);
    }
    return ids;
  }
  async function uploaded(tx: IDBTransaction, held: Cache, upload: string): Promise<Set<string>> {
    return new Set(((await ask(tx.objectStore('library').index('upload').getAllKeys(IDBKeyRange.only(upload)))) as string[]).map((id) => pooled(held, id)));
  }
  const pooled = (held: Cache, id: string) => held.pool.get(id) ?? (held.pool.set(id, id), id);

  /** z에서 온 빈도의 단계: `freq:<단계>` → 행. 한 언어의 행을 모두 읽어야 알므로, 그때 순서에 쓰는 칸도 함께 들고 있는다 */
  async function bandsIn(tx: IDBTransaction, held: Cache, lang: Lang): Promise<Map<string, Set<string>>> {
    const old = held.bands.get(lang);
    if (old) return old;
    const out = new Map<string, Set<string>>();
    await eachRow(tx, lang, (row) => {
      const id = pooled(held, row.id);
      const light = lightRow(row);
      held.light.set(id, light);
      if (light.attrs !== row.attrs) { const tag = `freq:${light.attrs.freq}`; out.set(tag, (out.get(tag) ?? new Set<string>()).add(id)); }
    });
    held.bands.set(lang, out);
    return out;
  }

  /** 표시는 자료실과 따로 바뀌므로 볼 때마다 읽는다. 표시가 있는 말은 자료실의 행에 견주면 몇 되지 않는다 */
  async function seenIn(tx: IDBTransaction, held: Cache, uploads: LibUpload[]): Promise<Seen> {
    const tagged = new Map(uploads.flatMap((u) => Object.entries(u.tagged ?? {})));
    if (!held.tagged) {
      held.tagged = new Map();
      for (const [id, tags] of tagged) for (const t of fileTags({ extra: { tags } })) held.tagged.set(`tag:${t}`, (held.tagged.get(`tag:${t}`) ?? new Set<string>()).add(id));
    }
    const fromFiles = held.tagged;
    const store = tx.objectStore('library');
    const marks = (await ask<Mark[]>(tx.objectStore('marks').getAll())).filter((m) => m.off || m.tags || m.attrs);
    await Promise.all(marks.filter((m) => !held.marked.has(m.itemId)).map(async (m) => { held.marked.set(m.itemId, await ask(store.get(m.itemId))); }));
    const seen: Omit<Seen, 'names' | 'having'> = { off: new Set(), rows: new Map() };
    const changed = new Map<string, { on: string[]; off: string[] }>();
    const note = (tag: string, how: 'on' | 'off', id: string) => { const at = changed.get(tag) ?? { on: [], off: [] }; changed.set(tag, at); at[how].push(id); };
    for (const mark of marks) {
      if (mark.off) seen.off.add(mark.itemId);
      const row = held.marked.get(mark.itemId);
      if (!row) continue;
      // 만나기 전의 '대만에서 쓰지 않는 말'(tw)은 엔진이 가린다(nextUnseen)
      const said = Object.entries(mark.attrs ?? {}).filter(([name]) => name !== 'tw');
      const attrs = { ...lightRow(row).attrs };
      const data = attrs.freq === row.attrs.freq ? row.tags : [...row.tags, `freq:${attrs.freq}`, `freq!:${attrs.freq}`];
      for (const [name, a] of said) attrs[name] = a.v;
      if (said.length) seen.rows.set(row.id, { ...row, attrs });
      const kept = data.filter((tag) => !said.some(([name]) => tag.startsWith(`${name}:`) || tag.startsWith(`${name}!:`)));
      const own = said.flatMap(([name, a]) => a.v.split('|').flatMap((v) => [`${name}:${v}`, ...(isSure(a.by) ? [`${name}!:${v}`] : [])]));
      const inFile = { extra: { tags: tagged.get(row.id) ?? '' } };
      const named = (list: string[]) => list.map((t) => `tag:${t}`);
      const [had, now] = [new Set([...data, ...named(fileTags(inFile))]), new Set(mark.off ? [] : [...kept, ...own, ...named(tagsFor(mark, inFile))])];
      for (const tag of had) if (!now.has(tag)) note(tag, 'off', row.id);
      for (const tag of now) if (!had.has(tag)) note(tag, 'on', row.id);
    }
    const having = async (tag: string, lang: Lang) => {
      const [ids, diff] = [fromFiles.get(tag) ?? (await indexed(tx, held, tag, lang)), changed.get(tag)];
      if (!diff) return ids;
      const out = new Set([...ids, ...diff.on]);
      for (const id of diff.off) out.delete(id);
      return out;
    };
    return { ...seen, names: [...changed].filter(([, { on }]) => on.length).map(([tag]) => tag), having };
  }

  /** 시트와 종류의 짝마다의 구분. 무엇이 어느 구분인지는 엔진의 groupOf가 정한다 */
  async function rulesIn(tx: IDBTransaction): Promise<{ kind: string; sheet: string; group: Group }[]> {
    const [sheets, kinds] = [['', ...await tagNames(tx, 'sheet:')], await tagNames(tx, 'kind:')];
    return kinds.flatMap((kind) => sheets.map((sheet) => ({ kind, sheet, group: groupOf({ kind: kind.slice(5), tags: sheet ? [sheet] : [] }) })));
  }
  /** 행 → 구분. 행을 읽지 않고 색인으로 안다 */
  async function groupsIn(tx: IDBTransaction, held: Cache): Promise<Map<string, Group>> {
    if (held.groups) return held.groups;
    const rules = new Map((await rulesIn(tx)).map((r) => [`${r.kind} ${r.sheet}`, r.group]));
    const sheets = new Map<string, string>();
    for (const sheet of await tagNames(tx, 'sheet:')) for (const id of await indexed(tx, held, sheet)) if (!sheets.has(id)) sheets.set(id, sheet);
    const out = new Map<string, Group>();
    for (const kind of await tagNames(tx, 'kind:')) for (const id of await indexed(tx, held, kind)) out.set(id, rules.get(`${kind} ${sheets.get(id) ?? ''}`)!);
    return held.groups = out;
  }

  /** 조건의 묶음들. 묶음 안은 '또는', 묶음 사이는 '그리고'(엔진의 matchTags와 같은 뜻). skip은 뺄 속성 */
  async function groupsOf(tx: IDBTransaction, held: Cache, seen: Seen, q: DeckQuery): Promise<{ name: string; ids: Set<string> }[]> {
    const wanted: [string, string[] | undefined, 'upload'?][] = [
      ['lang', [`lang:${q.lang}`]], ['kind', q.kind?.map((v) => `kind:${v}`)], ['sheet', q.sheet?.map((v) => `sheet:${v}`)], ['\u0000upload', q.upload, 'upload'], ['\u0000tag', q.tags?.map((v) => `tag:${v}`)],
      ...Object.entries(q.attrs ?? {}).map(([name, values]): [string, string[]] => [name, values.map((v) => `${name}${q.sure ? '!' : ''}:${v}`)]),
    ];
    const out: { name: string; ids: Set<string> }[] = [];
    for (const [name, tags, index] of wanted) {
      if (!tags?.length) continue;
      const sets = await Promise.all(tags.map((tag) => (index ? uploaded(tx, held, tag) : seen.having(tag, q.lang))));
      out.push({ name, ids: sets.length === 1 ? sets[0]! : new Set(sets.flatMap((s) => [...s])) });
    }
    return out;
  }

  async function matching(tx: IDBTransaction, held: Cache, seen: Seen, q: DeckQuery, skip?: string): Promise<string[]> {
    const groups = (await groupsOf(tx, held, seen, q)).filter((g) => g.name !== skip).map((g) => g.ids).sort((a, b) => a.size - b.size);
    const not = await Promise.all((q.not ?? []).map((tag) => seen.having(tag, q.lang)));
    return [...groups[0]!].filter((id) => groups.every((ids) => ids.has(id)) && !not.some((ids) => ids.has(id)));
  }

  async function lightOf(tx: IDBTransaction, held: Cache, seen: Seen, ids: string[]): Promise<(id: string) => Light> {
    const store = tx.objectStore('library');
    await Promise.all(ids.filter((id) => !held.light.has(id)).map(async (id) => {
      const row = await ask<LibEntry | undefined>(store.get(id));
      if (row) held.light.set(id, lightRow(row));
    }));
    return (id) => seen.rows.get(id) ?? held.light.get(id)!;
  }

  /** 3장의 순서: 정한 속성들의 값 순서, 빈도, 급수와 가나다, 파일 순. newest는 나중에 올린 파일 먼저(엔진의 wordsOrder) */
  function sorter(deck: Deck, light: (id: string) => Light, uploads: LibUpload[]): (a: string, b: string) => number {
    const place = new Map(uploads.map((u, i) => [u.id, i]));
    const orders = new Map(uploads.flatMap((u) => Object.entries(u.attrs ?? {})).map(([name, a]) => [name, new Map(a.values.map((v, i) => [v, i]))]));
    /** 순서가 정해지지 않은 값은 그 뒤, 값이 없으면 맨 뒤 */
    const rank = (e: Light, name: string) => {
      const value = e.attrs[name]?.split('|')[0];
      return value === undefined ? Infinity : orders.get(name)?.get(value) ?? (Number(/\d+/.exec(value)?.[0] ?? 0) + 1000);
    };
    const compare = (x: number, y: number) => (x === y ? 0 : x < y ? -1 : 1);
    const file = (a: Light, b: Light) => compare(place.get(a.upload) ?? 0, place.get(b.upload) ?? 0) || a.n - b.n;
    const sort = deck.sort?.length ? deck.sort : ['file'];
    return (idA, idB) => {
      const [a, b] = [light(idA), light(idB)];
      for (const name of sort) {
        const by = name === 'file' ? file(a, b) : name === 'newest' ? compare(place.get(b.upload) ?? 0, place.get(a.upload) ?? 0) : compare(rank(a, name), rank(b, name));
        if (by) return by;
      }
      return compare(b.z ?? -1, a.z ?? -1) || compare(rank(a, 'cefr'), rank(b, 'cefr')) || (a.attrs.cefr ? compareText(a.key, b.key) : 0) || file(a, b);
    };
  }

  const rowsOf = (tx: IDBTransaction, lang: Lang) => ask<LibEntry[]>(tx.objectStore('library').index('tags').getAll(IDBKeyRange.only(`lang:${lang}`)));

  /**
   * 자료실의 행이 바뀐 뒤에 하는 일. 저장된 항목과 문장은 언제나 '자료 + 고침'이다(DESIGN 9.7): 고침, 문장, 제외, 카드의 처음 문장이 있을 자리는
   * 엔진의 refix가 정하고 여기서는 돌려받은 것을 쓴다. 행이 바뀌었는지가 아니라 항목이 그것과 다른지를 본다:
   * 자료를 지웠다 받거나, 빠졌던 행이 돌아오거나, 도중에 어긋난 것도 다시 받으면 맞는다.
   * before: 바뀌기 전의 행. gone: 자료실에서 없어진 행
   */
  async function follow(tx: IDBTransaction, { rows, before, gone, src, rekept }: { rows: LibEntry[]; before: Map<string, LibEntry>; gone: string[]; src: string; rekept?: boolean }): Promise<void> {
    const [items, variants, cards] = [tx.objectStore('items'), tx.objectStore('variants'), tx.objectStore('cards')];
    // 한 번에 읽는다. 만난 말마다 물으면 1,500개에 0.6초가 걸리고 그동안 답을 저장하지 못한다
    const met = new Map((await ask<Item[]>(items.getAll())).filter((it) => it.by === 'library').map((it) => [it.id, it]));
    const mine = (await ask<Variant[]>(variants.getAll())).filter((v) => met.has(v.item));
    const sentences = grouped(mine, (v) => v.item);
    // 대화의 항목으로 합쳐진 말의 카드도 이 행의 예문을 처음 문장으로 가리킨다
    const learning = grouped((await ask<Card[]>(cards.getAll())), (c) => exampleOf(c.srcRef) ?? c.itemId);
    await dropEmpty(tx);
    const owns = await ownsIn(tx, undefined, mine);
    const settle = (id: string, now: LibEntry | undefined) => {
      const [old, own, stored] = [met.get(id), owns.get(id) ?? { flags: [] }, sentences.get(id) ?? []];
      if (!old && !owns.has(id)) return;
      // of가 없는 옛 제외 표시: 자리로만 적혀 있다. 그 자리의 글은 바뀌기 전의 행에 있다
      const text = (ref: string) => before.get(id)?.ex[Number(ref.slice(ref.lastIndexOf(':') + 1)) - 1]?.text ?? stored.find((v) => v.id === ref)?.text;
      /** 만나지 않은 말의 별표 붙은 문장이 없어진다: 번역과 병음은 바뀌기 전의 행에만 있다 */
      const lost = (f: Flag, of: string | undefined) => { const x = f.star && !f.was && !stored.some((v) => v.id === f.sentenceRef) && !now?.ex.some((y) => y.text === of) && before.get(id)?.ex.find((y) => y.text === of); return x ? { was: wasOf(x) } : {}; };
      const flags = own.flags.map((f) => { const of = f.of ?? (exampleOf(f.sentenceRef) && text(f.sentenceRef)); const next = { ...f, ...(of !== undefined && { of }), ...lost(f, of) }; return same(next, f) ? f : next; });
      const next = refix(id, now, { ...own, flags }, stored, learning.get(id) ?? [], { rekept });
      putOwn(tx, next);
      if (!now) for (const [i, f] of flags.entries()) if (f.was && !own.flags[i]!.was && !next.flags.some((g) => g.sentenceRef === f.sentenceRef)) putFlag(tx, f);
      if (!old || !next.entry) return;
      const item = { ...promote(next.entry, src, old.met).item, ...learnedIn(old) };
      if (!same(item, old)) items.put(item);
      for (const v of next.remove) variants.delete(v);
      for (const v of next.put) if (!stored.some((x) => same(x, v))) variants.put(v);
      for (const card of next.cards) cards.put(card);
    };
    for (const id of gone) settle(id, undefined);
    for (const entry of rows) settle(entry.id, entry);
  }

  /** 올린 파일의 줄. 그 행들의 태그를 함께 적고, 다른 파일의 줄에서는 이 파일이 가져온 행의 태그를 지운다 */
  async function putUpload(tx: IDBTransaction, upload: LibUpload, rows: LibEntry[]): Promise<void> {
    const store = tx.objectStore('uploads');
    const mine = new Set(rows.map((e) => e.id));
    for (const other of await ask<LibUpload[]>(store.getAll())) {
      if (other.id === upload.id || !Object.keys(other.tagged ?? {}).some((id) => mine.has(id))) continue;
      store.put({ ...other, tagged: Object.fromEntries(Object.entries(other.tagged!).filter(([id]) => !mine.has(id))) });
    }
    const tagged = Object.fromEntries(rows.flatMap((e) => (fileTags(e).length ? [[e.id, e.extra!.tags!] as const] : [])));
    store.put({ ...upload, ...(Object.keys(tagged).length && { tagged }) });
  }

  /**
   * 원본에서 한 행으로 합친 두 뜻(LibFile.merged) 가운데 없어진 쪽을 이미 만났으면, 합친 행의 말이 그 카드의 기억을 이어받는다. 그대로 두면 덱이 합친 행을 새 단어로 또 내어
   * 같은 말의 카드가 둘이 되고, 고친 뜻이 배우던 카드에 오지 않는다. 옮기는 것은 사용자가 손으로 합칠 때와 같은 함수(mergeWords)이고 풀 수 있다.
   * 지운 말과 이미 다른 말로 합쳐진 말은 건드리지 않는다
   */
  async function join(tx: IDBTransaction, file: LibFile, rows: LibEntry[]): Promise<void> {
    const pairs = Object.entries(file.merged ?? {});
    if (!pairs.length) return;
    const [items, variants, cards, marks] = [tx.objectStore('items'), tx.objectStore('variants'), tx.objectStore('cards'), tx.objectStore('marks')];
    const byId = new Map(rows.map((e) => [e.id, e]));
    for (const [fromId, intoId] of pairs) {
      const [from, met, row] = [await ask<Item | undefined>(items.get(fromId)), await ask<Item | undefined>(items.get(intoId)), byId.get(intoId)];
      if (!from || from.aliasOf || met?.aliasOf || !row) continue;
      const said = (await Promise.all([fromId, intoId].map((id) => ask<Mark | undefined>(marks.get(id))))).filter((m) => m !== undefined);
      if (said.some((m) => m.off)) continue;
      const made = met ? null : promote((await withFixes(tx, [row]))[0]!.entry, file.name, from.met);
      const fresh = made && { ...made, item: { ...made.item, ...learnedIn(from) } };
      const held = (await Promise.all([fromId, intoId].map((id) => ask<Card[]>(cards.getAll(IDBKeyRange.bound([id], [id, []])))))).flat();
      const s: Snapshot = { packs: [], variants: [], items: [from, met ?? fresh!.item], cards: held, progress: [], days: [], flags: [], marks: said, settings: { courses: [], minutes: 20, levels: {} } };
      const ch = mergeWords(s, fromId, intoId, { ms: Date.now(), tz: 0 });
      if ('refused' in ch || guardRemovals((key) => held.find((k) => cardKey(k) === key), ch).length) continue;
      if (fresh) { items.put(fresh.item); for (const v of fresh.variants) variants.put(v); }
      for (const it of ch.items ?? []) items.put(it);
      for (const k of ch.cards) cards.put(k);
      for (const k of ch.removedCards) cards.delete([k.itemId, k.dir]);
      for (const m of ch.marks) putMark(tx, m);
    }
  }

  /**
   * 0.13.0을 처음 열 때 한 번(store.ts의 refirst): 만난 말 가운데 예문에 판정이 있거나 카드가 옛 문장(`kept-<n>`)에 남은 것을 지금의 자료와 다시 맞춘다. 0.12.0까지의 규칙은 새 파일이
   * 갈아 넣은 문장 대신 옛 문장을 남겼고, 밋밋하다는 판정을 문장에 옮기지 않았다. 그 말들만 같은 파일을 다시 받은 것과 같다. 옛 규칙이 남긴 문장에 선 카드도 쓸 문장으로 옮긴다는 것만 다르다
   */
  async function resettle(tx: IDBTransaction): Promise<void> {
    const store = tx.objectStore('library');
    const met = (await ask<Item[]>(tx.objectStore('items').getAll())).filter((it) => it.by === 'library');
    const kept = new Set((await ask<Card[]>(tx.objectStore('cards').getAll())).flatMap((k) => (/:kept-\d+$/.test(k.srcRef ?? '') ? [exampleOf(k.srcRef)] : [])));
    const rows = (await Promise.all(met.map((it) => ask<LibEntry | undefined>(store.get(it.id))))).filter((e) => e !== undefined && (kept.has(e.id) || e.ex.some((x) => x.bad || x.dull))) as LibEntry[];
    for (const u of await uploadsIn(tx)) {
      const own = rows.filter((e) => e.upload === u.id);
      if (own.length) await follow(tx, { rows: own, before: new Map(own.map((e) => [e.id, e])), gone: [], src: u.name, rekept: true });
    }
  }

  /** 한 트랜잭션에서 자료실을 바꾼다. 도중에 실패하거나 닫히면 앞의 자료실이 그대로 남는다. */
  const writing = <T>(work: (tx: IDBTransaction) => Promise<T>) => inOrder(async () => {
    const result = await run('readwrite', ['library', 'uploads', 'items', 'variants', 'cards', 'marks', 'flags'], work, LONG_WORK_MS);
    cache = null;
    return result;
  });

  const entries = (ids: string[]) => run('readonly', FIXED, async (tx) => {
    const store = tx.objectStore('library');
    const rows = await Promise.all(ids.map((id) => ask<LibEntry | undefined>(store.get(id))));
    return (await withFixes(tx, rows.filter((row) => row !== undefined))).map(({ entry }) => entry);
  });

  const lookup: LibraryStore['lookup'] = (lang, keys) => run('readonly', FIXED, async (tx) => {
    const store = tx.objectStore('library');
    const index = store.index('lang+key');
    // 글 한 편에서 나올 수 있는 표현의 열쇠는 5천 개쯤이다. 그때는 여러 단어 표현을 한 번에 읽어 고른다(표현은 2천 행 남짓)
    const phrases = new Set(keys.filter((key) => key.includes(' ')));
    const isMany = phrases.size > MANY_KEYS;
    const [exprs, found] = await Promise.all([
      isMany ? ask<LibEntry[]>(store.index('tags').getAll(IDBKeyRange.only('kind:expr'))) : [],
      Promise.all([...new Set(keys)].filter((key) => !isMany || !phrases.has(key)).map((key) => ask<LibEntry[]>(index.getAll(IDBKeyRange.only([lang, key]))))),
    ]);
    return (await withFixes(tx, [
      ...exprs.filter((row) => row.lang === lang && phrases.has(row.key)).sort((a, b) => a.n - b.n),
      ...found.flatMap((rows) => rows.sort((a, b) => (a.sense ?? 1) - (b.sense ?? 1) || a.n - b.n)),
    ])).flatMap(({ entry, own }) => (own?.mark?.off ? [] : [entry]));
  });

  /** 덱에 드는 행: 조건에 맞고 쓸 예문이 있는 것. noExample은 예문이 없어 빠진 수. 무작위 덱과 뽑아 둔 덱(picked)은 차례까지 정해져 있다(isOrdered) */
  async function usableOf(tx: IDBTransaction, held: Cache, seen: Seen, { query, sort, seed, pick, picked }: Playing): Promise<{ ids: string[]; noExample: number; isOrdered: boolean }> {
    const usable = await seen.having(USABLE, query!.lang);
    if (picked) return { ids: picked.filter((id) => usable.has(id)), noExample: 0, isOrdered: true };
    const all = await matching(tx, held, seen, query!);
    const ids = all.filter((id) => usable.has(id));
    if (sort?.[0] !== 'random') return { ids, noExample: all.length - ids.length, isOrdered: false };
    return { ids: scattered(ids, seed ?? 0).slice(0, pick), noExample: pick === undefined ? all.length - ids.length : 0, isOrdered: true };
  }

  const members: LibraryStore['members'] = (deck) => reading(async (tx, held, seen, uploads) => {
    if (!deck.query) return { ids: [], keys: [], levels: [], noExample: 0 };
    const { ids, noExample, isOrdered } = await usableOf(tx, held, seen, deck);
    const light = await lightOf(tx, held, seen, ids);
    if (!isOrdered) ids.sort(sorter(deck, light, uploads));
    const rows = ids.map(light);
    const name = levelOf(deck.query, rows);
    return { ids, keys: rows.map((e) => e.key), levels: rows.map((e) => (e.attrs[name] ? `${name}:${e.attrs[name].split('|')[0]}` : '')), noExample };
  });

  /**
   * 한 언어의 행을 열쇠의 순서로 모두 훑는다. 한꺼번에 들지 않고 나누어 읽는다. 하나씩 넘기는 cursor보다 훨씬 빠르다.
   * 다음 묶음은 앞 묶음의 마지막 열쇠부터 다시 읽는다: 열쇠가 같은 행(뜻이 여럿인 말)이 묶음 사이에서 갈라질 수 있다
   */
  async function eachRow(tx: IDBTransaction, lang: Lang, see: (row: LibEntry) => void): Promise<void> {
    const index = tx.objectStore('library').index('lang+key');
    let [from, last] = ['', new Set<string>()];
    for (;;) {
      const rows = await ask<LibEntry[]>(index.getAll(IDBKeyRange.bound([lang, from], [lang, []]), BATCH));
      for (const row of rows) if (!last.has(row.id)) see(row);
      if (rows.length < BATCH) return;
      from = rows.at(-1)!.key;
      last = new Set(rows.filter((row) => row.key === from).map((row) => row.id));
    }
  }

  const library: LibraryStore = {
    readTable,
    readLibFile,

    known: (lang) => run('readonly', ['library'], async (tx) =>
      Object.fromEntries((await rowsOf(tx, lang)).map((e): [string, Known] => [e.id, { rev: e.rev, clean: e.clean === true, sum: e.sum, upload: e.upload }])), LONG_WORK_MS),

    save: (...plans: UploadPlan[]) => writing(async (tx) => {
      const store = tx.objectStore('library');
      for (const { entries, upload, removed } of plans) {
        const rows = new Map((await rowsOf(tx, upload.lang)).map((e) => [e.id, e]));
        // 미리 보기를 만든 뒤에 다른 창이 정리본을 넣었어도 정리본이 이긴다.
        const own = entries.filter((entry) => !rows.get(entry.id)?.clean);
        for (const entry of own) store.put(entry);
        const gone = removed.filter((id) => rows.get(id)?.upload === upload.id && !rows.get(id)?.clean);
        for (const id of gone) store.delete(id);
        await follow(tx, { rows: own, before: rows, gone, src: upload.name });
        await putUpload(tx, upload, own);
      }
    }),

    saveLibFile: (file, bytes, sha256, at) => writing(async (tx) => {
      const store = tx.objectStore('library');
      const upload = `lib:${file.lang}:${file.name}`;
      const before = new Map((await rowsOf(tx, file.lang)).map((e) => [e.id, e]));
      const counts = { added: 0, changed: 0, same: 0 };
      const now: LibEntry[] = [];
      file.entries.forEach((entry, n) => {
        const old = before.get(entry.id);
        const sum = sumOf(entry);
        const isSame = old?.clean === true && old.sum === sum;
        counts[!old ? 'added' : isSame ? 'same' : 'changed'] += 1;
        const row: LibEntry = { ...entry, rev: !old ? entry.rev : isSame ? old.rev : Math.max(old.rev + 1, entry.rev), sum, upload, n, clean: true };
        if (!isSame || old.n !== n || old.upload !== upload) store.put(row);
        now.push(row);
      });
      // 같은 이름의 정리본에 이제 없는 행. 이미 올라온 항목은 items에 남는다.
      const here = new Set(now.map((e) => e.id));
      const gone = [...before.values()].filter((e) => e.upload === upload && !here.has(e.id)).map((e) => e.id);
      for (const id of gone) store.delete(id);
      await follow(tx, { rows: now, before, gone, src: file.name });
      await join(tx, file, now);
      const cols = Object.fromEntries(Object.entries(file.attrs).map(([name, a]) => [name, { to: `attr:${name}`, by: a.src ? 'source' as const : 'guess' as const, ...(a.src && { src: a.src }) }]));
      await putUpload(tx, {
        id: upload, name: file.name, bytes, sha256, at, lang: file.lang, attrs: file.attrs, sheets: [{ name: file.name, kind: 'clean', rows: file.entries.length, cols }],
      }, now);
      return counts;
    }),

    lookup,

    async search(lang, q, limit) {
      const want = fold(q);
      if (!want) return [];
      const ids = await reading(async (tx, held, { off }) => {
        held.search ??= (await ask<LibEntry[]>(tx.objectStore('library').getAll())).map(foldedOf);
        // 고친 말은 고친 뜻과 읽기로 찾는다. 고침은 자료실과 따로 바뀌므로 찾을 때마다 본다
        const fixed = await fixesIn(tx);
        const hits: { id: string; near: number; rank: number; size: number }[] = [];
        for (const e of held.search) {
          if ((lang !== null && e.lang !== lang) || off.has(e.id)) continue;
          const fix = fixed.get(e.id);
          const names = [e.lemma, fix?.read ? fold(fix.read.v) : e.read];
          const near = names.includes(want) ? 0 : names.some((n) => n.startsWith(want)) ? 1 : names.some((n) => n.includes(want)) ? 2 : (fix?.ko ? fold(fix.ko.v) : e.ko).includes(want) || e.rest.includes(want) ? 3 : -1;
          if (near >= 0) hits.push({ id: e.id, near, rank: e.rank, size: e.lemma.length });
        }
        // 같은 것, 앞부분이 같은 것, 가운데에 든 것, 뜻에 든 것. 그 안에서는 자주 쓰는 것과 짧은 것
        return hits.sort((a, b) => a.near - b.near || b.rank - a.rank || a.size - b.size || compareText(a.id, b.id)).slice(0, Math.min(limit, SEARCH_KEEP)).map((h) => h.id);
      });
      return entries(ids);
    },

    /** 한 언어의 문장을 처음 한 번만 읽어 찾는 모양으로 들고 있는다. 그 뒤로는 들고 있는 것을 훑고, 맞는 행만 읽는다 */
    async searchLines(lang, q, limit) {
      const ids = await run('readonly', [...FIXED, 'uploads', 'items'], async (tx) => {
        const { held, uploads } = await fresh(tx);
        let all = held.lines.get(lang);
        if (!all) {
          const list: Lines[] = [];
          await eachRow(tx, lang, (row) => { const own = linesOf(row); if (own.lines.length) list.push(own); });
          held.lines.set(lang, all = list);
        }
        if (!q.trim()) return [];
        const { off } = await seenIn(tx, held, uploads);
        const met = new Set((await ask(tx.objectStore('items').getAllKeys())) as string[]);
        // 고침과 제외는 자료실과 따로 바뀌므로 찾을 때마다 본다. 그런 행은 몇 되지 않아 그때 다시 읽는다
        const flags = (await ask<Flag[]>(tx.objectStore('flags').getAll(IDBKeyRange.bound('v:', 'v:\uffff')))).filter((f) => !f.resolved || f.fix);
        const out = new Set(flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
        const changed = [...new Set(flags.map((f) => exampleOf(f.sentenceRef)))].filter((id) => id !== undefined && !met.has(id) && !off.has(id)) as string[];
        const rows = (await Promise.all(changed.map((id) => ask<LibEntry | undefined>(tx.objectStore('library').get(id))))).filter((row) => row?.lang === lang) as LibEntry[];
        const now = new Map((await withFixes(tx, rows)).map(({ entry }) => [entry.id, linesOf(entry)]));
        const match = lineFinder(lang, q);
        const hits: { id: string; size: number }[] = [];
        for (const row of all) {
          if (met.has(row.id) || off.has(row.id)) continue;
          let size = Infinity;
          for (const x of (now.get(row.id) ?? row).lines) if (x.size < size && match(x) && !out.has(x.ref)) size = x.size;
          if (size < Infinity) hits.push({ id: row.id, size });
        }
        return hits.sort((a, b) => a.size - b.size || compareText(a.id, b.id)).slice(0, limit).map((h) => h.id);
      }, LONG_WORK_MS);
      return entries(ids);
    },

    members,

    entries,

    flashRows: async (s, want) => {
      if (!want) return [];
      const deck = s.decks?.find((d) => d.id === want.deck);
      const own = deck ?? { id: `fresh:${want.query.lang}`, sort: ['priority'] };
      const asked = { ...own, ...wordsOrder(own, s.settings), query: want.query } as Deck;
      const m = await members(asked);
      const group = want.group && await reading((tx, held) => groupsIn(tx, held));
      const at = m.ids.map((_, i) => i).filter((i) => !group || want.group!.includes(group.get(m.ids[i]!)!));
      const unseen = nextUnseen(s, asked, { ids: at.map((i) => m.ids[i]!), keys: at.map((i) => m.keys[i]!) }, deck?.first?.length ? Infinity : want.n);
      return entries(byFirst(unseen.map((id) => ({ id })), deck?.first).slice(0, want.n).map(({ id }) => id)); // 목록에서 모른다고 누른 말이 먼저다
    },

    /** 급수의 색인으로 후보를 알고, 씨앗의 차례로 조금씩 읽으며 모자란 품사를 채운다. 한 언어의 행을 모두 읽지 않는다 */
    quizRows: async (s, want, seed) => {
      if (!want) return [];
      const ids = await reading(async (tx, held, seen) => {
        const all = await seen.having(`lang:${want.lang}`, want.lang);
        const groups = want.group && await groupsIn(tx, held);
        const joined = new Set(s.items.filter((it) => it.aliasOf).map((it) => it.id));
        const open = new Map<string, number>((want.group ?? [undefined]).flatMap((g) => want.pos.map((pos) => [`${g ?? ''} ${pos}`, want.n] as const)));
        const out: string[] = [];
        const looked = new Set<string>();
        const store = tx.objectStore('library');
        let budget = QUIZ_READS;
        for (const tag of [...want.levels, null]) {
          const near = tag === null ? all : await seen.having(tag, want.lang);
          const list = scattered([...near].filter((id) => all.has(id) && !looked.has(id) && !joined.has(id) && (!groups || want.group!.includes(groups.get(id)!))), seed);
          for (let i = 0; i < list.length && open.size && budget > 0; i += QUIZ_STEP) {
            const step = list.slice(i, i + QUIZ_STEP);
            const missing = step.filter((id) => !held.pos.has(id));
            budget -= missing.length;
            await Promise.all(missing.map(async (id) => { held.pos.set(id, (await ask<LibEntry | undefined>(store.get(id)))?.pos ?? ''); }));
            for (const id of step) {
              looked.add(id);
              const pos = held.pos.get(id)!;
              const fits = (pos ? pos.split(/\s*[,，]\s*/) : ['']).map((p) => `${groups ? groups.get(id) : ''} ${p}`).filter((key) => open.has(key));
              if (!fits.length) continue;
              out.push(id);
              for (const key of fits) { const left = open.get(key)! - 1; if (left) open.set(key, left); else open.delete(key); }
            }
          }
          if (!open.size || budget <= 0) break;
        }
        return out;
      });
      return entries(ids);
    },

    flashCount: (s, want) => (!want ? Promise.resolve(0) : reading(async (tx, held, seen) => {
      const group = want.group && await groupsIn(tx, held);
      const ids = (await usableOf(tx, held, seen, { ...s.decks?.find((d) => d.id === want.deck), query: want.query })).ids.filter((id) => !group || want.group!.includes(group.get(id)!));
      // 규칙(nextUnseen)은 열쇠를 '이미 배우는 말인가'에만 쓴다. 행을 읽어 열쇠를 얻는 대신, 배우는 말의 행을 열쇠로 찾아 그 열쇠만 준다
      const index = tx.objectStore('library').index('lang+key');
      const known = new Map((await Promise.all([...coveredKeys(s, want.query.lang)].map(async (key) =>
        ((await ask(index.getAllKeys(IDBKeyRange.only([want.query.lang, key])))) as string[]).map((id) => [id, key] as const)))).flat());
      return nextUnseen(s, { query: want.query } as Deck, { ids, keys: ids.map((id) => known.get(id) ?? '') }, Infinity).length;
    })),

    /**
     * 앱을 열 때마다 부르므로 센 것을 적어 둔다(settings 저장소의 제 줄. 설정도 백업도 아니다). 자료와 구분의 규칙, 지운 말이 그때와 같을 때만 쓴다.
     * 적지 못해도 된다: 다음에 다시 센다
     */
    async groups() {
      const { stamp, isKept, groups } = await run('readonly', [...FIXED, 'uploads', 'settings'], async (tx) => {
        const { held, uploads } = await fresh(tx);
        if (!uploads.length) return { stamp: '', isKept: true, groups: undefined };
        const seen = await seenIn(tx, held, uploads);
        const stamp = JSON.stringify([held.stamp, await rulesIn(tx), ...(seen.off.size ? [[...seen.off].sort()] : [])]);
        const old = await ask<{ stamp: string; groups: Snapshot['groups'] } | undefined>(tx.objectStore('settings').get(GROUPS));
        if (old?.stamp === stamp) return { stamp, isKept: true, groups: old.groups };
        const [group, english] = [await groupsIn(tx, held), await indexed(tx, held, 'lang:en')];
        const out: NonNullable<Snapshot['groups']> = {};
        for (const id of await seen.having(USABLE, 'en')) {
          const of = (out[english.has(id) ? 'en' : 'zh-TW'] ??= {});
          const name = group.get(id)!;
          of[name] = (of[name] ?? 0) + 1;
        }
        return { stamp, isKept: false, groups: out };
      }, LONG_WORK_MS);
      if (!isKept) await run('readwrite', ['settings'], async (tx) => { tx.objectStore('settings').put({ name: GROUPS, stamp, groups }); }).catch(() => {});
      return groups;
    },

    async partnersOf(items) {
      const list = items.flatMap((item) => (item.lang ? partners(item, item.lang).map((p) => ({ ...p, item, lang: item.lang!, key: libKey(item.lang!, p.text) })) : []));
      const langs = [...new Set(list.map((p) => p.lang))];
      const rows = (await Promise.all(langs.map((lang) => lookup(lang, [...new Set(list.filter((p) => p.lang === lang).map((p) => p.key))])))).flat();
      const byKey = grouped(rows, (e) => `${e.lang} ${e.key}`);
      const out: Record<string, Record<string, string>> = {};
      for (const p of list) {
        const ko = meant((byKey.get(`${p.lang} ${p.key}`) ?? []).filter((e) => e.id !== p.item.id), p);
        if (ko !== undefined) (out[p.item.id] ??= {})[p.text] = ko;
      }
      return out;
    },

    readingsOf: async (asked) => {
      const chars = new Set(asked.flatMap(({ lang, word }) => (lang === 'en' ? [] : word.match(/\p{Script=Han}/gu) ?? [])));
      if (!chars.size) return [];
      return run('readonly', FIXED, async (tx) => {
        const fixed = await fixesIn(tx);
        const out: { lemma: string; read?: string; extra?: Record<string, string> }[] = [];
        await eachRow(tx, 'zh-TW', ({ id, lemma, read, extra }) => {
          if (![...lemma].some((ch) => chars.has(ch))) return;
          const mine = fixed.get(id)?.read?.v ?? read;
          out.push({ lemma, ...(mine !== undefined && { read: mine }), ...(extra?.readCN && { extra: { readCN: extra.readCN } }) });
        });
        return out;
      }, LONG_WORK_MS);
    },

    facets: (q) => reading(async (tx, held, seen) => {
      held.names ??= await tagNames(tx);
      const [usable, bands] = [await seen.having(USABLE, q.lang), await bandsIn(tx, held, q.lang)];
      const base = new Map<string, Set<string>>();
      const out: Record<string, Record<string, { all: number; sure: number }>> = {};
      for (const tag of new Set([...held.names, ...seen.names, ...bands.keys()].sort())) {
        const [, name, value] = /^([^:!]+):(.*)$/su.exec(tag) ?? [];
        if (!name || NOT_FACETS.has(name)) continue;
        // 고른 묶음 자신의 조건은 빼고 센다. B2를 켜도 C1의 수가 0이 되지 않는다.
        const own = name in (q.attrs ?? {}) || name === 'kind' || name === 'sheet' ? name : '';
        if (!base.has(own)) base.set(own, new Set((await matching(tx, held, seen, q, own)).filter((id) => usable.has(id))));
        const rows = base.get(own)!;
        const all = countIn(await seen.having(tag, q.lang), rows);
        if (all) (out[name] ??= {})[value!] = { all, sure: countIn(await seen.having(`${name}!:${value}`, q.lang), rows) };
      }
      return out;
    }),

    uploads: () => run('readonly', ['uploads'], uploadsIn),

    removeUpload: (id) => writing(async (tx) => {
      const store = tx.objectStore('library');
      const rows = await ask<LibEntry[]>(store.index('upload').getAll(IDBKeyRange.only(id)));
      for (const e of rows) store.delete(e.id);
      tx.objectStore('uploads').delete(id);
      await follow(tx, { rows: [], before: new Map(rows.map((e) => [e.id, e])), gone: rows.map((e) => e.id), src: '' });
    }),
  };
  return { library, resettle };
}

/** 빈도의 단계의 토막인가. 행의 토막에는 파일이 스스로 적은 것만 있다 */
const isBand = (tag: string) => tag.startsWith('freq:') || tag.startsWith('freq!:');

/** 순서에 쓰는 칸. 파일이 빈도의 단계를 적지 않았으면 z에서 온 것을 더한다(엔진의 promote와 같다) */
function lightRow({ key, attrs, z, n, upload, lang }: LibEntry): Light {
  const freq = attrs.freq ? undefined : freqOf(lang, z);
  return { key, attrs: freq ? { ...attrs, freq } : attrs, z, n, upload };
}

/** 무작위의 차례: 행마다 제 이름에서 나온 수의 순서. 목록을 통째로 섞지 않는다: 행이 하나 빠지거나 늘어도 나머지의 차례는 그대로다 */
function scattered(ids: string[], seed: number): string[] {
  const at = new Map(ids.map((id) => [id, seedOf(`${seed}:${id}`)]));
  return [...ids].sort((a, b) => at.get(a)! - at.get(b)! || compareText(a, b));
}

/** 항목에 적힌 것 가운데 자료가 아니라 배우며 생긴 것: 합쳐진 곳, 낱말 확인의 목록에서 넘긴 날, 아는 말 확인에 뽑힌 날. 새 자료를 받아도 남는다(만난 날은 promote에 준다) */
const learnedIn = ({ aliasOf, passed, probed }: Item): Partial<Item> => ({ ...(aliasOf && { aliasOf }), ...(passed !== undefined && { passed }), ...(probed !== undefined && { probed }) });

/** 저장한 것과 같은지. 칸의 차례만 다르면 다르다고 보고 한 번 더 쓴다 */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function grouped<T>(list: T[], keyOf: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of list) {
    const group = out.get(keyOf(x));
    if (group) group.push(x);
    else out.set(keyOf(x), [x]);
  }
  return out;
}

/** 덱의 낱말을 어느 급수로 세는가: 덱의 조건에 쓴 것, 없으면 그 언어의 첫 급수. 중국어는 TOCFL이 하나도 없는 덱이면 HSK */
function levelOf(q: DeckQuery, rows: Light[]): string {
  const names = q.lang === 'en' ? ['cefr'] : ['tocfl', 'hsk'];
  return names.find((name) => q.attrs?.[name]?.length) ?? names.find((name) => rows.some((e) => e.attrs[name])) ?? names[0]!;
}

/** 뜻을 함께 보일 짝: 비슷한 말, 반대말, 격식의 짝 */
const partners = (x: Pick<Item, 'extra' | 'kind' | 'attrs'>, lang: Lang) =>
  usesOf(x, lang).flatMap((u) => (u.kind === 'near' || u.kind === 'opposite' || u.kind === 'formal' ? u.parts.map((part) => ({ kind: u.kind, text: part.text })) : []));

/** 짝의 행이 여럿일 때 그 항목이 말하는 뜻. 뜻이 하나이거나, 그쪽도 이 항목을 짝으로 적었거나, (반대말이 아니면) 뜻이 겹치는 것이 하나일 때만 안다. 틀린 뜻을 보이느니 뺀다 */
function meant(rows: LibEntry[], { item, lang, kind }: { item: Pick<Item, 'lemma' | 'ko'>; lang: Lang; kind: string }): string | undefined {
  const only = (list: LibEntry[]) => { const kos = new Set(list.map((e) => e.ko)); return kos.size === 1 ? list[0]!.ko : undefined; };
  const mine = libKey(lang, item.lemma);
  return only(rows)
    ?? only(rows.filter((e) => partners({ extra: e.extra, kind: e.kind }, lang).some((p) => p.kind === kind && libKey(lang, p.text) === mine)))
    ?? (kind === 'opposite' ? undefined : only(rows.filter((e) => sameMeaning(e.ko, item.ko))));
}

/** 찾기에 쓰는 모양 */
const foldedOf = (e: LibEntry): Folded => ({
  id: e.id, lang: e.lang, lemma: fold(e.lemma), read: fold(e.read ?? ''), ko: fold(e.ko), rest: [e.extra?.koAlt ?? '', e.extra?.simp ?? ''].map(fold).join('\n'), rank: (e.sense ?? 1) > 1 ? -1 : e.z ?? 0,
});

const linesOf = (e: LibEntry): Lines => ({ id: e.id, lines: e.ex.flatMap((x, i) => (x.bad ? [] : [{ ...lookOf(x), ref: `v:${e.id}:${i + 1}`, size: x.text.length }])) });

const compareText = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

function countIn(ids: Set<string>, rows: Set<string>): number {
  const [small, large] = ids.size < rows.size ? [ids, rows] : [rows, ids];
  let n = 0;
  for (const id of small) if (large.has(id)) n += 1;
  return n;
}

/** 쓰인 토막의 이름 모두. start를 주면 그렇게 시작하는 것만 */
function tagNames(tx: IDBTransaction, start = ''): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const names: string[] = [];
    const request = tx.objectStore('library').index('tags').openKeyCursor(start ? IDBKeyRange.bound(start, `${start}\uffff`) : null, 'nextunique');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve(names);
      names.push(String(cursor.key));
      cursor.continue();
    };
  });
}
