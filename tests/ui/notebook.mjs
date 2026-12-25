// 표현장: 필터, 검색, 자세히, 복습에 넣고 빼기.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn } from './lib/harness.mjs';
import { firstRun, press } from './lib/learner.mjs';
import { allRows, card, closeSheet, notebook, numberIn, quick, rows, sheet, sheetGone } from './lib/notebook.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const nine = await history({ days: 9 });
async function begin(text) {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, text);
  return { phone, page };
}

test('첫날의 빈 표현장', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await notebook(page);
  await page.getByText('만난 표현 없음').waitFor();
  assert.equal(await page.locator('.frame-foot').count(), 0);
});

test('검색: 성조 없는 병음, 뜻, 결과의 수', LIMIT, async () => {
  const { page } = await begin(nine);
  await notebook(page);
  const box = page.getByRole('searchbox', { name: '검색' });
  await box.fill('haishi');
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length === 2);
  assert.match(await rows(page).last().textContent(), /還是/);
  await page.getByRole('button', { name: '연습 2' }).waitFor();
  await box.fill('버블티');
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length === 1);
  // 어디에도 없는 단어: 그 자리에서 넣는 길을 준다
  await box.fill('qvostik');
  await page.getByRole('heading', { name: '해당 표현 없음' }).waitFor();
  assert.deepEqual(await page.locator('.empty button').allInnerTexts(), ['뜻 적기', '나중에 AI에 묻기']);
  await press(page, '검색 지우기');
  assert.equal(await box.inputValue(), '');
  await allRows(page);
});

test('필터 둘을 켜고, 이름표로 하나씩 지우고, 빈 결과에서 모두 지운다', LIMIT, async () => {
  const { phone, page: first } = await begin(nine);
  let page = first;
  await notebook(page);
  await press(page, '필터');
  await sheet(page).getByRole('button', { name: '문형' }).tap();
  await sheet(page).getByRole('button', { name: '買飲料' }).tap();
  await sheet(page).getByRole('button', { name: '표현 2개 보기' }).tap();
  await sheetGone(page);
  assert.equal(await rows(page).count(), 2);
  const on = page.getByRole('group', { name: '켠 필터' });
  assert.match(await on.textContent(), /문형.*買飲料/);

  // 다시 열어도 마지막 필터가 남는다.
  page = await reopen(phone, page);
  await notebook(page);
  assert.equal(await rows(page).count(), 2);
  await page.getByRole('group', { name: '켠 필터' }).getByRole('button').last().tap();
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length > 2);

  await press(page, '필터');
  await sheet(page).getByRole('button', { name: '보류' }).tap();
  assert.equal(await sheet(page).getByRole('button', { name: '해당 표현 없음' }).getAttribute('aria-disabled'), 'true');
  await sheet(page).getByRole('button', { name: '지우기', exact: true }).tap();
  await sheet(page).getByRole('button', { name: '메모' }).tap();
  await closeSheet(page);
  await page.getByRole('searchbox', { name: '검색' }).fill('qvostik');
  await press(page, '필터 지우기');
  await allRows(page);
});

test('오늘 기한인 줄에는 뜻이 없고, 자세히를 열면 뜻을 본 것으로 남는다', LIMIT, async () => {
  const { page } = await begin(nine);
  await notebook(page);
  await quick(page, '오늘 기한').tap();
  const n = await numberIn(quick(page, '오늘 기한'));
  assert.ok(n > 0);
  assert.equal(await rows(page).count(), n);
  assert.equal(await page.locator('.nb-ko [data-learn]').count(), 0);
  assert.equal(await page.getByText('뜻 가림').count(), n);
  await rows(page).first().getByRole('button').tap();
  await sheet(page).getByText('오늘 다시 확인').waitFor();
  await page.waitForTimeout(100);
  assert.equal((await rowsIn(page, 'cards')).filter((c) => c.peekDay === TODAY).length > 0, true);
});

test('자세히: 북마크와 메모, 빼기, 다시 복습, 복습에 넣기', LIMIT, async () => {
  const { phone, page: first } = await begin(nine);
  let page = first;
  await notebook(page);
  await page.getByRole('searchbox', { name: '검색' }).fill('liushi');
  await rows(page).first().getByRole('button').tap();
  await sheet(page).getByRole('img', { name: /기억 곡선/ }).waitFor();
  assert.match(await sheet(page).textContent(), /\d+일\d+일/, '간격');
  await sheet(page).getByRole('button', { name: '북마크' }).tap();
  await sheet(page).getByRole('textbox', { name: '메모' }).fill('숫자 육십');
  await closeSheet(page);
  page = await reopen(phone, page);
  await notebook(page);
  assert.equal(await numberIn(quick(page, '북마크')), 1);
  await quick(page, '북마크').tap();
  await rows(page).first().getByRole('button').tap();
  assert.equal(await sheet(page).getByRole('textbox', { name: '메모' }).inputValue(), '숫자 육십');

  await sheet(page).getByRole('button', { name: '복습에서 빼기' }).tap();
  await sheet(page).getByText('직접 뺌').waitFor();
  await closeSheet(page);
  assert.match(await rows(page).first().textContent(), /보류/);
  assert.equal((await card(page, 'zh:六十:o1')).heldBy, 'user');
  await rows(page).first().getByRole('button').first().tap();
  await sheet(page).getByRole('button', { name: '다시 복습' }).tap();
  await sheet(page).getByText('12.25. 다시 확인').waitFor();
  await closeSheet(page);

  await quick(page, '전체').tap();
  await page.getByRole('searchbox', { name: '검색' }).fill('haishi');
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length === 2);
  await page.locator('.nb-row', { hasText: '복습 밖' }).getByRole('button').tap();
  await sheet(page).getByRole('button', { name: '복습에 넣기' }).tap();
  await sheet(page).getByText('내일부터 복습').waitFor();
  await closeSheet(page);
  assert.match(await page.locator('.nb-row', { hasText: '아니면(둘' }).textContent(), /대기/);
  assert.equal((await card(page, 'zh:還是:o1')).status, 'candidate');
});

test('200줄이 넘으면 보이는 줄만 그린다', LIMIT, async () => {
  const many = await history({ days: 5, edit: (s) => {
    const pack = structuredClone(s.packs[0]);
    pack.id = 'zh.d.big-0001';
    pack.items = Array.from({ length: 600 }, (_, i) => ({ ...pack.items[4], id: `zh:字${String(i).padStart(3, '0')}:o1`, lemma: '字', read: 'zì', ko: `글자 ${i}` }));
    s.packs.push(pack);
    s.progress.push({ ...structuredClone(s.progress[0]), packId: pack.id, status: 'done' });
  } });
  const { page } = await begin(many);
  await notebook(page);
  assert.ok(await numberIn(quick(page, '전체')) > 600);
  assert.ok(await rows(page).count() < 60);
  await page.locator('.frame-main').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.getByText('글자 599').waitFor();
  assert.ok(await rows(page).count() < 60);
});

test('놓친 표현: 뜻을 봤지만 2주 동안 복습에 오지 못한 것을 모아 보고, 하나씩 또는 한 번에 되돌린다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  const lost = ['zh:你好:o1', 'zh:請問:o1', 'zh:喝:o1'];
  await restore(page, await history({ days: 2, edit: (s) => {
    s.cards = s.cards.filter((c) => !lost.includes(c.itemId));
    s.marks = lost.map((itemId) => ({ itemId, at: 1, lost: [{ day: dayOf('2026-12-23'), dir: 'listen', ref: 'zh.d.orig-0001/L1' }] }));
  } }));
  await notebook(page);
  await quick(page, '놓친 표현').tap();
  assert.equal(await numberIn(quick(page, '놓친 표현')), 3);
  assert.equal(await rows(page).count(), 3);
  await audit(page, '놓친 표현');
  await page.getByRole('button', { name: '你好 되돌리기' }).tap();
  assert.equal(await rows(page).count(), 2);
  await press(page, '모두 되돌리기 2');
  await page.getByRole('heading', { name: '해당 표현 없음' }).waitFor();
  await press(page, '필터 지우기');
  for (const word of ['你好', '請問', '喝']) assert.equal(await page.locator('.nb-row', { hasText: word }).first().locator('.nb-when').textContent(), '대기');
  assert.equal(await quick(page, '놓친 표현').count(), 0);
});
