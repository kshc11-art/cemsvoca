// 화면의 수가 저장된 자료와 같은지: 내일 기한, 앞으로 2주의 날짜별 수, 돌아올 날이 된 보류.
import assert from 'node:assert/strict';
import test from 'node:test';
import { forecastOf } from '../../src/engine/index.ts';
import { LIMIT, use } from './lib/day.mjs';
import { rowsIn } from './lib/harness.mjs';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { quick } from './lib/notebook.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
async function begin(text) {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, text);
  return page;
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

test('마친 후 연습에서 답한 표현이 영수증의 날짜별 수에 들어간다', LIMIT, async () => {
  // 오늘 다시 듣지 않는 대화의 카드 가운데 10분의 복습에 들지 못한 것은 그날의 상태에 실리지 않는다.
  const page = await begin(await history({ days: 5, minutes: 10, edit: (s) => {
    const pack = JSON.parse(JSON.stringify(s.packs[3]).replaceAll(/(zh:[^"]*?):o\d/g, '$1:o9'));
    Object.assign(pack, { id: 'zh.d.copy-0009', title: '再吃一次', order: 9, tryouts: [], variants: [] });
    s.packs.push(pack);
    s.progress.push({ ...structuredClone(s.progress[0]), packId: pack.id, status: 'done', step: 'END', endedDay: TODAY - 1, heardDay: TODAY - 1, lastDay: TODAY - 1 });
    for (const it of pack.items) {
      const line = pack.lines.find((l) => l.spans.some((sp) => sp.item === it.id));
      s.cards.push({ itemId: it.id, dir: 'listen', status: 'active', evidenceAt: [TODAY - 9], srcRef: `${pack.id}/${line.id}`, s: 40, d: 5, dueDay: TODAY, lastDay: TODAY - 9, lastGrade: 3, reps: 3, lapses: 0, shown: {} });
    }
  } }));
  const bars = async () => (await page.locator('.forecast li .vh').allTextContents()).map((t) => Number(/ (\d+)개/.exec(t)[1]));
  const want = async () => {
    const rows = {};
    for (const name of ['packs', 'variants', 'items', 'cards', 'progress', 'days', 'flags', 'marks', 'settings']) rows[name] = await rowsIn(page, name);
    return forecastOf({ ...rows, settings: rows.settings[0] }, { ms: Date.parse('2026-12-24T12:00:00+09:00'), tz: 540 }).map((f) => f.count);
  };
  await press(page, '오늘 시작');
  await finishDay(page);
  await settled(page);
  const before = await bars();
  assert.deepEqual(before, await want());
  // 그날의 상태에 실리지 않은 기한 카드 하나
  const { state } = (await rowsIn(page, 'running')).find((r) => r.name === 'day');
  const left = (await rowsIn(page, 'cards')).find((c) => c.dir === 'listen' && c.status === 'active' && c.dueDay <= TODAY && !state.items[c.itemId]);
  assert.ok(left, '실리지 않은 카드');
  await press(page, '닫기');
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await settled(page);
  await page.getByRole('searchbox').fill(left.itemId.split(':')[1]);
  await page.getByRole('button', { name: /^연습 \d$/ }).tap();
  await page.getByRole('dialog').getByRole('button', { name: '시작' }).tap();
  for (let i = 0; i < 24; i++) {
    await settled(page);
    if (await page.locator('.receipt').count()) break;
    await step(page);
  }
  await settled(page);
  await press(page, '닫기');
  await settled(page);
  await press(page, '홈으로');
  await press(page, '오늘 기록');
  await page.locator('.forecast').waitFor();
  const after = await bars();
  assert.deepEqual(after, await want());
  assert.notDeepEqual(after, before);
});

test('쉰 지 14일이 된 표현은 하루를 시작하기 전에도 오늘 기한이다', LIMIT, async () => {
  const id = 'zh:六十:o1';
  const page = await begin(await history({ days: 5, edit: (s) => {
    s.cards = s.cards.filter((c) => c.itemId !== id);
    s.cards.push({ itemId: id, dir: 'listen', status: 'suspended', heldBy: 'misses', heldDay: TODAY - 14, evidenceAt: [TODAY - 20], srcRef: 'zh.d.orig-0001/L5', s: 1, d: 6, dueDay: TODAY - 13, lastDay: TODAY - 14, lastGrade: 1, reps: 5, lapses: 4, shown: {} });
  } }));
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await settled(page);
  assert.equal(await quick(page, '보류').count(), 0);
  await page.getByRole('searchbox').fill('liushi');
  const row = page.locator('.nb-row');
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length === 1);
  assert.match(await row.textContent(), /오늘/);
  assert.equal(await row.getByRole('button', { name: /다시 복습/ }).count(), 0);
  await row.getByRole('button').tap();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('heading', { name: '오늘 다시 확인' }).waitFor();
  assert.equal(await sheet.getByRole('button', { name: '다시 복습' }).count(), 0);
  await sheet.getByRole('button', { name: '복습에서 빼기' }).waitFor();
});
