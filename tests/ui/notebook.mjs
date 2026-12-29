// 표현장: 필터, 검색, 자세히, 복습에 넣고 빼기.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { firstRun, press, settled } from './lib/learner.mjs';
import { learning } from './lib/library.mjs';
import { allRows, card, closeSheet, fixGone, notebook, numberIn, openFix, quick, rows, sheet, sheetGone, topSheet } from './lib/notebook.mjs';
import { entry } from '../store/lib.ts';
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

const open = async (page, text) => { await page.locator('.nb-row > button', { hasText: text }).first().tap(); await sheet(page).getByRole('button', { name: '고치기' }).first().waitFor(); await settled(page); };
const find = (page, text) => page.getByRole('searchbox', { name: '검색' }).fill(text);
const markOf = async (page, id) => (await rowsIn(page, 'marks')).find((m) => m.itemId === id) ?? {};
/** 글자가 같은 말: 뜻이 다른 영어 둘, 읽기가 다른 중국어 둘과 같은 하나 */
const SAME = [
  entry('appointment', { sense: 2, ko: '약속, 임명', ex: [{ text: 'Her appointment as head coach surprised us.', ko: '그녀가 수석 코치로 임명되어 놀랐다.' }] }),
  entry('長', { lang: 'zh-TW', sheet: 'hsk', read: 'cháng', ko: '길다', ex: [{ text: '這條圍巾太長了。', ko: '이 목도리는 너무 길다.' }] }),
  entry('長', { sense: 2, lang: 'zh-TW', sheet: 'hsk', read: 'zhǎng', ko: '자라다', ex: [{ text: '那棵樹長得很快。', ko: '저 나무는 빨리 자란다.' }] }),
  entry('長', { sense: 3, lang: 'zh-TW', sheet: 'hsk', read: 'cháng', ko: '오래다', ex: [{ text: '他等了很長時間。', ko: '그는 오래 기다렸다.' }] }),
];

test('태그: 누르면 저장된다. 미리 정한 것, 직접 적은 것, 떼기. 자세히와 고치기에 함께 보인다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page);
  await notebook(page);
  await open(page, 'appointment');
  await sheet(page).getByRole('button', { name: '태그 달기' }).tap();
  const tags = topSheet(page);
  await tags.getByRole('button', { name: /^시험전/ }).tap();
  await tags.getByLabel('새 태그').fill('출장');
  await tags.getByRole('button', { name: '달기' }).tap();
  await tags.getByRole('button', { name: /^출장/, pressed: true }).waitFor();
  const { id } = (await rowsIn(page, 'items')).find((it) => it.lemma === 'appointment');
  await soon(async () => assert.deepEqual((await markOf(page, id)).tags, ['시험전', '출장']));
  await tags.getByRole('button', { name: /^시험전/ }).tap();
  await soon(async () => assert.deepEqual((await markOf(page, id)).tags, ['출장']));
  await audit(page, '태그');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/태그.png` });
  await page.keyboard.press('Escape');
  await sheet(page).getByRole('button', { name: '태그 출장' }).waitFor();
  await settled(page);
  await openFix(page, sheet(page));
  await topSheet(page).getByRole('button', { name: '태그 출장' }).waitFor();
});

test('기록 지우고 새로: 한 번 묻고, 카드는 기억 없는 대기가 되며 단어와 예문은 남는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page);
  await notebook(page);
  await open(page, '雨傘');
  await sheet(page).getByRole('button', { name: '기록 지우고 새로' }).tap();
  await page.getByRole('alertdialog').getByText('복습 3번의 기억 지움').waitFor();
  await page.getByRole('alertdialog').getByRole('button', { name: '새로', exact: true }).tap();
  const { id } = (await rowsIn(page, 'items')).find((it) => it.lemma === '雨傘');
  await soon(async () => { const k = await card(page, id); assert.deepEqual([k.status, k.reps, k.s ?? null], ['candidate', 0, null]); });
  await sheet(page).getByRole('heading', { name: '대기' }).waitFor();
  assert.equal(await sheet(page).getByRole('button', { name: '기록 지우고 새로' }).count(), 0);
  await sheet(page).getByText('外面下雨').waitFor();
  // 고친 분류와 태그, 지운 말은 고친 것의 목록에도 있고 거기서 되살린다
  await sheet(page).getByRole('button', { name: '태그 달기' }).tap();
  await topSheet(page).getByRole('button', { name: /^회화/ }).tap();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1);
  await sheet(page).getByRole('button', { name: '단어 지우기' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: '지우기', exact: true }).tap();
  await sheetGone(page);
  await press(page, '홈으로');
  await press(page, '설정');
  await settled(page);
  await page.getByRole('button', { name: /^고친 것 보기/ }).tap();
  await page.getByRole('heading', { name: '고친 것' }).waitFor();
  await page.locator('.fixes > li', { hasText: '태그' }).getByText('회화').waitFor();
  await audit(page, '고친 것');
  await page.locator('.fixes > li', { hasText: '지운 단어' }).getByRole('button', { name: '되살리기' }).tap();
  await page.locator('.fixes > li', { hasText: '지운 단어' }).getByText('되살림').waitFor();
  await soon(async () => assert.equal((await markOf(page, id)).off, undefined));
});

test('같은 단어 합치기(영어와 중국어): 읽기가 다른 말은 꺼진 채 나오고, 뜻을 함께 가져가며, 자세히에서 푼다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page, (lemma, today) => (lemma === '長' ? { reps: 5, dueDay: today + 4 } : {}), undefined, SAME);
  await notebook(page);
  await open(page, '길다');
  await sheet(page).getByRole('button', { name: '같은 단어 합치기 3' }).tap();
  const merge = topSheet(page);
  const one = (ko) => merge.locator('.merge-cards > li', { hasText: ko });
  await settled(page);
  await audit(page, '합치기');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/합치기.png` });
  // 남길 것을 바꾸면 읽기가 같은 쪽이 켜진다
  await one('길다').locator('.merge-card').tap();
  await one('자라다').getByRole('button', { name: '읽기 다름', pressed: false }).waitFor();
  await one('오래다').getByRole('button', { name: '합침', pressed: true }).waitFor();
  await merge.locator('.merge-end', { hasText: '길다, 오래다' }).waitFor();
  await merge.getByRole('button', { name: '2개를 하나로' }).tap();
  const at = async (ko) => (await rowsIn(page, 'items')).find((it) => it.lemma === '長' && it.ko.startsWith(ko));
  await soon(async () => assert.equal((await at('오래다')).aliasOf, (await at('길다')).id));
  await sheet(page).getByRole('heading', { name: '합친 단어' }).waitFor();
  await sheet(page).locator('.item-ko', { hasText: '길다, 오래다' }).waitFor();
  await sheet(page).locator('.uses').getByText('他等了很長時間。').waitFor();
  await sheet(page).getByRole('button', { name: '오래다 풀기' }).tap();
  await soon(async () => assert.equal((await at('오래다')).aliasOf, undefined));
  await soon(async () => assert.equal((await card(page, (await at('오래다')).id)).reps, 5));
  await closeSheet(page);
  await open(page, 'appointment');
  await sheet(page).getByRole('button', { name: '같은 단어 합치기 2' }).tap();
  // 가져가지 않을 뜻은 끈다
  await topSheet(page).getByRole('button', { name: '임명', exact: true }).tap();
  await topSheet(page).getByRole('button', { name: '2개를 하나로' }).tap();
  await soon(async () => assert.equal((await rowsIn(page, 'items')).filter((it) => it.lemma === 'appointment' && !it.aliasOf).length, 1));
});

test('직접 넣은 말은 기본형도 고친다: 기억이 새 말로 이어지고, 이미 있는 말과 같으면 저장하지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page);
  await notebook(page);
  await find(page, 'qvostick');
  await press(page, '뜻 적기');
  await topSheet(page).getByLabel(/^뜻/).fill('작은 꼬리');
  await topSheet(page).getByLabel(/^문장/).fill('The kite has a long blue qvostick.');
  await topSheet(page).getByRole('button', { name: '넣기' }).tap();
  await sheetGone(page);
  await open(page, '작은 꼬리');
  let form = await openFix(page, sheet(page));
  await form.getByLabel('단어', { exact: true }).fill('qvostik');
  await form.getByRole('button', { name: '저장 1칸' }).tap();
  await fixGone(page);
  await sheet(page).locator('.item-word', { hasText: 'qvostik' }).waitFor();
  await soon(async () => {
    const items = await rowsIn(page, 'items');
    const [old, now] = ['qvostick', 'qvostik'].map((w) => items.find((it) => it.lemma === w));
    assert.equal(old.aliasOf, now.id);
    assert.deepEqual((await rowsIn(page, 'cards')).filter((k) => k.itemId === old.id || k.itemId === now.id).map((k) => k.itemId), [now.id]);
  });
  // 자료의 말에는 그 칸이 없다
  await closeSheet(page);
  await find(page, 'appointment');
  await open(page, 'appointment');
  form = await openFix(page, sheet(page));
  assert.equal(await form.getByLabel('단어', { exact: true }).count(), 0);
});

for (const [name, options, size] of [['어두운 화면', { colorScheme: 'dark' }], ['가장 큰 글자', {}, 53]]) test(`태그, 합치기, 자세히의 끝: ${name}`, LIMIT, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  await learning(page, undefined, undefined, SAME);
  await notebook(page);
  await find(page, '長');
  await open(page, '長');
  const shot = async (at) => { await settled(page); await audit(page, at); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${at}.png` }); };
  await sheet(page).getByRole('button', { name: '단어 지우기' }).scrollIntoViewIfNeeded();
  await shot('자세히의 끝');
  await sheet(page).getByRole('button', { name: /^같은 단어 합치기/ }).tap();
  await shot('합치기');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 1);
  await sheet(page).getByRole('button', { name: '태그 달기' }).tap();
  await shot('태그');
});
