// 보류: '몰랐음'이 이어져 쉬어 가는 표현을 날짜 대신 보류로 보이고, 따로 세고, 다시 복습으로 되돌린다. 막힘이 하는 일도 그대로 보인다. 문장을 제외해 쓸 문장이 없는 표현은 보류와 나누어 보인다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { begin as beginWith, deckSheet, english, fact, inSheet, newDeck } from './lib/library.mjs';
import { closeSheet, notebook, quick, sheet } from './lib/notebook.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const key = (c) => `${c.itemId}|${c.dir}`;
const suspended = async (page) => (await rowsIn(page, 'cards')).filter((c) => c.status === 'suspended');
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
  // 스스로 돌아올 날은 자세히에 있다: 14일 후
  await page.locator('.nb-row > button').first().tap();
  await page.getByRole('dialog').getByText('자주 틀려 보류 · 1.7. 다시').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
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

test('문장 제외: 하나뿐인 문장을 빼면 쓸 문장 없음이고, 자세히에서 되돌리면 다시 묻는다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await beginWith(page, english());
  await newDeck(page);
  await sheet(page).getByRole('switch', { name: '중국어 대화' }).tap();
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await settled(page);
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await finishDay(page);
  const morning = async (date) => { await setTime(phone, `${date}T09:00`); page = await reopen(phone, page); await page.locator('.home-date').waitFor(); };
  await morning('2026-12-25');
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await settled(page);
  await press(page, '문장 제외');
  await page.getByRole('alertdialog').getByText('이번 판정은 기록 안 함 · 자세히에서 되돌리기').waitFor();
  await page.getByRole('alertdialog').getByRole('button', { name: '제외' }).tap();
  await page.getByRole('heading', { name: '오늘 완료' }).waitFor();
  await settled(page);
  await press(page, '닫기');

  const status = page.locator('.nb-row', { hasText: 'give up' }).locator('.nb-when');
  await notebook(page);
  assert.equal(await status.textContent(), '쓸 문장 없음');
  assert.equal(await page.getByRole('button', { name: /다시 복습$/ }).count(), 0);
  await page.locator('.nb-row > button', { hasText: 'give up' }).tap();
  await sheet(page).getByRole('heading', { name: '쓸 문장 없음' }).waitFor();
  for (const useless of ['다시 복습', '복습에서 빼기', '복습에 넣기']) assert.equal(await inSheet(page, useless).count(), 0, useless);
  assert.equal(await sheet(page).getByText(/직접 뺌|자주 틀려/).count(), 0);
  await sheet(page).getByRole('heading', { name: '제외한 문장' }).waitFor();
  await audit(page, '제외한 문장이 있는 자세히');
  await closeSheet(page);
  await press(page, '홈으로');
  await deckSheet(page);
  assert.equal(await fact(sheet(page), '쓸 문장 없음').textContent(), '1');
  assert.equal(await fact(sheet(page), '대기').count(), 0);
  await closeSheet(page);

  await notebook(page);
  await page.locator('.nb-row > button', { hasText: 'give up' }).tap();
  await inSheet(page, '되돌리기').tap();
  await sheet(page).getByRole('heading', { name: '복습 대기' }).waitFor();
  assert.equal(await sheet(page).getByRole('heading', { name: '제외한 문장' }).count(), 0);
  await closeSheet(page);
  assert.equal(await status.textContent(), '대기');
  await morning('2026-12-26');
  await press(page, '오늘 시작');
  await settled(page);
  assert.match(await page.locator('.words .vh').textContent(), /give up/);
});
