// 하루의 흐름: 첫 실행부터 완료까지, 둘째 날의 복습, 판정과 날짜, 두 번 누름.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { finishDay, firstRun, lookAll, press, settled, step, where } from './lib/learner.mjs';
import { dayOf } from './lib/seed.mjs';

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

test('두 번 누름은 한 번만 반영되고 답을 건너뛰지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  const twice = async (locator) => {
    await settled(page);
    const box = await locator.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  };
  await twice(page.getByRole('button', { name: '오늘 시작' }));
  await page.locator('.frame-listen').waitFor();
  while ((await where(page)) !== 'lines') await step(page);
  await twice(page.getByRole('button', { name: '다음 줄' }));
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.count').textContent(), '2 / 5');
  while ((await where(page)) !== 'front') await step(page);
  await twice(page.getByRole('button', { name: '답 보기' }));
  await page.waitForTimeout(500);
  assert.equal(await where(page), 'judge', '답이 열린 채로 있다');
  await twice(page.getByRole('button', { name: /^됐음/ }));
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.count').textContent(), '2 / 2');
  const [progress] = await rowsIn(page, 'progress');
  assert.deepEqual(Object.values(progress.roles).map((r) => r.ok), [1]);
});

test('질문은 맞고 틀림을 보여 주고, 모두 맞힌 후 뜻을 열지 않으면 따라 말하기를 건너뛴다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await step(page);
  await page.locator('.question').waitFor();
  assert.equal(await page.getByRole('button', { name: '다음 질문' }).getAttribute('aria-disabled'), 'true');
  await page.locator('.option').nth(0).tap();
  assert.match(await page.locator('.option').nth(0).textContent(), /오답/);
  assert.match(await page.locator('.option').nth(1).textContent(), /정답/);
  await page.locator('.option').nth(1).tap({ force: true });
  assert.match(await page.locator('.option').nth(0).textContent(), /오답/, '처음 누른 것이 남는다');
  await press(page, '다음 질문');
  assert.ok((await finishDay(page)).includes('shadow'), '틀린 질문이 있으면 따라 말한다');

  const other = await kit.phone();
  const quick = await other.open();
  await firstRun(quick);
  await press(quick, '오늘 시작');
  assert.ok(!(await finishDay(quick)).includes('shadow'));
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
