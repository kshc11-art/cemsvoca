// 하루의 흐름: 첫 실행부터 완료까지, 둘째 날의 복습, 판정과 날짜.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { finishDay, firstRun, lookAll, press, step, where } from './lib/learner.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const cardOf = async (page, itemId, dir = 'listen') => (await rowsIn(page, 'cards')).find((c) => c.itemId === itemId && c.dir === dir);

test('첫날 처음부터 완료까지, 둘째 날에는 어제 뜻을 연 표현이 복습에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await firstRun(page, 10);
  assert.equal((await rowsIn(page, 'settings'))[0].minutes, 10);
  assert.match(await page.locator('.tag-title').textContent(), /買飲料/);
  assert.match(await page.locator('.tag-foot').textContent(), /1일째.*처음 듣기/);
  await press(page, '오늘 시작');

  // 셋째 줄에서 '還是'의 뜻을 연다: 문형이 먼저 나오고 내일부터 복습 대상이 된다.
  let looked = false;
  const seen = await finishDay(page, {
    look: async (p) => {
      const word = p.getByRole('button', { name: '還是 뜻' });
      if (!(await word.count())) return;
      await word.tap();
      assert.match(await p.locator('.gloss').textContent(), /아니면.*내일부터 복습/);
      looked = true;
    },
  });
  assert.ok(looked);
  for (const name of ['listen', 'questions', 'lines', 'shadow', 'front', 'judge']) assert.ok(seen.includes(name), name);
  assert.equal(seen.filter((s) => s === 'lines').length, 5);
  assert.match(await page.locator('.receipt').textContent(), /새로 넣은 표현1/);
  assert.equal((await cardOf(page, 'zh:…還是…？:o1')).status, 'candidate');
  await press(page, '닫기');
  await page.getByRole('img', { name: '12.24. 완료' }).waitFor();
  assert.equal((await rowsIn(page, 'days'))[0].done, true);

  await setTime(phone, '2026-12-25T08:00');
  page = await reopen(phone, page);
  await page.getByText('12.25.').first().waitFor();
  assert.match(await page.locator('.home-sum').textContent(), /새 표현 1/);
  await press(page, '오늘 시작');
  assert.equal(await where(page), 'front');
  assert.equal(await page.locator('.words').count(), 0, '앞면에 글자가 없다');
  await press(page, '답 보기');
  assert.match(await page.locator('.due').textContent(), /…還是…？/);
});

test('몰랐던 표현을 누르면 날짜가 내일로 바뀌고 저장된다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await finishDay(page, { look: lookAll });
  await setTime(phone, '2026-12-25T08:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  await press(page, '답 보기');

  const row = page.locator('.due').first();
  const lemma = await row.locator('.due-lemma').textContent();
  const before = await row.locator('.due-date').textContent();
  assert.equal(before, '12.28.', '첫 알았음은 3일 뒤');
  await row.locator('.due-main').tap();
  assert.equal(await row.locator('.due-main').getAttribute('aria-pressed'), 'true');
  assert.match(await row.textContent(), /내일 다시12\.26\./);
  // 문장의 조각으로 눌러도 같은 표현이 바뀐다.
  await row.locator('.due-main').tap();
  assert.equal(await row.locator('.due-date').textContent(), before);
  await row.locator('.due-main').tap();
  const others = await page.locator('.due').count() - 1;
  await press(page, '다음');

  await page.waitForFunction(() => document.querySelector('.count')?.textContent.startsWith('2'));
  const judged = (await rowsIn(page, 'log')).filter((e) => e.src === 'review');
  assert.equal(judged.length, others + 1);
  const missed = judged.filter((e) => e.grade === 1);
  assert.equal(missed.length, 1);
  assert.equal((await cardOf(page, missed[0].itemId)).dueDay, TODAY + 2);
  assert.ok(missed[0].itemId.includes(lemma.trim()));
});

test('여기까지를 누르면 그날을 마치고, 더 하기로 이어 간다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await step(page);
  await press(page, '홈으로');
  await page.getByRole('button', { name: '이어 하기' }).waitFor();
  await press(page, '오늘은 여기까지');
  await page.getByRole('heading', { name: '오늘 완료' }).waitFor();
  await press(page, '더 하기');
  assert.equal(await where(page), 'questions');
  await press(page, '홈으로');
  await page.getByRole('button', { name: '이어 하기' }).waitFor();
});

test('한 대화를 마치고 같은 날 다음 대화를 시작하면 홈과 영수증에 둘 다 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 1 }));
  assert.equal(await page.locator('.tag-title').textContent(), '買飲料');
  assert.equal(await page.locator('.tag-also').textContent(), '第一次見面', '시간이 남으면 이어서 시작할 것');
  await press(page, '오늘 시작');
  await finishDay(page, { look: lookAll });
  const talks = page.locator('.entry', { hasText: '완료' });
  assert.deepEqual(await talks.locator('dt > span:first-child').allTextContents(), ['買飲料', '第一次見面']);
  assert.match(await talks.nth(0).textContent(), /다시 듣기/);
  assert.match(await talks.nth(1).textContent(), /처음 듣기/);
  await press(page, '닫기');
  assert.deepEqual([await page.locator('.tag-title').textContent(), await page.locator('.tag-also').textContent()], ['買飲料', '第一次見面']);
});
