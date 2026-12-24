// GitHub contents API의 대역. 이 컴퓨터 안에서만 열리는 서버이고, 실제 서버처럼 사전 요청에 답하고 열쇠를 확인한다.
// CORS의 허용 목록은 GitHub 문서의 것이다: 여기에 없는 머리를 붙이면 브라우저의 요청이 막힌다
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const REPO = 'someone/some-data';
export const DIR = 'for-app';
export const KEY = 'github_pat_11MADEUP0_thisIsNotARealKey';
export const shaOf = (bytes: Uint8Array) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

const ALLOWED = 'Authorization, Content-Type, If-Match, If-Modified-Since, If-None-Match, If-Unmodified-Since, X-Requested-With';
const EXPOSED = 'ETag, Link, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After, GitHub-Authentication-Token-Expiration';

export type Github = Awaited<ReturnType<typeof startGithub>>;

export async function startGithub(files: Record<string, Uint8Array | string> = {}) {
  const server = createServer((request, response) => answer(request, response));
  const github = {
    /** 이름 → 내용. 폴더는 for-app 하나 */
    files: files as Record<string, Uint8Array | string>,
    /** 파일의 요청에만 하는 일. cut: 반만 보내고 끊는다. stall: 반만 보내고 멈춘다. stale: 목록을 준 뒤에 파일이 바뀌었다 */
    trouble: null as null | 'cut' | 'stall' | 'stale',
    /** 모든 요청에 주는 상태 번호 */
    status: 0,
    remaining: 4999,
    expires: '',
    /** 받은 요청: 방법, 경로, 붙은 머리 */
    seen: [] as { method: string; path: string; headers: IncomingMessage['headers'] }[],
    api: '',
    close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }),
  };
  const bytesOf = (name: string) => { const x = github.files[name]!; return typeof x === 'string' ? new TextEncoder().encode(x) : x; };

  function answer(request: IncomingMessage, response: ServerResponse): void {
    const { method = '', url = '', headers } = request;
    const path = decodeURIComponent(url);
    github.seen.push({ method, path, headers });
    response.setHeader('Access-Control-Allow-Origin', '*');
    if (method === 'OPTIONS') return void response.writeHead(204, { 'Access-Control-Allow-Headers': ALLOWED, 'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE' }).end();
    const send = (status: number, body: unknown) => response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=60', 'Access-Control-Expose-Headers': EXPOSED, 'X-RateLimit-Remaining': String(github.remaining),
      ...(github.expires && { 'GitHub-Authentication-Token-Expiration': github.expires }),
    }).end(body instanceof Uint8Array ? body : JSON.stringify(body));
    if (path === '/') return void send(200, {});
    if (github.status) return void send(github.status, { message: 'made up' });
    if (headers.authorization !== `Bearer ${KEY}`) return void send(headers.authorization ? 401 : 404, { message: 'made up' });
    const name = path.startsWith(`/repos/${REPO}/contents/${DIR}/`) ? path.slice(`/repos/${REPO}/contents/${DIR}/`.length) : null;
    if (path === `/repos/${REPO}/contents/${DIR}`) {
      const row = (file: string) => ({ type: 'file', name: file, path: `${DIR}/${file}`, size: bytesOf(file).length, sha: shaOf(bytesOf(file)), url: 'https://example.invalid', download_url: null });
      return void send(200, [...Object.keys(github.files).sort().map(row), { type: 'dir', name: 'old', path: `${DIR}/old`, size: 0, sha: '0'.repeat(40) }]);
    }
    if (name === null || !(name in github.files)) return void send(404, { message: 'made up' });
    const bytes = bytesOf(name);
    // 이 머리가 없으면 GitHub은 base64를 담은 JSON을 준다
    if (headers.accept !== 'application/vnd.github.raw+json') return void send(200, { type: 'file', name, content: Buffer.from(bytes).toString('base64') });
    if (github.trouble === 'stale') return void send(200, Uint8Array.from(bytes, (b, i) => (i === bytes.length - 1 ? b ^ 1 : b)));
    if (!github.trouble) return void send(200, bytes);
    response.writeHead(200, { 'Content-Length': bytes.length }).write(bytes.subarray(0, bytes.length >> 1), () => { if (github.trouble === 'cut') setTimeout(() => response.destroy(), 20); });
  }
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  github.api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return github;
}

type Route = { request(): { url(): string }; fetch(o: { url: string }): Promise<unknown>; fulfill(o: { response: unknown }): Promise<void>; abort(): Promise<void> };
/**
 * 브라우저의 시험에서 앱이 부르는 진짜 주소(https://api.github.com)를 대역으로 돌린다. 대역을 닫으면 연결이 없는 것이 된다.
 * 이 길에서는 사전 요청을 Playwright가 대신 통과시킨다. 사전 요청은 browser.mjs가 대역의 주소로 직접 물어서 본다
 */
export const useGithub = (context: { route(url: string, work: (route: Route) => Promise<void>): Promise<unknown> }, github: Github) =>
  context.route('https://api.github.com/**', async (route) => {
    const response = await route.fetch({ url: route.request().url().replace('https://api.github.com', github.api) }).catch(() => null);
    await (response ? route.fulfill({ response }) : route.abort());
  });
