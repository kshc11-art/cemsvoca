// 앱이 쓰는 저장소 하나.
import { builtinPacks } from '../content/index.ts';
import { APP_VERSION } from '../version.ts';
import { createStore } from './store.ts';

export const store = createStore({ builtins: builtinPacks, app: APP_VERSION });
export const { library } = store;

export { StoreError } from './db.ts';
export type { StoreErrorCode } from './db.ts';
export type { Loaded, RestoreResult, Running } from './store.ts';
export type { ImportResult, PackReport } from './packs.ts';
export type { BackupError } from './backup.ts';
export { FileError } from './table.ts';
export type { FileErrorCode } from './table.ts';
export { fileKind } from './libfile.ts';
export type { FileKind } from './libfile.ts';
export type { LibUpload } from './library.ts';
