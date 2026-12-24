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
