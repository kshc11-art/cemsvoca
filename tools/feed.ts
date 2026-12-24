// 앱이 바로 받는 폴더에 파일을 놓고 목록 파일을 맞춘다(DESIGN 9.6). library.ts와 textbook.ts가 쓴다. 폴더는 비공개 저장소에 있다.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FeedIndex, FeedKind } from '../src/engine/feedTypes.ts';

const DIR = 'for-app';
const INDEX = 'index.json';
type Row = FeedIndex['files'][number];

export const offeredPath = (root: string, name: string) => path.join(root, DIR, name);
export function indexOf(root: string): FeedIndex {
  const file = offeredPath(root, INDEX);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { format: 'cems-feed-1', madeAt: '', files: [] };
}

/** 앱에 내놓을 이름에서 고칠 것. 없으면 null. 도구는 첫 파일을 쓰기 전에 모두 본다 */
export function wrongOffer(kind: FeedKind, name = '', title = ''): string | null {
  const [ending, shape] = kind === 'lib' ? ['.cemslib', /^[a-z0-9-]+\.(cemslib|lib\.json(\.gz)?)$/] as const : ['.packs.json', /^[a-z0-9-]+\.packs\.json(\.gz)?$/] as const;
  if (!shape.test(name)) return `앱이 받는 이름은 영문 소문자, 숫자, -이고 끝은 ${ending}`;
  return title.trim() ? null : '앱의 목록에 보일 이름이 비어 있음';
}

/**
 * 파일 하나를 놓는다. madeAt이 없으면 내용이 바뀐 날이다: 같은 내용으로 다시 만들면 아무 파일도 바뀌지 않는다.
 * 폴더에서 없어진 파일의 줄은 이때 함께 지운다
 */
export function offer(root: string, bytes: Uint8Array | string, { madeAt, ...row }: Omit<Row, 'madeAt'> & { madeAt?: string }): void {
  const wrong = wrongOffer(row.kind, row.name, row.title);
  if (wrong) throw new Error(`'${row.name}': ${wrong}`);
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
