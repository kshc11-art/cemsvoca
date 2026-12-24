// 소리: 한 번 누르면 나고, 음성이 없거나 종료 신호가 없어도 멈춰 있지 않는다. 녹음과 내 소리 듣기, 느리게 듣기.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { rowsIn, setTextSize } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { begin, english, newDeck } from './lib/library.mjs';
import { closeSheet, notebook, sheet } from './lib/notebook.mjs';
import { history, restore } from './lib/seed.mjs';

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
  await press(page, '다음');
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

test('다시 듣고 알았으면 겨우로 기록하고 날짜도 그에 맞춘다. 소리가 안 나서 다시 누른 것은 세지 않는다', LIMIT, async () => {
  const text = await history({ days: 1 });
  const first = async (voice, press2) => {
    const phone = await kit.phone({ voice });
    const page = await phone.open();
    await restore(page, text);
    await press(page, '오늘 시작');
    if (press2) await page.waitForTimeout(500);
    await press(page, '다시 듣기');
    await press(page, '답 보기');
    const date = await page.locator('.due-date').first().textContent();
    await press(page, '다음');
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

test('느리게: 소리를 다시 듣는 곳마다 있고 0.75배로 읽는다. 답을 열기 전에 누르면 겨우가 된다', LIMIT, async () => {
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
  assert.equal(await page.locator('.due-date').first().textContent(), '12.26.', '알았음이 겨우의 날짜');
  await slow();
  assert.deepEqual(await last(page), [text, 0.75]);
  await audit(page, '답');
  await press(page, '다음');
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
  assert.equal(await page.getByRole('button', { name: '느리게' }).count(), 0, '읽기의 앞면에는 소리가 없다');
  await press(page, '답 보기');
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
