// 표현장과 연습: 필터, 검색, 자세히, 복습에 넣고 빼기, 연습의 기록 규칙.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const nine = await history({ days: 9 });
const five = await history({ days: 5 });
const card = async (page, itemId, dir = 'listen') => (await rowsIn(page, 'cards')).find((c) => c.itemId === itemId && c.dir === dir);
const notebook = async (page) => { await page.getByRole('button', { name: /^표현장/ }).tap(); await settled(page); };
const quick = (page, name) => page.getByRole('group', { name: '빠른 필터' }).getByRole('button', { name: new RegExp(`^${name}`) });
const rows = (page) => page.locator('.nb-row');
const allRows = async (page) => page.waitForFunction((n) => document.querySelectorAll('.nb-row').length === n, await numberIn(quick(page, '전체')));
const numberIn = async (locator) => Number((await locator.textContent()).match(/\d+/)[0]);
const sheet = (page) => page.getByRole('dialog');
/** 시트가 다 내려가 뒤의 화면을 다시 쓸 수 있는 때 */
const sheetGone = (page) => page.waitForFunction(() => !document.querySelector('dialog[open]'));
const closeSheet = async (page) => { await sheet(page).getByRole('button', { name: '닫기' }).tap(); await sheetGone(page); };
async function begin(text) {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, text);
  return { phone, page };
}
/** 연습을 끝까지. miss: 답 화면마다 부름 */
async function practise(page, miss) {
  for (let i = 0; i < 40; i++) {
    await settled(page);
    if (await page.getByRole('heading', { name: '연습 완료' }).isVisible()) return;
    const at = await where(page);
    if (at === 'front') await press(page, '답 보기');
    else if (at === 'review') { await miss?.(page); await press(page, '다음'); } else await page.locator('.results-row button').last().tap();
  }
  throw new Error('연습 완료에 이르지 못함');
}

test('첫날의 빈 표현장', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await notebook(page);
  await page.getByText('만난 표현 없음').waitFor();
  assert.equal(await page.locator('.frame-foot').count(), 0);
});

test('약함으로 걸러 연습하고 표현장으로 돌아온다', LIMIT, async () => {
  const { page } = await begin(nine);
  await notebook(page);
  await quick(page, '약함').tap();
  const n = await numberIn(quick(page, '약함'));
  assert.equal(await rows(page).count(), n);
  await page.getByRole('button', { name: `연습 ${n}` }).tap();
  assert.match(await sheet(page).textContent(), new RegExp(`약함.*표현 ${n}개`));
  await sheet(page).getByRole('button', { name: '시작' }).tap();
  await practise(page);
  await press(page, '닫기');
  await rows(page).first().waitFor();
  assert.equal(await quick(page, '약함').getAttribute('aria-pressed'), 'true', '필터를 기억한다');
  assert.equal((await rowsIn(page, 'running')).some((r) => r.name === 'practice'), false);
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
  await box.fill('zzz');
  await page.getByRole('heading', { name: '해당 표현 없음' }).waitFor();
  await press(page, '전체 보기');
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
  await page.getByRole('searchbox', { name: '검색' }).fill('zzz');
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
  await rows(page).first().getByRole('button').tap();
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

test('기한 전 표현은 맞혀도 기한이 그대로이고, 틀리면 내일이 된다', LIMIT, async () => {
  const { page } = await begin(five);
  await notebook(page);
  await press(page, '필터');
  await sheet(page).getByRole('button', { name: '익히는 중' }).tap();
  await sheet(page).getByRole('button', { name: '듣기' }).tap();
  await sheet(page).getByRole('button', { name: /개 보기/ }).tap();
  await sheetGone(page);
  const before = new Map((await rowsIn(page, 'cards')).map((c) => [`${c.itemId}|${c.dir}`, c]));
  await page.getByRole('button', { name: /^연습 / }).tap();
  await sheet(page).getByRole('button', { name: '시작' }).tap();
  let missed = null;
  await practise(page, async (p) => {
    for (const row of await p.locator('.due').all()) assert.match(await row.textContent(), /기한 그대로/);
    if (missed) return;
    missed = await p.locator('.due').first().locator('.due-lemma').textContent();
    await p.locator('.due-main').first().tap();
    assert.match(await p.locator('.due').first().textContent(), /내일 다시12\.25\./);
  });
  assert.match(await page.locator('.receipt').textContent(), /내일 다시 볼 표현1/);
  const log = (await rowsIn(page, 'log')).filter((e) => e.src === 'practice');
  assert.ok(log.length > 2);
  for (const c of await rowsIn(page, 'cards')) {
    const old = before.get(`${c.itemId}|${c.dir}`);
    const mine = log.find((e) => e.itemId === c.itemId && e.dir === c.dir);
    if (mine?.grade === 1) assert.equal(c.dueDay, TODAY + 1);
    else assert.equal(c.dueDay, old.dueDay, c.itemId);
  }
});

test('연습 도중에 닫으면 이어 하고, 그만두면 거기까지의 결과를 보여 준다', LIMIT, async () => {
  const { phone, page: first } = await begin(nine);
  let page = first;
  await notebook(page);
  await page.getByRole('button', { name: /^연습 / }).tap();
  await sheet(page).getByRole('button', { name: '시작' }).tap();
  await settled(page);
  await step(page);
  await settled(page);
  await step(page);
  await page.waitForFunction(() => document.querySelector('.count')?.textContent.startsWith('2'));
  page = await reopen(phone, page);
  await notebook(page);
  await page.getByRole('button', { name: '연습 이어 하기 2 / 10' }).tap();
  assert.equal(await page.locator('.count').textContent(), '2 / 10');
  await settled(page);
  await press(page, '연습 그만');
  await page.getByRole('heading', { name: '연습 완료' }).waitFor();
  await press(page, '닫기');
  await rows(page).first().waitFor();
});

test('하루 진행 중에는 연습 대신 이어 하기가 나오고, 표현장에서 뺀 표현은 그날의 복습에서도 빠진다', LIMIT, async () => {
  const { page } = await begin(nine);
  await press(page, '오늘 시작');
  await press(page, '답 보기').catch(() => {});
  const name = await page.locator('.due-lemma').first().textContent();
  await press(page, '홈으로');
  await notebook(page);
  assert.equal(await page.getByRole('button', { name: /^연습/ }).count(), 0);
  await page.getByRole('searchbox', { name: '검색' }).fill(name.trim());
  await rows(page).first().getByRole('button').tap();
  await sheet(page).getByRole('button', { name: '복습에서 빼기' }).tap();
  await closeSheet(page);
  await press(page, '오늘 학습 이어 하기');
  await press(page, '답 보기');
  assert.ok(!(await page.locator('.due-lemma').allTextContents()).includes(name));
  await finishDay(page);
  const held = (await rowsIn(page, 'cards')).filter((c) => c.heldBy === 'user');
  assert.ok(held.length > 0, '하루를 마친 후에도 보류로 남는다');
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
