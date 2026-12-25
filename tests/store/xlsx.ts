// 시험용 xlsx: 넣은 파일들을 zip으로 묶는다.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export type ZipFile = { name: string; text: string; /** 누르지 않고 넣음 */ stored?: boolean; flags?: number; size?: number };

export function zip(files: ZipFile[]): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, text, stored, flags = 0x800, size } of files) {
    const data = Buffer.from(text);
    const packed = stored ? data : deflateRawSync(data);
    const title = Buffer.from(name);
    const fields = (start: number, signature: number, extra: number) => {
      const b = Buffer.alloc(start + 26 + extra);
      b.writeUInt32LE(signature, 0);
      b.writeUInt16LE(flags, start + 2);
      b.writeUInt16LE(stored ? 0 : 8, start + 4);
      b.writeUInt32LE(crc32(data), start + 10);
      b.writeUInt32LE(packed.length, start + 14);
      b.writeUInt32LE(size ?? data.length, start + 18);
      b.writeUInt16LE(title.length, start + 22);
      return b;
    };
    const local = fields(4, 0x04034b50, 0);
    const central = fields(6, 0x02014b50, 14);
    central.writeUInt32LE(at, 42);
    parts.push(local, title, packed);
    list.push(central, title);
    at += local.length + title.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

const TYPES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (...list: [id: string, type: string, target: string][]) =>
  `<Relationships>${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${TYPES}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

/** 시트 하나인 xlsx. sheet: <sheetData>의 안쪽 */
export const book = (sheet: string, o: { name?: string; strings?: string; more?: ZipFile[]; edit?: (f: ZipFile) => ZipFile } = {}): Uint8Array<ArrayBuffer> => zip([
  { name: '_rels/.rels', text: rels(['r1', 'officeDocument', 'xl/workbook.xml']) },
  { name: 'xl/workbook.xml', text: `<workbook><sheets><sheet name="${o.name ?? 'S'}" sheetId="1" r:id="r1"/></sheets></workbook>` },
  { name: 'xl/_rels/workbook.xml.rels', text: rels(['r1', 'worksheet', 'worksheets/sheet1.xml'], ['r2', 'sharedStrings', 'sharedStrings.xml']) },
  { name: 'xl/worksheets/sheet1.xml', text: `<worksheet><sheetData>${sheet}</sheetData></worksheet>` },
  ...(o.strings === undefined ? [] : [{ name: 'xl/sharedStrings.xml', text: `<sst>${o.strings}</sst>` }]),
  ...(o.more ?? []),
].map(o.edit ?? ((f) => f)));

/** 시트 여럿인 엑셀. sheets: { 이름: 줄마다의 칸 } */
export const workbook = (sheets: Record<string, string[][]>): Buffer => {
  const names = Object.keys(sheets);
  const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  return Buffer.from(zip([
    { name: '_rels/.rels', text: rels(['r1', 'officeDocument', 'xl/workbook.xml']) },
    { name: 'xl/workbook.xml', text: `<workbook><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', text: rels(...names.map((_, i): [string, string, string] => [`r${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`])) },
    ...names.map((n, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      text: `<worksheet><sheetData>${sheets[n]!.map((row) => `<row>${row.map((cell) => `<c t="inlineStr"><is><t>${xml(cell)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`,
    })),
  ]));
};

/** zip 안의 파일들을 글로 */
export function unzipped(bytes: Uint8Array): Record<string, string> {
  const b = Buffer.from(bytes);
  const out: Record<string, string> = {};
  const end = b.lastIndexOf('PK\u0005\u0006');
  for (let at = b.readUInt32LE(end + 16), n = b.readUInt16LE(end + 10); n > 0; n -= 1) {
    const name = b.toString('utf8', at + 46, at + 46 + b.readUInt16LE(at + 28));
    const local = b.readUInt32LE(at + 42);
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const packed = b.subarray(start, start + b.readUInt32LE(at + 20));
    out[name] = (b.readUInt16LE(at + 10) === 8 ? inflateRawSync(packed) : packed).toString();
    at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}
