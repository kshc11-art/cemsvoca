// 말하기의 답 보기: 글자가 커도 연 답이 화면에 보이고, 초점이 답으로 간다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, use } from './lib/day.mjs';
import { setTextSize } from './lib/harness.mjs';
import { firstRun, press, settled, step, where } from './lib/learner.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const twice = (phone) => phone.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }));
// 나흘 학습한 다음 날에는 말하기 복습과 지연 확인이 있다.
const four = await history({ days: 4 });

const look = (page) => page.evaluate(() => {
  const card = document.querySelector('.spoken');
  const scroller = [card.closest('.frame-main'), card.closest('.frame')].find((el) => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible') ?? card.closest('.frame-main');
  const foot = document.querySelector('.frame-foot').getBoundingClientRect();
  const port = scroller.getBoundingClientRect();
  const bottom = scroller.contains(document.querySelector('.frame-foot')) ? port.bottom : Math.min(port.bottom, foot.top);
  const words = card.querySelector('.words').getBoundingClientRect();
  const line = card.querySelector('.word').getBoundingClientRect();
  return { scrolled: scroller.scrollTop, top: line.top - port.top, room: bottom - line.bottom, isAll: words.bottom <= bottom && words.top >= port.top, focus: card.contains(document.activeElement) };
});

/** 말하기 화면마다 답을 열고 본다 */
async function answers(page, check, limit = 60) {
  const seen = new Set();
  for (let i = 0; i < limit; i++) {
    await settled(page);
    if ((await where(page)) === 'done') break;
    const spoken = page.locator('.spoken:not([data-open])');
    if (!(await spoken.count())) { await step(page); continue; }
    const name = await page.locator('.step-name').count() ? await page.locator('.step-name').textContent() : '복습';
    await press(page, '답 보기');
    await page.locator('.spoken[data-open]').waitFor();
    if (!seen.has(name)) await check(name, await look(page));
    seen.add(name);
    await settled(page);
    await (await page.locator('.grades').count() ? page.locator('.grade[data-grade="3"]') : page.locator('.results-row button').last()).tap();
  }
  return seen;
}

for (const [size, prepare] of [['글자 200%', twice], ['손쉬운 사용의 가장 큰 글자', (phone) => setTextSize(phone, 53)]]) {
  test(`${size}: 답을 열면 문장의 첫 줄이 보인다`, LIMIT, async () => {
    const phone = await kit.phone();
    await prepare(phone);
    const page = await phone.open();
    await restore(page, four);
    await press(page, '오늘 시작');
    const seen = await answers(page, (name, at) => {
      assert.ok(at.top >= 0 && at.room >= 0, `${name} ${JSON.stringify(at)}`);
      assert.ok(at.focus, `${name}의 초점`);
    });
    assert.ok(seen.has('지연 확인') && seen.has('복습'), [...seen].join());
  });
}

test('기본 글자에서는 문장이 모두 보이고 화면이 움직이지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  const seen = await answers(page, (name, at) => {
    assert.ok(at.isAll, `${name} ${JSON.stringify(at)}`);
    assert.equal(at.scrolled, 0, name);
    assert.ok(at.focus, `${name}의 초점`);
  });
  assert.ok(seen.has('역할 말하기'));
});
