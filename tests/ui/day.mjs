// 하루의 흐름: 첫 실행부터 완료까지, 둘째 날의 복습, 판정과 날짜.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { finishDay, firstRun, lookAll, press, settled, step, where } from './lib/learner.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const cardOf = async (page, itemId, dir = 'listen') => (await rowsIn(page, 'cards')).find((c) => c.itemId === itemId && c.dir === dir);

test('첫날 처음부터 완료까지, 둘째 날에는 어제 뜻을 연 표현이 복습에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await firstRun(page, 10);
  assert.equal((await rowsIn(page, 'settings'))[0].minutes, 10);
  assert.match(await page.locator('.today').textContent(), /중국어 대화買飲料 · 처음 듣기/);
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
  assert.match(await page.locator('.today').textContent(), /복습.*대기 1/);
  await press(page, '오늘 시작');
  assert.equal(await where(page), 'front');
  assert.equal(await page.locator('.words').count(), 0, '앞면에 글자가 없다');
  await press(page, '답 보기');
  assert.match(await page.locator('.due').textContent(), /…還是…？/);
});

test('문장 화면의 말의 세 모습: 한 번 누르면 몰랐음, 두 번 누르면 어려움, 세 번 누르면 처음으로. 둘째 답이 눈에 보이고, 눌러도 아무 줄도 움직이지 않는다', LIMIT, async () => {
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
  assert.equal(await row.locator('.due-label').textContent(), '알았음');
  const places = () => page.evaluate(() => [...document.querySelectorAll('.words .word, .due, .frame-foot button')].map((el) => { const b = el.getBoundingClientRect(); return [b.top, b.height].map(Math.round).join(); }));
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState === 'finished'));
  const still = await places();
  const picks = () => row.locator('.due-pick').evaluateAll((list) => list.map((b) => `${b.textContent} ${b.getAttribute('aria-pressed')}`));
  const mark = page.locator('.word:is([data-state="missed"], [data-state="hard"])');
  await row.locator('.due-main').tap();
  assert.equal(await row.locator('.due-main').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await picks(), ['몰랐음내일 true', '어려움12.27. false'], '누르면 둘째 답이 옆에 나온다');
  assert.equal(await mark.first().getAttribute('data-state'), 'missed');
  await page.locator('.about').getByText(lemma.trim(), { exact: true }).waitFor();
  assert.deepEqual(await places(), still);
  // 같은 자리를 또 누르거나 어려움을 누르면 어려움이다. 문장의 조각으로 눌러도 같다
  await row.locator('.due-pick').first().tap();
  assert.deepEqual(await picks(), ['몰랐음내일 false', '어려움12.27. true']);
  assert.equal(await mark.first().getAttribute('data-state'), 'hard');
  assert.deepEqual(await places(), still);
  await mark.first().tap();
  assert.equal(await row.locator('.due-date').textContent(), before);
  assert.equal(await mark.count(), 0);
  await row.locator('.due-main').tap();
  const second = page.locator('.due').nth(1);
  const other = await second.locator('.due-lemma').textContent();
  await second.locator('.due-main').tap();
  await second.locator('.due-pick', { hasText: '어려움' }).tap();
  await page.locator('.about').getByText(other.trim(), { exact: true }).waitFor();
  assert.deepEqual(await places(), still, '다른 말을 눌러도 줄도 [다음]도 제자리다');
  const others = await page.locator('.due').count() - 1;
  await press(page, '다음');

  await page.waitForFunction(() => document.querySelector('.count')?.textContent.startsWith('2'));
  const judged = (await rowsIn(page, 'log')).filter((e) => e.src === 'review');
  assert.equal(judged.length, others + 1);
  const missed = judged.filter((e) => e.grade === 1);
  assert.equal(missed.length, 1);
  assert.equal((await cardOf(page, missed[0].itemId)).dueDay, TODAY + 2);
  assert.ok(missed[0].itemId.includes(lemma.trim()));
  const hard = judged.filter((e) => e.grade === 2);
  assert.deepEqual([hard.length, hard[0].how, missed[0].how], [1, 'twice', 'tap']);
  assert.ok(hard[0].itemId.includes(other.trim()));
});

for (const [name, height] of [['375x812', 812], ['낮은 화면', 600]]) test(`쓰임이 긴 말과 짧은 말을 번갈아 눌러도 줄도 [다음]도 움직이지 않는다: ${name}`, LIMIT, async () => {
  const phone = await kit.phone({ viewport: { width: 375, height }, screen: { width: 375, height } });
  let page = await phone.open();
  await restore(page, await history({ days: 6, inOrder: true, edit: (s) => { const today = Math.max(...s.days.map((d) => d.day)) + 1; for (const c of s.cards) if (c.status === 'active') c.dueDay = today; } }));
  await press(page, '오늘 시작');
  await press(page, '홈으로');
  // 대화의 말에는 칸이 없으므로, 첫 화면의 두 말에 지어 넣는다
  const running = (await rowsIn(page, 'running')).find((r) => r.name === 'day');
  const [long, short] = running.state.screens[0].targets.map((key) => running.state.items[running.state.cards[key].itemId]);
  long.extra = { colloc: '一位客人、兩位老師', syn: '名', ant: '沒有', measure: '個' };
  short.extra = { colloc: '在內用餐' };
  await page.evaluate((row) => new Promise((resolve, reject) => { const open = indexedDB.open('cems'); open.onerror = reject; open.onsuccess = () => { const tx = open.result.transaction('running', 'readwrite'); tx.objectStore('running').put(row); tx.oncomplete = () => { open.result.close(); resolve(); }; }; }), running);
  page = await reopen(phone, page);
  await press(page, '이어 하기');
  await press(page, '답 보기');
  await settled(page);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState === 'finished'));
  const row = (item) => page.locator('.due', { hasText: item.lemma }).locator('.due-main');
  await row(long).tap();
  assert.equal(await page.locator('.about .use-line').count(), 3);
  await audit(page, '말을 누른 답 화면');
  // 쓰임을 보려고 끝까지 내린 자리에서 다른 말을 누른다
  await page.locator('.frame-main').evaluate((el) => el.scrollTo(0, 1e5));
  const places = () => page.evaluate(() => [document.querySelector('.frame-main').scrollTop, ...[...document.querySelectorAll('.due, .frame-foot button')].map((el) => el.getBoundingClientRect().top)].map(Math.round));
  const still = await places();
  const next = () => page.evaluate((name) => [...document.querySelectorAll('.word')].find((el) => el.textContent.includes(name)).click(), short.lemma);
  await next();
  assert.deepEqual([await page.locator('.about .use-line').count(), await places()], [1, still]);
  await next();
  await next();
  assert.deepEqual([await page.locator('.about').count(), await places()], [0, still], '누른 것을 거두어도 그대로다');
  await row(long).evaluate((el) => el.click());
  await row(long).evaluate((el) => el.click());
  if (process.env.SHOTS && height > 700) { await page.locator('.frame-main').evaluate((el) => el.scrollTo(0, 0)); await row(short).tap(); await row(long).tap(); await row(long).tap(); await page.waitForTimeout(200); await page.screenshot({ path: `${process.env.SHOTS}/두 말.png` }); }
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
  await page.locator('.today').getByText('買飲料', { exact: true }).waitFor();
  await press(page, '오늘 시작');
  await finishDay(page, { look: lookAll });
  const talks = page.locator('.entry', { hasText: '완료' });
  assert.deepEqual(await talks.locator('dt > span:first-child').allTextContents(), ['買飲料', '第一次見面']);
  assert.match(await talks.nth(0).textContent(), /다시 듣기/);
  assert.match(await talks.nth(1).textContent(), /처음 듣기/);
  await press(page, '닫기');
  await page.locator('.today').getByText('買飲料, 第一次見面').waitFor();
});
