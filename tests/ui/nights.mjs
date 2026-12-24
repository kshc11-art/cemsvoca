// 날이 바뀜: 켜 둔 화면에 몇 시간이나 며칠 뒤에 돌아와도 지난 날에 기록하거나 지난 날짜를 보이지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, use, wake } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const five = await history({ days: 5 });
const nine = await history({ days: 9 });
const daysIn = async (page) => (await rowsIn(page, 'days')).map((r) => r.day).filter((day) => day >= TODAY);
const logIn = async (page) => (await rowsIn(page, 'log')).filter((e) => e.day >= TODAY);

async function begin(text, time = '2026-12-24T09:00') {
  const phone = await kit.phone({ time });
  const page = await phone.open();
  await restore(page, text);
  return { phone, page };
}
async function toAnswer(page) {
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'review') await step(page);
  await settled(page);
}
const atHome = async (page, date) => {
  await page.locator('.home-date').waitFor();
  assert.equal(await page.locator('.home-date').textContent(), date);
};

test('복습 도중에 두고 이틀 뒤에 돌아오면 홈이고, 지난 날에 기록하지 않는다', LIMIT, async () => {
  const { phone, page } = await begin(five);
  await toAnswer(page);
  const before = await logIn(page);
  await setTime(phone, '2026-12-26T09:00');
  await wake(page);
  await atHome(page, '12.26.');
  assert.equal((await rowsIn(page, 'running')).some((r) => r.name === 'day'), false);
  assert.deepEqual(await logIn(page), before);
  await press(page, '오늘 시작');
  await page.waitForFunction(() => document.querySelector('.count'));
  assert.deepEqual(await daysIn(page), [TODAY, TODAY + 2]);
});

test('영수증을 켜 둔 채 다음 날 아침에 돌아오면 오늘의 홈이다', LIMIT, async () => {
  const { phone, page } = await begin(nine, '2026-12-24T21:00');
  await press(page, '오늘 시작');
  await finishDay(page);
  await setTime(phone, '2026-12-25T03:00');
  await wake(page);
  assert.equal(await where(page), 'done', '같은 학습일에는 그대로 있다');
  await setTime(phone, '2026-12-25T07:30');
  await wake(page);
  await atHome(page, '12.25.');
  await page.getByRole('button', { name: '오늘 시작' }).waitFor();
});

test('화면이 꺼지지 않은 채 날이 바뀌면 다음 누름이 지난 날에 반영되지 않는다', LIMIT, async () => {
  const { phone, page } = await begin(five);
  await toAnswer(page);
  const before = await logIn(page);
  await setTime(phone, '2026-12-25T08:00');
  await press(page, '다음');
  await atHome(page, '12.25.');
  assert.deepEqual(await logIn(page), before);

  // 홈도 마찬가지다. 어제의 단추를 누르면 오늘의 홈이 먼저 보인다.
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '홈으로');
  await settled(page);
  await setTime(phone, '2026-12-26T08:00');
  await press(page, '이어 하기');
  await page.getByRole('button', { name: '오늘 시작' }).waitFor();
  await atHome(page, '12.26.');
});

test('쉬지 않고 04시를 넘기면 시작한 날로 이어 간다', LIMIT, async () => {
  const { phone, page } = await begin(five, '2026-12-25T03:50');
  await toAnswer(page);
  const at = await page.locator('.count').textContent();
  for (const time of ['04:20', '05:10']) {
    await setTime(phone, `2026-12-25T${time}`);
    await wake(page);
  }
  assert.equal(await where(page), 'review');
  assert.equal(await page.locator('.count').textContent(), at);
  await press(page, '다음');
  await page.waitForFunction((was) => document.querySelector('.count')?.textContent !== was, at);
  assert.deepEqual(await daysIn(page), [TODAY]);

  // 들여다보기만 한 것은 이어 한 것이 아니다.
  for (const time of ['06:40', '07:30']) {
    await setTime(phone, `2026-12-25T${time}`);
    await wake(page);
  }
  await atHome(page, '12.25.');
});

test('연습도 날이 바뀌면 닫고 홈으로 간다', LIMIT, async () => {
  const { phone, page } = await begin(nine);
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await page.getByRole('button', { name: /^연습 / }).tap();
  await page.getByRole('dialog').getByRole('button', { name: '시작' }).tap();
  await settled(page);
  await step(page);
  await setTime(phone, '2026-12-26T09:00');
  await wake(page);
  await atHome(page, '12.26.');
  assert.equal((await rowsIn(page, 'running')).some((r) => r.name === 'practice'), false);
});
