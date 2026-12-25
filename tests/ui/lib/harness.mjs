// 빌드한 app/을 배포 주소와 같은 하위 경로에서 여는 도구. tests/ui/*.mjs가 함께 쓴다.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const APP = path.join(ROOT, 'app');
const BASE = '/cemsvoca/';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.json': 'application/json',
};

/**
 * 저장소를 /cemsvoca/ 아래로 내보내는 서버(GitHub Pages처럼 10분 저장 허용).
 * site.appDir: app/ 대신 내보낼 폴더. site.online = false: 연결을 끊음.
 * site.cache = 'no-store': 브라우저의 임시 저장에 기대지 않음(오프라인 시험).
 * site.stale: 옛 내용으로 답할 파일(경로 → 내용). site.requests: 받은 경로.
 */
export async function startSite() {
  const site = { appDir: APP, online: true, cache: 'max-age=600', stale: new Map(), requests: [] };
  const server = http.createServer(async (req, res) => {
    if (!site.online) return req.socket.destroy();
    const { pathname } = new URL(req.url, 'http://x');
    site.requests.push(pathname);
    let file = decodeURIComponent(pathname).slice(BASE.length);
    if (!pathname.startsWith(BASE) || file.includes('..')) return res.writeHead(404).end();
    if (file === '' || file.endsWith('/')) file += 'index.html';
    try {
      const body = site.stale.get(file) ?? (await readFile(file.startsWith('app/') ? path.join(site.appDir, file.slice(4)) : path.join(ROOT, file)));
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': site.cache }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  site.origin = `http://127.0.0.1:${server.address().port}`;
  site.url = `${site.origin}${BASE}app/`;
  site.close = () => new Promise((done) => { server.close(done); server.closeAllConnections(); });
  return site;
}

export const launch = () => chromium.launch();

/** 아이폰 한 대(저장소가 빈 새 창). phone.external: 바깥으로 나간 요청. phone.errors: 화면 오류. */
export async function openPhone(browser, site, options = {}) {
  const context = await browser.newContext({ ...devices['iPhone 15'], locale: 'ko-KR', timezoneId: 'Asia/Seoul', ...options });
  context.setDefaultTimeout(10_000);
  const phone = { context, external: [], errors: [], close: () => context.close() };
  context.on('request', (request) => {
    if (!/^(data|blob):/.test(request.url()) && !request.url().startsWith(`${site.origin}/`)) phone.external.push(request.url());
  });
  context.on('weberror', (e) => phone.errors.push(String(e.error())));
  context.on('console', (m) => { if (m.type() === 'error') phone.errors.push(m.text()); });
  phone.open = async (url = site.url) => {
    const page = await context.newPage();
    await page.goto(url);
    return page;
  };
  return phone;
}

/** 통신 없이 열 준비가 끝날 때까지 기다림. */
export const waitForOffline = (page) => page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');

/** CSS 색(변수 포함)을 실제로 그려지는 rgb()로. */
export const colorOf = (page, value) => page.evaluate((v) => {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.backgroundColor = v;
  const { backgroundColor } = getComputedStyle(probe);
  probe.remove();
  return backgroundColor;
}, value);

/** 위아래 안전 영역이 있는 아이폰처럼. */
export async function setSafeArea(page, insets) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
}

/** 아이폰 설정의 글자 크기. body: 본문 크기(기본 17, 손쉬운 사용의 최대 53). openPhone 뒤, open 앞에 부름. */
export async function setTextSize(phone, body) {
  await phone.context.addInitScript((size) => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args) => (args[0] === 'font' && args[1] === '-apple-system-body') || supports(...args);
    // Astryx가 본문 크기를 재려고 body에 붙이는 빈 칸.
    addEventListener('DOMContentLoaded', () => {
      document.head.appendChild(document.createElement('style')).textContent = `body > span[aria-hidden]{font-size:${size}px!important}`;
    });
  }, body);
}

/** 화면이 옆으로 넘치지 않음. */
export const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * 기기 음성의 대역. openPhone 뒤, open 앞에 부름. 읽은 글은 page.evaluate(() => window.__said)로, 그 빠르기는 window.__rates로 본다.
 * window.__calls: 소리에 관한 부름을 온 차례대로 [무엇, 그때의 사건]. 누름 안에서 불렀으면 사건이 click이다.
 * mode: 'ok' 읽고 종료 신호를 줌, 'none' 그 언어의 음성이 없음, 'silent' 시작도 종료도 알리지 않음.
 */
export async function setVoice(phone, mode = 'ok', ms = 40) {
  await phone.context.addInitScript(([how, length]) => {
    const said = (window.__said = []);
    const rates = (window.__rates = []);
    const calls = (window.__calls = []);
    const call = (window.__call = (what) => calls.push([what, window.event?.type ?? null]));
    let type = 'auto';
    Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { get type() { return type; }, set type(to) { type = to; call(`type ${to}`); } } });
    let current = null;
    const voices = (how === 'none' ? ['en-US'] : ['zh-TW', 'en-US']).map((lang) => ({ lang, name: `시험 ${lang}`, voiceURI: `test.${lang}`, localService: true, default: false }));
    let timers = [];
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        paused: false, speaking: false, pending: false,
        getVoices: () => voices, resume() { call('resume'); }, pause() {},
        // WebKit은 cancel()이 돌아오기 전에 error를 부른다
        cancel() { call('cancel'); clear(); const cut = current; current = null; cut?.onerror?.({ error: 'interrupted' }); }, addEventListener() {}, removeEventListener() {},
        speak(u) {
          call('speak');
          current = u;
          said.push(u.text);
          rates.push(u.rate);
          if (how === 'silent') return;
          timers.push(setTimeout(() => u.onstart?.({}), 1), setTimeout(() => { current = null; u.onend?.({}); }, length));
        },
      },
    });
  }, [mode, ms]);
}

/** 녹음의 대역: 마이크를 허용하고 짧은 소리를 돌려줌. openPhone 뒤, open 앞에 부름. */
export async function setMicrophone(phone, mode = 'ok') {
  await phone.context.addInitScript((how) => {
    const track = () => { let isOpen = true; return Object.assign(new EventTarget(), { stop() { if (isOpen) window.__call?.('mic off'); isOpen = false; } }); };
    const getUserMedia = async () => {
      if (how === 'denied') throw new DOMException('막힘', 'NotAllowedError');
      window.__call?.('mic');
      const tracks = [track()];
      return { getTracks: () => tracks };
    };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    window.MediaRecorder = class extends EventTarget {
      static isTypeSupported() { return true; }
      state = 'inactive';
      mimeType = 'audio/mp4';
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        setTimeout(() => {
          this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob([new Uint8Array(400)]) }));
          this.dispatchEvent(new Event('stop'));
        });
      }
    };
    window.HTMLMediaElement.prototype.play = async function play() { window.__call?.('audio'); setTimeout(() => this.dispatchEvent(new Event('playing')), 1); setTimeout(() => this.dispatchEvent(new Event('ended')), 60); };
  }, mode);
}

/**
 * 기기의 날짜와 시각(서울). 화면을 열기 전에 부르고, 다시 부르면 열린 화면도 그때로 건너뛴다. 예: '2026-12-24T09:00'
 * Playwright의 page.clock은 performance.now()까지 바꾸어, 그 값으로 시작하는 Astryx의 대화 상자 움직임이 몇 초씩 멈춘다. 여기서는 Date만 옮긴다.
 */
export async function setTime(phone, local) {
  const turn = (phone.clockTurn = (phone.clockTurn ?? 0) + 1);
  const shift = Date.parse(`${local}:00+09:00`) - Date.now();
  const move = ([n, ms]) => {
    if (!window.__clock) {
      const Real = Date;
      const clock = (window.__clock = { turn: 0, shift: 0 });
      window.Date = class extends Real {
        constructor(...args) { if (args.length) super(...args); else super(Real.now() + clock.shift); }
        static now() { return Real.now() + clock.shift; }
      };
    }
    if (n > window.__clock.turn) Object.assign(window.__clock, { turn: n, shift: ms });
  };
  await phone.context.addInitScript(move, [turn, shift]);
  for (const page of phone.context.pages()) await page.evaluate(move, [turn, shift]);
}

/** 저장소의 줄. 화면과 따로 읽는다 */
/** 저장은 화면보다 늦을 수 있다(느린 저장소). 저장된 것을 보는 확인은 맞을 때까지 다시 본다 */
export async function soon(check, ms = 5000) {
  for (const end = Date.now() + ms; ;) {
    try { return await check(); } catch (error) { if (Date.now() > end) throw error; }
    await new Promise((done) => { setTimeout(done, 40); });
  }
}
export const rowsIn = (page, store) => page.evaluate((name) => new Promise((resolve, reject) => {
  const open = indexedDB.open('cems');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction(name).objectStore(name).getAll();
    all.onsuccess = () => { open.result.close(); resolve(all.result); };
    all.onerror = () => reject(all.error);
  };
}), store);
