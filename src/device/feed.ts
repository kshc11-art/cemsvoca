// 비공개 저장소에서 자료를 받아 오는 길: GitHub contents API. 바이트를 가져오는 일만 하고 넣는 일은 store/feed.ts가 한다.
// 실패는 모두 값으로 알리며, 요청(열쇠가 든 머리)은 어떤 답에도 싣지 않는다.
import type { FeedFile, FeedIndex, FeedPlace, FeedProblem, FeedSource } from '../engine/feedTypes.ts';

/** detail: 화면의 한 줄 밑에 작게 붙일 사실(상태 번호, 받은 크기). 아이폰에서만 생기는 일을 사용자가 읽어 줄 수 있게 한다 */
export type FeedFailure = { ok: false; problem: FeedProblem; detail: string };
export interface GithubFeed extends FeedSource {
  list(place: FeedPlace, key: string): Promise<{ ok: true; files: FeedFile[]; index: FeedIndex | null; keyExpires?: string } | FeedFailure>;
  get(place: FeedPlace, file: FeedFile, key: string): Promise<{ ok: true; bytes: Uint8Array } | FeedFailure>;
}

const INDEX = 'index.json';
/** 답이나 다음 바이트가 이만큼 오지 않으면 끊긴 것으로 본다. 전체 시간은 재지 않는다: 느린 연결에서도 받고 있으면 기다린다 */
const STALL_MS = 30_000;

const fail = (problem: FeedProblem, detail = ''): FeedFailure => ({ ok: false, problem, detail });
const hex = (hash: ArrayBuffer) => [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const hashOf = async (name: 'SHA-1' | 'SHA-256', ...parts: Uint8Array[]): Promise<string> => hex(await crypto.subtle.digest(name, await new Blob(parts as BlobPart[]).arrayBuffer()));

/**
 * 403은 두 가지다: 횟수를 다 씀, 또는 열쇠가 저장소는 보지만 읽기 권한이 없음. 뒤의 것은 404와 같은 말로 알린다.
 * GitHub의 고장(5xx)은 '잠시 후 다시'가 맞는 말이라 limited와 묶는다
 */
function problemOf({ status, headers }: Response): FeedProblem {
  if (status === 401) return 'bad-key';
  if (status === 404 || (status === 403 && headers.get('x-ratelimit-remaining') !== '0' && !headers.has('retry-after'))) return 'not-found';
  return 'limited';
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 목록 파일. 읽을 수 없거나 모르는 판이면 없는 것으로 본다: 폴더의 파일은 이름과 크기로 보인다 */
function indexIn(bytes: Uint8Array): FeedIndex | null {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!isObject(json) || json.format !== 'cems-feed-1' || !Array.isArray(json.files)) return null;
  const isRow = (f: unknown) => isObject(f) && [f.name, f.kind, f.lang, f.title, f.madeAt, f.minApp ?? ''].every((v) => typeof v === 'string') && typeof f.count === 'number';
  return { ...json, files: json.files.filter(isRow) } as FeedIndex;
}

/** api, stallMs: 시험만 준다 */
export function githubFeed({ api = 'https://api.github.com', stallMs = STALL_MS } = {}): GithubFeed {
  /** GET 하나. body를 다 읽을 때까지 멈춤을 지켜본다. size: 목록이 말한 크기 */
  async function ask(place: FeedPlace, path: string, key: string, accept: string, size?: number): Promise<{ ok: true; bytes: Uint8Array; response: Response } | FeedFailure> {
    if (!key) return fail('no-key');
    // 머리에 넣을 수 없는 글자면 요청이 TypeError로 끝나 연결이 없는 것처럼 보인다
    if (!/^[\x21-\x7e]+$/.test(key)) return fail('bad-key', '열쇠에 쓸 수 없는 글자');
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waitMore = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), stallMs);
    };
    const parts: Uint8Array[] = [];
    let got = 0;
    let response: Response | undefined;
    let isBlocked = false;
    try {
      waitMore();
      const url = `${api}/repos/${[...place.repo.split('/'), 'contents', ...path.split('/')].map(encodeURIComponent).join('/')}`;
      // X-GitHub-Api-Version은 붙이지 않는다: GitHub이 브라우저에 허용한 머리가 아니라서 요청 전체가 막힌다
      const request = () => fetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: accept }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal });
      response = await request().catch(async (error: unknown) => {
        // 답을 받기 전에 끊김. 연결이 있으면 한 번만 더 묻는다: 한 번의 끊김과, 브라우저가 열쇠 붙인 요청을 늘 막는 것이 같은 오류로 온다
        if (stop.signal.aborted || !(await isOpen())) throw error;
        isBlocked = true;
        waitMore();
        return request();
      });
      if (!response.ok) return fail(problemOf(response), String(response.status));
      const reader = response.body!.getReader();
      for (;;) {
        waitMore();
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
      }
    } catch {
      if (response) return fail('broken', `${got}/${size ?? '?'}`);
      return fail('offline', stop.signal.aborted ? '답 없음' : isBlocked ? 'GitHub은 열림 · 열쇠를 붙인 요청만 막힘' : '');
    } finally {
      clearTimeout(timer);
      stop.abort(); // 읽다 만 답을 놓아 준다. 다 읽었으면 하는 일이 없다
    }
    if (size !== undefined && got !== size) return fail('broken', `${got}/${size}`);
    return { ok: true, bytes: new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer()), response };
  }

  /** 머리 없는 요청은 되는지. 되면 연결은 있는 것이다 */
  const isOpen = () => fetch(`${api}/`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(stallMs) }).then(() => true, () => false);

  return {
    async list(place, key) {
      const dir = await ask(place, place.dir, key, 'application/vnd.github+json');
      if (!dir.ok) return dir;
      let rows: unknown;
      try {
        rows = JSON.parse(new TextDecoder().decode(dir.bytes));
      } catch {
        return fail('limited', 'GitHub의 답을 읽지 못함');
      }
      if (!Array.isArray(rows)) return fail('not-found', '폴더가 아님');
      const all = (rows as (FeedFile & { type: string })[]).filter((f) => f.type === 'file').map(({ name, path, size, sha }): FeedFile => ({ name, path, size, sha }));
      const at = all.find((f) => f.name === INDEX);
      const index = at ? await this.get(place, at, key) : null;
      if (index && !index.ok) return index;
      const expires = /^\d{4}-\d{2}-\d{2}/.exec(dir.response.headers.get('github-authentication-token-expiration') ?? '')?.[0];
      return { ok: true, files: all.filter((f) => f !== at), index: index && indexIn(index.bytes), ...(expires && { keyExpires: expires }) };
    },

    async get(place, file, key) {
      const got = await ask(place, file.path, key, 'application/vnd.github.raw+json', file.size);
      if (!got.ok) return got;
      // git이 파일을 부르는 이름. 이것이 같으면 목록에 있던 바로 그 파일이다
      const sha = await hashOf('SHA-1', new TextEncoder().encode(`blob ${got.bytes.length}\0`), got.bytes);
      return sha === file.sha ? { ok: true, bytes: got.bytes } : fail('broken', '목록과 다른 내용');
    },
  };
}
