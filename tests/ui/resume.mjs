// 도중에 닫힘: 어느 단계에서 닫아도 같은 단계에서 이어지고 두 번 반영되지 않는다. 통신이 없어도 하루를 마친다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, reopen, use, wake } from './lib/day.mjs';
import { rowsIn, setTime, waitForOffline } from './lib/harness.mjs';
import { finishDay, firstRun, press, step, where } from './lib/learner.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();

test('단계마다 닫았다 다시 열어도 그 단계에서 이어지고 기록이 겹치지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  const stops = [];
  for (let i = 0; i < 40; i++) {
    const at = await where(page);
    if (at === 'done') break;
    // 끝의 성조에서는 하루를 이미 마쳤다: 닫으면 이어 할 것이 없다
    if (at === 'tones') {
      page = await reopen(phone, page);
      await page.locator('.home-date').waitFor();
      assert.equal(await page.getByRole('button', { name: '이어 하기', exact: true }).count(), 0);
      assert.equal((await rowsIn(page, 'days')).at(-1).done, true);
      break;
    }
    // 종류가 바뀔 때마다 한 번씩 닫는다. 답을 연 화면은 앞면으로 돌아온다.
    if (stops.at(-1) !== at && at !== 'judge') {
      const count = await page.locator('.count').first().textContent().catch(() => null);
      page = await reopen(phone, page);
      await press(page, '이어 하기');
      assert.equal(await where(page), at);
      if (count) assert.equal(await page.locator('.count').first().textContent(), count);
      stops.push(at);
    }
    await step(page, { wrong: true, look: async (p) => { await p.locator('.turn-now button.word').first().tap(); }, judge: 0 });
   
  }
  assert.deepEqual([...new Set(stops)], ['listen', 'questions', 'lines', 'shadow', 'front']);
  const [progress] = await rowsIn(page, 'progress');
  assert.equal(progress.lookups, 5, '줄마다 첫 조각 하나');
  assert.deepEqual(Object.values(progress.roles), [{ day: progress.startedDay, ok: 0, stuck: 2 }]);
  const cards = await rowsIn(page, 'cards');
  assert.equal(new Set(cards.map((c) => `${c.itemId}|${c.dir}`)).size, cards.length);
});

test('복습 도중에 닫아도 이미 한 판정은 한 번만 남는다', LIMIT, async () => {
  const text = await history({ days: 6 });
  const phone = await kit.phone();
  let page = await phone.open();
  await restore(page, text);
  await press(page, '오늘 시작');
  const total = Number((await page.locator('.count').textContent()).split('/')[1]);
  for (let i = 0; i < 3; i++) {
    await step(page);
   
    if ((await where(page)) !== 'front') await step(page);
    const before = await page.locator('.count').textContent();
    page = await reopen(phone, page);
    await press(page, '이어 하기');
    assert.equal(await page.locator('.count').textContent(), before);
  }
  await finishDay(page);
  const today = (await rowsIn(page, 'log')).filter((e) => e.src === 'review');
  const last = Math.max(...today.map((e) => e.day));
  const ids = today.filter((e) => e.day === last).map((e) => `${e.itemId}|${e.dir}`);
  assert.equal(new Set(ids).size, ids.length, '한 표현은 하루 한 번');
  const record = (await rowsIn(page, 'days')).find((r) => r.day === last);
  assert.equal(record.screens, total);
  assert.equal(record.reviewed, ids.length);
});

test('설치한 뒤에는 통신 없이 하루를 마치고 다음 날도 시작한다', LIMIT, async () => {
  kit.site.cache = 'no-store';
  const phone = await kit.phone();
  let page = await phone.open();
  await waitForOffline(page);
  kit.site.online = false;
  page = await reopen(phone, page);
  await firstRun(page);
  await press(page, '오늘 시작');
  await finishDay(page, { look: async (p) => { await p.locator('.turn-now button.word').first().tap(); } });
  await press(page, '닫기');
  await setTime(phone, '2026-12-25T08:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  assert.equal(await where(page), 'front');
  // 화면에 쓰인 배우는 글자는 모두 저장된 글꼴 조각에 있다.
  const fonts = await page.evaluate(() => document.fonts.load("700 40px 'LXGW WenKai TC'", '客運買飲料').then((f) => f.length, () => 0));
  assert.ok(fonts > 0);
  phone.errors.length = 0; // 통신을 끊어 남는 연결 오류
});

test('04시가 지나면 열어 둔 어제의 하루는 닫히고 새 하루를 시작한다', LIMIT, async () => {
  const phone = await kit.phone({ time: '2026-12-25T03:50' });
  let page = await phone.open();
  await firstRun(page);
  await page.getByText('12.24.').first().waitFor();
  await press(page, '오늘 시작');
  await step(page);
  await page.locator('.question').waitFor();

  // 하는 도중에 04시를 넘기면 시작한 날로 이어 간다.
  await setTime(phone, '2026-12-25T04:10');
  await step(page);
 
  assert.deepEqual((await rowsIn(page, 'days')).length, 1);

  page = await reopen(phone, page);
  await page.getByText('12.25.').first().waitFor();
  await page.getByRole('button', { name: '오늘 시작' }).waitFor();
  assert.equal(await page.getByRole('button', { name: '이어 하기' }).count(), 0);
  assert.equal((await rowsIn(page, 'running')).some((r) => r.name === 'day'), false);
  await press(page, '오늘 시작');
  assert.equal(await where(page), 'listen', '마치지 못한 단계부터');
  const days = await rowsIn(page, 'days');
  assert.equal(days.length, 2);
  assert.equal(days[1].day - days[0].day, 1);
});

test('홈을 켜 둔 채 날이 바뀌면 오늘로 다시 그린다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await press(page, '홈으로');
  await setTime(phone, '2026-12-26T07:00');
  await wake(page);
  await page.getByText('12.26.').first().waitFor();
  await page.getByRole('button', { name: '오늘 시작' }).waitFor();
});
