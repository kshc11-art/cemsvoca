// 앱이 쓰는 저장소 하나.
import { builtinPacks } from '../content/index.ts';
import { APP_VERSION } from '../version.ts';
import { createStore } from './store.ts';

export const store = createStore({ builtins: builtinPacks, app: APP_VERSION });

export { StoreError } from './db.ts';
export type { StoreErrorCode } from './db.ts';
export type { Loaded, RestoreResult, Running } from './store.ts';
export type { ImportResult, PackReport } from './packs.ts';
export type { BackupError } from './backup.ts';
