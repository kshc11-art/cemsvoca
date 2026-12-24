// 엑셀(.xlsx)과 CSV를 글자의 표로 읽는다(자료실과 덱 계획 1.6). 의존성 없이 필요한 만큼만 읽으며 수식은 저장된 값을 쓴다.
import type { Table } from '../engine/index.ts';

/**
 * too-big: 파일이나 푼 크기가 한도를 넘음. old-excel: .xls, .xlsb. encrypted: 암호가 걸림. zip64: 지원하지 않는 압축.
 * broken: 손상됨. too-many-rows, too-many-columns: 시트가 한도를 넘음. not-table: 표가 아닌 파일. not-lib: 정리본이 아니거나 검사에 걸림
 */
export type FileErrorCode = 'too-big' | 'old-excel' | 'encrypted' | 'zip64' | 'broken' | 'too-many-rows' | 'too-many-columns' | 'not-table' | 'not-lib';

export class FileError extends Error {
  code: FileErrorCode;
  /** 한도를 넘은 시트의 이름이나 검사에 걸린 것들 */
  details: string[];
  constructor(code: FileErrorCode, details: string[] = []) {
    super(code);
    this.name = 'FileError';
    this.code = code;
    this.details = details;
  }
}

export const FILE_MAX = 10_000_000;
const ROWS_MAX = 20_000;
const COLS_MAX = 60;
const UNPACKED_MAX = 100_000_000;

/** 누른 것을 푼다. 푼 크기가 max를 넘으면 그 자리에서 멈춘다. */
export async function inflate(bytes: Uint8Array<ArrayBuffer>, format: 'gzip' | 'deflate-raw', max: number): Promise<Uint8Array> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new FileError('broken'); });
    if (done) break;
    size += value.length;
    if (size > max) {
      reader.cancel().catch(() => {});
      throw new FileError('too-big');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// ── zip ─────────────────────────────────────────────────

const CRC = Int32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});
function crc32(bytes: Uint8Array): number {
  let c = -1;
  for (const byte of bytes) c = CRC[(c ^ byte) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

type Entry = { flags: number; method: number; crc: number; packed: number; size: number; at: number };
/** 이름으로 파일 하나를 글로 읽는다. 없으면 null */
type Zip = (name: string) => Promise<string | null>;

function openZip(bytes: Uint8Array<ArrayBuffer>): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const utf8 = new TextDecoder();
  let end = bytes.length - 22;
  while (end >= 0 && end >= bytes.length - 65_557 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new FileError('broken');
  const files = new Map<string, Entry>();
  let at = view.getUint32(end + 16, true);
  if (at === 0xffffffff) throw new FileError('zip64');
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new FileError('broken');
    const nameSize = view.getUint16(at + 28, true);
    const name = utf8.decode(bytes.subarray(at + 46, at + 46 + nameSize)).replaceAll('\\', '/');
    files.set(name.toLowerCase(), {
      flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), at: view.getUint32(at + 42, true),
    });
    at += 46 + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let left = UNPACKED_MAX;
  return async (name) => {
    const file = files.get(name.toLowerCase());
    if (!file) return null;
    if (file.flags & 1) throw new FileError('encrypted');
    if (file.size === 0xffffffff) throw new FileError('zip64');
    if ((left -= file.size) < 0) throw new FileError('too-big');
    const start = file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true);
    const packed = bytes.subarray(start, start + file.packed);
    if (file.method !== 0 && file.method !== 8) throw new FileError('broken');
    const out = file.method === 8 ? await inflate(packed, 'deflate-raw', file.size) : packed;
    // 손상된 내용은 오류 없이 풀리기도 한다. 검사값까지 맞아야 읽는다.
    if (out.length !== file.size || crc32(out) !== file.crc) throw new FileError('broken');
    return utf8.decode(out);
  };
}

// ── 시트 XML ────────────────────────────────────────────

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) => (!s.includes('&') ? s : s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (all, hex?: string, dec?: string, name?: string) =>
  (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : NAMED[name ?? ''] ?? all)));
/** 엑셀은 제어 글자를 _x000D_처럼 적는다. */
const plain = (s: string) => unescape(s).replace(/_x([0-9A-F]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))).replace(/\r\n?/g, '\n');

function attr(tag: string, name: string): string | undefined {
  const value = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];
  return value === undefined ? undefined : unescape(value);
}
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\s([^>]*)>`, 'g'))].map((m) => m[1]!);

/** 서식이 나뉜 글의 토막을 잇는다. 읽는 소리(rPh)는 뺀다. */
function richText(xml: string): string {
  const body = xml.includes('rPh') ? xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '') : xml;
  let out = '';
  for (const m of body.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)) out += m[1]!;
  return plain(out);
}

const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
/** 칸 서식마다 날짜인지 */
function dateStyles(xml: string | null): boolean[] {
  if (!xml) return [];
  const dates = new Set(DATE_FORMATS);
  for (const tag of tags(xml, 'numFmt')) {
    const code = (attr(tag, 'formatCode') ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
    if (/[ymdhs]/i.test(code) && !/General/i.test(code)) dates.add(Number(attr(tag, 'numFmtId')));
  }
  const cells = /<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(xml)?.[0] ?? '';
  return tags(cells, 'xf').map((tag) => dates.has(Number(attr(tag, 'numFmtId'))));
}
function isoDate(serial: number, from1904: boolean): string {
  const days = serial + (from1904 ? 1462 : serial < 60 ? 1 : 0) - 25_569; // 엑셀은 1900년을 윤년으로 센다.
  const date = new Date(Math.round(days * 86_400) * 1000);
  if (Number.isNaN(date.getTime())) return String(serial);
  const iso = date.toISOString();
  if (serial < 1) return iso.slice(11, 19);
  return iso.endsWith('00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19);
}

function columnOf(ref: string): number {
  let n = 0;
  for (const char of ref) {
    if (char < 'A') break;
    n = n * 26 + (char.charCodeAt(0) & 31);
  }
  return n - 1;
}

type Book = { strings: string[]; dates: boolean[]; from1904: boolean };

function readSheet(xml: string, name: string, { strings, dates, from1904 }: Book): string[][] {
  const rows: string[][] = [];
  const rowTag = /<(?:\w+:)?row\b([^>]*?)(\/>|>)/g;
  const cellTag = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)|<\/(?:\w+:)?row>/g;
  let rowNo = -1;
  for (let row = rowTag.exec(xml); row; row = rowTag.exec(xml)) {
    const ref = attr(row[1]!, 'r');
    rowNo = ref ? Number(ref) - 1 : rowNo + 1;
    if (row[2] === '/>') continue;
    const cells: string[] = [];
    let column = -1;
    cellTag.lastIndex = rowTag.lastIndex;
    for (let cell = cellTag.exec(xml); cell?.[1] !== undefined; cell = cellTag.exec(xml)) {
      const place = attr(cell[1], 'r');
      column = place ? columnOf(place) : column + 1;
      const inner = cell[2];
      if (!inner) continue;
      const type = attr(cell[1], 't');
      let value: string;
      if (type === 'inlineStr') value = richText(inner);
      else {
        const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1];
        if (!v) continue;
        if (type === 's') {
          const shared = strings[Number(v)];
          if (shared === undefined) throw new FileError('broken');
          value = shared;
        }
        else if (type === 'str' || type === 'e' || type === 'd') value = plain(v);
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else value = dates[Number(attr(cell[1], 's') ?? 0)] ? isoDate(Number(v), from1904) : String(Number(v));
      }
      if (value === '') continue;
      // 서식만 있는 칸은 여기까지 오지 않는다. 한도는 글자가 든 칸으로만 센다.
      if (column >= COLS_MAX) throw new FileError('too-many-columns', [name]);
      while (cells.length < column) cells.push('');
      cells[column] = value;
    }
    rowTag.lastIndex = cellTag.lastIndex || xml.length;
    if (!cells.length) continue;
    if (rowNo >= ROWS_MAX) throw new FileError('too-many-rows', [name]);
    while (rows.length < rowNo) rows.push([]);
    rows[rowNo] = cells;
  }
  return rows;
}

async function readXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<Table[]> {
  const read = openZip(bytes);
  const main = tags((await read('_rels/.rels')) ?? '', 'Relationship').find((tag) => /\/officeDocument$/.test(attr(tag, 'Type') ?? ''));
  const path = main && attr(main, 'Target')?.replace(/^\//, '');
  if (path?.endsWith('.bin')) throw new FileError('old-excel');
  const book = path ? await read(path) : null;
  if (!path || book === null || !/\.xml$/i.test(path) || !/<(?:\w+:)?sheets?[\s>]/.test(book)) throw new FileError('not-table');

  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  const targets = new Map<string, string>();
  let stringsAt = '';
  let stylesAt = '';
  for (const tag of tags((await read(`${dir}_rels/${path.slice(dir.length)}.rels`)) ?? '', 'Relationship')) {
    const target = new URL(attr(tag, 'Target') ?? '', `http://x/${dir}`).pathname.slice(1);
    const type = attr(tag, 'Type') ?? '';
    targets.set(attr(tag, 'Id') ?? '', target);
    if (type.endsWith('/sharedStrings')) stringsAt = target;
    if (type.endsWith('/styles')) stylesAt = target;
  }
  const strings = [...((await read(stringsAt)) ?? '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => richText(m[1] ?? ''));
  const dates = dateStyles(await read(stylesAt));
  const from1904 = /<(?:\w+:)?workbookPr[^>]*date1904="(?:1|true)"/.test(book);
  const tables: Table[] = [];
  for (const tag of tags(book, 'sheet')) {
    const name = attr(tag, 'name') ?? '';
    const xml = await read(targets.get(attr(tag, '(?:\\w+:)?id') ?? '') ?? '');
    if (xml === null) throw new FileError('broken');
    tables.push({ name, rows: readSheet(xml, name, { strings, dates, from1904 }) });
  }
  return tables;
}

// ── CSV ─────────────────────────────────────────────────

/** BOM이 있으면 그것을 따르고, UTF-8이 아니면 한국어 윈도우의 엑셀이 쓰는 글자표로 읽는다. */
function decodeText(bytes: Uint8Array): string {
  const bom = bytes[0]! * 256 + bytes[1]!;
  if (bom === 0xfffe || bom === 0xfeff) return new TextDecoder(bom === 0xfffe ? 'utf-16le' : 'utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('euc-kr').decode(bytes);
  }
}

/** 첫 줄에 가장 많은 구분 글자 */
function separatorOf(text: string): string {
  const counts = new Map([[',', 0], ['\t', 0], [';', 0]]);
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === '\n') break;
    else if (!quoted && counts.has(char)) counts.set(char, counts.get(char)! + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
}

function readCsv(text: string, name: string): Table[] {
  const separator = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  const plainEnd = (from: number) => {
    let k = from;
    while (k < text.length && text[k] !== separator && text[k] !== '\n' && text[k] !== '\r') k += 1;
    return k;
  };
  const endRow = () => {
    while (row.at(-1) === '') row.pop();
    if (row.length > COLS_MAX) throw new FileError('too-many-columns', [name]);
    rows.push(row);
    if (row.length && rows.length > ROWS_MAX) throw new FileError('too-many-rows', [name]);
    row = [];
  };
  for (;;) {
    let value = '';
    if (text[at] === '"') {
      at += 1;
      for (;;) {
        const quote = text.indexOf('"', at);
        value += text.slice(at, quote < 0 ? undefined : quote);
        if (quote < 0) at = text.length;
        else if (text[quote + 1] === '"') {
          value += '"';
          at = quote + 2;
          continue;
        } else at = quote + 1;
        break;
      }
    }
    const end = plainEnd(at);
    row.push(value + text.slice(at, end));
    at = end;
    if (at >= text.length) break;
    if (text[at] !== separator) {
      endRow();
      if (text[at] === '\r' && text[at + 1] === '\n') at += 1;
    }
    at += 1;
  }
  endRow();
  while (rows.length && !rows.at(-1)!.length) rows.pop();
  return [{ name, rows: rows.map((cells) => cells.map((cell) => cell.replace(/\r\n?/g, '\n'))) }];
}

const startsWith = (bytes: Uint8Array, head: number[]) => head.every((byte, i) => bytes[i] === byte);
/** 옛 엑셀 파일의 안에 이 이름이 있으면 암호를 건 새 엑셀 파일이다. */
const LOCKED = [...'EncryptedPackage'].flatMap((char) => [char.charCodeAt(0), 0]);

/**
 * 시트마다 글자의 표. 숨긴 줄과 숨긴 시트도 읽고, 줄 번호가 파일과 같도록 빈 줄은 빈 배열로 둔다.
 * 파일의 종류는 이름이 아니라 내용으로 가린다. CSV는 파일 이름이 표의 이름이다. 읽지 못하면 FileError를 던진다.
 */
export async function readTable(bytes: Uint8Array, fileName: string): Promise<Table[]> {
  if (bytes.length > FILE_MAX) throw new FileError('too-big');
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    const locked = bytes.some((_, at) => bytes[at] === LOCKED[0] && LOCKED.every((byte, i) => bytes[at + i] === byte));
    throw new FileError(locked ? 'encrypted' : 'old-excel');
  }
  if (startsWith(bytes, [0x50, 0x4b])) {
    try {
      return await readXlsx(bytes as Uint8Array<ArrayBuffer>);
    } catch (error) {
      throw error instanceof FileError ? error : new FileError('broken'); // 자리가 파일 밖을 가리킴
    }
  }
  const text = bytes.length ? decodeText(bytes) : '';
  if (/[\u0000-\u0008]/.test(text)) throw new FileError('not-table');
  return readCsv(text, fileName.replace(/\.[^.]*$/, ''));
}
