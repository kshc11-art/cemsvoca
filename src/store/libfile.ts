// 정리본 파일(.cemslib)과, 가져올 파일의 종류 가리기(자료실과 덱 계획 1.6)
import { checkLibFile } from '../engine/index.ts';
import type { LibFile } from '../engine/index.ts';
import { FILE_MAX, FileError, inflate } from './table.ts';

export const UNPACKED_MAX = 20_000_000;
const isGzip = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b;

/** gzip이면 푼 글, 아니면 그대로 읽은 글 */
export async function textOf(bytes: Uint8Array, max: number): Promise<string> {
  return new TextDecoder().decode(isGzip(bytes) ? await inflate(bytes as Uint8Array<ArrayBuffer>, 'gzip', max) : bytes);
}

/** 검사를 통과한 정리본 */
export function libFileIn(json: unknown): LibFile {
  const checked = checkLibFile(json);
  if (!checked.ok) throw new FileError('not-lib', checked.errors);
  return checked.file;
}

/** 정리본을 읽고 검사한다. 정리본이 아니거나 검사에 걸리면 FileError('not-lib')의 details에 사유가 있다. */
export async function readLibFile(bytes: Uint8Array): Promise<LibFile> {
  if (bytes.length > FILE_MAX) throw new FileError('too-big');
  if (!isGzip(bytes)) throw new FileError('not-lib');
  let json: unknown;
  try {
    json = JSON.parse(await textOf(bytes, UNPACKED_MAX));
  } catch (error) {
    throw error instanceof FileError ? error : new FileError('broken');
  }
  return libFileIn(json);
}

export type FileKind = 'packs' | 'lib' | 'backup' | 'table';

/** 가져올 파일의 종류를 이름이 아니라 내용의 앞부분으로 가린다. 'table'은 엑셀, CSV와 알 수 없는 것 */
export async function fileKind(bytes: Uint8Array): Promise<FileKind> {
  let head = bytes.subarray(0, 400);
  if (isGzip(bytes)) {
    const reader = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    head = (await reader.read().catch(() => ({ value: undefined }))).value ?? head;
    reader.cancel().catch(() => {});
  }
  const format = /^\s*\{\s*"format"\s*:\s*"cems-(pack|bundle|lib|backup)-/.exec(new TextDecoder().decode(head.subarray(0, 400)))?.[1];
  return format === 'lib' || format === 'backup' ? format : format ? 'packs' : 'table';
}
