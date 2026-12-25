// 앱이 쓰는 저장소 하나.
import { builtinPacks } from '../content/index.ts';
import { githubFeed } from '../device/feed.ts';
import { APP_VERSION } from '../version.ts';
import { createDict } from './dict.ts';
import { createFeed } from './feed.ts';
import { createStore } from './store.ts';

const base = createStore({ builtins: builtinPacks, app: APP_VERSION });
export const { library } = base;
export const store = {
  ...base,
  /** 비공개 저장소의 자료를 바로 받기 */
  feed: createFeed({ source: githubFeed(), store: base }),
  /** 공개 사전. 조각을 읽지 못하면(설치를 마치기 전의 오프라인) 거절한다. 그때도 자료실의 뜻은 보일 수 있다 */
  ...createDict({
    load: async (name) => {
      const response = await fetch(`./dict/${name}.json`);
      if (!response.ok) throw new Error(`${response.status} dict/${name}`);
      return response.json();
    },
    inLibrary: (keys) => library.lookup('en', keys),
  }),
};

export { StoreError } from './db.ts';
export { changedSince } from './store.ts';
export type { StoreErrorCode } from './db.ts';
export type { Loaded, RestoreResult, Running } from './store.ts';
export type { ImportResult, PackReport } from './packs.ts';
export type { BackupError } from './backup.ts';
export { FileError } from './table.ts';
export type { FileErrorCode } from './table.ts';
export { fileKind } from './libfile.ts';
export type { FileKind } from './libfile.ts';
export type { LibUpload } from './library.ts';
export type { Received } from './feed.ts';
