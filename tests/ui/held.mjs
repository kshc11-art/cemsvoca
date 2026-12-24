// 보류: '몰랐음'이 이어져 쉬어 가는 표현을 날짜 대신 보류로 보이고, 따로 세고, 다시 복습으로 되돌린다. 막힘이 하는 일도 그대로 보인다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { rowsIn } from './lib/harness.mjs';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const key = (c) => `${c.itemId}|${c.dir}`;
const suspended = async (page) => (await rowsIn(page, 'cards')).filter((c) => c.status === 'suspended');
const quick = (page, name) => page.getByRole('group', { name: '빠른 필터' }).getByRole('button', { name: new RegExp(`^${name}`) });
const entry = (page, name) => page.locator('.entry', { hasText: name });
async function begin(text) {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, text);
  return page;
}
/** 듣기 카드가 모두 세 번 이어 틀렸고 오늘이 기한인 날 */
const third = await history({ days: 5, edit: (s) => { for (const c of s.cards) if (c.status === 'active' && c.dir === 'listen') Object.assign(c, { dueDay: TODAY, lapses: 3 }); } });

test('네 번째 몰랐음은 날짜 대신 보류로 보이고, 영수증은 따로 세고, 표현장에서 되돌린다', LIMIT, async () => {
  const page = await begin(third);
  assert.equal(await page.locator('.home-sum').count(), 1);
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'review') await step(page);
  await settled(page);
  const row = page.locator('.due').first();
  const lemma = (await row.locator('.due-lemma').textContent()).trim();
  assert.match(await row.textContent(), /다음 기한/);
  await row.locator('.due-main').tap();
  assert.match(await row.locator('.due-day').textContent(), /^보류$/);
  await audit(page, '보류가 될 답');
  await press(page, '다음');
  await page.waitForFunction(() => document.querySelector('.count'));
  assert.equal((await suspended(page)).length, 1);

  await settled(page);
  await press(page, '홈으로');
  await press(page, '오늘은 여기까지');
  await page.locator('.receipt').waitFor();
  assert.match(await entry(page, '내일 다시 볼 표현').textContent(), /0$/);
  assert.match(await entry(page, '보류한 표현').textContent(), new RegExp(`${lemma.replace(/[…？]/g, '.')}.*1$`));
  await audit(page, '보류가 있는 영수증');
  await settled(page);
  await press(page, '닫기');

  await page.getByRole('button', { name: /^표현장/ }).tap();
  await settled(page);
  await quick(page, '보류 1').tap();
  assert.equal(await page.locator('.nb-row').count(), 1);
  assert.equal(await page.getByRole('button', { name: /^연습/ }).count(), 0, '보류만 있으면 연습할 것이 없다');
  await audit(page, '보류 필터');
  await page.getByRole('button', { name: `${lemma} 다시 복습` }).tap();
  await page.getByRole('heading', { name: '해당 표현 없음' }).waitFor();
  assert.equal((await suspended(page)).length, 0);
  await quick(page, '전체').tap();
  assert.equal(await quick(page, '보류').count(), 0, '보류가 없으면 필터도 없다');
  await page.getByRole('searchbox').fill(lemma);
  await page.locator('.nb-row', { hasText: '12.25.' }).first().waitFor();
});

test('연습에서도 기한이 된 표현의 네 번째 몰랐음은 보류이고 완료에서 따로 센다', LIMIT, async () => {
  const page = await begin(third);
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await settled(page);
  await quick(page, '오늘 기한').tap();
  await page.getByRole('button', { name: /^연습 / }).tap();
  await page.getByRole('dialog').getByRole('button', { name: '시작' }).tap();
  await settled(page);
  while ((await where(page)) !== 'review') { await step(page); await settled(page); }
  await page.locator('.due-main').first().tap();
  assert.match(await page.locator('.due-day').first().textContent(), /^보류$/);
  await press(page, '다음');
  await settled(page);
  await press(page, '연습 그만');
  await page.getByRole('heading', { name: '연습 완료' }).waitFor();
  assert.match(await entry(page, '내일 다시 볼 표현').textContent(), /0$/);
  assert.match(await entry(page, '보류한 표현').textContent(), /1$/);
});

test('말하기의 몰랐음 단추도 보류가 되면 보류로 보인다', LIMIT, async () => {
  const page = await begin(await history({ days: 6, edit: (s) => {
    for (const c of s.cards) if (c.status === 'active') Object.assign(c, c.dir === 'produce' ? { dueDay: TODAY, lapses: 3 } : { dueDay: TODAY + 9 });
  } }));
  await press(page, '오늘 시작');
  while (!(await page.locator('.spoken:not([data-open])').count())) await step(page);
  await settled(page);
  await press(page, '답 보기');
  assert.deepEqual(await page.locator('.results-row .result-when').first().allTextContents(), ['보류']);
});

/** 문형과 굳은 표현의 말하기 카드를 가진 날. how: 카드의 상태 */
const lesson = (days, how) => history({ days, edit: (s) => {
  const pack = s.packs.find((p) => s.progress.some((x) => x.packId === p.id && x.status === 'active')) ?? s.packs[0];
  for (const it of pack.items) {
    if (it.kind === 'word') continue;
    s.cards = s.cards.filter((c) => c.itemId !== it.id || c.dir !== 'produce');
    s.cards.push({ itemId: it.id, dir: 'produce', evidenceAt: [TODAY - 5], srcRef: `${pack.id}/${pack.lines.find((l) => l.spans.some((sp) => sp.item === it.id)).id}`, s: 3, d: 5, lastDay: TODAY - 3, lastGrade: 1, reps: 4, lapses: 4, shown: {}, dueDay: TODAY + 5, ...how });
  }
} });
async function toLesson(page, name) {
  await press(page, '오늘 시작');
  for (let i = 0; i < 60; i++) {
    await settled(page);
    if (await page.locator('.step-name', { hasText: name }).count()) return;
    await step(page);
  }
  throw new Error(`${name} 없음`);
}
const stuck = (page) => page.locator('.results-row button').first();

for (const [name, how] of [['보류한', { status: 'suspended', heldBy: 'misses', heldDay: TODAY - 3 }], ['복습 중인', { status: 'active' }]]) {
  test(`${name} 표현에서 막히면 보이는 대로 내일 다시 나온다`, LIMIT, async () => {
    const page = await begin(await lesson(1, how));
    await toLesson(page, '역할 말하기');
    await press(page, '답 보기');
    await settled(page);
    assert.match(await stuck(page).textContent(), /^막힘내일 다시$/);
    const before = new Map((await rowsIn(page, 'cards')).map((c) => [key(c), JSON.stringify(c)]));
    await stuck(page).tap();
    await settled(page);
    const changed = (await rowsIn(page, 'cards')).filter((c) => before.get(key(c)) !== JSON.stringify(c));
    assert.ok(changed.length > 0);
    for (const c of changed) assert.deepEqual([c.status, Math.min(c.dueDay, c.checkDay ?? Infinity)], ['active', TODAY + 1]);

    while (!(await page.locator('.step-name', { hasText: '새 상황' }).count())) { await step(page); await settled(page); }
    await press(page, '답 보기');
    await settled(page);
    assert.match(await stuck(page).textContent(), /^막힘내일$/);
  });
}

test('내일 기한은 연습 후에도 내일 물을 표현의 수와 같다', LIMIT, async () => {
  // 두 방향이 함께 내일 기한인 표현과, 쉬다가 내일 돌아오는 표현도 하나로 센다.
  const page = await begin(await history({ days: 9, miss: 0.3, edit: (s) => {
    const both = new Set(s.cards.filter((c) => c.dir === 'produce' && c.status === 'active').map((c) => c.itemId));
    for (const c of s.cards) if (both.has(c.itemId) && c.status === 'active') c.dueDay = TODAY + 1;
    const rest = s.cards.find((c) => c.status === 'active' && !both.has(c.itemId));
    Object.assign(rest, { status: 'suspended', heldBy: 'misses', heldDay: TODAY - 13, lapses: 4 });
  } }));
  const said = async () => Number(/내일 기한 (\d+)/.exec(await page.locator('.home-sum').textContent())?.[1] ?? 0);
  const real = async () => new Set((await rowsIn(page, 'cards')).filter((c) => (c.status === 'active' && Math.min(c.dueDay, c.checkDay ?? Infinity) <= TODAY + 1) || (c.heldBy === 'misses' && c.heldDay <= TODAY - 13)).map((c) => c.itemId)).size;
  await press(page, '오늘 시작');
  await finishDay(page);
  await settled(page);
  await press(page, '닫기');
  await page.getByText('내일 기한').waitFor();
  assert.equal(await said(), await real());
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await page.getByRole('button', { name: /^연습 / }).tap();
  await page.getByRole('dialog').getByRole('button', { name: '시작' }).tap();
  for (let i = 0; i < 6; i++) {
    await settled(page);
    if (await page.locator('.receipt').count()) break;
    if ((await where(page)) === 'review') for (const m of await page.locator('.due-main').all()) await m.tap();
    await step(page, { judge: 0 });
  }
  await settled(page);
  if (!(await page.locator('.receipt').count())) await press(page, '연습 그만');
  await settled(page);
  await press(page, '닫기');
  await settled(page);
  await press(page, '홈으로');
  assert.equal(await said(), await real());
});
