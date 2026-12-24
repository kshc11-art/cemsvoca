// 단어 자료의 엑셀에서 앱에 넣는 파일(cems-lib-1)을 만든다. 표에 틀린 곳이 있으면 어디인지 알리고 아무것도 쓰지 않는다.
// 엑셀은 비공개 저장소에만 있다. 파일과 시트와 열의 이름, 필터의 값은 그 저장소의 library/설정.json에 있고 이 코드에는 없다.
// 실행(Node 22.18 이상): node tools/library.ts <비공개 저장소의 폴더>
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync, inflateRawSync } from 'node:zlib';
import type { Lang } from '../src/engine/index.ts';
import { checkLibFile, findForm, libId, libKey, tagsOf } from '../src/engine/index.ts';
import { readTable } from '../src/store/table.ts';
import { offer, offeredPath, wrongOffer } from './feed.ts';

const root = process.argv[2] ?? '';
const here = (name: string) => path.join(root, 'library', name);
if (!root || !existsSync(here('설정.json'))) {
  console.error('비공개 저장소의 폴더 필요: node tools/library.ts ../<폴더>');
  process.exit(1);
}

type Attr = { column: string; label: string; values: string[]; src?: string; by: string; /** 줄마다 근거를 적는 열 */ byColumn?: string };
type Config = {
  /** 언어마다 엑셀 하나. out: 앱이 받는 파일, title: 앱의 목록에 보일 이름 */
  books: { lang: Lang; file: string; name: string; out: string; title: string }[];
  /** 시트 이름 → 표제어의 열, ID의 갈래(w 단어, p 여러 단어로 된 표현), 앱에서 쓰는 시트 종류. 여기에 없는 시트는 앱에 넣지 않는다 */
  sheets: Record<string, { word: string; cls: 'w' | 'p'; tag: string }>;
  /** 지운 줄의 ID를 적는 시트 */
  removed: string;
  /** 앱의 필터가 되는 열. 값의 순서가 앱에서 보이는 순서다 */
  attrs: Record<Lang, Record<string, Attr>>;
  /** 줄 안에 속성을 담는 순서 */
  attrOrder: string[];
  /** 앱의 '자세히'에 나오는 것 → 열. 해당 열이 없는 시트에서는 More 열에 '이름: 값'으로 적는다 */
  extra: Record<Lang, Record<string, string>>;
};
const { books, sheets: SHEETS, removed: REMOVED, attrs: ATTRS, attrOrder: ATTR_ORDER, extra: EXTRA }: Config = JSON.parse(readFileSync(here('설정.json'), 'utf8'));
const wrong = books.flatMap(({ out, title }, i) => {
  const why = wrongOffer('lib', out, title) ?? (books.findIndex((b) => b.out === out) < i ? '같은 이름이 둘' : null);
  return why ? [`설정.json의 books '${out ?? ''}': ${why}`] : [];
});
if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exit(1);
}
/** 근거 열의 말 → 앱의 출처 */
const BY: Record<string, string> = { 목록: 'source', 추정: 'guess', 직접: 'user' };

type Row = { sheet: string; no: number; cells: Record<string, string> };
type Entry = Record<string, any>;
const problems: string[] = [];
const notes: string[] = [];
const bad = (row: Row, text: string) => problems.push(`${row.sheet} ${row.no}행: ${text}`);

// ── 표 ────────────────────────────────────────────────
/** 첫 줄의 열 이름은 괄호 앞까지만 읽는다: 'ID (바꾸지 않음)' → 'ID' */
function rowsOf(table: { name: string; rows: string[][] }): Row[] {
  const names = (table.rows[0] ?? []).map((cell) => cell.split('(')[0]!.trim());
  return table.rows.slice(1).map((line, i) => ({ sheet: table.name, no: i + 2, cells: Object.fromEntries(line.map((cell, j) => [names[j] ?? '', cell]).filter(([name, cell]) => name && cell !== '')) }))
    .filter((row) => Object.keys(row.cells).length > 0);
}

/**
 * '甲乙/jiǎyǐ 丙/bǐng ，' → 단어와 병음. 한자가 아닌 것은 빗금 없이 적고, 큰 수의 병음은 자리마다 _로 띄운다(一百五十/yìbǎi_wǔshí).
 * 예문을 고친 후 병음을 고치지 않았으면 이으면 예문이 되지 않는다. 그 예문은 병음 없이 넣는다
 */
function readingOf(row: Row, sentence: string, cell: string | undefined): { seg?: string[]; read?: string[] } {
  if (!cell) return {};
  const words = cell.trim().split(/\s+/).map((word) => word.split('/') as [string, string?]);
  const seg = words.map(([word]) => word);
  const read = words.map(([, reading]) => (reading ?? '').replaceAll('_', ' '));
  if (seg.join('') === sentence && seg.every((word, i) => /\p{Script=Han}/u.test(word) === (read[i] !== ''))) return { seg, read };
  notes.push(`${row.sheet} ${row.no}행: 단어/병음이 예문과 다름. 병음 없이 넣음 '${sentence}'`);
  return {};
}

/** 엑셀 파일을 마지막으로 저장한 날. 파일이 같으면 같은 값이다 */
function savedOn(bytes: Buffer): string {
  for (let at = bytes.indexOf('PK\u0001\u0002'); at >= 0; at = bytes.indexOf('PK\u0001\u0002', at + 4)) {
    if (bytes.toString('utf8', at + 46, at + 46 + bytes.readUInt16LE(at + 28)) !== 'docProps/core.xml') continue;
    const file = bytes.readUInt32LE(at + 42);
    const start = file + 30 + bytes.readUInt16LE(file + 26) + bytes.readUInt16LE(file + 28);
    const packed = bytes.subarray(start, start + bytes.readUInt32LE(at + 20));
    const xml = (bytes.readUInt16LE(at + 10) === 8 ? inflateRawSync(packed) : packed).toString();
    return /<dcterms:modified[^>]*>(\d{4}-\d{2}-\d{2})/.exec(xml)?.[1] ?? '';
  }
  return '';
}

// ── 한 줄 → 앱의 한 행 ────────────────────────────────
function entryOf(row: Row, lang: Lang): Entry {
  const zh = lang === 'zh-TW';
  const c = row.cells;
  const { word, tag } = SHEETS[row.sheet]!;
  const lemma = c[word] ?? '';
  const ko = c[zh ? 'Meaning_KO' : 'Meaning'] ?? '';
  if (!lemma) bad(row, `${word} 비어 있음`);
  if (!ko) bad(row, `${lemma}: 뜻 비어 있음`);
  for (const [name, value] of Object.entries(c)) if (!name.startsWith('Old_') && value !== value.trim()) notes.push(`${row.sheet} ${row.no}행 ${name}: 앞뒤에 빈칸이 있음(그대로 넣음)`);

  const attrs: Record<string, string> = {};
  const by: Record<string, string> = {};
  for (const name of ATTR_ORDER) {
    const a = ATTRS[lang][name];
    const cell = a && c[a.column];
    if (!cell) continue;
    const values = cell.split(/\s*,\s*/);
    for (const value of values) if (!a.values.includes(value)) bad(row, `${lemma}: ${a.column}의 값 '${value}' (정해 둔 값: ${a.values.join(', ')})`);
    attrs[name] = values.join('|');
    by[name] = a.byColumn ? BY[c[a.byColumn] ?? ''] ?? '' : a.by;
    if (!by[name]) bad(row, `${lemma}: ${a.byColumn}에 ${Object.keys(BY).join(', ')} 가운데 하나 필요`);
  }

  const more = new Map((c.More ?? '').split(/\r?\n/).filter(Boolean).map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]));
  for (const name of more.keys()) if (!(name in EXTRA[lang])) bad(row, `${lemma}: More의 '${name}'은 모르는 이름 (쓸 수 있는 이름: ${Object.keys(EXTRA[lang]).join(', ')})`);
  const extra: Record<string, string> = {};
  for (const [name, column] of Object.entries(EXTRA[lang])) {
    const value = c[column] ?? more.get(name);
    if (value && !(name === 'simp' && value === lemma)) extra[name] = value;
  }

  const ex: Entry[] = [];
  for (const [text, translation, ai, form] of zh ? ['Example', 'Example2'].map((name) => [`${name}_CHT`, `${name}_KO`, `${name}_AI`, '']) : [1, 2, 3].map((i) => [`Example${i}`, `Example${i}_KO`, `Example${i}_AI`, `Example${i}_Form`])) {
    const sentence = c[text!];
    if (!sentence) continue;
    const shape = form ? c[form] : undefined;
    const at = shape ? sentence.indexOf(shape) : -1;
    if (shape && at < 0) bad(row, `${lemma}: ${form}의 '${shape}'이 예문에 없음`);
    if (!shape && !findForm(lang, lemma, sentence)) bad(row, `${lemma}: ${text}에서 단어를 찾지 못함. ${form ? `${form}에 예문 속 형태 필요` : '단어가 그대로 든 예문 필요'}`);
    ex.push({ text: sentence, ...(c[translation!] && { ko: c[translation!] }), ...(c[ai!] && { ai: true }), ...(at >= 0 && { at: [at, at + shape!.length] }), ...(zh && readingOf(row, sentence, c[text!.replace('_CHT', '_Read')])) });
  }

  const key = libKey(lang, lemma);
  const id = (c.ID ?? '').trim();
  const sense = Number(/:u[wp](\d+)$/.exec(id)?.[1] ?? 1);
  const kind = zh ? ([...key].length >= 4 ? 'expr' : 'word') : /:uw\d+$/.test(id) && !/\s/.test(key) ? 'word' : 'expr';
  const z = zh ? (c.Spoken === undefined ? undefined : Number(c.Spoken) + Number(c.Written ?? 0) / 100_000) : c.Zipf === undefined ? undefined : Number(c.Zipf);
  if (Number.isNaN(z)) bad(row, `${lemma}: 빈도가 수가 아님`);
  const also = (c.Also_In ?? '').split(/\s*,\s*/).filter(Boolean);
  for (const name of also) if (!SHEETS[name]) bad(row, `${lemma}: Also_In의 '${name}'은 없는 시트`);
  const tags = [...[tag, ...also.map((name) => SHEETS[name]?.tag)].sort().map((t) => `sheet:${t}`), ...(c.Taiwan_Other ? ['tw:other'] : [])];
  const body = {
    id, rev: 1, lang, kind, lemma, key, ...(zh && { read: c.Pinyin }), ko, pos: c.POS, ...(zh && { note: c.비고 }), attrs, by: Object.keys(by).length ? by : undefined, extra: Object.keys(extra).length ? extra : undefined,
    ex, sense: sense > 1 ? sense : undefined, check: c.Check ? true : undefined, z,
  };
  return Object.fromEntries(Object.entries({ ...body, tags: tagsOf(body as unknown as Parameters<typeof tagsOf>[0], {}, tags) }).filter(([, v]) => v !== undefined));
}

// ── 파일 하나 ─────────────────────────────────────────
async function build({ file: book, lang, name, out: outName, title }: Config['books'][number]) {
  const out = offeredPath(root, outName);
  const bytes = readFileSync(here(book));
  const tables: { name: string; rows: string[][] }[] = await readTable(new Uint8Array(bytes), book).catch((error: { code?: string; details?: string[] }) => {
    problems.push(`${book}: 읽지 못함(${error.code ?? error}) ${error.details?.join(', ') ?? ''}`); // too-many-columns: 60열 초과, too-many-rows: 20,000줄 초과
    return [];
  });
  const rows = tables.filter((t) => SHEETS[t.name]).flatMap(rowsOf);
  const removed = tables.filter((t) => t.name === REMOVED).flatMap(rowsOf);

  // 뜻 번호는 ID에 적힌 것이 정한다. 앱의 카드는 ID에 붙어 있으므로 한 번 쓴 ID는 줄을 없애도 다른 뜻에 쓰지 않는다
  const taken = new Map<string, Row>();
  for (const row of [...rows, ...removed]) {
    const id = (row.cells.ID ?? row.cells.Removed_ID ?? '').trim();
    if (!id) continue;
    if (taken.has(id)) bad(row, `ID ${id}: ${taken.get(id)!.sheet} ${taken.get(id)!.no}행과 같음`);
    if (!/^(en|zh):.+:u[wp][1-9]\d*$/.test(id) || id.startsWith('zh:') !== (lang === 'zh-TW')) bad(row, `ID ${id}: 형식이 다름`);
    taken.set(id, row);
  }
  for (const row of rows) {
    if (row.cells.ID?.trim()) continue;
    const { word, cls } = SHEETS[row.sheet]!;
    const key = libKey(lang, row.cells[word] ?? '');
    let sense = 1;
    while (taken.has(libId(lang, cls, key, sense))) sense += 1;
    taken.set(libId(lang, cls, key, sense), row);
    if (key) bad(row, `ID 비어 있음. ID 열에 기재할 값: ${libId(lang, cls, key, sense)}`);
  }
  for (const row of removed) for (const id of (row.cells.Into_ID ?? '').split(/\r?\n/).filter(Boolean)) if (!taken.has(id) || removed.includes(taken.get(id)!)) bad(row, `Into_ID ${id}: 없는 줄`);
  const before = new Map<string, string>();
  if (existsSync(out)) for (const e of JSON.parse(gunzipSync(readFileSync(out)).toString()).entries) before.set(e.id, JSON.stringify(e));
  for (const id of before.keys()) if (!taken.has(id)) problems.push(`${book}: 줄이 없어진 ID ${id}. '${REMOVED}' 시트의 Removed_ID에 기재 필요`);

  // Order는 앱의 '파일 순'이다. 표를 정렬해 저장해도 바뀌지 않고, 빈칸은 맨 뒤로 간다
  const order = (row: Row) => (row.cells.Order === undefined ? Infinity : Number(row.cells.Order));
  const entries = rows.map((row, i) => ({ row, i })).sort((a, b) => (order(a.row) === order(b.row) ? a.i - b.i : order(a.row) - order(b.row))).map(({ row }) => entryOf(row, lang));
  const attrs = Object.fromEntries(Object.entries(ATTRS[lang]).map(([key, a]) => [key, { label: a.label, values: a.values, ...(a.src && { src: a.src }) }]));
  const file = { format: 'cems-lib-1', lang, name, madeAt: savedOn(bytes), attrs, entries };
  if (!problems.length) {
    const checked = checkLibFile(JSON.parse(JSON.stringify(file)));
    if (!checked.ok) problems.push(...checked.errors.map((e: string) => `${book}: ${e}`));
  }
  return { file, name: outName, title, before };
}

const made: Awaited<ReturnType<typeof build>>[] = [];
for (const book of books) made.push(await build(book));
for (const note of notes.slice(0, 20)) console.log(note);
if (problems.length) {
  console.error(`\n고칠 곳 ${problems.length}개. 파일을 만들지 않음\n${problems.slice(0, 100).join('\n')}`);
  process.exit(1);
}
for (const { file, name, title, before } of made) {
  const now = new Map(file.entries.map((e) => [e.id as string, JSON.stringify(e)]));
  const added = [...now.keys()].filter((id) => !before.has(id));
  const changed = [...now].filter(([id, json]) => before.has(id) && before.get(id) !== json).map(([id]) => id);
  const gone = [...before.keys()].filter((id) => !now.has(id));
  const packed = gzipSync(JSON.stringify(file), { level: 9 });
  offer(root, packed, { name, kind: 'lib', lang: file.lang, title, count: file.entries.length, madeAt: file.madeAt });
  console.log(`\n${name}: ${file.entries.length}줄(예문 있음 ${file.entries.filter((e) => e.ex.length).length}), ${Math.round(packed.length / 1000)}KB, ${file.madeAt}`);
  for (const [what, ids] of [['새로 생긴 줄', added], ['바뀐 줄', changed], ['없어진 줄(이미 배운 카드는 앱에 남음)', gone]] as const) if (ids.length) console.log(`  ${what} ${ids.length}: ${ids.slice(0, 12).join('  ')}${ids.length > 12 ? '  …' : ''}`);
}
