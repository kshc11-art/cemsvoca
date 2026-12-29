// 큰 글자, 움직임 줄이기, 화면낭독기의 순서.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { overflowX, setTextSize } from './lib/harness.mjs';
import { answer, finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const five = await history({ days: 5 });
const twice = (phone) => phone.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }));

for (const [name, prepare] of [['글자 200%', twice], ['손쉬운 사용의 가장 큰 글자', (phone) => setTextSize(phone, 53)]]) {
  test(`${name}: 하루와 표현장이 옆으로 넘치거나 잘리지 않는다`, LIMIT, async () => {
    const phone = await kit.phone();
    await prepare(phone);
    const page = await phone.open();
    await page.waitForFunction(() => parseFloat(getComputedStyle(document.body).fontSize) > 30);
    await audit(page, '첫 실행');
    await firstRun(page);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.text), 'large');
    await audit(page, '홈');
    await press(page, '오늘 시작');
    const seen = new Set();
    for (let i = 0; i < 40; i++) {
      await settled(page);
      const at = await where(page);
      if (at === 'lines' && !seen.has(at)) await page.locator('.turn-now button.word').last().tap();
      if (!seen.has(at)) await audit(page, at);
      seen.add(at);
      if (at === 'done') break;
      await step(page, { wrong: true });
    }
    assert.ok(seen.has('done'));
    await press(page, '닫기');
    await page.getByRole('button', { name: /^표현장/ }).tap();
    await settled(page);
    await audit(page, '표현장');
    assert.equal(await overflowX(page), 0);
  });
}

test('200%: 복습 답과 자세히', LIMIT, async () => {
  const phone = await kit.phone();
  await twice(phone);
  const page = await phone.open();
  await restore(page, five);
  await audit(page, '홈');
  await press(page, '오늘 시작');
  await settled(page);
  await audit(page, '앞면');
  await press(page, '답 보기');
  await settled(page);
  await audit(page, '답');
  await page.getByRole('button', { name: /자세히$/ }).first().tap();
  await page.getByRole('dialog').locator('.item-word').waitFor();
  await audit(page, '자세히');
});

test('움직임을 줄이면 화면이 미끄러지지 않는다', LIMIT, async () => {
  const phone = await kit.phone({ reducedMotion: 'reduce' });
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  const names = await page.evaluate(() => document.getAnimations().map((a) => a.animationName).filter(Boolean));
  assert.ok(names.every((n) => n === 'fade'), names.join());
});

test('화면이 바뀌면 초점이 새 제목으로 가고, 판정의 결과를 읽어 준다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, five);
  const focused = () => page.evaluate(() => document.activeElement.tagName + ' ' + document.activeElement.textContent.replace(/\s+/g, ' ').trim());
  await press(page, '오늘 시작');
  assert.equal(await focused(), 'H1 소리만 듣고 뜻 떠올리기');
  await press(page, '답 보기');
  await page.waitForFunction(() => document.activeElement.tagName === 'H1' && document.activeElement.textContent === '답');
  await page.locator('.due-main').first().tap();
  await page.waitForFunction(() => [...document.querySelectorAll('[aria-live]')].some((el) => /몰랐음 .* 내일 다시 \d+\.\d+\./.test(el.textContent)));
  await answer(page);
  await page.waitForFunction(() => document.activeElement.tagName === 'H1' && document.activeElement.textContent !== '답');
  await finishDay(page);
  assert.equal(await focused(), 'H1 오늘 완료');
});
