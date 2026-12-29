// 엑셀 파일의 칸 몇 개만 바꾸고, 줄을 지우거나 맨 아래에 더한다. 서식, 열 너비, 필터, 다른 시트는 바이트까지 그대로 둔다: 원본은 사람이 계속 고치는 파일이다.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/** row: 엑셀의 줄 번호(1부터). 마지막 줄의 아래이면 새 줄이다. column: 0부터. 빈 글이면 칸을 비운다 */
export type CellEdit = { sheet: string; row: number; column: number; value: string };

type File = { head: Buffer; name: string; method: number; packed: Buffer };

function open(bytes: Buffer): File[] {
  const end = bytes.lastIndexOf('PK\u0005\u0006');
  if (end < 0) throw new Error('엑셀 파일이 아님');
  const files: File[] = [];
  for (let at = bytes.readUInt32LE(end + 16), n = bytes.readUInt16LE(end + 10); n > 0; n -= 1) {
    const [name, extra, note] = [28, 30, 32].map((k) => bytes.readUInt16LE(at + k)) as [number, number, number];
    const local = bytes.readUInt32LE(at + 42);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    files.push({ head: Buffer.from(bytes.subarray(at, at + 46)), name: bytes.toString('utf8', at + 46, at + 46 + name), method: bytes.readUInt16LE(at + 10), packed: bytes.subarray(start, start + bytes.readUInt32LE(at + 20)) });
    at += 46 + name + extra + note;
  }
  return files;
}

/** 바뀐 파일만 다시 누르고 나머지는 눌린 채로 옮긴다 */
function close(files: File[]): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { head, name, packed } of files) {
    const title = Buffer.from(name);
    head.writeUInt16LE((head.readUInt16LE(8) & ~8) | 0x800, 8); // 크기를 앞에 적으므로 뒤에 적는다는 표시를 뗀다
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt16LE(title.length, 28);
    head.writeUInt32LE(0, 30); // 덧붙인 칸과 설명은 옮기지 않는다
    head.writeUInt32LE(at, 42);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    head.copy(local, 4, 6, 30); // 판, 표시, 누름, 시각, 검사값, 크기 둘, 이름의 길이
    parts.push(local, title, packed);
    list.push(head, title);
    at += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) => s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (all, hex?: string, dec?: string, name?: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : NAMED[name!] ?? all));
/** 글 속의 _x0041_ 같은 글자는 엑셀이 글자 번호로 읽으므로 앞의 밑줄을 번호로 적는다 */
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_');
const attr = (tag: string, name: string) => { const v = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1]; return v === undefined ? undefined : unescape(v); };

const letters = (column: number): string => (column < 26 ? '' : letters(Math.floor(column / 26) - 1)) + String.fromCharCode(65 + (column % 26));
const numberOf = (ref: string) => [.../^[A-Z]+/.exec(ref)![0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** 줄을 지우고 아래의 줄을 당긴다. 줄 번호를 가리키는 것(수식, 합친 칸 등)이 있으면 당기지 않고 칸만 비운다 */
function dropRows(xml: string, rows: Set<number>, canMove: boolean): string {
  let [up, no] = [0, 0];
  return xml.replace(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, (all, tag: string, inner = '') => {
    no = Number(attr(tag, 'r') ?? no + 1);
    if (rows.has(no)) { up += 1; return canMove ? '' : `<row${tag}>${(inner as string).replace(/<c\b([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g, (_, c: string) => `<c${c.replace(/\st="[^"]*"/, '')}/>`)}</row>`; }
    if (!up || !canMove) return all;
    return all.replace(/^<row\b([^>]*?)\br="\d+"/, `<row$1r="${no - up}"`).replace(/(<c\b[^>]*?\br="[A-Z]+)\d+"/g, `$1${no - up}"`);
  });
}

/** 표의 크기를 적은 칸. 이것을 믿고 읽는 도구(openpyxl의 읽기 전용)는 적힌 크기 밖의 칸을 보지 못한다 */
function sized(xml: string): string {
  const refs = [...xml.matchAll(/<c\b[^>]*?\sr="([A-Z]+)(\d+)"/g)];
  if (!refs.length) return xml;
  const [column, row] = refs.reduce(([c, r], m) => [Math.max(c, numberOf(m[1]!)), Math.max(r, Number(m[2]))], [0, 0]) as [number, number];
  return xml.replace(/<dimension\s[^>]*\/>/, `<dimension ref="A1:${letters(column)}${row}"/>`);
}

function editSheet(xml: string, edits: CellEdit[], sheet: string): string {
  const wanted = new Map<number, Map<number, string>>();
  for (const e of edits) wanted.set(e.row, (wanted.get(e.row) ?? new Map<number, string>()).set(e.column, e.value));
  const styles = [...xml.matchAll(/<col\s([^>]*)>/g)].map((m) => ({ min: Number(attr(m[1]!, 'min')) - 1, max: Number(attr(m[1]!, 'max')) - 1, style: attr(m[1]!, 'style') }));
  const cell = (row: number, column: number, value: string, style: string | undefined) => {
    const head = `<c r="${letters(column)}${row}"${style ? ` s="${style}"` : ''}`;
    return value === '' ? `${head}/>` : `${head} t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
  };
  let no = 0;
  const out = xml.replace(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, (all, tag: string, inner = '') => {
    no = Number(attr(tag, 'r') ?? no + 1);
    const values = wanted.get(no);
    if (!values) return all;
    wanted.delete(no);
    const cells = new Map<number, string>();
    let column = -1;
    for (const m of (inner as string).matchAll(/<c\b([^>]*?)(\/>|>[\s\S]*?<\/c>)/g)) {
      const place = attr(m[1]!, 'r');
      column = place ? numberOf(place) : column + 1;
      const value = values.get(column);
      cells.set(column, value !== undefined ? cell(no, column, value, attr(m[1]!, 's')) : place ? m[0] : `<c r="${letters(column)}${no}"${m[1]}${m[2]}`);
    }
    for (const [at, value] of values) if (!cells.has(at)) cells.set(at, cell(no, at, value, styles.find((s) => s.min <= at && at <= s.max)?.style));
    return `<row${tag}>${[...cells].sort((a, b) => a[0] - b[0]).map(([, text]) => text).join('')}</row>`;
  });
  // 마지막 줄의 아래에 이어지는 것은 새 줄이다
  const added = [...wanted].sort((a, b) => a[0] - b[0]).map(([row, values]) => {
    if (row !== (no += 1)) throw new Error(`${sheet} ${row}행: 엑셀에 없는 줄`);
    return `<row r="${row}">${[...values].sort((a, b) => a[0] - b[0]).map(([at, value]) => cell(row, at, value, styles.find((s) => s.min <= at && at <= s.max)?.style)).join('')}</row>`;
  });
  return added.length ? out.replace('</sheetData>', () => `${added.join('')}</sheetData>`) : out;
}

/** 칸들을 바꾼 새 파일. date: 저장한 날(앱의 자료 날짜가 된다). gone: 칸을 바꾼 뒤에 지울 줄 */
export function editWorkbook(bytes: Buffer, edits: CellEdit[], date: string, gone: { sheet: string; row: number }[] = []): Buffer {
  const files = open(bytes);
  const read = (name: string) => { const f = files.find((x) => x.name === name); return f && (f.method === 8 ? inflateRawSync(f.packed) : f.packed).toString(); };
  const write = (name: string, text: string) => {
    const f = files.find((x) => x.name === name)!;
    const data = Buffer.from(text);
    f.packed = deflateRawSync(data);
    f.method = 8;
    f.head.writeUInt16LE(8, 10);
    f.head.writeUInt32LE(crc32(data), 16);
    f.head.writeUInt32LE(data.length, 24);
  };
  const links = new Map([...(read('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\s([^>]*)>/g)].map((m) => [attr(m[1]!, 'Id'), attr(m[1]!, 'Target')!]));
  const sheets = new Map([...(read('xl/workbook.xml') ?? '').matchAll(/<sheet\s([^>]*)>/g)].map((m) => [attr(m[1]!, 'name')!, new URL(links.get(attr(m[1]!, 'r:id')) ?? '', 'http://x/xl/').pathname.slice(1)]));
  const canMove = !gone.length || ![...sheets.values()].some((name) => /<(?:f|mergeCell|hyperlink|conditionalFormatting)[\s>]/.test(read(name) ?? ''));
  for (const sheet of new Set([...edits, ...gone].map((e) => e.sheet))) {
    const name = sheets.get(sheet);
    const xml = name && read(name);
    if (!xml) throw new Error(`시트 ${sheet} 없음`);
    const rows = new Set(gone.filter((g) => g.sheet === sheet).map((g) => g.row));
    const edited = editSheet(xml, edits.filter((e) => e.sheet === sheet), sheet);
    write(name, sized(rows.size ? dropRows(edited, rows, canMove) : edited));
  }
  const core = read('docProps/core.xml');
  if (core) write('docProps/core.xml', core.replace(/(<dcterms:modified[^>]*>)[^<]*/, `$1${date}T00:00:00Z`));
  return close(files);
}
