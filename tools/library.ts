// 단어 자료의 엑셀에서 앱에 넣는 파일(cems-lib-1)을 만든다. 표에 틀린 곳이 있으면 어디인지 알리고 아무것도 쓰지 않는다.
// 엑셀은 비공개 저장소에만 있다. 파일과 시트와 열의 이름, 필터의 값은 그 저장소의 library/설정.json에 있고 이 코드에는 없다.
// 실행(Node 22.18 이상): node tools/library.ts <비공개 저장소의 폴더> [앱의 '고친 것 내보내기'로 받은 표.csv [지움]]
// 표를 주면 먼저 엑셀의 칸을 고친 후 만든다. 엑셀과 앱의 파일은 검사를 모두 통과한 때에만 함께 쓴다.
// 앱에서 지운 말은 목록만 보이고, 끝에 '지움'을 붙여 다시 실행해야 엑셀에서 뺀다.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync, inflateRawSync } from 'node:zlib';
import type { BookSentence, Lang } from '../src/engine/index.ts';
import { checkLibFile, findForm, FREQ_NAMES, libId, libKey, MATCH, matchSentences, readJoin, readSplit, tagsOf } from '../src/engine/index.ts';
import { findInflected } from '../src/engine/forms.ts';
import { readTable } from '../src/store/table.ts';
import { offer, offeredPath, wrongOffer } from './feed.ts';
import { editWorkbook, type CellEdit } from './xlsx.ts';

const root = process.argv[2] ?? '';
const here = (name: string) => path.join(root, 'library', name);
if (!root || !existsSync(here('설정.json'))) {
  console.error('비공개 저장소의 폴더 필요: node tools/library.ts ../<폴더>');
  process.exit(1);
}

type Attr = { column: string; label: string; values: string[]; src?: string; by: string; /** 줄마다 근거를 적는 열 */ byColumn?: string };
type Config = {
  /** 언어마다 엑셀 하나. out: 앱이 받는 파일, title: 앱의 목록에 보일 이름 */
  /** sentences: 교재의 문장(cems-book-1)이 든 JSON. 단어의 예문 뒤에 붙인다. 없는 언어는 적지 않는다 */
  books: { lang: Lang; file: string; name: string; out: string; title: string; sentences?: string }[];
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

/** 설정.json에 열이 없는 분류. More에 '이름: 값'으로 적고, 적힌 값은 사람이 정한 것으로 본다. 값이 정해져 있는 것은 그 값만 */
const MORE_ATTRS: Record<string, string[] | null> = { freq: Object.keys(FREQ_NAMES), formality: null, currency: null, medium: null, toefl: null, category: null, style: null };
/** More의 이름 하나: 근거를 적는 열이 없는 분류 가운데 사람이 직접 정한 열들 */
const HAND = '직접';
const linesOf = (more: string | undefined) => new Map((more ?? '').split(/\r?\n/).filter(Boolean).map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]));
const listOf = (cell: string | undefined) => (cell ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** 언어마다 뜻과 읽기의 열, 예문과 거기에 딸린 열. ''이면 그 언어에 없는 것 */
const COLUMNS: Record<Lang, { ko: string; read: string; examples: { text: string; ko: string; ai: string; form: string; read: string; readBy: string; readCheck: string }[] }> = {
  en: { ko: 'Meaning', read: '', examples: [1, 2, 3].map((i) => ({ text: `Example${i}`, ko: `Example${i}_KO`, ai: `Example${i}_AI`, form: `Example${i}_Form`, read: '', readBy: '', readCheck: '' })) },
  'zh-TW': { ko: 'Meaning_KO', read: 'Pinyin', examples: ['Example', 'Example2'].map((n) => ({ text: `${n}_CHT`, ko: `${n}_KO`, ai: `${n}_AI`, form: '', read: `${n}_Read`, readBy: `${n}_Read_By`, readCheck: `${n}_Read_Check` })) },
};

type Row = { sheet: string; no: number; cells: Record<string, string> };
type Entry = Record<string, any>;
const problems: string[] = [];
const notes: string[] = [];
const bad = (row: Row, text: string) => problems.push(`${row.sheet} ${row.no}행: ${text}`);

// ── 표 ────────────────────────────────────────────────
type Table = { name: string; rows: string[][] };
/** 첫 줄의 열 이름은 괄호 앞까지만 읽는다: 'ID (바꾸지 않음)' → 'ID' */
const namesOf = (table: Table): string[] => (table.rows[0] ?? []).map((cell) => cell.split('(')[0]!.trim());
function rowsOf(table: Table): Row[] {
  const names = namesOf(table);
  return table.rows.slice(1).map((line, i) => ({ sheet: table.name, no: i + 2, cells: Object.fromEntries(line.map((cell, j) => [names[j] ?? '', cell]).filter(([name, cell]) => name && cell !== '')) }))
    .filter((row) => Object.keys(row.cells).length > 0);
}

/**
 * '甲乙/jiǎyǐ 丙/bǐng ，' → 단어와 병음. 한자가 아닌 것은 빗금 없이 적고, 큰 수의 병음은 자리마다 _로 띄운다(一百五十/yìbǎi_wǔshí).
 * 예문을 고친 후 병음을 고치지 않았으면 이으면 예문이 되지 않는다. 그 예문은 병음 없이 넣는다
 */
const pairsOf = (cell: string): { seg: string[]; read: string[] } => {
  const words = cell.trim().split(/\s+/).map((word) => word.split('/') as [string, string?]);
  return { seg: words.map(([word]) => word), read: readSplit(words.map(([, reading]) => reading ?? '').join(' ')) };
};
function readingOf(row: Row, sentence: string, cell: string | undefined): { seg?: string[]; read?: string[] } {
  if (!cell) return {};
  const { seg, read } = pairsOf(cell);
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

/** 예문의 쓰임을 적는 열. '1 D; 3 O 동사: 반박하다'처럼 예문 열의 번호(Example3이면 3), D(밋밋함), O(이 행과 다른 뜻. 뒤에 실제의 품사와 뜻), X(깨진 문장. 뒤의 문장의 번호가 바뀌지 않게 자리만 지킨다) */
const NOTE = 'Example_Note';
const noteOf = (cell: string | undefined) => (cell ?? '').split(';').map((x) => x.trim()).filter(Boolean).map((text) => {
  const [, n, kind, sense] = /^(\d+)\s+(?:([DX])|O(?:\s+(.+))?)$/s.exec(text) ?? [];
  return { text, n: n === undefined ? null : Number(n), kind, sense };
});
/** 예문 하나의 판정을 지운 칸 */
const noteWithout = (cell: string, n: number) => noteOf(cell).filter((x) => x.n !== n).map((x) => x.text).join('; ');

// ── 교재의 문장 ───────────────────────────────────────
/** 교재의 문장이 든 파일을 받는 앱. 0.13.0도 읽지만, 만난 말의 문장에 교재라는 표시(tb)를 저장하지 않는다 */
const BOOK_APP = '0.14.0';
/** rows: 이 문장이 설 수 있는 행의 ID. 뜻이 여럿인 말에서 어느 뜻인지는 사람이 정해 적는다 */
type Line = BookSentence & { rows: string[] };
/** 언어 → 글 → 문장의 ID. 앱에서 고친 것이 엑셀의 예문이 아닐 때 어느 문장인지 말한다 */
const bookTexts = new Map<Lang, Map<string, string>>();
function linesIn(name: string | undefined, lang: Lang): Line[] {
  if (!name) return [];
  if (!existsSync(here(name))) { problems.push(`${name}: 파일 없음 (설정.json의 books에 적힌 교재의 문장)`); return []; }
  const file = JSON.parse(readFileSync(here(name), 'utf8')) as { format?: string; lang?: string; sentences?: Line[] };
  if (file.format !== 'cems-book-1' || file.lang !== lang || !Array.isArray(file.sentences)) { problems.push(`${name}: 교재의 문장 파일이 아님(cems-book-1, ${lang})`); return []; }
  const seen = new Set<string>();
  for (const s of file.sentences) {
    const why = !s.id ? 'ID 비어 있음' : seen.has(s.id) ? '같은 ID가 둘' : s.seg?.join('') !== s.text ? '조각을 이으면 글이 아님' : s.read && s.read.length !== s.seg.length ? '병음의 수가 조각의 수와 다름' : !Array.isArray(s.rows) ? 'rows 없음' : s.rows.length && !s.ko?.trim() ? '번역 비어 있음' : null;
    if (why) problems.push(`${name} ${s.id || JSON.stringify(s).slice(0, 60)}: ${why}`);
    seen.add(s.id);
  }
  bookTexts.set(lang, new Map(file.sentences.map((s) => [s.text, s.id])));
  // 앱은 한자가 없는 조각(문장부호, KTV)의 병음을 받지 않는다
  return file.sentences.map((s) => ({ ...s, ...(s.read && { read: s.read.map((r, i) => (/\p{Script=Han}/u.test(s.seg?.[i] ?? '') ? r : '')) }) }));
}

// ── 한 줄 → 앱의 한 행 ────────────────────────────────
function entryOf(row: Row, lang: Lang, lines: Map<string, Line[]>): Entry {
  const zh = lang === 'zh-TW';
  const c = row.cells;
  const { word, tag } = SHEETS[row.sheet]!;
  const lemma = c[word] ?? '';
  const columns = COLUMNS[lang];
  const ko = c[columns.ko] ?? '';
  if (!lemma) bad(row, `${word} 비어 있음`);
  if (!ko) bad(row, `${lemma}: 뜻 비어 있음`);
  for (const [name, value] of Object.entries(c)) if (!name.startsWith('Old_') && value !== value.trim()) notes.push(`${row.sheet} ${row.no}행 ${name}: 앞뒤에 빈칸이 있음(그대로 넣음)`);

  const more = linesOf(c.More);
  const extraAttrs = Object.entries(MORE_ATTRS).filter(([name]) => !(name in ATTRS[lang]));
  const known = [...Object.keys(EXTRA[lang]), ...extraAttrs.map(([name]) => name), HAND];
  for (const name of more.keys()) if (!known.includes(name)) bad(row, `${lemma}: More의 '${name}'은 모르는 이름 (쓸 수 있는 이름: ${known.join(', ')})`);
  const hand = listOf(more.get(HAND));
  for (const column of hand) if (!Object.values(ATTRS[lang]).some((a) => a.column === column)) bad(row, `${lemma}: More의 '${HAND}'에 적힌 '${column}'은 분류의 열이 아님`);

  const attrs: Record<string, string> = {};
  const by: Record<string, string> = {};
  for (const name of ATTR_ORDER) {
    const a = ATTRS[lang][name];
    const cell = a && c[a.column];
    if (!cell) continue;
    const values = cell.split(/\s*,\s*/);
    for (const value of values) if (!a.values.includes(value)) bad(row, `${lemma}: ${a.column}의 값 '${value}' (정해 둔 값: ${a.values.join(', ')})`);
    attrs[name] = values.join('|');
    by[name] = hand.includes(a.column) ? 'user' : a.byColumn ? BY[c[a.byColumn] ?? ''] ?? '' : a.by;
    if (!by[name]) bad(row, `${lemma}: ${a.byColumn}에 ${Object.keys(BY).join(', ')} 가운데 하나 필요`);
  }

  for (const [name, allowed] of extraAttrs) {
    const values = listOf(more.get(name));
    if (!values.length) continue;
    for (const value of values) if (allowed && !allowed.includes(value)) bad(row, `${lemma}: More의 ${name} 값 '${value}' (정해 둔 값: ${allowed.join(', ')})`);
    attrs[name] = values.join('|');
    by[name] = 'user';
  }

  const extra: Record<string, string> = {};
  for (const [name, column] of Object.entries(EXTRA[lang])) {
    const value = c[column] ?? more.get(name);
    if (value && !(name === 'simp' && value === lemma)) extra[name] = value;
  }

  if (listOf(c.Tags).length) extra.tags = listOf(c.Tags).join(', ');

  const said = noteOf(c[NOTE]);
  for (const { text, n } of said) {
    const column = n === null ? undefined : columns.examples[n - 1]?.text;
    if (n === null) bad(row, `${lemma}: ${NOTE}의 '${text}'는 모르는 꼴 (예: '1 D; 3 O 동사: 반박하다')`);
    else if (!column) bad(row, `${lemma}: ${NOTE}의 ${n}번: 그런 예문의 열이 없음`);
    else if (!c[column]) bad(row, `${lemma}: ${NOTE}의 ${n}번: ${column}가 비어 있음`);
    if (n !== null && said.filter((x) => x.n === n).length > 1 && said.find((x) => x.n === n)!.text === text) bad(row, `${lemma}: ${NOTE}에 ${n}번이 둘`);
  }

  const ex: Entry[] = [];
  for (const [i, { text, ko: translation, ai, form, read }] of columns.examples.entries()) {
    const sentence = c[text];
    if (!sentence) continue;
    const judged = said.find((x) => x.n === i + 1);
    const shape = form ? c[form] : undefined;
    const at = shape ? sentence.indexOf(shape) : -1;
    if (shape && at < 0) bad(row, `${lemma}: ${form}의 '${shape}'이 예문에 없음`);
    if (!shape && !findForm(lang, lemma, sentence)) bad(row, `${lemma}: ${text}에서 단어를 찾지 못함. ${form ? `${form}에 예문 속 형태 필요` : '단어가 그대로 든 예문 필요'}`);
    ex.push({ text: sentence, ...(c[translation] && { ko: c[translation] }), ...(c[ai] && { ai: true }), ...(at >= 0 && { at: [at, at + shape!.length] }), ...(read && readingOf(row, sentence, c[read])),
      // 다른 뜻의 예문에는 bad도 적는다: 0.12.0까지의 앱도 그 문장으로 이 말을 묻지 않고, 그런 예문뿐인 행은 덱에서 빠진다
      ...(judged && (judged.kind === 'D' ? { dull: true } : judged.kind === 'X' ? { bad: true } : { bad: true, other: true, ...(judged.sense && { otherKo: judged.sense }) })) });
  }

  const key = libKey(lang, lemma);
  const id = (c.ID ?? '').trim();
  // 교재의 문장은 맨 뒤에 선다: 예문의 번호가 문장의 ID이므로 있던 예문의 자리가 바뀌지 않는다
  ex.push(...(matchSentences([{ id, lemma, read: c[columns.read], ex: ex as never }], lines.get(id) ?? [])[id] ?? []));
  const sense = Number(/:u[wp](\d+)$/.exec(id)?.[1] ?? 1);
  const kind = zh ? ([...key].length >= 4 ? 'expr' : 'word') : /:uw\d+$/.test(id) && !/\s/.test(key) ? 'word' : 'expr';
  const z = zh ? (c.Spoken === undefined ? undefined : Number(c.Spoken) + Number(c.Written ?? 0) / 100_000) : c.Zipf === undefined ? undefined : Number(c.Zipf);
  if (Number.isNaN(z)) bad(row, `${lemma}: 빈도가 수가 아님`);
  const also = (c.Also_In ?? '').split(/\s*,\s*/).filter(Boolean);
  for (const name of also) if (!SHEETS[name]) bad(row, `${lemma}: Also_In의 '${name}'은 없는 시트`);
  const tags = [...[tag, ...also.map((name) => SHEETS[name]?.tag)].sort().map((t) => `sheet:${t}`), ...(c.Taiwan_Other ? ['tw:other'] : [])];
  const body = {
    id, rev: 1, lang, kind, lemma, key, ...(columns.read && { read: c[columns.read] }), ko, pos: c.POS, ...(zh && { note: c.비고 }), attrs, by: Object.keys(by).length ? by : undefined, extra: Object.keys(extra).length ? extra : undefined,
    ex, sense: sense > 1 ? sense : undefined, check: c.Check ? true : undefined, z,
  };
  return Object.fromEntries(Object.entries({ ...body, tags: tagsOf(body as unknown as Parameters<typeof tagsOf>[0], {}, tags) }).filter(([, v]) => v !== undefined));
}

// ── 앱에서 고친 것 → 엑셀의 칸 ──────────────────────────
type FixLine = Record<'id' | 'field' | 'ref' | 'old' | 'now' | 'date' | 'of', string>;
const fixes: FixLine[] = [];
if (process.argv[3]) {
  const [table] = await readTable(new Uint8Array(readFileSync(process.argv[3])), 'fixes.csv').catch((): Table[] => []);
  const names = table ? namesOf(table) : [];
  if (!table || !['id', 'field', 'ref', 'old', 'now', 'date'].every((name) => names.includes(name))) {
    console.error(`${process.argv[3]}: 고친 것의 표가 아님. 앱의 설정에서 '고친 것 내보내기'로 받은 파일 필요`);
    process.exit(1);
  }
  for (const cells of table.rows.slice(1)) if (cells.length) fixes.push(Object.fromEntries(['id', 'field', 'ref', 'old', 'now', 'date', 'of'].map((name) => [name, cells[names.indexOf(name)] ?? ''])) as FixLine);
}
/** 표에서의 줄 번호(첫 줄은 열 이름) */
const lineNo = (line: FixLine) => fixes.indexOf(line) + 2;
const isExcel = ({ id }: FixLine) => /^(en|zh):.+:u[wpg]\d+$/.test(id);
const done = { put: 0, already: 0, refused: [] as string[], /** 앱에서 지운 말: 엑셀에서 뺄 줄 */ gone: [] as string[] };
const MAY_REMOVE = process.argv[4] === '지움';
const norm = (text: string) => text.normalize('NFC').replace(/\r\n?/g, '\n');

/** 엑셀의 한 줄을 고치는 동안. first는 고치기 전의 값, get은 지금의 값 */
function rowEditor(sheet: string, row: number, names: string[], cells: string[]) {
  const now = new Map<string, string>();
  const first = (name: string) => cells[names.indexOf(name)] ?? '';
  const has = (name: string) => name !== '' && names.includes(name);
  const get = (name: string) => now.get(name) ?? first(name);
  const set = (name: string, value: string) => { if (has(name)) now.set(name, value); };
  /** 예문에 딸린 열이 없는 시트(둘째 예문의 번역 등)에는 맨 뒤에 더한다. names는 시트의 모든 줄이 함께 쓴다 */
  const need = (name: string) => { if (name && !has(name)) names.push(name); };
  return {
    sheet, first, has, get, set, need,
    /** 무엇을 고쳤는지 Changed에 적는다. 전의 값은 비어 있는 Old_ 열에, 없으면 여기에 함께 둔다 */
    note(date: string, what: string, old?: string, places: string[] = []) {
      const free = old ? places.find((name) => has(name) && !get(name)) : undefined;
      if (free) set(free, old!);
      const text = `직접 고침 ${date}: ${what}${free || old === undefined ? '' : old ? `('${old}' 에서)` : ' 더함'}`;
      set('Changed', [get('Changed'), text].filter(Boolean).join('; '));
    },
    row,
    /** 지금의 줄 전체를 한 칸에(지운 줄의 시트의 Original) */
    whole: () => names.filter((name) => name && get(name)).map((name) => `${name}: ${get(name)}`).join(' ¦ '),
    edits: (): CellEdit[] => [...now].filter(([name, value]) => value !== first(name)).map(([name, value]) => ({ sheet, row, column: names.indexOf(name), value })),
  };
}
type RowEditor = ReturnType<typeof rowEditor>;

/** 표의 한 줄을 엑셀의 줄에 넣는다. 넣었으면 null, 이미 있으면 'already', 넣지 못하면 까닭 */
function putFix(row: RowEditor, line: FixLine, lang: Lang, lines: FixLine[]): string | null {
  const columns = COLUMNS[lang];
  const [old, now] = [norm(line.old), norm(line.now)];
  const differs = (cur: string) => `엑셀은 '${cur}', 앱이 본 것은 '${old}'`;
  const change = (column: string, what: string, places = [`Old_${column}`]): string | null => {
    if (!row.has(column)) return `엑셀에 ${column} 열이 없음`;
    const cur = norm(row.get(column));
    if (cur === now) return 'already';
    if (cur !== old) return differs(cur);
    row.set(column, now);
    row.note(line.date, what, cur, places);
    return null;
  };
  if (line.field === 'ko') {
    const isChecked = row.get('Check') !== '';
    const why = change(columns.ko, isChecked ? '뜻(확인 표시 뺌)' : '뜻', ['Old_Meaning_KO', 'Old_Meaning1_KO']);
    if (why === null) row.set('Check', '');
    return why;
  }
  if (line.field === 'read') return change(columns.read, '병음');
  if (line.field === 'pos') { row.need('POS'); return change('POS', '품사'); }
  if (line.field === 'tags') {
    // 태그의 참은 앱에 있고 표에는 지금의 태그 전부가 온다. 엑셀의 앞의 값은 Changed에 남는다
    row.need('Tags');
    const cur = norm(row.get('Tags'));
    if (listOf(cur).sort().join() === listOf(now).sort().join()) return 'already';
    row.set('Tags', now);
    row.note(line.date, '태그', cur);
    return null;
  }
  /** 열이 없는 시트에서는 More의 '이름: 값' 한 줄. 여러 줄인 값은 거기에 적을 수 없으므로 열을 더한다 */
  const place = (name: string, column: string) => {
    const more = () => linesOf(row.get('More'));
    const putMore = (value: string) => { row.need('More'); const all = more(); if (value) all.set(name, value); else all.delete(name); row.set('More', [...all].map(([k, v]) => `${k}: ${v}`).join('\n')); };
    if (column && (row.has(column) || now.includes('\n'))) return { cur: norm(row.get(column) || more().get(name) || ''), put: (value: string) => { row.need(column); row.set(column, value); if (more().has(name)) putMore(''); } };
    return { cur: norm(more().get(name) ?? ''), put: putMore };
  };
  const [group, name] = [line.field.slice(0, 2), line.field.slice(2)];
  if (group === 'x.' && EXTRA[lang][name]) {
    const column = EXTRA[lang][name]!;
    const at = place(name, column);
    // 간체가 번체와 같은 줄에는 같은 글자가 적혀 있고, 앱에는 가지 않는다
    const cur = name === 'simp' && at.cur === norm(row.get(SHEETS[row.sheet]!.word)) ? '' : at.cur;
    if (cur === now) return 'already';
    if (cur !== old) return differs(cur);
    at.put(now);
    row.note(line.date, column, cur, [`Old_${column}`]);
    return null;
  }
  const attr = group === 'a.' ? ATTRS[lang][name] : undefined;
  if (group === 'a.' && (attr || EXTRA[lang][name] || name in MORE_ATTRS)) {
    const [was, next] = [old, now].map((v) => v.split('|').join(', ')) as [string, string];
    const allowed = attr ? attr.values : MORE_ATTRS[name];
    const wrong = allowed && next.split(', ').find((v) => !allowed.includes(v));
    if (wrong) return `정해 둔 값이 아님 '${wrong}' (${allowed.join(', ')})`;
    const column = attr?.column ?? EXTRA[lang][name] ?? '';
    if (attr) row.need(column);
    const at = place(name, column);
    // 만나지 않은 말의 분류는 앱이 전의 값을 모른다(빈칸으로 온다)
    if (at.cur !== next && was && at.cur && at.cur !== was) return differs(at.cur);
    const hand = place(HAND, '');
    const basis = !attr ? 'user' : listOf(hand.cur).includes(column) ? 'user' : attr.byColumn ? BY[row.get(attr.byColumn)] ?? '' : attr.by;
    // 값이 같아도 추정한 값이면, 사람이 정한 것이 된다
    if (at.cur === next && basis !== 'guess') return 'already';
    const cur = at.cur;
    at.put(next);
    if (attr?.byColumn) { row.need(attr.byColumn); row.set(attr.byColumn, '직접'); }
    else if (attr) hand.put([...new Set([...listOf(hand.cur), column])].join(', '));
    row.note(line.date, cur === next ? `${column} 확인` : column || name, cur === next ? undefined : cur, [`Old_${column}`]);
    return null;
  }
  if (line.field === 'tw') {
    if (!row.has('Taiwan_Other')) return '엑셀에 Taiwan_Other 열이 없음';
    if (row.get('Taiwan_Other')) return 'already';
    row.set('Taiwan_Other', 'Y');
    row.note(line.date, '대만에서 쓰지 않음');
    return null;
  }

  if (group === 'x.' || group === 'a.') return '엑셀에 적을 자리가 없음';

  // 예문은 글로 찾는다. 이 표가 그 글을 고쳤으면(두 번째로 넣을 때) 고친 글로도 찾는다. 글이 적히지 않은 표이면 자리로 찾는다
  const texts = line.of ? [line.of, ...lines.filter((x) => x.field === 'ex.text' && x.id === line.id && x.of === line.of).map((x) => x.now)].map(norm) : [];
  const listed = columns.examples.filter((c) => row.first(c.text));
  const c = line.of ? listed.find((x) => texts.includes(norm(row.first(x.text)))) : listed[Number(/:(\d+)$/.exec(line.ref)?.[1] ?? 0) - 1];
  if (!c) {
    const booked = bookTexts.get(lang)?.get(line.of);
    if (booked) return `교재의 문장 ${booked}: 엑셀이 아니라 교재의 문장 파일에서 고칠 것`;
    return line.field === 'ex.removed' ? 'already' : `그 예문이 엑셀에 없음 '${line.of || line.ref}'`;
  }
  const what = `예문 ${columns.examples.indexOf(c) + 1}`;
  /** 판정은 앞의 글에 대한 것이다: 글을 고치거나 빼면 함께 지운다 */
  const unjudge = () => { if (row.get(NOTE)) row.set(NOTE, noteWithout(row.get(NOTE), columns.examples.indexOf(c) + 1)); };
  if (line.field === 'ex.ko') { row.need(c.ko); return change(c.ko, `${what} 번역`); }
  if (line.field === 'ex.text') {
    const lemma = row.get(SHEETS[row.sheet]!.word);
    const form = row.get(c.form);
    const inflected = findForm(lang, lemma, now) ? null : findInflected(lang, lemma, now)?.[0];
    if (inflected === undefined && !(form && now.includes(form))) return `'${now}'에서 단어를 찾지 못함`;
    const why = change(c.text, what);
    if (why === null && !(form && now.includes(form))) {
      if (inflected) row.need(c.form);
      row.set(c.form, inflected ? now.slice(...inflected) : '');
    }
    if (why === null) unjudge();
    return why;
  }
  if (line.field === 'ex.read') {
    const cell = row.get(c.read);
    if (!cell) return `엑셀에 ${what} 병음이 없음`;
    const { seg, read } = pairsOf(cell);
    const next = readSplit(line.now);
    if (readJoin(read) === line.now) return 'already';
    if (readJoin(read) !== line.old || next.length !== seg.length) return differs(readJoin(read));
    const pair = (list: string[]) => seg.map((word, i) => (list[i] ? `${word}/${readJoin([list[i]!])}` : word));
    row.set(c.read, pair(next).join(' '));
    row.set(c.readBy, '직접');
    row.set(c.readCheck, '');
    row.note(line.date, `${what} 병음`, pair(read).filter((_, i) => read[i] !== next[i]).join(' '));
    return null;
  }
  if (line.field === 'ex.removed') {
    const cur = [row.get(c.text), row.get(c.ko)].filter(Boolean).join('\n');
    for (const name of Object.values(c)) row.set(name, '');
    unjudge();
    row.note(line.date, `${what} 뺌`, cur, [`Old_${c.text}`]);
    return null;
  }
  return `모르는 칸 ${line.field}`;
}

/** 이 엑셀에 들어갈 고침들. 어긋난 것은 넣지 않고 까닭을 모은다 */
function fixesInto(tables: Table[], lang: Lang): { edits: CellEdit[]; gone: { sheet: string; row: number }[] } {
  const lines = fixes.filter((line) => isExcel(line) && line.id.startsWith('zh:') === (lang === 'zh-TW'));
  if (!lines.length) return { edits: [], gone: [] };
  const rows = new Map<string, RowEditor>();
  const heads = tables.filter((t) => SHEETS[t.name]).map((table) => ({ table, names: namesOf(table), count: namesOf(table).length }));
  for (const { table, names } of heads) {
    table.rows.forEach((cells, i) => { const id = cells[names.indexOf('ID')]?.trim(); if (i > 0 && id) rows.set(id, rowEditor(table.name, i + 1, names, cells)); });
  }
  const removed = new Set(tables.filter((t) => t.name === REMOVED).flatMap(rowsOf).map((row) => row.cells.Removed_ID?.trim()));
  const label: Record<string, string> = { ko: '뜻', read: '병음', tw: '대만에서 쓰지 않음', pos: '품사', tags: '태그', removed: '지움' };
  for (const line of lines.filter((x) => x.field !== 'removed')) {
    const row = rows.get(line.id);
    const why = row ? putFix(row, line, lang, lines) : removed.has(line.id) ? `지운 말('${REMOVED}' 시트에 있음)` : '엑셀에 없는 ID';
    if (why === null) done.put += 1;
    else if (why === 'already') done.already += 1;
    else done.refused.push(`${line.id} ${label[line.field] ?? (/^[xa]\./.test(line.field) ? line.field.slice(2) : undefined) ?? `예문 ${/:(\d+)$/.exec(line.ref)?.[1] ?? ''}`.trim()}: ${why}`);
  }
  const added = heads.flatMap(({ table, names, count }) => names.slice(count).map((name, i): CellEdit => ({ sheet: table.name, row: 1, column: count + i, value: name })));
  const gone = removing(lines.filter((x) => x.field === 'removed'), rows, removed, tables.find((t) => t.name === REMOVED));
  return { edits: [...added, ...[...rows.values()].flatMap((row) => row.edits()), ...gone.edits], gone: gone.rows };
}

/** 앱에서 지운 말: 줄을 지우고, 그 ID와 원본의 내용을 지운 줄의 시트에 옮긴다. 허락('지움')이 없으면 목록만 만든다 */
function removing(lines: FixLine[], rows: Map<string, RowEditor>, removed: Set<string | undefined>, table: Table | undefined): { rows: { sheet: string; row: number }[]; edits: CellEdit[] } {
  const out = { rows: [] as { sheet: string; row: number }[], edits: [] as CellEdit[] };
  const names = table ? namesOf(table) : [];
  for (const line of lines) {
    const row = rows.get(line.id);
    if (!row) {
      if (removed.has(line.id)) done.already += 1;
      else done.refused.push(`${line.id} 지움: 엑셀에 없는 ID`);
      continue;
    }
    if (!names.includes('Removed_ID')) { done.refused.push(`${line.id} 지움: '${REMOVED}' 시트에 Removed_ID 열이 없음`); continue; }
    const columns = COLUMNS[line.id.startsWith('zh:') ? 'zh-TW' : 'en'];
    const [word, ko] = [row.get(SHEETS[row.sheet]!.word), row.get(columns.ko)];
    done.gone.push(`${row.sheet} ${row.row}행 ${word}: ${ko} (${line.id})`);
    if (!MAY_REMOVE) continue;
    const at = table!.rows.length + 1 + out.rows.length;
    const cells = { Removed_ID: line.id, Removed_Word: word, Removed_Reading: row.get(columns.read), Removed_Meaning: ko, Reason: `앱에서 지움 ${line.date}`, Source: row.get('Source'), Original: row.whole() };
    for (const [name, value] of Object.entries(cells)) if (value && names.includes(name)) out.edits.push({ sheet: REMOVED, row: at, column: names.indexOf(name), value });
    out.rows.push({ sheet: row.sheet, row: row.row });
    done.put += 1;
  }
  return out;
}

/** 엑셀에 줄이 없는 것: 교재 대화(판단.txt에 넣을 줄로), 앱에 든 대화, 사전에서 선택하거나 직접 넣은 뜻 */
function sayFixes(): void {
  console.log(`엑셀에 넣음 ${done.put}, 이미 있음 ${done.already}, 넣지 않음 ${done.refused.length}${done.refused.map((text) => `\n- ${text}`).join('')}`);
  if (done.gone.length) console.log(`${MAY_REMOVE ? `'${REMOVED}' 시트로 옮긴 줄` : '앱에서 지운 말(엑셀에는 아직 있음. 모두 빼려면 같은 명령의 끝에 지움을 붙여 다시 실행)'} ${done.gone.length}\n${done.gone.map((text) => `- ${text}`).join('\n')}`);
  // 교재와 대화의 말의 태그, 풀이, 분류, 지움은 원본에 적을 자리가 없다
  const appOnly = (line: FixLine) => /^([xa]\.|tags$|removed$)/.test(line.field);
  const others = fixes.filter((line) => !isExcel(line) && !appOnly(line));
  const kept = fixes.filter((line) => !isExcel(line) && appOnly(line)).length;
  const isBuiltin = ({ id }: FixLine) => /:o\d+$/.test(id) || id.startsWith('zh.d.orig-');
  const textbook = others.filter((line) => !isBuiltin(line) && (/:t\d+$/.test(line.id) || line.id.startsWith('zh.d.')));
  const list = (title: string, lines: string[]) => { if (lines.length) console.log(`${title} ${lines.length}\n${lines.map((text) => `- ${text}`).join('\n')}`); };
  list('textbook/판단.txt에 넣을 것', forTextbook(textbook));
  list('앱에 든 대화 (이 저장소의 src/content에서 고칠 것)', others.filter(isBuiltin).map((line) => `${line.ref || line.id} ${line.field}: '${line.old}' → '${line.now}'`));
  const rest = others.length - textbook.length - others.filter(isBuiltin).length;
  if (rest) console.log(`사전에서 선택하거나 직접 넣은 뜻 ${rest}: 앱에만 있어 넣을 원본이 없음`);
  if (kept) console.log(`낱말 파일에 없는 말의 태그, 풀이, 분류, 지움 ${kept}: 앱과 백업에만 있음`);
}

/** 교재에서 온 말과 줄의 고침을 판단.txt의 줄로. 도구가 정한 단어이면 그 줄이 아직 없으므로 등록부의 값으로 온전한 한 줄을 만든다 */
function forTextbook(lines: FixLine[]): string[] {
  const at = (name: string) => path.join(root, 'textbook', name);
  const items: Record<string, Record<string, string>> = existsSync(at('등록부.json')) ? JSON.parse(readFileSync(at('등록부.json'), 'utf8')).items : {};
  const judged = existsSync(at('판단.txt')) ? readFileSync(at('판단.txt'), 'utf8') : '';
  const words = [...new Set(lines.filter((line) => /:t\d+$/.test(line.id)).map((line) => line.id))].map((id) => {
    const mine = lines.filter((line) => line.id === id);
    const item: Record<string, string> = { ...items[id] };
    for (const line of mine) if (line.field === 'ko' || line.field === 'read' || line.field === 'pos') item[line.field] = line.now;
    const bare = id.replace(/^zh:/, '');
    if (mine.some((line) => line.field === 'tw')) return `${bare}: 대만에서 쓰지 않는 말이라고 표시함. 교재의 말이므로 확인 필요`;
    if (item.kind === 'pattern' || !item.kind) return `[문형] 또는 [단어]의 ${bare}: ${mine.map((line) => `${({ ko: '뜻', pos: '품사' } as Record<string, string>)[line.field] ?? '병음'} '${line.old}' → '${line.now}'`).join(', ')}`;
    return `[단어] ${[bare, item.read, item.ko, item.pos ?? '', ...(item.kind === 'expr' || item.note ? [item.kind === 'expr' ? '표현' : '단어'] : []), ...(item.note ? [item.note] : [])].join(' | ')}`;
  });
  const spoken = lines.filter((line) => !/:t\d+$/.test(line.id)).flatMap((line) => {
    const [, code, volume, lesson, talk, no] = /^zh\.d\.([a-z]+)(\d)-(\d\d)(\d)\d\/L(\d+)$/.exec(line.ref) ?? [];
    const name = `${code?.toUpperCase()}${volume}-L${lesson}-D${talk}`;
    const section = new RegExp(`^\\[(${name.replace(/D(\d)$/, 'D0?$1')})\\]`, 'm').exec(judged)?.[1] ?? name;
    if (line.field === 'ex.ko') return [`[${section}] 고침 | ${no} | 번역 | ${line.old} | ${line.now}`];
    if (line.field !== 'ex.read') return [`${line.ref} ${line.field === 'ex.removed' ? '제외한 줄' : line.field}: '${line.old}'`];
    const [was, now] = [readSplit(line.old), readSplit(line.now)];
    return was.flatMap((x, i) => (x === now[i] ? [] : [`[${section}] 고침 | ${no} | 병음 | ${x} | ${now[i]}`]));
  });
  return [...words, ...spoken];
}

/** 자료의 검사가 낸 말('entries[3].ko: 태그가 든 글자')을, 어느 단어의 어느 칸이고 표의 몇째 줄에서 왔는지로 */
function whose(error: string, entries: Entry[], book: string): string {
  const [, i, ex, field = ex ? 'text' : '', why] = /^entries\[(\d+)\](?:\.ex\[(\d+)\])?(?:\.([\w.]+))?: (.*)$/s.exec(error) ?? [];
  const e = i === undefined ? undefined : entries[Number(i)];
  if (!e) return `${book}: ${error}`;
  const names: Record<string, string> = { ko: '뜻', read: '병음', lemma: '단어', 'ex.text': '', 'ex.ko': ' 번역' };
  const value = ex ? e.ex[Number(ex)]?.[field as 'text' | 'ko'] : e[field as 'ko'];
  const what = ex ? `예문 ${Number(ex) + 1}${names[`ex.${field}`] ?? ''}` : names[field] ?? field;
  const line = fixes.find((x) => x.id === e.id && x.field === (ex ? `ex.${field}` : field) && norm(x.now) === norm(value ?? ''));
  const tag = /<[^>]*>/.exec(value ?? '')?.[0];
  return `${line ? `${path.basename(process.argv[3]!)} ${lineNo(line)}행` : book}: '${e.lemma}'의 ${[what, value && `'${value}'`].filter(Boolean).join(' ') || e.id}: ${why}${tag ? `. '${tag}'처럼 <와 >로 둘러싼 것은 넣을 수 없음` : ''}`;
}

/** 교재의 문장을 얼마나 붙였는지, 적힌 행에 왜 붙지 않았는지 */
function sayLines(lines: Line[], byRow: Map<string, Line[]>, entries: Entry[]): void {
  const rows = new Map(entries.map((e) => [e.id as string, e]));
  const put = entries.flatMap((e) => (e.ex as { tb?: true }[]).filter((x) => x.tb).map(() => e.id));
  console.log(`교재의 문장 ${lines.length}, 붙임 ${put.length}(단어 ${new Set(put).size})`);
  const [none, other]: [string[], string[]] = [[], []];
  for (const [id, list] of byRow) for (const s of list) {
    const e = rows.get(id);
    if (!e) none.push(`${s.id} ${id}`);
    // 붙은 것이 셋보다 적은데 이 문장이 없으면 맞지 않은 것이다. 25자를 넘는 것, 그 행에 이미 있는 글은 뺀다
    else if (!e.ex.some((x: { text: string }) => x.text === s.text) && e.ex.filter((x: { tb?: true }) => x.tb).length < MATCH.perWord && [...s.text].length <= MATCH.maxChars) other.push(`${s.id} ${id}`);
  }
  for (const [what, list] of [['엑셀에 없는 행', none], ['조각이나 읽기가 그 행과 다름', other]] as const) if (list.length) console.log(`- ${what} ${list.length}: ${list.slice(0, 12).join(', ')}${list.length > 12 ? ' …' : ''}`);
}

// ── 파일 하나 ─────────────────────────────────────────
async function build({ file: book, lang, name, out: outName, title, sentences }: Config['books'][number]) {
  const out = offeredPath(root, outName);
  const lines = linesIn(sentences, lang);
  const byRow = new Map<string, Line[]>();
  for (const s of lines) for (const id of s.rows ?? []) byRow.set(id, [...(byRow.get(id) ?? []), s]);
  const read = (from: Buffer): Promise<Table[]> => readTable(new Uint8Array(from), book).catch((error: { code?: string; details?: string[] }) => {
    problems.push(`${book}: 읽지 못함(${error.code ?? error}) ${error.details?.join(', ') ?? ''}`); // too-many-columns: 60열 초과, too-many-rows: 20,000줄 초과
    return [];
  });
  let bytes: Buffer = readFileSync(here(book));
  let tables = await read(bytes);
  const { edits, gone } = fixesInto(tables, lang);
  if (edits.length) {
    // 고친 파일을 앱과 같은 길로 다시 읽어 만든다: 칸이 잘못 들어갔으면 여기에서 드러난다
    bytes = editWorkbook(bytes, edits, new Date().toLocaleDateString('sv'), gone);
    tables = await read(bytes);
  }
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
  for (const row of removed) for (const id of (row.cells.Into_ID ?? '').split(/\r?\n/).filter(Boolean)) if (!taken.has(id)) bad(row, `Into_ID ${id}: 없는 줄`); // 합친 곳을 나중에 지웠을 수 있다
  // 앱에서 없앤 행을 배우고 있었으면 합친 행이 그 카드를 이어받는다. 합친 행도 나중에 다른 행에 합쳤으면 끝까지 따라간다. 둘로 나눈 것은 어느 쪽인지 알 수 없어 적지 않는다
  const into = new Map(removed.flatMap((row) => { const to = (row.cells.Into_ID ?? '').split(/\r?\n/).filter(Boolean); return row.cells.Removed_ID && to.length === 1 ? [[row.cells.Removed_ID.trim(), to[0]!.trim()] as const] : []; }));
  const live = (id: string, seen = new Set<string>()): string | undefined => (seen.has(id) ? undefined : into.has(id) ? live(into.get(id)!, seen.add(id)) : taken.has(id) && !removed.includes(taken.get(id)!) ? id : undefined);
  const merged = Object.fromEntries([...into.keys()].sort().flatMap((id) => { const to = live(id); return to ? [[id, to]] : []; }));
  const before = new Map<string, string>();
  if (existsSync(out)) for (const e of JSON.parse(gunzipSync(readFileSync(out)).toString()).entries) before.set(e.id, JSON.stringify(e));
  for (const id of before.keys()) if (!taken.has(id)) problems.push(`${book}: 줄이 없어진 ID ${id}. '${REMOVED}' 시트의 Removed_ID에 기재 필요`);

  // Order는 앱의 '파일 순'이다. 표를 정렬해 저장해도 바뀌지 않고, 빈칸은 맨 뒤로 간다
  const order = (row: Row) => (row.cells.Order === undefined ? Infinity : Number(row.cells.Order));
  const entries = rows.map((row, i) => ({ row, i })).sort((a, b) => (order(a.row) === order(b.row) ? a.i - b.i : order(a.row) - order(b.row))).map(({ row }) => entryOf(row, lang, byRow));
  if (lines.length) sayLines(lines, byRow, entries);
  const attrs = Object.fromEntries(Object.entries(ATTRS[lang]).map(([key, a]) => [key, { label: a.label, values: a.values, ...(a.src && { src: a.src }) }]));
  const file = { format: 'cems-lib-1', lang, name, madeAt: savedOn(bytes), attrs, ...(Object.keys(merged).length && { merged }), entries };
  if (!problems.length) {
    const checked = checkLibFile(JSON.parse(JSON.stringify(file)));
    if (!checked.ok) problems.push(...checked.errors.map((e: string) => whose(e, entries, book)));
  }
  return { file, name: outName, title, before, edited: edits.length ? { book: here(book), bytes } : null };
}

const made: Awaited<ReturnType<typeof build>>[] = [];
for (const book of books) made.push(await build(book));
if (fixes.length) sayFixes();
for (const note of notes.slice(0, 20)) console.log(note);
if (problems.length) {
  console.error(`\n고칠 곳 ${problems.length}개. 파일을 만들지 않음\n${problems.slice(0, 100).join('\n')}`);
  process.exit(1);
}
for (const { edited } of made) if (edited) writeFileSync(edited.book, edited.bytes);
for (const { file, name, title, before } of made) {
  const now = new Map(file.entries.map((e) => [e.id as string, JSON.stringify(e)]));
  const added = [...now.keys()].filter((id) => !before.has(id));
  const changed = [...now].filter(([id, json]) => before.has(id) && before.get(id) !== json).map(([id]) => id);
  const gone = [...before.keys()].filter((id) => !now.has(id));
  const packed = gzipSync(JSON.stringify(file), { level: 9 });
  const hasBook = file.entries.some((e) => e.ex.some((x: { tb?: true }) => x.tb));
  offer(root, packed, { name, kind: 'lib', lang: file.lang, title, count: file.entries.length, madeAt: file.madeAt, ...(hasBook && { minApp: BOOK_APP }) });
  console.log(`\n${name}: ${file.entries.length}줄(예문 있음 ${file.entries.filter((e) => e.ex.length).length}), ${Math.round(packed.length / 1000)}KB, ${file.madeAt}`);
  for (const [what, ids] of [['새로 생긴 줄', added], ['바뀐 줄', changed], ['없어진 줄(이미 배운 카드는 앱에 남음)', gone]] as const) if (ids.length) console.log(`  ${what} ${ids.length}: ${ids.slice(0, 12).join('  ')}${ids.length > 12 ? '  …' : ''}`);
}
