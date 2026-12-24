// 앱 파일과 글꼴 조각을 저장해 통신 없이 뜨게 한다. 범위는 app/ 안이고, 같은 주소를 쓰는 다른 앱의 저장소는 건드리지 않는다.
/** 빌드가 앞에 붙인다(tools/serviceWorker.ts). */
declare const PRECACHE: { version: string; app: [url: string, integrity: string][]; fonts: string[]; fontSet: string; dict: [url: string, integrity: string][]; dictSet: string };

const worker = self as unknown as ServiceWorkerGlobalScope;
// 'cems'로 시작하면 안 된다: 같은 주소의 옛 중국어 앱이 그 이름의 저장소를 모두 지운다.
const PREFIX = 'voca-app:';
const APP = `${PREFIX}${PRECACHE.version}`;
// 판이 바뀌어도 글꼴과 사전은 다시 받지 않는다. 사전은 내용이 바뀌면 이름이 달라져 새로 받는다.
const FONTS = `${PREFIX}fonts-${PRECACHE.fontSet}`;
const DICT = `${PREFIX}dict-${PRECACHE.dictSet}`;
const KEPT = /^voca-app:(fonts|dict)-/;

async function load(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

// 새 판의 파일을 모두 받은 뒤에만 바꾼다. 하나라도 옛 파일이면(배포 도중) 지금 판을 그대로 쓰고 다음에 다시 받는다.
async function install() {
  const [fonts, dict] = [await caches.open(FONTS), await caches.open(DICT)];
  await Promise.all(PRECACHE.dict.map(async ([url, integrity]) => (await dict.match(url)) ?? dict.put(url, await load(url, { cache: 'no-cache', integrity }))));
  await Promise.all(PRECACHE.fonts.map(async (url) => (await fonts.match(url)) ?? fonts.put(url, await load(url))));
  try {
    const app = await caches.open(APP);
    await Promise.all(PRECACHE.app.map(async ([url, integrity]) => app.put(url, await load(url, { cache: 'no-cache', integrity }))));
  } catch (error) {
    await caches.delete(APP);
    throw error;
  }
  await worker.skipWaiting();
}

// 바뀌는 순간에 열리던 화면을 위해 바로 앞 판은 남긴다.
async function activate() {
  const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== APP && name !== FONTS && name !== DICT);
  const previous = old.filter((name) => !KEPT.test(name)).at(-1);
  await Promise.all(old.filter((name) => name !== previous).map((name) => caches.delete(name)));
  await worker.clients.claim();
}

async function answer(request: Request, file: string): Promise<Response> {
  const app = await caches.open(APP);
  if (request.mode === 'navigate') return (await app.match('index.html')) ?? fetch(request);

  const saved = await app.match(request);
  if (saved) return saved;

  // 열려 있는 옛 화면이 새 사전을 읽어도 형식은 같다. 옛 조각은 activate가 지운다.
  if (file.startsWith('dict/')) return (await (await caches.open(DICT)).match(request)) ?? fetch(request);

  if (file.startsWith('fonts/')) {
    const fonts = await caches.open(FONTS);
    const slice = await fonts.match(request);
    if (slice) return slice;
    const response = await fetch(request);
    if (response.ok) await fonts.put(request, response.clone()).catch(() => {}); // 저장 공간이 없어도 글자는 보인다.
    return response;
  }

  for (const name of await caches.keys()) {
    const previous = name.startsWith(PREFIX) && (await (await caches.open(name)).match(request));
    if (previous) return previous;
  }
  return fetch(request);
}

worker.addEventListener('install', (event) => event.waitUntil(install()));
worker.addEventListener('activate', (event) => event.waitUntil(activate()));
worker.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(worker.registration.scope)) return;
  const file = new URL(request.url).pathname.slice(new URL(worker.registration.scope).pathname.length);
  if (request.mode === 'navigate' && file !== '' && file !== 'index.html') return;
  event.respondWith(answer(request, file));
});
