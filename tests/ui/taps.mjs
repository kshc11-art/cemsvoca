// 누름의 자잘한 규칙: 두 번 누름, 질문의 답, 문장 신고.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, use } from './lib/day.mjs';
import { rowsIn } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');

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

test('복습 도중에 여기까지를 누른 날은 이어 할 수 있고, 그동안 연습은 시작하지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 4 }));
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '홈으로');
  await press(page, '오늘은 여기까지');
  await page.getByRole('heading', { name: '오늘 여기까지' }).waitFor();
  await settled(page);
  await press(page, '닫기');
  await page.getByRole('button', { name: '이어 하기' }).waitFor();
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await press(page, '오늘 학습 이어 하기');
  await settled(page);
  assert.equal(await page.locator('.receipt').count(), 0);
  assert.notEqual(await where(page), 'done');
  await finishDay(page);
  assert.equal((await rowsIn(page, 'days')).find((r) => r.day === TODAY).done, true);
});

test('신고한 문장은 다시 나오지 않고, 그 화면의 판정은 남지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await press(page, '오늘 시작');
  await settled(page);
  if (await page.locator('.wave').count()) await press(page, '답 보기');
  await press(page, '문장 제외');
  await press(page, '취소');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal((await rowsIn(page, 'flags')).length, 0);
  await press(page, '문장 제외');
  await page.getByRole('alertdialog').getByRole('button', { name: '제외', exact: true }).tap();
  await page.waitForFunction(() => document.querySelector('.count')?.textContent.startsWith('2'));
  const [flag] = await rowsIn(page, 'flags');
  const today = (await rowsIn(page, 'log')).filter((e) => e.day === TODAY);
  assert.deepEqual(today, []);
  await finishDay(page);
  assert.ok((await rowsIn(page, 'log')).filter((e) => e.day === TODAY).every((e) => e.sentenceRef !== flag.sentenceRef));
});
