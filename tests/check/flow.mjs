// 아이폰 확인 화면의 흐름 시험. 실행: npm run test:ui
// 화면 사진: SHOTS=<폴더> npm run test:ui
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { VERSION, ZH_LINES, EN_LINE, testFileText } from '../../check/logic.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHOTS = process.env.SHOTS;
const WAIT = 8000;
const LIMIT = { timeout: 90_000 };

// 홈 화면 앱의 사용자 에이전트에는 Version/과 Safari/가 없다.
const UA_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let server, origin, browser;
before(async () => {
  // 배포 주소처럼 /cemsvoca/check/ 아래에 두어 상대 경로를 확인한다.
  server = http.createServer(async (req, res) => {
    let file = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/cemsvoca\//, '');
    if (file.endsWith('/')) file += 'index.html';
    try {
      const body = await readFile(path.join(ROOT, file));
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ args: ['--js-flags=--expose-gc'] });
});
after(async () => {
  await browser?.close();
  server?.close();
});

// 아이폰의 기기 기능을 흉내 낸 대역. 실제로 겪는 함정도 함께 넣는다.
function installFakes(o) {
  const log = (window.__log = { spoken: [], blocked: 0, swallowed: 0, liveMic: 0, recorderTypes: [], shared: [], copied: [], calls: [] });
  const define = (target, key, value) => Object.defineProperty(target, key, { value, configurable: true });
  const now = () => performance.now();

  let inTap = false;
  addEventListener('click', () => { inTap = true; setTimeout(() => { inTap = false; }, 0); }, true);

  if (o.standalone) define(navigator, 'standalone', true);
  if (o.noStorage) define(window, 'indexedDB', { open() { throw new DOMException('no storage', 'SecurityError'); } });
  if (o.noWrite) {
    const { transaction } = IDBDatabase.prototype;
    IDBDatabase.prototype.transaction = function (name, mode) {
      if (mode === 'readwrite') throw new DOMException('full', 'QuotaExceededError');
      return transaction.call(this, name, mode);
    };
  }
  define(navigator.storage, 'persist', async () => true);

  // 읽는 소리는 페이지의 소리와 다른 자리를 쓴다. 무음 모드는 재생 방식과 상관없이 읽는 소리를 막고, 페이지의 소리가 켜져 있거나 켜지면 읽는 소리가 끊긴다.
  let type = 'auto';
  const session = { get type() { return type; }, set type(to) { type = to; log.calls.push(`type ${to}`); } };
  define(navigator, 'audioSession', session);
  const playing = new Set();
  const { play, pause } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function () { log.calls.push('audio'); playing.add(this); this.addEventListener('ended', () => playing.delete(this)); const last = log.spoken.at(-1); if (current && last) last.audible = false; return play.call(this); };
  HTMLMediaElement.prototype.pause = function () { playing.delete(this); return pause.call(this); };
  const audible = () => !o.silentMode && !playing.size && log.liveMic === 0;

  // 음성 합성
  const V = (name, lang) => ({ name, lang, localService: true, default: true, voiceURI: `com.apple.voice.compact.${lang}.${name}` });
  const list = [V('Tingting', 'zh-CN'), ...(o.noZhTw ? [] : [V('Meijia', 'zh-TW')]), V('Samantha', 'en-US')];
  const loadedAt = now() + (o.voiceDelay ?? 0);
  class Utterance extends EventTarget {
    constructor(text) { super(); this.text = text; this.lang = ''; this.voice = null; this.rate = 1; }
  }
  const fire = (ref, type, extra) => {
    gc(); // 발화 객체를 아무도 붙들고 있지 않으면 종료 신호가 사라진다.
    const u = ref.deref();
    if (!u) return;
    const e = Object.assign(new Event(type), extra);
    u[`on${type}`]?.(e);
    u.dispatchEvent(e);
  };
  let unlocked = false, cancelledAt = -1e9, current = null;
  const synth = new EventTarget();
  Object.assign(synth, {
    getVoices: () => (now() >= loadedAt ? list : []),
    get speaking() { return Boolean(current); },
    speak(u) {
      log.calls.push('speak');
      if (!unlocked && !inTap) { log.blocked += 1; return; }
      unlocked = true;
      if (now() - cancelledAt < 100) { log.swallowed += 1; return; }
      const entry = { text: u.text, lang: u.lang, voice: u.voice?.name ?? null, start: now(), micOpen: log.liveMic > 0, audible: audible() };
      log.spoken.push(entry);
      const ref = new WeakRef(u);
      current = { ref };
      current.timer = setTimeout(() => fire(ref, 'start'), 1);
      if (o.noEndSignal) return;
      const end = () => {
        if (o.holdSecondLine && log.spoken.length === 2 && !log.released) { current.timer = setTimeout(end, 50); return; }
        current = null;
        entry.end = now();
        fire(ref, 'end');
      };
      current.timer = setTimeout(end, o.lineMs ?? 60);
    },
    cancel() {
      cancelledAt = now();
      if (!current) return;
      const { ref, timer } = current;
      clearTimeout(timer);
      current = null;
      fire(ref, 'error', { error: 'interrupted' }); // WebKit은 cancel()이 돌아오기 전에 부른다.
    },
  });
  if (o.voiceDelay && !o.noVoicesEvent) setTimeout(() => synth.dispatchEvent(new Event('voiceschanged')), o.voiceDelay + 5);
  define(window, 'speechSynthesis', synth);
  define(window, 'SpeechSynthesisUtterance', Utterance);

  // 마이크와 녹음. 아이폰처럼 audio/mp4만 된다.
  define(navigator, 'mediaDevices', {
    async getUserMedia() {
      if (o.mic === 'denied') throw new DOMException('denied', 'NotAllowedError');
      if (o.micDelay) await new Promise((r) => setTimeout(r, o.micDelay));
      log.liveMic += 1;
      let live = true;
      const track = { kind: 'audio', stop() { if (live) { live = false; log.liveMic -= 1; } } };
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    },
  });
  const wav = () => { // 실제 소리 파일이라 진짜 <audio>로 재생된다.
    const n = 8 * (o.soundMs ?? 200), b = new DataView(new ArrayBuffer(44 + n * 2));
    const s = (at, t) => [...t].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
    s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true);
    b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 16000, true);
    b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i += 1) b.setInt16(44 + i * 2, Math.sin(i / 3) * 8000, true);
    return b.buffer;
  };
  class Recorder extends EventTarget {
    static isTypeSupported(type) { return type.startsWith('audio/mp4'); }
    constructor(stream, { mimeType = '' } = {}) {
      super();
      if (mimeType && !Recorder.isTypeSupported(mimeType)) throw new DOMException(mimeType, 'NotSupportedError');
      this.mimeType = mimeType || 'audio/mp4';
      this.state = 'inactive';
      log.recorderTypes.push(this.mimeType);
    }
    start() { this.state = 'recording'; this.from = now(); }
    stop() {
      this.state = 'inactive';
      log.recordedMs = now() - this.from;
      setTimeout(() => {
        const emit = (type, extra) => { const e = Object.assign(new Event(type), extra); this[`on${type}`]?.(e); this.dispatchEvent(e); };
        emit('dataavailable', { data: new Blob([wav()], { type: this.mimeType }) });
        emit('stop');
      }, 0);
    }
  }
  define(window, 'MediaRecorder', o.noRecorder ? undefined : Recorder);

  // 파일 공유와 복사
  let cancels = o.shareCancels ?? 0;
  define(navigator, 'canShare', o.share ? (d) => Boolean(d?.files?.length) : undefined);
  define(navigator, 'share', o.share ? async ({ files }) => {
    if (cancels > 0) { cancels -= 1; throw new DOMException('cancelled', 'AbortError'); }
    log.shared.push({ name: files[0].name, type: files[0].type, text: await files[0].text() });
  } : undefined);
  define(navigator, 'clipboard', {
    async writeText(text) {
      if (o.clipboardFails || !inTap) throw new DOMException('blocked', 'NotAllowedError');
      log.copied.push(text);
    },
  });
}

// 모든 evaluate에 제한 시간을 둔다.
function ev(page, fn, arg) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('evaluate 제한 시간 초과')), WAIT); });
  return Promise.race([page.evaluate(fn, arg), limit]).finally(() => clearTimeout(timer));
}
const getLog = (page) => ev(page, () => window.__log);

async function start(t, options = {}, contextOptions = {}) {
  const { defaultBrowserType, ...iphone } = devices['iPhone 15'];
  const o = { standalone: true, share: true, ...options };
  const context = await browser.newContext({
    ...iphone, locale: 'ko-KR', acceptDownloads: true, ...(o.standalone ? { userAgent: UA_APP } : {}), ...contextOptions,
  });
  t.after(() => context.close());
  context.setDefaultTimeout(WAIT);
  await context.addInitScript(installFakes, o);
  const problems = [], ai = [];
  await context.route((url) => url.origin !== origin, (route) => {
    const url = route.request().url();
    if (!url.startsWith('https://generativelanguage.googleapis.com/')) { problems.push(`외부 요청: ${url}`); return route.abort(); }
    ai.push(url);
    if (o.ai === 'offline') return route.abort('internetdisconnected');
    return route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"error":{"code":400}}' });
  });
  const open = async (prepare) => {
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(String(e)));
    page.on('response', (r) => { if (r.url().startsWith(origin) && r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    await prepare?.(page);
    await page.goto(`${origin}/cemsvoca/check/`);
    return page;
  };
  return { context, open, ai, problems };
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const tap = (page, name) => button(page, name).click();
const seen = (page, text) => page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor();
const heading = (page, name) => page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
const spokenCount = (page, n) => page.waitForFunction((want) => window.__log.spoken.length >= want, n);
/** 첫 단계를 지나 음성 단계로 */
const toVoice = async (page, first = '다음') => { await tap(page, first); await skip(page, '소리 방식'); };
const skip = async (page, ...titles) => { for (const title of titles) { await heading(page, title); await tap(page, '건너뛰기'); } };

async function chooseFile(page, name, text) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tap(page, '저장한 파일 선택')]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
}
async function copyResult(page) {
  await heading(page, '확인 결과');
  await page.waitForFunction(() => document.querySelector('[data-item="ai"]')?.textContent.match(/통과|문제/));
  await tap(page, '결과 복사');
  await seen(page, '복사 완료');
  return (await getLog(page)).copied.at(-1);
}
const lineOf = (text, label) => text.split('\n').find((l) => l.startsWith(`${label}:`));

// 화면 상태마다 visit(이름)을 부르며 처음부터 결과까지 실제로 누른다.
async function walk({ open, context }, visit = async () => {}) {
  let page = await open();
  await heading(page, '홈 화면에 추가');
  await seen(page, '홈 화면 앱으로 열림');
  await visit(page, '1-install-app');
  await tap(page, '다음');

  await heading(page, '소리 방식');
  await visit(page, '2-ways-ready');
  await ev(page, () => { window.__log.released = true; });
  await tap(page, '1 기본');
  await page.locator('#ways').getByRole('button', { name: '들림', exact: true }).click();
  await visit(page, '2-ways-answered');
  await ev(page, () => { window.__log.spoken.length = 0; window.__log.calls.length = 0; window.__log.released = false; });
  await tap(page, '다음');

  await heading(page, '중국어 음성');
  await seen(page, '이 아이폰의 음성: Meijia, zh-TW');
  await visit(page, '2-zh-ready');
  await tap(page, '대화 듣기');
  await spokenCount(page, 2);
  await visit(page, '2-zh-playing');
  await ev(page, () => { window.__log.released = true; });
  await button(page, '대만 중국어').waitFor();
  await tap(page, '대만 중국어');
  await visit(page, '2-zh-answered');
  await tap(page, '다음');

  await heading(page, '영어 음성');
  await visit(page, '3-en-ready');
  await tap(page, '문장 듣기');
  await tap(page, '자연스러움');
  await visit(page, '3-en-answered');
  await tap(page, '다음');

  await heading(page, '녹음');
  await visit(page, '4-record-ready');
  await tap(page, '3초 녹음');
  await seen(page, '녹음 중, 3초 동안 말하기');
  await visit(page, '4-record-recording');
  await button(page, '녹음 듣기').waitFor();
  await visit(page, '4-record-recorded');
  await tap(page, '녹음 듣기');
  await button(page, '들림').waitFor();
  await visit(page, '4-record-heard');
  await tap(page, '들림');
  await tap(page, '중국어 다시 듣기');
  await tap(page, '작아짐');
  await visit(page, '4-record-compared');
  await tap(page, '다음');

  await heading(page, '파일 가져오기');
  await visit(page, '5-file-ready');
  await tap(page, '시험 파일 저장');
  await page.waitForFunction(() => window.__log.shared.length === 1);
  const { shared } = await getLog(page);
  await visit(page, '5-file-saved');
  await chooseFile(page, shared[0].name, shared[0].text);
  await seen(page, '저장한 내용과 같음');
  await visit(page, '5-file-done');
  await tap(page, '다음');

  await heading(page, '저장 유지');
  await visit(page, '6-keep');
  const log = await getLog(page);
  await page.close();
  page = await open(); // 앱을 닫고 새 문서로 다시 연다.
  const copied = await copyResult(page);
  await visit(page, '7-result');
  return { page, log, copied };
}

test('전체 흐름: 한 번 누르면 다섯 줄이 이어지고, 다시 열면 저장 유지가 통과한다', LIMIT, async (t) => {
  const s = await start(t);
  const active = {};
  const { log, copied, page } = await walk(s, async (p, name) => {
    if (name === '2-zh-ready') assert.equal(await button(p, '대만 중국어').isVisible(), false, '듣기 전에는 선택 단추가 없다');
    if (name === '2-zh-playing') active.zh = await ev(p, () => [...document.querySelectorAll('[aria-current="true"]')].map((li) => li.textContent));
    if (name === '4-record-recorded') assert.equal((await getLog(p)).liveMic, 0, '녹음 후 마이크를 끈다');
  });

  assert.deepEqual(active.zh.length, 1, '소리가 나는 줄 하나만 표시한다');
  assert.ok(active.zh[0].startsWith(ZH_LINES[1]));
  const zh = log.spoken.slice(0, 5);
  assert.deepEqual(zh.map((l) => l.text), ZH_LINES);
  assert.ok(zh.every((l) => l.voice === 'Meijia' && l.lang === 'zh-TW'));
  zh.slice(1).forEach((l, i) => {
    const gap = l.start - zh[i].end;
    assert.ok(gap > 900 && gap < 1700, `줄 간격 1초: ${Math.round(gap)}ms`);
  });
  assert.deepEqual([log.spoken[5].text, log.spoken[5].voice], [EN_LINE, 'Samantha']);
  assert.deepEqual([log.spoken[6].voice, log.spoken[6].micOpen], ['Meijia', false]);
  assert.deepEqual([log.blocked, log.swallowed], [0, 0]);
  assert.match(log.recorderTypes[0], /^audio\/mp4/);
  assert.ok(log.recordedMs > 2800 && log.recordedMs < 4000, `녹음 길이 ${log.recordedMs}ms`);

  assert.equal(copied.replace(/(?<=(?:시작|끝) )\d+\.\d/g, 'N'), `아이폰 확인 ${VERSION}
홈 화면 앱: 통과
소리 방식: 통과 (1 기본 들림 [시작 N, 끝 N, 시작 N, 끝 N])
중국어 음성: 통과 (대만 중국어, Meijia zh-TW, 5/5줄)
영어 음성: 통과 (자연스러움, Samantha en-US)
녹음: 문제 (들림, 녹음 후 작아짐)
파일 가져오기: 통과
저장 유지: 통과 (유지 요청 허용)
AI 직접 연결: 통과 (400)
기기: iOS 19.1, 393x852`);
  assert.deepEqual(s.ai, ['https://generativelanguage.googleapis.com/v1beta/models?key=check'], 'AI 주소는 한 번만 부른다');
  assert.deepEqual(await page.locator('[data-item]').allInnerTexts().then((r) => r.map((x) => x.replace(/\s+/g, ' ').replace(/(?<=(?:시작|끝) )\d+\.\d/g, 'N').trim())), [
    '홈 화면 앱 통과', '소리 방식 통과 1 기본 들림 [시작 N, 끝 N, 시작 N, 끝 N]', '중국어 음성 통과 대만 중국어, Meijia zh-TW, 5/5줄', '영어 음성 통과 자연스러움, Samantha en-US',
    '녹음 문제 들림, 녹음 후 작아짐 다시', '파일 가져오기 통과', '저장 유지 통과 유지 요청 허용', 'AI 직접 연결 통과 400',
  ]);
  await seen(page, `아이폰 확인 ${VERSION}`);
  assert.deepEqual(s.problems, []);
});

for (const [title, voices, tapWhileEmpty] of [
  ['1초 늦게, 신호 없이', { voiceDelay: 1000, noVoicesEvent: true }, false],
  ['3초 늦게, voiceschanged로', { voiceDelay: 3000 }, false],
  ['비어 있을 때 누르고, 신호 없이', { voiceDelay: 3000, noVoicesEvent: true }, true],
]) {
  test(`음성 목록이 늦게 채워져도 zh-TW를 찾는다 (${title})`, LIMIT, async (t) => {
    const s = await start(t, voices);
    const page = await s.open();
    await toVoice(page);
    if (!tapWhileEmpty) await seen(page, '이 아이폰의 음성: Meijia, zh-TW'); // 소리를 내기 전에 찾는다.
    await tap(page, '대화 듣기');
    const [first] = (await getLog(page)).spoken;
    assert.deepEqual([first.voice, first.lang], [tapWhileEmpty ? null : 'Meijia', 'zh-TW']);
    await tap(page, '대만 중국어');
    await seen(page, '이 아이폰의 음성: Meijia, zh-TW');
    const log = await getLog(page);
    assert.deepEqual([log.spoken.at(-1).voice, log.blocked], ['Meijia', 0]);
    await tap(page, '다음');
    await skip(page, '영어 음성', '녹음', '파일 가져오기');
    await tap(page, '지금 결과 보기');
    assert.equal(lineOf(await copyResult(page), '중국어 음성'), '중국어 음성: 통과 (대만 중국어, Meijia zh-TW, 5/5줄)');
    assert.deepEqual(s.problems, []);
  });
}

test('zh-TW 음성이 없으면 2초 후 없다고 알리고 문제로 기록한다', LIMIT, async (t) => {
  const s = await start(t, { noZhTw: true });
  const page = await s.open();
  await toVoice(page);
  await seen(page, '이 아이폰의 음성: 확인 중');
  await seen(page, '이 아이폰의 음성: zh-TW 없음');
  await tap(page, '대화 듣기');
  await tap(page, '대륙 중국어');
  await tap(page, '다음');
  await skip(page, '영어 음성', '녹음', '파일 가져오기');
  await tap(page, '지금 결과 보기');
  assert.equal(lineOf(await copyResult(page), '중국어 음성'), '중국어 음성: 문제 (대륙 중국어, zh-TW 음성 없음, 5/5줄)');
});

test('종료 신호가 없는 음성: 제한 시간마다 다음 줄로 넘어가고 0/5줄로 기록한다', LIMIT, async (t) => {
  const s = await start(t, { noEndSignal: true });
  const page = await s.open((p) => p.clock.install());
  await toVoice(page);
  await tap(page, '대화 듣기');
  await spokenCount(page, 1);
  await page.clock.runFor(8000);
  assert.equal((await getLog(page)).spoken.length, 1, '첫 줄의 제한 시간 9초 전에는 기다린다');
  await page.clock.runFor(12000);
  assert.ok((await getLog(page)).spoken.length >= 2, '멈추지 않고 넘어간다');
  assert.equal(await button(page, '소리 없음').isVisible(), false);
  await page.clock.runFor(30000);
  await tap(page, '구별하기 어려움');
  const log = await getLog(page);
  assert.deepEqual(log.spoken.map((l) => l.text), ZH_LINES);
  assert.equal(log.swallowed, 0);
  await tap(page, '다음');
  await skip(page, '영어 음성', '녹음', '파일 가져오기');
  await tap(page, '지금 결과 보기');
  assert.equal(lineOf(await copyResult(page), '중국어 음성'), '중국어 음성: 문제 (구별하기 어려움, Meijia zh-TW, 0/5줄)');
});

test('재생 중에 건너뛰면 소리를 멈추고, 다음 단계의 소리는 삼켜지지 않는다', LIMIT, async (t) => {
  const s = await start(t, { lineMs: 1500 });
  const page = await s.open();
  await toVoice(page);
  await tap(page, '대화 듣기');
  await button(page, '대화 듣기').click({ force: true }); // 두 번 눌러도 겹치지 않는다.
  await spokenCount(page, 1);
  await tap(page, '건너뛰기');
  await heading(page, '영어 음성');
  await tap(page, '문장 듣기');
  await button(page, '자연스러움').waitFor();
  const log = await getLog(page);
  assert.deepEqual(log.spoken.map((l) => l.text), [ZH_LINES[0], EN_LINE]);
  assert.equal(log.swallowed, 0);
});

test('마이크 거부: 이유와 해결 방법을 보여 주고 건너뛸 수 있다', LIMIT, async (t) => {
  const s = await start(t, { mic: 'denied' });
  const page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성');
  await tap(page, '3초 녹음');
  await page.getByText(/^마이크 사용 거부됨\..*설정.*Safari/).waitFor();
  await tap(page, '건너뛰기');
  await skip(page, '파일 가져오기');
  await tap(page, '지금 결과 보기');
  assert.equal(lineOf(await copyResult(page), '녹음'), '녹음: 미확인 (마이크 사용 거부)');
});

test('녹음 기능이 없는 기기: 이유를 보여 주고 건너뛸 수 있다', LIMIT, async (t) => {
  const s = await start(t, { noRecorder: true });
  const page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성');
  await tap(page, '3초 녹음');
  await page.getByText(/^녹음 기능 없음$/).waitFor();
  assert.equal((await getLog(page)).liveMic, 0);
  await tap(page, '건너뛰기');
  await skip(page, '파일 가져오기');
  await tap(page, '지금 결과 보기');
  assert.equal(lineOf(await copyResult(page), '녹음'), '녹음: 미확인 (녹음 기능 없음)');
});

test('녹음을 건너뛰면 마이크를 끈다 (권한 대기 중, 녹음 중)', LIMIT, async (t) => {
  for (const micDelay of [600, 0]) {
    const s = await start(t, { micDelay });
    const page = await s.open();
    await toVoice(page);
    await skip(page, '중국어 음성', '영어 음성');
    await tap(page, '3초 녹음');
    if (!micDelay) await page.waitForFunction(() => window.__log.liveMic === 1);
    await tap(page, '건너뛰기');
    await heading(page, '파일 가져오기');
    await page.waitForTimeout(1000);
    assert.equal((await getLog(page)).liveMic, 0);
    assert.deepEqual(s.problems, []);
  }
});

test('녹음을 들려주는 중에 다시 녹음할 수 있다', LIMIT, async (t) => {
  const s = await start(t, { soundMs: 3000 });
  const page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성');
  await tap(page, '3초 녹음');
  await tap(page, '녹음 듣기');
  await seen(page, '재생 중');
  await tap(page, '3초 녹음');
  await seen(page, '녹음 중, 3초 동안 말하기');
  assert.equal(await button(page, '들림').isVisible(), false);
  await button(page, '녹음 듣기').waitFor();
  assert.equal(await button(page, '녹음 듣기').getAttribute('aria-disabled'), null);
  await tap(page, '녹음 듣기');
  await tap(page, '들림');
  await tap(page, '중국어 다시 듣기');
  await tap(page, '같음');
  await tap(page, '다음');
  await skip(page, '파일 가져오기');
  await tap(page, '지금 결과 보기');
  assert.equal(lineOf(await copyResult(page), '녹음'), '녹음: 통과 (들림, 녹음 후 같음)');
  assert.deepEqual(s.problems, []);
});

test('다음을 두 번 눌러도 한 단계만 넘어간다', LIMIT, async (t) => {
  const s = await start(t);
  const page = await s.open();
  await button(page, '다음').dblclick();
  await page.waitForTimeout(700);
  await heading(page, '소리 방식');
  await button(page, '건너뛰기').dblclick();
  await page.waitForTimeout(700);
  await heading(page, '중국어 음성');
});

test('저장 취소는 실패가 아니고, 다른 파일은 문제로 기록한다', LIMIT, async (t) => {
  const s = await start(t, { shareCancels: 1 });
  const page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성', '녹음');
  await tap(page, '시험 파일 저장');
  await page.getByText(/^저장 취소됨$/).waitFor();
  await button(page, '건너뛰기').waitFor();
  await tap(page, '시험 파일 저장');
  await page.waitForFunction(() => window.__log.shared.length === 1);
  const [file] = (await getLog(page)).shared;
  assert.equal(file.name, 'cems-check.json');

  await chooseFile(page, 'other.json', testFileText('다른 값'));
  await page.getByText(/^저장한 내용과 다름\./).waitFor();
  await chooseFile(page, file.name, file.text); // 다시 선택하면 고쳐진다.
  await seen(page, '저장한 내용과 같음');
  await chooseFile(page, 'other.json', 'not json');
  await page.getByText(/^저장한 내용과 다름\./).waitFor();
  await tap(page, '다음');
  await tap(page, '지금 결과 보기');
  assert.equal(lineOf(await copyResult(page), '파일 가져오기'), '파일 가져오기: 문제');
});

test('파일 공유가 안 되는 브라우저에서는 내려받는다', LIMIT, async (t) => {
  const s = await start(t, { share: false });
  const page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성', '녹음');
  const [download] = await Promise.all([page.waitForEvent('download'), tap(page, '시험 파일 저장')]);
  assert.equal(download.suggestedFilename(), 'cems-check.json');
  await chooseFile(page, 'cems-check.json', await readFile(await download.path(), 'utf8'));
  await seen(page, '저장한 내용과 같음');
});

test('새로 고침만 하면 저장 유지가 통과가 아니고, 닫았다 열면 통과한다', LIMIT, async (t) => {
  const s = await start(t);
  let page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성', '녹음', '파일 가져오기');
  await heading(page, '저장 유지');
  const notClosed = page.getByText(/^앱이 닫히지 않음\./);
  assert.equal(await notClosed.isVisible(), false);
  await ev(page, () => document.dispatchEvent(new Event('visibilitychange'))); // 닫지 않고 돌아온 경우
  await notClosed.waitFor();
  await page.reload();
  await heading(page, '저장 유지');
  await notClosed.waitFor();
  await page.close();
  page = await s.open();
  assert.equal(lineOf(await copyResult(page), '저장 유지'), '저장 유지: 통과 (유지 요청 허용)');
});

test('음성과 녹음 단계는 0.1.1의 방식이다: speak()뿐이고 재생 방식을 건드리지 않으며, 녹음한 뒤에도 들린다', LIMIT, async (t) => {
  const s = await start(t);
  const { log } = await walk(s);
  assert.deepEqual(log.calls, ['speak', 'speak', 'speak', 'speak', 'speak', 'speak', 'audio', 'speak'], '중국어 5줄, 영어 1줄, 내 소리, 녹음 후 1줄');
  assert.deepEqual(log.spoken.filter((x) => !x.audible).map((x) => x.text), []);
});

test('소리 방식: 하나씩 들어 보고, 온 신호와 함께 결과에 남는다', LIMIT, async (t) => {
  const s = await start(t);
  const page = await s.open();
  await tap(page, '다음');
  await heading(page, '소리 방식');
  const say = page.locator('#ways').getByRole('button', { name: '들림', exact: true });
  assert.equal(await say.isVisible(), false);
  const want = { '1 기본': ['speak', 'speak'], '2 신호음': ['audio'], '3 재생 방식': ['type playback', 'speak', 'speak'], '4 짧은 무음': ['audio', 'speak', 'speak'], '5 기본 다시': ['type auto', 'speak', 'speak'] };
  for (const [name, calls] of Object.entries(want)) {
    await ev(page, () => { window.__log.calls.length = 0; });
    await page.locator('.ways button', { hasText: name }).click();
    await page.getByText(`${name}, 들린 소리`).waitFor();
    assert.deepEqual((await getLog(page)).calls, calls, name);
    await page.locator('#ways').getByRole('button', { name: name === '4 짧은 무음' ? '뒤만 들림' : '들림', exact: true }).click();
  }
  assert.deepEqual(await page.locator('.said').allTextContents(), ['들림', '들림', '들림', '뒤만 들림', '들림']);
  await tap(page, '다음');
  await skip(page, '중국어 음성', '영어 음성', '녹음', '파일 가져오기');
  await tap(page, '지금 결과 보기');
  assert.match(lineOf(await copyResult(page), '소리 방식'), /^소리 방식: 통과 \(1 기본 들림 \[시작 [^\]]+\], 2 신호음 들림 \[재생 [^\]]+\], .*4 짧은 무음 뒤만 들림 \[.*무음 재생.*\], 5 기본 다시 들림 \[[^\]]+\]\)$/);
  assert.deepEqual(s.problems, []);
});

test('결과에서 통과하지 못한 항목만 다시 확인하고 결과로 돌아온다', LIMIT, async (t) => {
  const s = await start(t);
  const { page } = await walk(s);
  assert.equal(await page.getByRole('button', { name: '중국어 음성 다시' }).count(), 0, '통과한 항목에는 없다');
  await page.getByRole('button', { name: '녹음 다시' }).click();
  await heading(page, '녹음');
  await tap(page, '3초 녹음');
  await tap(page, '녹음 듣기');
  await tap(page, '들림');
  await tap(page, '중국어 다시 듣기');
  await tap(page, '같음');
  await tap(page, '다음');
  const copied = await copyResult(page);
  assert.equal(lineOf(copied, '녹음'), '녹음: 통과 (들림, 녹음 후 같음)');
  assert.equal(lineOf(copied, '파일 가져오기'), '파일 가져오기: 통과', '다른 항목의 결과는 그대로다');
});

test('결과를 먼저 본 후 앱을 닫았다 열어도 저장 유지가 통과한다', LIMIT, async (t) => {
  const s = await start(t);
  let page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성', '녹음', '파일 가져오기');
  await tap(page, '지금 결과 보기');
  assert.equal(lineOf(await copyResult(page), '저장 유지'), '저장 유지: 미확인');
  await page.close();
  page = await s.open();
  assert.equal(lineOf(await copyResult(page), '저장 유지'), '저장 유지: 통과 (유지 요청 허용)');
});

test('중간에 닫아도 하던 단계에서 이어진다', LIMIT, async (t) => {
  const s = await start(t);
  let page = await s.open();
  await toVoice(page);
  await skip(page, '중국어 음성', '영어 음성');
  await heading(page, '녹음');
  await page.close();
  page = await s.open();
  await heading(page, '녹음');
});

test('Safari 탭: 1단계에서 안내하고, 건너뛰어도 결과까지 간다', LIMIT, async (t) => {
  const s = await start(t, { standalone: false, ai: 'offline', clipboardFails: true });
  let page = await s.open();
  await heading(page, '홈 화면에 추가');
  for (const line of ['Safari 공유 메뉴 열기(없으면 더 보기 … 안)', "'홈 화면에 추가' 선택", "홈 화면의 '아이폰 확인' 아이콘으로 다시 열기"]) await seen(page, line);
  assert.equal(await button(page, '다음').isVisible(), false);
  await toVoice(page, '추가하지 않고 계속');
  await skip(page, '중국어 음성', '영어 음성', '녹음', '파일 가져오기');
  await tap(page, '지금 결과 보기');
  await heading(page, '확인 결과');
  await page.waitForFunction(() => document.querySelector('[data-item="ai"]')?.textContent.includes('문제'));

  // 복사가 막힌 브라우저에서는 글을 직접 복사하게 한다.
  await tap(page, '결과 복사');
  await page.getByText(/^복사 실패\./).waitFor();
  const box = page.getByRole('textbox');
  const text = await box.inputValue();
  assert.ok((await page.getByText(/^복사 실패\./).boundingBox()).y < (await box.boundingBox()).y, '안내 아래에 글이 있다');
  assert.ok(await box.evaluate((el) => el.scrollHeight <= el.clientHeight, null, { timeout: WAIT }), '글이 잘리지 않는다');
  assert.equal(lineOf(text, '홈 화면 앱'), '홈 화면 앱: 문제');
  assert.equal(lineOf(text, '저장 유지'), '저장 유지: 미확인');
  assert.equal(lineOf(text, 'AI 직접 연결'), 'AI 직접 연결: 문제 (연결 오류)');

  await tap(page, '처음부터 다시');
  await heading(page, '홈 화면에 추가');
  await page.close();
  page = await s.open();
  await heading(page, '홈 화면에 추가');
});

for (const [title, broken] of [['저장소 없음', { noStorage: true }], ['쓰기만 실패', { noWrite: true }]]) {
  test(`저장이 안 되는 기기에서도 끝까지 가고 저장 유지는 문제로 기록한다 (${title})`, LIMIT, async (t) => {
    const s = await start(t, broken);
    const page = await s.open();
    await toVoice(page);
    await skip(page, '중국어 음성', '영어 음성', '녹음', '파일 가져오기');
    await heading(page, '저장 유지');
    await page.getByText(/^저장 실패$/).waitFor();
    assert.equal(await page.getByText('앱을 완전히 닫고 홈 화면 아이콘으로 다시 열기').isVisible(), false);
    await tap(page, '지금 결과 보기');
    assert.equal(lineOf(await copyResult(page), '저장 유지'), '저장 유지: 문제 (저장 실패)');
    assert.deepEqual(s.problems, []);
  });
}

// 화면 한 장을 재서 어긋난 것을 글로 돌려준다.
function audit() {
  const out = [];
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) out.push(`가로 스크롤 ${root.scrollWidth} > ${root.clientWidth}`);
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility === 'visible'; };
  const label = (el) => (el.textContent.trim() || el.id).slice(0, 20);

  const buttons = [...document.querySelectorAll('button')].filter(shown);
  buttons.forEach((b, i) => {
    const r = b.getBoundingClientRect();
    if (r.width < 44 || r.height < 44) out.push(`작은 단추 ${label(b)} ${r.width}x${r.height}`);
    if (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1) out.push(`잘린 단추 ${label(b)}`);
    for (const c of buttons.slice(i + 1)) {
      const q = c.getBoundingClientRect();
      const dx = Math.max(q.left - r.right, r.left - q.right), dy = Math.max(q.top - r.bottom, r.top - q.bottom);
      if (Math.max(dx, dy) < 7.9) out.push(`단추 간격 ${label(b)} / ${label(c)}: ${Math.max(dx, dy)}`);
    }
  });
  if ([...document.querySelectorAll('.btn.main')].filter(shown).length > 1) out.push('주 단추가 둘 이상');

  for (const el of document.querySelectorAll('.off *')) if (shown(el)) out.push(`숨긴 답이 비침 ${el.getAttribute('class')}`);
  for (const row of [...document.querySelectorAll('.cells')].filter(shown)) {
    const extra = row.getBoundingClientRect().right - row.lastElementChild.getBoundingClientRect().right;
    if (Math.abs(extra) > 0.5) out.push(`칸보다 넓은 줄 ${label(row)}: ${extra}`);
  }

  const rgba = (c) => { const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number); return { r, g, b, a }; };
  const lum = ({ r, g, b }) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let count = 0;
  while (texts.nextNode()) {
    const el = texts.currentNode.parentElement;
    if (!texts.currentNode.data.trim() || !shown(el) || el.closest('script, style, .vh')) continue;
    count += 1;
    let bg = el, opacity = 1;
    while (bg && rgba(getComputedStyle(bg).backgroundColor).a === 0) bg = bg.parentElement;
    for (let p = el; p; p = p.parentElement) opacity *= Number(getComputedStyle(p).opacity);
    const a = lum(rgba(getComputedStyle(el).color)), b = lum(rgba(getComputedStyle(bg ?? root).backgroundColor));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5 || opacity < 1) out.push(`대비 ${ratio.toFixed(2)} 불투명도 ${opacity}: ${label(el)}`);
    const box = el.getBoundingClientRect();
    if (box.right > root.clientWidth + 0.5 || box.left < -0.5) out.push(`화면 밖 글자 ${label(el)}`);
  }
  if (count < 3) out.push(`글자를 재지 못함 (${count})`);
  return out;
}

test('배치: 375, 393, 1024px와 글자 200%, 밝은 화면과 어두운 화면', { timeout: 240_000 }, async (t) => {
  const s = await start(t, { holdSecondLine: true });
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const found = [], screens = [];
  const visit = async (page, name) => {
    screens.push(name);
    const cdp = await page.context().newCDPSession(page);
    const shot = (suffix) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}-${suffix}.png`), fullPage: true });
    for (const [width, height] of [[375, 667], [1024, 768], [393, 852]]) {
      for (const scale of [2, 1]) {
        await page.setViewportSize({ width, height });
        await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16 * scale, fixed: 13 * scale } });
        const rem = await ev(page, () => parseFloat(getComputedStyle(document.documentElement).fontSize));
        assert.equal(rem, 16 * scale);
        for (const colorScheme of ['dark', 'light']) {
          await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
          for (const line of await ev(page, audit)) found.push(`${name} ${width}px ${scale * 100}% ${colorScheme}: ${line}`);
          if (scale === 1 && width === 393) await shot(colorScheme);
          if (scale === 2 && width === 375 && colorScheme === 'light') await shot('375-text200');
        }
      }
    }
    const moving = await ev(page, () => [...document.querySelectorAll('*')].filter((el) => {
      const c = getComputedStyle(el);
      return c.animationName !== 'none' || c.transitionDuration.split(',').some((d) => parseFloat(d) > 0);
    }).length);
    if (moving) found.push(`${name}: 움직임 줄이기에서 움직이는 요소 ${moving}개`);
    await cdp.detach();
  };
  await walk(s, visit);

  const tab = await start(t, { standalone: false });
  const page = await tab.open();
  await heading(page, '홈 화면에 추가');
  await visit(page, '1-install-tab');

  const denied = await start(t, { mic: 'denied' });
  const mic = await denied.open();
  await toVoice(mic);
  await skip(mic, '중국어 음성', '영어 음성');
  await tap(mic, '3초 녹음');
  await mic.getByText(/^마이크 사용 거부됨/).waitFor();
  await visit(mic, '4-record-denied');

  assert.equal(screens.length, 20);
  assert.deepEqual(found, []);
});

test('문구: 계획서의 안내와 단추를 그대로 쓰고, 쓰지 않는 말이 없다', LIMIT, async () => {
  const read = (file) => readFile(path.join(ROOT, 'check', file), 'utf8');
  const html = await read('index.html');
  const visible = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, '\n');
  const lines = visible.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const copy of [
    '홈 화면에 추가', '추가하지 않고 계속', '홈 화면 앱으로 열림', '다음', '건너뛰기',
    '중국어 음성', '대화 듣기', '들린 소리', '대만 중국어', '대륙 중국어', '구별하기 어려움', '소리 없음',
    '영어 음성', '문장 듣기', '자연스러움', '어색함',
    '녹음', '녹음은 저장되지 않음', '3초 녹음', '녹음 듣기', '내 목소리', '들림', '들리지 않음',
    '중국어 다시 듣기', '녹음 전과 비교한 크기', '같음', '작아짐',
    '파일 가져오기', '저장 위치: 파일 앱', '시험 파일 저장', '저장한 파일 선택',
    '저장 유지', '앱을 완전히 닫고 홈 화면 아이콘으로 다시 열기', '지금 결과 보기',
    '확인 결과', '복사 후 대화창에 붙여 넣기', '결과 복사', '처음부터 다시',
  ]) assert.ok(lines.includes(copy), `화면에 없는 문구: ${copy}`);

  const strings = [...lines, ...[...html.matchAll(/(?:content|alt|aria-label)="([^"]*)"/g)].map((m) => m[1])];
  for (const file of ['app.js', 'logic.js', 'store.js', 'manifest.webmanifest']) {
    const code = (await read(file)).replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    strings.push(...[...code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3]).filter((v) => /[가-힣]/.test(v)));
    assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML/, `${file}: 문자열은 textContent로 넣는다`);
  }
  assert.ok(strings.length > 50);
  const banned = [/고르|고른|골라|골랐/, /끝나|끝난|끝났|끝내/, /(^|[^가-힣])(바로|꼭|따로|보통)([^가-힣]|$)/, /[—–]/, /\p{Extended_Pictographic}/u, /!/, /니다|세요|해요/];
  for (const text of strings) for (const rule of banned) assert.doesNotMatch(text, rule);

  const labels = [...html.matchAll(/<(button|h1)[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2].replace(/<[^>]*>/g, '').trim());
  assert.ok(labels.length > 20);
  for (const text of labels) assert.doesNotMatch(text, /\.$/, `단추와 제목은 마침표 없이 쓴다: ${text}`);
});

test('설치 정보: 홈 화면 앱으로 열리고 아이콘이 있다', LIMIT, async (t) => {
  const s = await start(t);
  const page = await s.open();
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'check/manifest.webmanifest'), 'utf8'));
  assert.deepEqual([manifest.name, manifest.display, manifest.start_url, manifest.scope], ['아이폰 확인', 'standalone', './', './']);
  assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'), 'manifest.webmanifest');
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'), '아이폰 확인');
  assert.equal(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'), 'icon-180.png');
  assert.doesNotMatch(await page.locator('meta[name="viewport"]').getAttribute('content'), /maximum-scale|user-scalable/);
  for (const [src, size] of [['icon-180.png', 180], ['icon-512.png', 512]]) {
    const icon = await ev(page, async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
      c.drawImage(img, 0, 0);
      const { data } = c.getImageData(0, 0, img.width, img.height);
      let clear = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] < 255) clear += 1;
      return { width: img.width, height: img.height, clear };
    }, src);
    assert.deepEqual(icon, { width: size, height: size, clear: 0 }, `${src}: 투명한 부분이 없어야 한다`);
  }
});
