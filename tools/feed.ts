// 앱이 바로 받는 폴더에 파일을 놓고 목록 파일을 맞춘다(DESIGN 9.6). library.ts와 textbook.ts가 쓴다. 폴더는 비공개 저장소에 있다.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FeedIndex } from '../src/engine/feedTypes.ts';

const DIR = 'for-app';
const INDEX = 'index.json';
type Row = FeedIndex['files'][number];

export const offeredPath = (root: string, name: string) => path.join(root, DIR, name);
export function indexOf(root: string): FeedIndex {
  const file = offeredPath(root, INDEX);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { format: 'cems-feed-1', madeAt: '', files: [] };
}

/**
 * 파일 하나를 놓는다. madeAt이 없으면 내용이 바뀐 날이다: 같은 내용으로 다시 만들면 아무 파일도 바뀌지 않는다.
 * 폴더에서 없어진 파일의 줄은 이때 함께 지운다
 */
export function offer(root: string, bytes: Uint8Array | string, { madeAt, ...row }: Omit<Row, 'madeAt'> & { madeAt?: string }): void {
  const ending = row.kind === 'lib' ? /^[a-z0-9-]+\.(cemslib|lib\.json(\.gz)?)$/ : /^[a-z0-9-]+\.packs\.json(\.gz)?$/;
  if (!ending.test(row.name)) throw new Error(`${row.name}: 이름은 영문 소문자와 숫자, 끝은 ${row.kind === 'lib' ? '.cemslib' : '.packs.json'}`);
  const file = offeredPath(root, row.name);
  const now = Buffer.from(bytes);
  const isSame = existsSync(file) && readFileSync(file).equals(now);
  const { files } = indexOf(root);
  const old = files.find((f) => f.name === row.name);
  mkdirSync(path.dirname(file), { recursive: true });
  if (!isSame) writeFileSync(file, now);
  const date = madeAt ?? ((isSame && old?.madeAt) || new Date().toLocaleDateString('sv'));
  const here = new Set(readdirSync(path.dirname(file)));
  const rows = [...files.filter((f) => f.name !== row.name && here.has(f.name)), { ...row, madeAt: date }].sort((a, b) => (a.name < b.name ? -1 : 1));
  const index: FeedIndex = { format: 'cems-feed-1', madeAt: rows.map((f) => f.madeAt).sort().at(-1)!, files: rows };
  writeFileSync(offeredPath(root, INDEX), `${JSON.stringify(index, null, 1)}\n`);
}
