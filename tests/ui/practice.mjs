// 표현장의 연습: 시작과 완료, 기록 규칙, 도중에 닫기, 하루가 진행 중일 때.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn } from './lib/harness.mjs';
import { finishDay, press, settled, step } from './lib/learner.mjs';
import { closeSheet, notebook, numberIn, practise, quick, rows, sheet, sheetGone, startRound, kindOf } from './lib/notebook.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');
const nine = await history({ days: 9 });
const five = await history({ days: 5 });
/** 기한 전의 약한 표현 셋 */
const weak = await history({ days: 9, edit: (s) => { for (const c of s.cards.filter((x) => x.status === 'active' && x.dir === 'listen').slice(0, 3)) Object.assign(c, { s: 3, lapses: 2, lastGrade: 1, dueDay: TODAY + 2 }); } });
async function begin(text) {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, text);
  return { phone, page };
}

test('약함으로 걸러 연습하고 표현장으로 돌아온다', LIMIT, async () => {
  const { page } = await begin(weak);
  await notebook(page);
  await quick(page, '약함').tap();
  const n = await numberIn(quick(page, '약함'));
  assert.equal(await rows(page).count(), n);
  await page.getByRole('button', { name: `연습 ${n}` }).tap();
  await settled(page);
  await page.getByRole('button', { name: '표현장의 조건 지우기' }).getByText('약함').waitFor();
  assert.match(await kindOf(page, '뜻 떠올리기').getAttribute('aria-label'), new RegExp(` ${n}$`));
  await kindOf(page, '뜻 떠올리기').tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
  await practise(page);
  await press(page, '닫기');
  await rows(page).first().waitFor();
  assert.equal(await quick(page, '약함').getAttribute('aria-pressed'), 'true', '필터를 기억한다');
  assert.equal((await rowsIn(page, 'running')).some((r) => r.name === 'practice'), false);
});

test('기한 전 표현은 누르지 않으면 기한이 그대로이고, 단추로 맞히면 간격의 절반이 지난 것만 적힌 날로 바뀐다. 틀리면 내일이 된다', LIMIT, async () => {
  const { page } = await begin(five);
  await notebook(page);
  await press(page, '필터');
  await sheet(page).getByRole('button', { name: '익히는 중' }).tap();
  await sheet(page).getByRole('button', { name: '듣기' }).tap();
  await sheet(page).getByRole('button', { name: /개 보기/ }).tap();
  await sheetGone(page);
  const before = new Map((await rowsIn(page, 'cards')).map((c) => [`${c.itemId}|${c.dir}`, c]));
  await startRound(page);
  let missed = null;
  let dated = 0;
  await practise(page, async (p) => {
    const alone = await p.locator('.grade').count() > 0;
    if (alone) {
      // 넷 다 날이 있거나, 몰랐음에만 날이 있고 까닭이 위에 있다
      const days = await p.locator('.grade small').count();
      const why = await p.locator('.grades .note').allTextContents();
      assert.ok((days === await p.locator('.grade').count() && !why.join('')) || (days === 1 && why[0] === '맞히면 기한 그대로'), `${days} ${why}`);
      if (days > 1 && missed) dated += 1;
    }
    else for (const row of await p.locator('.due').all()) assert.match(await row.textContent(), /기한 그대로/);
    if (missed) return 3;
    missed = await p.locator('.due').first().locator('.due-lemma').textContent();
    if (!alone) await p.locator('.due-main').first().tap();
    assert.match(await p.locator('.due-pick, .grade').first().textContent(), /^몰랐음내일$/);
    return alone ? 1 : 3;
  });
  assert.match(await page.locator('.receipt').textContent(), /내일 다시 볼 표현1/);
  const log = (await rowsIn(page, 'log')).filter((e) => e.src === 'practice');
  assert.ok(log.length > 2);
  for (const c of await rowsIn(page, 'cards')) {
    const old = before.get(`${c.itemId}|${c.dir}`);
    const mine = log.find((e) => e.itemId === c.itemId && e.dir === c.dir);
    if (mine?.grade === 1) assert.equal(c.dueDay, TODAY + 1);
    else if (mine?.changed) { assert.equal(mine.how, 'button'); assert.ok(c.dueDay > old.dueDay, c.itemId); }
    else assert.equal(c.dueDay, old.dueDay, c.itemId);
  }
  assert.equal(log.filter((e) => e.changed && e.grade > 1).length, dated, '날이 적혀 있던 답만 날을 바꾼다');
});

test('연습 도중에 닫으면 이어 하고, 그만두면 거기까지의 결과를 보여 준다', LIMIT, async () => {
  const { phone, page: first } = await begin(nine);
  let page = first;
  await notebook(page);
  await startRound(page);
  await settled(page);
  await step(page);
  await settled(page);
  await step(page);
  await page.waitForFunction(() => document.querySelector('.count')?.textContent.startsWith('2'));
  page = await reopen(phone, page);
  await notebook(page);
  await page.getByRole('button', { name: /^연습 이어 하기 2 \/ \d+$/ }).tap();
  assert.match(await page.locator('.count').textContent(), /^2 \/ /);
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
  // 要처럼 이름이 같은 표현이 여럿일 수 있어 그 이름의 것을 모두 뺀다. 뺀 것은 아래로 내려간다.
  const left = rows(page).filter({ has: page.locator('.nb-word > span:first-child', { hasText: new RegExp(`^${name.trim().replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).filter({ hasNot: page.locator('.nb-when[data-status="held"]') });
  while (await left.count()) {
    const before = await left.count();
    await left.first().getByRole('button').first().tap();
    await sheet(page).getByRole('button', { name: '복습에서 빼기' }).tap();
    await closeSheet(page);
    assert.ok(await left.count() < before);
  }
  await press(page, '오늘 학습 이어 하기');
  await press(page, '답 보기');
  assert.ok(!(await page.locator('.due-lemma').allTextContents()).includes(name));
  await finishDay(page);
  const held = (await rowsIn(page, 'cards')).filter((c) => c.heldBy === 'user');
  assert.ok(held.length > 0, '하루를 마친 후에도 보류로 남는다');
});
