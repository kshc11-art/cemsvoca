// 전체 듣기: 두 단추의 자리, 다시 듣기 한 번.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { firstRun, press, settled, step, where } from './lib/learner.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const foot = async (page) => Promise.all((await page.locator('.frame-foot button').all()).map(async (b) => {
  const box = await b.boundingBox();
  return { name: (await b.textContent()).trim(), y: Math.round(box.y), height: Math.round(box.height) };
}));
const places = (list) => list.map(({ y, height }) => ({ y, height }));
const saidCount = (page) => page.evaluate(() => window.__said.length);
const again = (page) => page.getByRole('button', { name: /^다시 듣기/ });

async function open(options) {
  const phone = await kit.phone(options);
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await settled(page);
  return page;
}

test('듣기, 멈춤, 다시 듣기와 질문의 자리는 재생 전후에 같다', LIMIT, async () => {
  const page = await open();
  const before = await foot(page);
  assert.deepEqual(before.map((b) => b.name), ['듣기', '느리게', '질문']);
  await press(page, '듣기');
  const during = await foot(page);
  assert.deepEqual(during.map((b) => b.name), ['멈춤', '느리게', '질문']);
  const stop = await page.getByRole('button', { name: '멈춤' }).boundingBox();
  await again(page).waitFor({ timeout: 20_000 });
  // 재생이 막 멈춘 순간에 멈춤 자리를 누른 것
  await page.touchscreen.tap(stop.x + stop.width / 2, stop.y + stop.height / 2);
  const said = await saidCount(page);
  await page.waitForTimeout(700);
  assert.equal(await where(page), 'listen', '질문으로 넘어가지 않는다');
  assert.equal(await saidCount(page), said, '다시 듣기를 쓰지 않는다');
  const after = await foot(page);
  assert.deepEqual(after.map((b) => b.name), ['다시 듣기 1회', '느리게', '질문']);
  assert.deepEqual(places(during), places(before));
  assert.deepEqual(places(after), places(before));
  await audit(page, '들은 후');
});

test('처음 듣기의 다시 듣기는 한 번이다. 도중에 멈춘 것도 들은 것으로 센다', LIMIT, async () => {
  const page = await open({ voiceMs: 60 });
  await press(page, '듣기');
  await page.waitForFunction(() => window.__said.length === 2);
  await page.waitForTimeout(600);
  await press(page, '멈춤');
  await page.waitForTimeout(550); // 막 멈춘 소리는 다시 내지 않는다
  await again(page).tap();
  await page.waitForFunction(() => window.__said.length >= 6);
  await again(page).waitFor({ timeout: 20_000 });
  assert.equal(await again(page).getAttribute('aria-disabled'), 'true');
  const said = await saidCount(page);
  await again(page).tap({ force: true });
  await page.waitForTimeout(700);
  assert.equal(await saidCount(page), said);
  await audit(page, '다시 들은 후');
  await press(page, '질문');
  await page.locator('.question').waitFor();
});

test('소리가 나지 않은 재생은 세지 않는다', LIMIT, async () => {
  const page = await open({ voice: 'none' });
  await press(page, '듣기');
  await page.getByText('중국어 음성 없음').waitFor();
  assert.equal(await again(page).getAttribute('aria-disabled'), null);
});

test('다음 날의 다시 듣기도 한 번 더까지, 이어 따라 말하기는 몇 번이든 듣는다', LIMIT, async () => {
  const phone = await kit.phone({ voiceMs: 5 });
  const page = await phone.open();
  await restore(page, await history({ days: 1 }));
  await press(page, '오늘 시작');
  while (!(await page.locator('.frame-listen').count())) await step(page);
  await settled(page);
  for (const name of ['듣기', '다시 듣기 1회']) {
    await press(page, name);
    await again(page).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(550);
  }
  assert.equal(await again(page).getAttribute('aria-disabled'), 'true');
  await press(page, '이어 따라 말하기');
  await page.locator('.recorder').waitFor();
  await settled(page);
  await press(page, '듣기');
  await page.waitForTimeout(600);
  await press(page, '멈춤');
  await page.waitForTimeout(550);
  await again(page).tap();
  await page.waitForTimeout(600);
  await press(page, '멈춤');
  assert.equal(await again(page).getAttribute('aria-disabled'), null);
});

test('느리게도 한 번 들은 것이다. 듣던 중에 누르면 처음부터 느리게 읽고, 막대도 그만큼 느리게 찬다', LIMIT, async () => {
  const page = await open({ voiceMs: 400 });
  await press(page, '듣기');
  const secs = () => page.locator('.turn[data-state="now"] .turn-bar').first().evaluate((el) => parseFloat(el.style.getPropertyValue('--secs')));
  await page.waitForFunction(() => window.__said.length === 2);
  const [text, usual] = [await page.evaluate(() => window.__said[0]), await secs()];
  await page.waitForTimeout(550);
  await press(page, '느리게');
  await page.waitForFunction(() => window.__said.length === 3);
  assert.deepEqual(await page.evaluate(() => [window.__said[2], ...window.__rates]), [text, 1, 1, 0.75], '첫 줄부터 0.75배');
  await page.waitForFunction(() => window.__said.length === 4);
  assert.ok(Math.abs((await secs()) * 0.75 - usual) < 0.01, `${await secs()} ${usual}`);
  await again(page).waitFor({ timeout: 20_000 });
  assert.equal(await again(page).getAttribute('aria-disabled'), 'true', '멈춘 한 번과 느리게 한 번으로 두 번');
  assert.equal(await page.getByRole('button', { name: '느리게' }).getAttribute('aria-disabled'), 'true');
});
