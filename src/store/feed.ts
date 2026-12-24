// 자료 바로 받기: 받아 온 바이트를 파일 가져오기와 같은 길로 넣고, 넣기가 끝난 뒤에만 받았다고 적는다.
import type { FeedFile, FeedPlace, FeedState } from '../engine/feedTypes.ts';
import type { LibFile } from '../engine/index.ts';
import { hashOf, type FeedFailure, type GithubFeed } from '../device/feed.ts';
import { libFileIn, textOf, UNPACKED_MAX } from './libfile.ts';
import type { ImportResult } from './packs.ts';
import type { Store } from './store.ts';
import { FileError } from './table.ts';

export type Received =
  | { ok: true; kind: 'lib'; file: LibFile; counts: { added: number; changed: number; same: number } }
  /** 검사에 걸린 대화(failed)가 있으면 나머지는 들어갔어도 받았다고 적지 않는다 */
  | ({ kind: 'packs' } & Extract<ImportResult, { ok: true }>)
  | FeedFailure
  /** 온전히 받았으나 내용이 검사에 걸림. 파일 가져오기의 오류와 같은 것이다 */
  | { ok: false; problem: 'rejected'; error: FileError };

export type FeedOptions = { source: GithubFeed; store: Pick<Store, 'secrets' | 'updateFeed' | 'importPacks' | 'library'> };

const NO_KEY: FeedFailure = { ok: false, problem: 'no-key', detail: '' };

export function createFeed({ source, store }: FeedOptions) {
  /** 앱이 읽을 수 있는 자료면 넣는다 */
  async function put(bytes: Uint8Array): Promise<Received> {
    const text = await textOf(bytes, UNPACKED_MAX);
    let json: { format?: unknown } | null;
    try {
      json = JSON.parse(text);
    } catch {
      throw new FileError('broken');
    }
    // 종류는 이름이 아니라 파일 안의 format으로 정한다
    const format = String(json?.format);
    if (format === 'cems-lib-1') {
      const file = libFileIn(json);
      return { ok: true, kind: 'lib', file, counts: await store.library.saveLibFile(file, bytes.length, await hashOf('SHA-256', bytes), Date.now()) };
    }
    if (format === 'cems-pack-1' || format === 'cems-bundle-1') {
      const result = await store.importPacks(text);
      if (!result.ok) throw new FileError('not-lib', [`format: ${format}`]);
      return { ...result, kind: 'packs' };
    }
    if (/^cems-[a-z]+-\d+$/.test(format) && !format.startsWith('cems-backup-')) return { ok: false, problem: 'too-new', detail: format };
    throw new FileError('not-lib', [`format: ${format}`]);
  }

  return {
    /** 목록을 보고 Settings.feed에 적는다. 실패하면 마지막 목록이 그대로 남는다 */
    async look(place: FeedPlace): Promise<{ ok: true; feed: FeedState } | FeedFailure> {
      const key = await store.secrets.get('github');
      if (!key) return NO_KEY;
      const list = await source.list(place, key);
      if (!list.ok) return list;
      const { files, index, keyExpires } = list;
      return { ok: true, feed: await store.updateFeed(({ index: _index, keyExpires: _expires, ...old }) => ({ ...old, files, seenAt: Date.now(), ...(index && { index }), ...(keyExpires && { keyExpires }) })) };
    },

    /**
     * 목록의 파일 하나를 받아 넣는다. 성공하면 loadSnapshot을 다시 부른다(파일 가져오기와 같다).
     * 자료를 저장하지 못하면 StoreError를 던지고, 그때는 아무것도 바뀌지 않았다
     */
    async receive(place: FeedPlace, file: FeedFile): Promise<Received> {
      const key = await store.secrets.get('github');
      if (!key) return NO_KEY;
      const got = await source.get(place, file, key);
      if (!got.ok) return got;
      let result: Received;
      try {
        result = await put(got.bytes);
      } catch (error) {
        if (error instanceof FileError) return { ok: false, problem: 'rejected', error };
        throw error;
      }
      const isIn = result.ok && (result.kind === 'lib' || result.packs.every((p) => p.result !== 'failed'));
      // 자료는 들어갔는데 이 한 줄을 적지 못했으면(공간이 바로 그때 참) '새 자료'로 남는다. 다시 받아도 결과는 같다
      if (isIn) await store.updateFeed((old) => ({ ...old, got: { ...old.got, [file.path]: { sha: file.sha, at: Date.now(), size: file.size } } })).catch(() => {});
      return result;
    },
  };
}
