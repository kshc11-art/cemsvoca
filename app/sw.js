const PRECACHE = {"version":"e10a8fe9792f","app":[["assets/index-CpSqzpKh.js","sha256-E8chnIVJ5t7ft83Rgp2DOZxrAi963pMzdRcwyx+OM9Q="],["assets/index-nAm04Ln_.css","sha256-pOP3VVQIXk3sQCSG0+g3RLaVbBmqCFOosmW2+kPfMZE="],["icon-180.png","sha256-gZA+7b3PyF9wzypPgg1gPsu8opBsyJh4UCjBCryDmE0="],["icon-192.png","sha256-0r6xpSIMD3IHDTxrygwkWwtzFv0F6Mi0nblRvbsBj+w="],["icon-512.png","sha256-DZsKVBoNvSrTRFYzgeNSTtYtWy8jk0eJu3fVTQDAH/Q="],["icon-maskable-512.png","sha256-pcLg7z+kttnZ6+2VIN47jonTBuXhXL+rErm8XRjKWXk="],["index.html","sha256-X8gbJbWI4NProiMXFtPbJ/3/qnWC11r/jiq+aVZIk8g="],["manifest.webmanifest","sha256-nH1rBeRQviqb/fo7ywPgYCRXL0NllkPQqNGtRUiTabM="]],"fonts":["fonts/lxgw-wenkai-tc-114-400-normal-DojgMHmo.woff2","fonts/lxgw-wenkai-tc-114-700-normal-D06CB-Ih.woff2","fonts/lxgw-wenkai-tc-115-400-normal-DNkh8n03.woff2","fonts/lxgw-wenkai-tc-115-700-normal-CQeZUSwc.woff2","fonts/lxgw-wenkai-tc-116-400-normal-DDV3etle.woff2","fonts/lxgw-wenkai-tc-116-700-normal-ZqswuJGR.woff2","fonts/lxgw-wenkai-tc-117-400-normal-C5BPc025.woff2","fonts/lxgw-wenkai-tc-117-700-normal-Cqi5-SbQ.woff2","fonts/lxgw-wenkai-tc-118-400-normal-DMpAUy5w.woff2","fonts/lxgw-wenkai-tc-118-700-normal-ICSdimkT.woff2","fonts/lxgw-wenkai-tc-119-400-normal-CeFPgN-v.woff2","fonts/lxgw-wenkai-tc-119-700-normal-DFJtqqGc.woff2","fonts/lxgw-wenkai-tc-120-400-normal-Dm7de44h.woff2","fonts/lxgw-wenkai-tc-120-700-normal-CruLvPvv.woff2","fonts/lxgw-wenkai-tc-121-400-normal-DiW71_RJ.woff2","fonts/lxgw-wenkai-tc-121-700-normal-DVZmfjyr.woff2","fonts/lxgw-wenkai-tc-122-400-normal-DoWZxPvj.woff2","fonts/lxgw-wenkai-tc-122-700-normal-Cii5ncah.woff2","fonts/lxgw-wenkai-tc-123-400-normal-DLH_bCfU.woff2","fonts/lxgw-wenkai-tc-123-700-normal-CxchlfEk.woff2","fonts/lxgw-wenkai-tc-latin-400-normal-123bg8iA.woff2","fonts/lxgw-wenkai-tc-latin-700-normal-Bu8RQm0l.woff2"],"fontSet":"c72ed52c7907"};
const worker = self;
// 'cems'로 시작하면 안 된다: 같은 주소의 옛 중국어 앱이 그 이름의 저장소를 모두 지운다.
const PREFIX = "voca-app:";
const APP = `${PREFIX}${PRECACHE.version}`;
const FONTS = `${PREFIX}fonts-${PRECACHE.fontSet}`;
async function load(url, init) {
	const response = await fetch(url, init);
	if (!response.ok) throw new Error(`${response.status} ${url}`);
	return response;
}
// 새 판의 파일을 모두 받은 뒤에만 바꾼다. 하나라도 옛 파일이면(배포 도중) 지금 판을 그대로 쓰고 다음에 다시 받는다.
async function install() {
	const fonts = await caches.open(FONTS);
	await Promise.all(PRECACHE.fonts.map(async (url) => await fonts.match(url) ?? fonts.put(url, await load(url))));
	try {
		const app = await caches.open(APP);
		await Promise.all(PRECACHE.app.map(async ([url, integrity]) => app.put(url, await load(url, {
			cache: "no-cache",
			integrity
		}))));
	} catch (error) {
		await caches.delete(APP);
		throw error;
	}
	await worker.skipWaiting();
}
// 바뀌는 순간에 열리던 화면을 위해 바로 앞 판은 남긴다.
async function activate() {
	const old = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== APP && name !== FONTS);
	const previous = old.filter((name) => !name.startsWith(`${PREFIX}fonts-`)).at(-1);
	await Promise.all(old.filter((name) => name !== previous).map((name) => caches.delete(name)));
	await worker.clients.claim();
}
async function answer(request, file) {
	const app = await caches.open(APP);
	if (request.mode === "navigate") return await app.match("index.html") ?? fetch(request);
	const saved = await app.match(request);
	if (saved) return saved;
	if (file.startsWith("fonts/")) {
		const fonts = await caches.open(FONTS);
		const slice = await fonts.match(request);
		if (slice) return slice;
		const response = await fetch(request);
		if (response.ok) await fonts.put(request, response.clone()).catch(() => {});
		return response;
	}
	for (const name of await caches.keys()) {
		const previous = name.startsWith(PREFIX) && await (await caches.open(name)).match(request);
		if (previous) return previous;
	}
	return fetch(request);
}
worker.addEventListener("install", (event) => event.waitUntil(install()));
worker.addEventListener("activate", (event) => event.waitUntil(activate()));
worker.addEventListener("fetch", (event) => {
	const { request } = event;
	if (request.method !== "GET" || !request.url.startsWith(worker.registration.scope)) return;
	const file = new URL(request.url).pathname.slice(new URL(worker.registration.scope).pathname.length);
	if (request.mode === "navigate" && file !== "" && file !== "index.html") return;
	event.respondWith(answer(request, file));
});
