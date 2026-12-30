// 소리: 한 번 누르면 나고, 음성이 없거나 종료 신호가 없어도 멈춰 있지 않는다. 녹음과 내 소리 듣기, 느리게 듣기.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTextSize } from './lib/harness.mjs';
import { answer as grade, dateOf, finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { begin, english, newDeck } from './lib/library.mjs';
import { closeSheet, notebook, sheet } from './lib/notebook.mjs';
import { history, restore, restoreFile } from './lib/seed.mjs';

const kit = use();
const said = (page) => page.evaluate(() => window.__said);
const lines = ['你好，請問要喝什麼？', '我要一杯珍珠奶茶。', '要大杯還是小杯？', '大杯，謝謝。多少錢？', '六十塊。'];

test('한 번 누르면 대화 전체를 읽고, 줄과 상대의 말은 화면이 바뀌면서 읽는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  assert.deepEqual(await said(page), []);
  await press(page, '오늘 시작');
  assert.deepEqual(await said(page), [], '처음 듣기는 누른 후에 읽는다');
  await press(page, '듣기');
  await page.locator('.turn[data-state="now"]').first().waitFor();
  assert.equal(await page.locator('.frame-listen').getByText('你好').count(), 0, '글을 보이지 않는다');
  await page.getByRole('button', { name: '다시 듣기' }).waitFor({ timeout: 20_000 });
  assert.deepEqual(await said(page), lines);
  while ((await where(page)) !== 'lines') await step(page, { wrong: true });
  assert.equal((await said(page)).at(-1), lines[0]);
  await step(page);
  await page.waitForFunction((t) => window.__said.at(-1) === t, lines[1]);
  await page.locator('.turn-text').first().tap();
  assert.equal((await said(page)).at(-1), lines[0], '지난 줄을 누르면 그 줄을 읽는다');
  while ((await where(page)) !== 'front') await step(page);
  assert.equal((await said(page)).at(-1), lines[0], '내 차례 앞의 상대 줄');
  await press(page, '답 보기');
  await page.waitForFunction((t) => window.__said.at(-1) === t, lines[1]);
});

test('중국어 음성이 없으면 그렇다고 알리고 글자로 하루를 마친다', LIMIT, async () => {
  const phone = await kit.phone({ voice: 'none' });
  const page = await phone.open();
  await restore(page, await history({ days: 5 }));
  await press(page, '오늘 시작');
  await page.getByText('중국어 음성 없음').waitFor();
  await page.getByRole('heading', { name: '글자만 보고 뜻 떠올리기' }).waitFor();
  assert.equal(await page.locator('.words .piece-read').count(), 0, '병음과 뜻은 답에서');
  await press(page, '답 보기');
  await page.locator('.piece-read').first().waitFor();
  await grade(page);
  await finishDay(page);
});

test('종료 신호가 없어도 답을 보고 끝까지 간다', LIMIT, async () => {
  const phone = await kit.phone({ voice: 'silent' });
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await press(page, '듣기');
  await page.getByRole('button', { name: '멈춤' }).waitFor();
  await press(page, '질문');
  await finishDay(page, { wrong: true });
});

test('다시 듣고 알았으면 어려움으로 기록하고 날짜도 그에 맞춘다. 소리가 안 나서 다시 누른 것은 세지 않는다', LIMIT, async () => {
  const text = await history({ days: 1 });
  const first = async (voice, press2) => {
    const phone = await kit.phone({ voice });
    const page = await phone.open();
    await restore(page, text);
    await press(page, '오늘 시작');
    if (press2) await page.waitForTimeout(500);
    await press(page, '다시 듣기');
    await press(page, '답 보기');
    const date = await dateOf(page);
    await grade(page);
    await page.waitForFunction(() => document.querySelector('.count')?.textContent.startsWith('2'));
    const log = (await rowsIn(page, 'log')).filter((e) => e.src === 'review');
    return { date, grade: log[0].grade, plays: log[0].plays };
  };
  assert.deepEqual(await first('ok', true), { date: '12.26.', grade: 2, plays: 2 });
  assert.deepEqual(await first('silent', false), { date: '12.27.', grade: 3, plays: 2 });
});

test('따라 말하기: 녹음하고 내 소리를 듣는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'shadow') await step(page, { wrong: true });
  await press(page, '녹음');
  await page.getByText(/녹음 중/).waitFor();
  await press(page, '녹음 마침');
  await press(page, '내 소리 듣기');
  await page.locator('.round[data-on]').waitFor();
  await page.locator('.round:not([data-on])').waitFor();
  await press(page, '다시 녹음');
  await page.getByText(/녹음 중/).waitFor();
  // 녹음하는 채로 다음 줄로 가도 새 줄은 빈 녹음으로 시작한다.
  await press(page, '다음 줄');
  await page.getByRole('button', { name: '녹음', exact: true }).waitFor();
  assert.equal(await page.locator('.count').textContent(), '2 / 5');
});

test('마이크를 막아도 따라 말하기를 이어 간다', LIMIT, async () => {
  const phone = await kit.phone({ mic: 'denied' });
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'shadow') await step(page, { wrong: true });
  await press(page, '녹음');
  await page.getByText(/마이크 허용 안 됨/).waitFor();
  await finishDay(page);
});

const last = (page) => page.evaluate(() => [window.__said.at(-1), window.__rates.at(-1)]);

test('느리게: 소리를 다시 듣는 곳마다 있고 0.75배로 읽는다. 답을 열기 전에 누르면 어려움이 된다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 1 }));
  await press(page, '오늘 시작');
  const slow = async () => { await settled(page); await page.getByRole('button', { name: '느리게' }).last().tap(); };
  const text = (await last(page))[0];
  assert.deepEqual(await last(page), [text, 1], '화면이 열릴 때는 제 빠르기');
  await slow();
  assert.deepEqual(await last(page), [text, 0.75]);
  await audit(page, '앞면');
  await press(page, '답 보기');
  await settled(page);
  assert.equal(await dateOf(page), '12.26.', '다시 들었으면 어려움의 날짜');
  await slow();
  assert.deepEqual(await last(page), [text, 0.75]);
  await audit(page, '답');
  await grade(page);
  const seen = new Set();
  for (let i = 0; i < 80; i++) {
    const at = await where(page);
    if (at === 'done') break;
    if (['lines', 'shadow'].includes(at) || (at === 'judge' && !(await page.locator('.spoken').count() === 0))) {
      await slow();
      assert.equal((await last(page))[1], 0.75, at);
      if (!seen.has(at)) await audit(page, at);
      seen.add(at);
    }
    await step(page);
    await settled(page);
  }
  assert.deepEqual([...seen].sort(), ['judge', 'lines', 'shadow']);
});

test('느리게: 영어의 답과 자세히에도 있고 등급은 그대로다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await sheet(page).getByRole('switch', { name: '중국어 대화' }).tap();
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.deepEqual(await page.evaluate(() => window.__said), [], '영어는 저절로 소리 나지 않는다');
  await press(page, '뜻 보기');
  await settled(page);
  await press(page, '느리게');
  assert.deepEqual(await last(page), ['We will not give up the garden this year.', 0.75]);
  await audit(page, '단어 확인의 답');
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await press(page, '홈으로');
  await notebook(page);
  await page.locator('.nb-row > button', { hasText: 'give up' }).tap();
  await sheet(page).getByRole('button', { name: '느리게' }).first().tap();
  assert.deepEqual(await last(page), ['We will not give up the garden this year.', 0.75]);
  await audit(page, '자세히');
});

test('느리게: 가장 큰 글자에서도 아래 단추가 모두 제 이름을 보인다', LIMIT, async () => {
  const phone = await kit.phone();
  await setTextSize(phone, 53);
  const page = await phone.open();
  await restore(page, await history({ days: 1 }));
  await press(page, '오늘 시작');
  const seen = new Set();
  for (let i = 0; i < 80 && !(seen.has('lines') && seen.has('shadow')); i++) {
    await settled(page);
    const at = await where(page);
    if (at === 'done') break;
    if (!seen.has(at)) {
      seen.add(at);
      await audit(page, at);
      const narrow = await page.locator('.frame-foot button').evaluateAll((list) => list.filter((b) => b.getBoundingClientRect().width < 100 && b.textContent.trim()).map((b) => b.textContent));
      assert.deepEqual(narrow, [], at);
      const spill = await page.locator('.round b').evaluateAll((list) => list.filter((b) => b.getBoundingClientRect().height > 40).length);
      assert.equal(spill, 0, at);
    }
    await step(page);
  }
  assert.ok(seen.has('front') && seen.has('lines') && seen.has('shadow'), [...seen].join());
});

// ── 읽어 주는 방식 ──────────────────────────────────

const calls = (page) => page.evaluate(() => window.__calls.splice(0));
const names = (list) => list.map(([what]) => what);
/** 읽던 것이 끝날 때까지 */
const quiet = async (page) => { await settled(page); await page.waitForTimeout(120); };

/** 지금 화면에서 소리를 내는 단추를 하나씩 모두 누른다. 멈춰 있을 때 누르면 그 순간의 speak() 하나뿐이어야 한다 */
async function tapSounds(page, at, seen, want = ['speak']) {
  await quiet(page);
  const root = await sheet(page).count() ? sheet(page) : page;
  const list = root.getByRole('button', { name: /듣기$|^다시 듣기|^느리게$/ }).or(root.locator('.turn-text'));
  for (let i = 0; i < Math.min(await list.count(), 6); i++) {
    const one = list.nth(i);
    const name = await one.evaluate((el) => (el.matches('.turn-text') ? '지난 줄' : (el.getAttribute('aria-label') ?? el.textContent).trim().replace(/ \d회$/, '')));
    if (name === '내 소리 듣기' || !(await one.isVisible()) || !(await one.isEnabled())) continue;
    await calls(page);
    await one.tap();
    await page.waitForTimeout(at === 'listen' ? 60 : 150);
    const [first, ...rest] = await calls(page);
    assert.deepEqual([[first, ...rest].map(([what]) => what), first?.[1]], [want, 'click'], `${at} ${name}`);
    seen.add(`${at} ${name}`);
    // 지난 줄의 번역 쪽지는 곁의 줄을 가린다
    const slip = page.locator('.slip').getByRole('button', { name: '닫기' });
    if (await slip.count()) await slip.tap();
    if (at === 'listen') { await page.waitForTimeout(600); await press(page, '멈춤'); await page.waitForTimeout(600); }
  }
}

test('기본 방식: 소리를 내는 모든 곳에서, 처음 누를 때도 그 뒤에도 누른 순간의 speak()뿐이다', { timeout: 120_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page, { preset: '자주 쓰는 단어' });
  await closeSheet(page);
  assert.deepEqual(await calls(page), [], '앱을 열고 자료를 넣는 동안에는 부르지 않는다');
  const seen = new Set();
  // 화면이 열리며 나는 소리도 앞 화면의 누름 안에서 시작한다
  const opened = async (at) => {
    await quiet(page);
    const list = await calls(page);
    if (!list.length) return;
    assert.deepEqual([names(list), list[0][1]], [['speak'], 'click'], `${at} 다음에 열린 화면`);
    seen.add('열린 화면');
  };
  await press(page, '오늘 시작');
  await opened('home');
  for (let i = 0; i < 90; i++) {
    const at = await where(page);
    if (at === 'done') break;
    await tapSounds(page, at, seen);
    await calls(page);
    await step(page, { wrong: true });
    await opened(at);
    if (at === 'front') { await tapSounds(page, 'answer', seen); await calls(page); }
  }
  await press(page, '닫기');
  await settled(page);
  await notebook(page);
  await page.locator('.nb-row > button').first().tap();
  await tapSounds(page, '자세히', seen);
  const want = ['listen 듣기', 'listen 느리게', 'lines 줄 듣기', 'lines 느리게', 'lines 지난 줄', 'shadow 줄 듣기', 'shadow 느리게', 'judge 문장 듣기', 'judge 느리게', 'judge 상대의 말 듣기', '자세히 문장 듣기', '자세히 느리게', '열린 화면'];
  assert.deepEqual(want.filter((one) => !seen.has(one)), [], [...seen].join(', '));
});

test('듣던 중에 다시 누르거나 녹음하고 난 뒤에도 speak()뿐이고, 마이크를 끈 다음에 읽는다', LIMIT, async () => {
  const phone = await kit.phone({ voiceMs: 400 });
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'shadow') await step(page, { wrong: true });
  await page.waitForTimeout(1300); // 열리며 난 소리가 끝나고, 막 멈춘 것을 다시 누른 것도 아니게
  await calls(page);
  await press(page, '줄 듣기');
  await page.waitForTimeout(100);
  await press(page, '느리게');
  await page.waitForTimeout(900);
  assert.deepEqual(names(await calls(page)), ['speak', 'cancel', 'speak']);
  await press(page, '녹음');
  await page.getByText(/녹음 중/).waitFor();
  await press(page, '녹음 마침');
  await press(page, '내 소리 듣기');
  await page.waitForTimeout(150);
  await press(page, '줄 듣기');
  await page.waitForTimeout(600);
  assert.deepEqual(names(await calls(page)), ['mic', 'mic off', 'audio', 'speak']);
  // 듣던 중에 앱이 뒤로 가면 멈추고, 실패라고 하지 않는다(내 소리는 대역의 빈 파일이라 이미 실패로 적혀 있다)
  const failed = await page.getByText(/소리 (재생|확인) 안 됨/).count();
  await press(page, '줄 듣기');
  await page.waitForTimeout(100);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; });
  await page.getByRole('button', { name: '줄 듣기' }).waitFor();
  assert.equal(await page.getByText(/소리 (재생|확인) 안 됨/).count(), failed);
});

test('시작 신호가 없으면 2초에 알리고, 그 재생은 듣기 횟수에 넣지 않는다', LIMIT, async () => {
  const phone = await kit.phone({ voice: 'silent' });
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await settled(page);
  for (let i = 0; i < 3; i++) {
    await press(page, '듣기');
    assert.equal(await page.locator('.turn[data-state="now"]').count(), 0, '시작하기 전에는 재생 중으로 그리지 않는다');
    await page.getByText('소리 확인 안 됨').waitFor({ timeout: 3000 });
    await press(page, '멈춤');
    await page.waitForTimeout(550);
  }
  assert.equal(await page.getByRole('button', { name: '듣기', exact: true }).isEnabled(), true);
});

// ── 소리 확인 ──────────────────────────────────────

const openCheck = async (page) => { await press(page, '설정'); await settled(page); await page.getByRole('button', { name: /^소리와 글자/ }).tap(); await settled(page); await page.getByRole('button', { name: /^소리 확인/ }).tap(); await page.getByRole('heading', { name: '문장 듣기' }).waitFor(); await settled(page); };
/** 한 물음: 들어 보고 답한다 */
const answer = async (page, title, isHeard) => {
  await page.getByRole('heading', { name: title }).waitFor();
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '들림', exact: true }).isEnabled(), false, `${title}: 듣기 전에는 답할 수 없다`);
  await calls(page);
  await page.locator('.foot-stack > button').first().tap();
  await page.waitForTimeout(1400);
  const list = await calls(page);
  assert.equal(list[0][1], 'click');
  await press(page, isHeard ? '들림' : '안 들림');
  return names(list);
};
const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('cems.sound')));
const copyOf = (page) => page.locator('.sound-said pre').textContent();

test('소리 확인: 들리면 한 번으로 마치고, 녹음 후 듣기까지 이어서 확인할 수 있다', LIMIT, async () => {
  const phone = await kit.phone({ time: '2026-12-25T09:00' });
  const page = await phone.open();
  await firstRun(page);
  await press(page, '설정');
  await settled(page);
  await page.getByRole('button', { name: /^소리와 글자/ }).tap();
  await page.getByText('확인 전').waitFor();
  await audit(page, '소리 줄이 있는 설정');
  await press(page, '설정으로');
  await press(page, '홈으로');
  await openCheck(page);
  await audit(page, '소리 확인');
  assert.deepEqual(await answer(page, '문장 듣기', true), ['speak', 'speak']);
  await page.getByRole('heading', { name: '들림' }).waitFor();
  await audit(page, '소리 확인의 끝');
  assert.deepEqual(await kept(page), { way: 'plain', isHeard: true, at: (await kept(page)).at });
  await press(page, '녹음 후 듣기도 확인');
  await page.getByRole('heading', { name: '녹음 후 듣기' }).waitFor();
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '문장 듣기' }).isEnabled(), false);
  await press(page, '녹음');
  await page.getByText(/녹음 중/).waitFor();
  await press(page, '녹음 마침');
  await press(page, '내 소리 듣기');
  await page.waitForTimeout(150);
  await audit(page, '녹음 후 듣기');
  assert.deepEqual(await answer(page, '녹음 후 듣기', false), ['speak', 'speak']);
  await page.getByRole('heading', { name: '들림' }).waitFor();
  const text = await copyOf(page);
  assert.match(text, /^소리 확인 \d+\.\d+\.\d+, iOS [^\n]+\n음성: 중국어 시험 zh-TW, 영어 시험 en-US\n결과: 기본\n기본: 들림 \(시작 [\d.]+, 끝 [\d.]+, 시작 [\d.]+, 끝 [\d.]+, 답 [\d.]+\)\n녹음 후 기본: 안 들림 \(/);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }));
  await press(page, '복사');
  await page.getByRole('button', { name: '복사 완료' }).waitFor();
  assert.equal(await page.evaluate(() => window.__copied), text);
  await press(page, '닫기');
  await page.getByText('들림 · 12.25.').waitFor();
});

test('소리 확인: 안 들리면 신호음으로 가리고, 다른 방식에서 들리면 그 방식을 이 기기의 모든 곳에서 쓴다. 다시 열어도 남고 백업에는 없다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone({ acceptDownloads: true });
  let page = await phone.open();
  await firstRun(page);
  await openCheck(page);
  assert.deepEqual(await answer(page, '문장 듣기', false), ['speak', 'speak']);
  await page.getByRole('heading', { name: '신호음' }).waitFor();
  await audit(page, '신호음');
  assert.deepEqual(await answer(page, '신호음', true), ['audio']);
  await page.getByText('소리가 나는 동안 옆 단추로 올리기').waitFor();
  await audit(page, '아이폰에서 볼 것');
  assert.deepEqual(await answer(page, '문장 한 번 더', false), ['speak', 'speak']);
  assert.deepEqual(await answer(page, '방법 2', false), ['type playback', 'speak', 'speak'], '재생 방식은 한 번만 바꾼다');
  assert.deepEqual(await answer(page, '방법 3', true), ['audio', 'speak', 'speak'], '짧은 무음은 누를 때 한 번');
  await page.getByText('쓰는 방식 짧은 무음').waitFor();
  await press(page, '닫기');
  await press(page, '설정으로');
  await press(page, '홈으로');
  await settled(page);
  // 닫았다 연 후에도, 다른 전화기의 백업을 되돌린 후에도 이 기기의 방식이다
  page = await reopen(phone, page);
  await press(page, '설정');
  await settled(page);
  await restoreFile(page, await history({ days: 1 }));
  await page.getByRole('status').getByText(/복원 완료/).waitFor({ state: 'attached' });
  assert.equal((await kept(page)).way, 'clip');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^백업 저장/ }).tap()]);
  const bytes = await readFile(await file.path());
  assert.ok(!(bytes[0] === 0x1f ? gunzipSync(bytes) : bytes).toString().includes('cems.sound'));
  await press(page, '홈으로');
  await settled(page);
  await calls(page);
  await press(page, '오늘 시작');
  await quiet(page);
  assert.deepEqual(names(await calls(page)), ['type playback', 'audio', 'speak'], '앱의 듣기');
  await tapSounds(page, 'front', new Set(), ['audio', 'speak']);
  // 다시 확인해 기본이 들리면 기본으로 돌아온다
  await press(page, '홈으로');
  await settled(page);
  await openCheck(page);
  assert.deepEqual(await answer(page, '문장 듣기', true), ['type auto', 'speak', 'speak']);
  assert.equal((await kept(page)).way, 'plain');
});

test('소리 확인: 신호음도 안 들리면 음량과 블루투스, 어느 방식도 안 들리면 무음 모드와 다시 열기. 없는 음성은 빼고 읽는다', LIMIT, async () => {
  const phone = await kit.phone({ voice: 'none' });
  const page = await phone.open();
  await firstRun(page);
  await openCheck(page);
  await page.getByText('중국어 음성 없음').waitFor();
  assert.deepEqual(await answer(page, '문장 듣기', false), ['speak'], '영어만');
  await answer(page, '신호음', false);
  await page.getByRole('heading', { name: '안 들림', exact: true }).waitFor();
  assert.deepEqual(await page.locator('.sound-look dt').allTextContents(), ['음량', '블루투스']);
  await audit(page, '신호음도 안 들림');
  await press(page, '처음부터 다시');
  for (const [title, isHeard] of [['문장 듣기', false], ['신호음', true], ['문장 한 번 더', false], ['방법 2', false], ['방법 3', false]]) await answer(page, title, isHeard);
  await page.getByRole('heading', { name: '음성만 안 들림' }).waitFor();
  assert.deepEqual(await page.locator('.sound-look dt').allTextContents(), ['무음 모드', '앱']);
  assert.deepEqual([(await kept(page)).way, (await kept(page)).isHeard], ['plain', false]);
  await press(page, '닫기');
  await page.getByText('안 들림 · 12.24.').waitFor();
});

test('듣기 화면에서 소리 확인에 다녀오면 그 화면 그대로이고 들은 횟수는 처음부터다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await settled(page);
  await audit(page, '듣기 화면');
  for (let i = 0; i < 2; i++) {
    await page.locator('.foot-pair button').first().tap();
    await page.locator('.turn[data-state="now"]').first().waitFor();
    await page.waitForTimeout(600);
    await press(page, '멈춤');
    await page.waitForTimeout(600);
  }
  assert.equal(await page.locator('.foot-pair button').first().isEnabled(), false, '두 번 들었다');
  await press(page, '소리 안 들림');
  await answer(page, '문장 듣기', true);
  await press(page, '닫기');
  await page.locator('.frame-listen').waitFor();
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '듣기', exact: true }).isEnabled(), true);
  await press(page, '질문');
  await page.locator('.question').waitFor();
});

for (const [name, look] of [['어두운 화면', { colorScheme: 'dark' }], ['가장 큰 글자', { text: 53 }]]) test(`소리 확인의 화면들: ${name}`, LIMIT, async () => {
  const { text, ...options } = look;
  const phone = await kit.phone(options);
  if (text) await setTextSize(phone, text);
  const page = await phone.open();
  await firstRun(page);
  await openCheck(page);
  await audit(page, `문장 듣기, ${name}`);
  for (const [title, isHeard] of [['문장 듣기', false], ['신호음', true], ['문장 한 번 더', false], ['방법 2', false], ['방법 3', false]]) {
    await answer(page, title, isHeard);
    await settled(page);
    await audit(page, `${title} 다음, ${name}`);
  }
});
