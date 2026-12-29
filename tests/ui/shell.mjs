// 빌드한 app/의 바탕 시험: 하위 경로, 오프라인, 새 판, 테마, 글자 크기. 실행: npm run test:ui
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, afterEach, before, beforeEach } from 'node:test';
import { build } from 'vite';
import { audit } from './lib/audit.mjs';
import { APP, ROOT, colorOf, launch, openPhone, overflowX, setSafeArea, setTextSize, startSite, waitForOffline } from './lib/harness.mjs';

const LIMIT = { timeout: 60_000 };
const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
const NEXT = '9.9.9';
const version = (page, want) => page.waitForFunction((v) => document.documentElement.dataset.version === v, want);
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

let site, browser, phone, scratch;
const buildTo = (name, version, plugins = []) => build({
  configFile: path.join(ROOT, 'vite.config.ts'), logLevel: 'error', plugins, build: { outDir: path.join(scratch, name) },
  ...(version && { define: { __APP_VERSION__: JSON.stringify(version) } }),
});

before(async () => {
  scratch = await mkdtemp(path.join(tmpdir(), 'cems-shell-'));
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await rm(scratch, { recursive: true, force: true });
});
beforeEach(async () => { site = await startSite(); });
afterEach(async () => {
  await phone?.close();
  phone = undefined;
  await site.close();
});

test('app/은 소스의 최신 빌드와 같다', LIMIT, async () => {
  await buildTo('same');
  const list = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name))).sort();
  const files = await list(APP);
  assert.deepEqual(await list(path.join(scratch, 'same')), files);
  for (const file of files) assert.ok((await readFile(path.join(APP, file))).equals(await readFile(path.join(scratch, 'same', file))), file);
  assert.deepEqual(files.filter((f) => /(^|\/)[_.]/.test(f)), [], 'GitHub Pages가 내보내지 않는 이름');
});

test('하위 경로에서 뜨고 바깥으로 나가는 요청과 오류가 없다', LIMIT, async () => {
  phone = await openPhone(browser, site);
  const page = await phone.open();
  await page.getByRole('heading', { name: '언어 학습' }).waitFor();
  await version(page, pkg.version);
  await waitForOffline(page);
  assert.equal(await page.title(), '언어 학습');
  assert.deepEqual(phone.external, []);
  assert.deepEqual(phone.errors, []);
  assert.deepEqual(site.requests.filter((r) => !r.startsWith('/cemsvoca/app/')), []);
});

test('두 번째 실행은 통신이 없어도 해서체까지 그대로 뜬다', LIMIT, async () => {
  site.cache = 'no-store';
  phone = await openPhone(browser, site);
  const first = await phone.open();
  await waitForOffline(first);
  await first.close();
  site.online = false;
  const page = await phone.open();
  await page.getByRole('button', { name: '시작', exact: true }).waitFor();
  const loaded = await page.evaluate(async () => {
    const get = (weight, text) => document.fonts.load(`${weight} 40px 'LXGW WenKai TC'`, text).then((f) => f.length, () => 0);
    return { regular: await get(400, '要大杯還是小杯？30'), bold: await get(700, '買飲料'), other: await get(400, '龘') };
  });
  assert.ok(loaded.regular > 0 && loaded.bold > 0, '화면에 쓰인 글자');
  assert.equal(loaded.other, 0, '받은 적 없는 글자는 기기 글꼴');
});

test('화면에 나오지 않는 글자의 표에서 표시가 떨어지면 첫 설치가 커지므로 빌드가 멈춘다', LIMIT, async () => {
  let n = 0;
  const unmark = { name: 'unmark', enforce: 'pre', transform: { order: 'pre', handler(code) { if (!code.includes('// glyphs: off')) return undefined; n += 1; return code.replaceAll(/\/\/ glyphs: (off|on)/g, '//'); } } };
  await assert.rejects(buildTo('unmarked', undefined, [unmark]), /첫 설치의 글꼴/);
  assert.ok(n > 0, '표시가 있는 파일이 있다');
});

test('처음 본 글자의 글꼴 조각은 쓸 때 저장된다', LIMIT, async () => {
  site.cache = 'no-store';
  phone = await openPhone(browser, site);
  const first = await phone.open();
  await waitForOffline(first);
  const load = (page) => page.evaluate(() => document.fonts.load("400 40px 'LXGW WenKai TC'", '龘').then((f) => f.length, () => 0));
  assert.ok((await load(first)) > 0);
  await first.close();
  site.online = false;
  assert.ok((await load(await phone.open())) > 0);
});

test('서비스 워커는 app/ 밖을 맡지 않는다', LIMIT, async () => {
  phone = await openPhone(browser, site);
  const app = await phone.open();
  await waitForOffline(app);
  assert.equal(await app.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope).join()), site.url);
  const check = await phone.open(`${site.origin}/cemsvoca/check/`);
  assert.equal(await check.evaluate(() => navigator.serviceWorker.controller), null);
  assert.ok(site.requests.includes('/cemsvoca/check/'));
});

test('열어 둔 앱이 다시 보이면 새 판으로 바뀌고, 다른 앱의 저장소는 남는다', LIMIT, async () => {
  await buildTo('next', NEXT);
  phone = await openPhone(browser, site);
  const other = await phone.open(`${site.origin}/cemsvoca/check/`);
  await other.evaluate(async () => { for (const name of ['voca-app:older', 'cemszh-v1']) await caches.open(name); });
  await other.close();
  const page = await phone.open();
  await waitForOffline(page);
  const sound = JSON.stringify({ way: 'clip', isHeard: true, at: Date.parse('2026-12-25T09:00:00+09:00') });
  await page.evaluate((kept) => localStorage.setItem('cems.sound', kept), sound);
  const before = await page.evaluate(() => caches.keys());

  site.appDir = path.join(scratch, 'next');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await version(page, NEXT);
  // 이 기기에서 들린 방식은 새 버전에서도 그대로다
  assert.equal(await page.evaluate(() => localStorage.getItem('cems.sound')), sound);
  await page.getByRole('button', { name: '시작', exact: true }).tap();
  await page.getByRole('button', { name: '설정' }).tap();
  await page.getByRole('button', { name: /^소리와 글자/ }).tap();
  await page.getByText('들림 · 짧은 무음 · 12.25.').waitFor();

  const dict = (list) => list.filter((url) => url.includes('/app/dict/') && url.endsWith('.json')).length;
  assert.equal(dict(site.requests), 28, '사전은 처음에 한 번만 받고 새 판에서 다시 받지 않는다');
  const keys = await page.evaluate(() => caches.keys());
  assert.ok(keys.includes('cemszh-v1'));
  assert.ok(!keys.includes('voca-app:older'), '두 판 전의 저장소');
  assert.deepEqual(keys.filter((k) => !before.includes(k)).length, 1, '새 판의 저장소 하나');
  assert.equal(keys.length, before.length, '바로 앞 판 하나만 남음');
  // 같은 주소의 옛 앱은 'cems'로 시작하는 저장소를 모두 지운다
  assert.ok(keys.filter((k) => k !== 'cemszh-v1').every((k) => !k.startsWith('cems')), '옛 앱이 지우지 않는 이름');
  site.online = false;
  const offline = await phone.open();
  await version(offline, NEXT);
  const row = (name, key) => offline.evaluate(async ([n, k]) => (await (await fetch(`./dict/${n}.json`)).json())[k], [name, key]);
  assert.match(await row('phrases', 'give up'), /포기하다/, '통신 없이 사전을 읽는다');
  assert.match(await row('z', 'zoo'), /동물원/);
});

test('학습 중에는 새 판으로 바꾸지 않고 홈으로 돌아오면 바꾼다', LIMIT, async () => {
  await buildTo('later', NEXT);
  phone = await openPhone(browser, site);
  const page = await phone.open();
  await waitForOffline(page);
  await page.getByRole('button', { name: '시작', exact: true }).tap();
  await page.getByRole('button', { name: '오늘 시작' }).tap();
  await page.locator('.frame-listen').waitFor();
  site.appDir = path.join(scratch, 'later');
  await page.evaluate(() => {
    window.__same = true;
    window.__changed = new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.evaluate(() => window.__changed.then(() => true));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__same), true, '하던 화면이 그대로다');
  await page.getByRole('button', { name: '홈으로' }).tap();
  await version(page, NEXT);
  await page.getByRole('button', { name: '이어 하기' }).waitFor();
});

test('배포 도중의 섞인 파일로는 바꾸지 않고, 다음 실행에서 새 판을 받는다', LIMIT, async () => {
  await buildTo('mixed', NEXT);
  phone = await openPhone(browser, site);
  const first = await phone.open();
  await waitForOffline(first);
  await first.close();

  site.stale.set('app/index.html', await readFile(path.join(APP, 'index.html')));
  site.appDir = path.join(scratch, 'mixed');
  const second = await phone.open();
  await version(second, pkg.version);
  const refused = await second.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.installing ?? (await registration.update()).installing;
    if (worker && worker.state !== 'redundant') await new Promise((done) => { worker.onstatechange = () => worker.state === 'redundant' && done(); });
    return registration.active.state === 'activated' && !registration.waiting;
  });
  assert.ok(refused);
  await second.reload();
  await version(second, pkg.version);
  await second.close();

  site.stale.clear();
  await version(await phone.open(), NEXT);
});

// 설계서 5.15와 계획서 Global Constraints의 값.
const TABLE = {
  '--color-background-body': ['#F4F6F5', '#0F1714'],
  '--color-background-surface': ['#FFFFFF', '#18221E'],
  '--color-text-primary': ['#15211C', '#E9F0EC'],
  '--color-text-secondary': ['#4B5A54', '#A9B8B1'],
  '--color-accent': ['#0C5C45', '#86CFAE'],
  '--color-on-accent': ['#FFFFFF', '#0F1714'],
  '--color-text-error': ['#B92D22', '#FF9C8F'],
};
const LIGHT_ONLY = { '--color-scene-deep': '#0A4A38', '--color-accent-muted': '#DCEBE4', '--color-error-muted': '#FBE9E6' };

for (const [index, colorScheme] of ['light', 'dark'].entries()) {
  test(`테마 색은 표의 값이다(${colorScheme})`, LIMIT, async () => {
    phone = await openPhone(browser, site, { colorScheme });
    const page = await phone.open();
    const start = page.getByRole('button', { name: '시작', exact: true });
    await start.waitFor();
    for (const [name, pair] of Object.entries(TABLE)) assert.equal(await colorOf(page, `var(${name})`), rgb(pair[index]), name);
    if (colorScheme === 'light') for (const [name, hex] of Object.entries(LIGHT_ONLY)) assert.equal(await colorOf(page, `var(${name})`), rgb(hex), name);

    const css = (locator, key) => locator.evaluate((el, k) => getComputedStyle(el)[k], key);
    assert.equal(await css(page.locator('body'), 'backgroundColor'), rgb(TABLE['--color-background-body'][index]));
    assert.equal(await css(start, 'backgroundColor'), rgb(TABLE['--color-accent'][index]));
    assert.equal(await css(start, 'color'), rgb(TABLE['--color-on-accent'][index]));
    // 상태 표시줄: 초록이 맨 위까지 닿는 화면은 초록, 나머지는 바탕색
    const bar = () => page.evaluate((scheme) => [...document.querySelectorAll('meta[name="theme-color"]')].find((m) => m.media.includes(scheme)).content, colorScheme);
    assert.equal(await bar(), ['#0C5C45', '#0F4534'][index]);
    await start.tap();
    await page.getByRole('button', { name: '설정' }).tap();
    await page.getByRole('heading', { name: '설정' }).waitFor();
    assert.equal(await bar(), TABLE['--color-background-body'][index]);
  });
}

test('어떤 화면도 비지 않는다: 볼 것이 없으면 홈, 그리다 멈추면 나갈 단추가 있다', LIMIT, async () => {
  // 앱의 상태를 시험이 만질 수 있는 빌드. 이 시험에서만 짓는다
  const open = { name: 'open', enforce: 'pre', transform: (code, id) => (id.endsWith('/src/main.tsx') ? code.replace('void app.load();', 'void app.load(); window.cems = app;') : undefined) };
  await buildTo('open', undefined, [open]);
  site.appDir = path.join(scratch, 'open');
  phone = await openPhone(browser, site);
  const page = await phone.open();
  await page.getByRole('button', { name: '시작', exact: true }).tap();
  await page.locator('.home-date').waitFor();
  const seen = async () => { await page.waitForTimeout(50); return page.evaluate(() => ({ view: window.cems.get().view, text: document.querySelector('.app').innerText.trim().length, buttons: document.querySelectorAll('.app button').length })); };
  for (const view of ['day', 'practice', 'notebook', 'settings', 'texts', 'key', 'home']) {
    await page.evaluate((v) => window.cems.show(v), view);
    const at = await seen();
    assert.ok(at.text > 5 && at.buttons > 0, `${view}: ${JSON.stringify(at)}`);
    assert.equal(at.view, view === 'day' || view === 'practice' ? 'home' : view);
  }
  assert.deepEqual(phone.errors, []);
  // 손상된 하루: 그리다가 멈춘다. 알리는 화면에서 홈으로 나가고, 홈에서 그 하루를 닫을 수 있다
  await page.getByRole('button', { name: '오늘 시작' }).tap();
  await page.locator('.frame-listen').waitFor();
  await page.evaluate(() => { const { day } = window.cems.get(); day.packs = {}; window.cems.show('home'); });
  await page.locator('.home-date').waitFor();
  await page.getByRole('button', { name: '이어 하기' }).tap();
  await page.getByRole('heading', { name: '화면을 열지 못함' }).waitFor();
  await audit(page, '멈춘 화면');
  await page.getByRole('button', { name: '홈으로' }).tap();
  await page.locator('.home-date').waitFor();
  await page.getByRole('button', { name: '오늘은 여기까지' }).tap();
  await page.getByRole('button', { name: '오늘은 여기까지' }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: '이어 하기' }).tap(); // 오늘의 기록은 있으므로 이어 하기이고, 하루는 새로 짠다
  await page.locator('.frame-listen').waitFor();
  assert.ok(phone.errors.length > 0, '까닭은 기록에 남는다');
});

test('단추 높이와 모서리, 첫 화면 바탕색', LIMIT, async () => {
  phone = await openPhone(browser, site);
  const page = await phone.open();
  const start = page.getByRole('button', { name: '시작', exact: true });
  assert.equal((await start.boundingBox()).height, 56);
  assert.equal(await start.evaluate((el) => getComputedStyle(el).borderRadius), '14px');
  assert.equal(await start.evaluate((el) => getComputedStyle(el).fontSize), '18px');
  const radii = await page.evaluate(() => ['inner', 'element', 'container', 'page'].map((n) => getComputedStyle(document.documentElement).getPropertyValue(`--radius-${n}`)));
  assert.deepEqual(radii, ['6px', '14px', '16px', '24px']);
});

test('앱이 그려지기 전에도 어두운 바탕이다', LIMIT, async () => {
  phone = await openPhone(browser, site, { colorScheme: 'dark' });
  await phone.context.route('**/*.js', (route) => route.abort());
  const page = await phone.open();
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), rgb('#0F1714'));
});

test('아이폰의 글자 크기 설정을 한 번만 따른다', LIMIT, async () => {
  phone = await openPhone(browser, site);
  await setTextSize(phone, 23);
  const page = await phone.open();
  await page.locator('.course-titles').waitFor();
  const size = (selector) => page.evaluate((s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize), selector);
  await page.waitForFunction(() => parseFloat(getComputedStyle(document.body).fontSize) > 17);
  assert.ok(Math.abs((await size('body')) - 23) < 0.1, `본문 ${await size('body')}`);
  const zh = await size('.course-titles');
  assert.ok(zh > 23 && zh < 26, `중국어 ${zh}`); // 기본 18px
  assert.equal(await size('html'), 16);
});

for (const [name, prepare] of [
  ['손쉬운 사용의 가장 큰 글자', (p) => setTextSize(p, 53)],
  ['글자 200%', (p) => p.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }))],
]) {
  test(`${name}에서도 넘치거나 잘리지 않는다`, LIMIT, async () => {
    phone = await openPhone(browser, site);
    await prepare(phone);
    const page = await phone.open();
    const start = page.getByRole('button', { name: '시작', exact: true });
    await start.waitFor();
    await page.waitForFunction(() => parseFloat(getComputedStyle(document.body).fontSize) > 30);
    assert.equal(await overflowX(page), 0);
    const clipped = await start.evaluate((el) => [el, ...el.querySelectorAll('*')].some((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible'));
    assert.equal(clipped, false);
    assert.ok((await start.boundingBox()).height >= 56);
  });
}

test('움직임 줄이기와 안전 영역', LIMIT, async () => {
  phone = await openPhone(browser, site, { reducedMotion: 'reduce' });
  const page = await phone.open();
  await page.locator('.home-scene').waitFor();
  const style = (name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n), name);
  assert.equal(await style('--duration-fast'), '1ms');
  assert.equal(await style('--duration-medium'), '1ms');
  await setSafeArea(page, { top: 59, bottom: 34 });
  assert.equal(await page.locator('.home-scene').evaluate((el) => getComputedStyle(el).paddingTop), '71px');
  const start = await page.getByRole('button', { name: '시작', exact: true }).boundingBox();
  assert.ok(page.viewportSize().height - start.y - start.height >= 34, '홈 막대를 피한다');
});

test('홈 화면 앱의 이름과 아이콘', LIMIT, async () => {
  const html = await readFile(path.join(APP, 'index.html'), 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="apple-touch-icon" href="\.\/icon-180\.png"/);
  const manifest = JSON.parse(await readFile(path.join(APP, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, '언어 학습');
  assert.deepEqual([manifest.start_url, manifest.scope, manifest.display], ['./', './', 'standalone']);
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  for (const { src, sizes } of [...manifest.icons, { src: 'icon-180.png', sizes: '180x180' }]) {
    const png = await readFile(path.join(APP, src));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src);
    assert.equal(png[25], 2, `${src}: 투명도 없는 PNG`);
  }
});
