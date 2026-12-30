// 부분으로 시작하기(0.9.0): 연습을 정하는 화면, 플래시카드, 새 단어, 다른 것 하기. 단어와 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit, copyFaults } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { answer, press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, english, inSheet, learning, newDeck } from './lib/library.mjs';
import { closeSheet, kindOf, notebook, sheet, sheetGone } from './lib/notebook.mjs';
import { addText, ARTICLE } from './lib/reading.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const LOOKS = [['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['가장 큰 글자', {}, 53]];
const practice = async (page) => (await rowsIn(page, 'running')).find((r) => r.name === 'practice')?.state ?? null;
const cards = async (page) => (await rowsIn(page, 'cards')).map((c) => `${c.itemId} ${c.status}`).sort();
const lang = (page, name) => page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: new RegExp(`^${name}`) });
const group = (page, name) => page.getByRole('group', { name: '구분' }).getByRole('button', { name: new RegExp(`^${name}`) });
const quick = (page, name) => page.getByRole('group', { name: '빠른 선택' }).getByRole('button', { name: new RegExp(`^${name}`) });
const startOf = (page) => page.getByRole('button', { name: /^시작/ });
/** 표현장의 [연습]으로 들어간다. 표현장의 조건은 지운다 */
async function pick(page) {
  await notebook(page);
  await page.getByRole('button', { name: /^연습 \d/ }).tap();
  await settled(page);
  await page.getByRole('button', { name: '표현장의 조건 지우기' }).tap();
}
/** 열려 있는 덱 시트에서 다른 언어의 덱을 하나 더 */
async function newDeckIn(page, name) {
  await inSheet(page, '새 덱').tap();
  await sheet(page).getByRole('radio', { name }).tap();
  await inSheet(page, '만들기').tap();
  await sheet(page).getByRole('heading', { name: '덱', exact: true }).waitFor();
}
/** 여러 언어의 단어를 넣어 둔 표현장 */
async function stocked(phone, words = ['give up', 'put off', 'look after', 'ladder', '雨傘']) {
  const page = await phone.open();
  await begin(page, english(), chinese());
  await notebook(page);
  for (const word of words) { await page.getByRole('searchbox').fill(word); await press(page, `${word} 넣기`); }
  await page.getByRole('searchbox').fill('');
  await press(page, '홈으로');
  await settled(page);
  return page;
}

test('연습을 정하는 화면: 구분과 빠른 선택마다 수가 있고, 마지막에 한 것이 선택된 채 열려 [시작]만 누르면 된다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await stocked(phone);
  await pick(page);
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  assert.match(await group(page, '구동사').innerText(), /3$/);
  assert.match(await group(page, '단어').innerText(), /1$/);
  assert.match(await kindOf(page, '플래시카드').getAttribute('aria-label'), / 3$/);
  await kindOf(page, '플래시카드').tap();
  await page.getByRole('radiogroup', { name: '한 판의 양' }).getByRole('radio', { name: '10' }).tap();
  await lang(page, '중국어').tap();
  assert.equal(await group(page, '구동사').count(), 0, '중국어에는 구동사가 없다');
  assert.equal(await kindOf(page, '불변화사').count(), 0, '구동사가 없으니 불변화사도 없다');
  await kindOf(page, '성조').waitFor();
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  assert.equal(await quick(page, '약함').count(), 0, '없는 것은 보이지 않는다');
  await quick(page, '오늘 넣음').tap();
  await startOf(page).tap();
  await page.locator('.topbar .count', { hasText: '1 / 3' }).waitFor();
  await press(page, '연습 닫기');
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await press(page, '연습 이어 하기 1 / 3');
  await press(page, '연습 닫기');
  // 다 닫은 뒤에 다시 와도 같은 것이 선택되어 있다
  await page.getByRole('button', { name: /^연습 이어 하기/ }).waitFor();
});

test('플래시카드: 앞을 누르면 뜻과 예문과 소리가 나오고, 몰랐던 단어를 끝에 모아 한 번에 복습에 넣는다. 맞힌 것은 카드를 움직이지 않는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await stocked(phone, ['ladder']);
  await pick(page);
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  await kindOf(page, '플래시카드').tap();
  await page.getByRole('switch', { name: /^안 배운 구동사로/ }).waitFor();
  const before = await cards(page);
  await page.getByRole('switch', { name: /^안 배운 구동사로/ }).tap();
  await startOf(page).tap();
  await page.locator('.topbar .count').waitFor();
  await page.locator('.topbar .count', { hasText: '1 / 4' }).waitFor();
  const { flash } = await practice(page);
  assert.equal(flash.length, 4);
  assert.equal(await page.getByText(flash[0].ko, { exact: true }).count(), 0, '앞에는 뜻이 없다');
  await page.evaluate(() => { window.__said = []; });
  await page.locator('.flash').tap();
  await page.locator('.flash-ko', { hasText: flash[0].ko }).waitFor();
  assert.equal((await page.locator('.flash-line .use-text').innerText()).trim(), flash[0].sentence.text);
  assert.equal(await page.locator('.flash-line b').count() > 0, true, '문장 속의 그 말이 짙다');
  await settled(page);
  await press(page, '몰랐음');
  await page.locator('.topbar .count', { hasText: '2 / 4' }).waitFor();
  await settled(page);
  // 잘못 누른 것은 다음 답을 하기 전까지 거둘 수 있다
  await press(page, '앞 장 다시');
  await page.locator('.topbar .count', { hasText: '1 / 4' }).waitFor();
  for (const [i, known] of [false, true, false, true].entries()) {
    await page.locator('.topbar .count', { hasText: `${i + 1} / 4` }).waitFor();
    await settled(page);
    await press(page, '뜻 보기');
    await settled(page);
    await press(page, known ? '알았음' : '몰랐음');
  }
  await page.getByRole('heading', { name: '4장 완료' }).waitFor();
  await settled(page);
  assert.deepEqual(await cards(page), before, '넣기 전에는 카드가 생기지 않는다');
  await page.locator('.ready', { hasText: flash[2].word }).tap();
  await press(page, '1개 복습에 넣기');
  await page.locator('.flash-in', { hasText: flash[0].word }).getByText('내일').waitFor();
  await soon(async () => assert.equal((await cards(page)).length, before.length + 1));
  await press(page, '틀린 2장 다시');
  await page.locator('.topbar .count', { hasText: '1 / 2' }).waitFor();
});

/** 복습 중인 단어로 플래시카드를 연다 */
async function flash(page, language, isDayOpen = false) {
  if (isDayOpen) { await row(page, '연습').tap(); await settled(page); } else await pick(page);
  await lang(page, language).tap();
  await kindOf(page, '플래시카드').tap();
  await startOf(page).tap();
  await page.locator('.topbar .count').waitFor();
  await settled(page);
}
const grade = (page, n) => page.locator(`.grade[data-grade="${n}"]`);
const when = (page) => page.locator('.grade').evaluateAll((list) => list.map((b) => b.querySelector('small')?.textContent ?? null));
/** 한 판을 끝까지 답하고 닫는다. looks: 단어마다 그 뒷면에서 볼 것 */
async function round(page, looks) {
  const { flash: list } = await practice(page);
  for (const [i, { word }] of list.entries()) {
    await page.locator('.topbar .count', { hasText: `${i + 1} / ` }).waitFor();
    await settled(page);
    await press(page, '뜻 보기');
    await settled(page);
    await looks[word]?.();
    await answer(page);
  }
  assert.deepEqual(Object.keys(looks).filter((w) => !list.some((x) => x.word === w)), []);
  await page.getByRole('heading', { name: `${list.length}장 완료` }).waitFor();
  await settled(page);
  await page.getByRole('button', { name: '닫기' }).first().tap();
  await settled(page);
  await press(page, '홈으로');
  await settled(page);
}
const useLine = (page, kind) => page.locator(`.use-line[data-kind="${kind}"]`);
const said = (page, text) => page.waitForFunction((t) => window.__said.at(-1) === t, text);

test('플래시카드의 단추 넷: 기한인 단어는 단추마다 다음 날이 있고, 답한 단어는 그날 복습에 다시 나오지 않는다. 카드가 없으면 날이 없다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  // meeting은 기다리는 단어, promise는 어제 답해 아직 이른 단어
  await learning(page, (w, today) => (w === 'meeting' ? { status: 'candidate', reps: 0, dueDay: undefined, s: undefined, d: undefined, lastDay: undefined } : w === 'promise' ? { s: 90, lastDay: today - 1, dueDay: today + 89 } : {}), undefined, undefined, true);
  // 복습을 열어 두고 플래시카드로 간다: 서 있던 화면의 말을 거기서 답하면 돌아왔을 때 그다음 말이다
  await press(page, '오늘 시작');
  await settled(page);
  assert.match(await page.locator('.words .vh').innerText(), /appointment/);
  await press(page, '홈으로');
  await settled(page);
  await flash(page, '영어', true);
  const n = (await practice(page)).flash.length;
  const seen = {};
  for (let i = 0; i < n; i++) {
    const { flash: list, at } = await practice(page);
    await settled(page);
    await press(page, '뜻 보기');
    await settled(page);
    seen[list[at].word] = [await when(page), (await page.locator('.grades .note').allTextContents()).join('')];
    await grade(page, [1, 2, 3, 4][i % 4]).tap();
    if (i < n - 1) await soon(async () => assert.equal((await practice(page)).at, at + 1));
  }
  await page.getByRole('heading', { name: `${n}장 완료` }).waitFor();
  // 끝: 복습에 있는 단어마다 점 하나가 다음에 묻는 날 위에 서고, 오늘 남은 복습이 준 것이 보인다
  assert.equal(await page.locator('.flash-days i').count(), n - 1);
  assert.deepEqual(await page.locator('.flash-days i').evaluateAll((list) => [...new Set(list.map((i) => i.dataset.grade))].sort()), ['1', '2', '3', '4']);
  assert.match(await page.locator('.flash-left').innerText(), new RegExp(`${n + 4 - 2}[^\d]+4$`));
  const [first, ...rest] = seen.appointment[0];
  assert.equal(first, '내일');
  assert.ok(rest.every((d) => /^(\d{4}\.)?\d+\.\d+\.$/.test(d)) && new Set(rest).size === 3, rest.join());
  assert.deepEqual(seen.meeting, [[null, null, null, null], '복습에 없는 단어']);
  assert.deepEqual(seen.promise, [['내일', null, null, null], '맞히면 기한 그대로']);
  assert.deepEqual([...new Set((await rowsIn(page, 'log')).filter((e) => e.how === 'button').map((e) => e.grade))].sort(), [1, 2, 3, 4]);
  await settled(page);
  await page.getByRole('button', { name: '닫기' }).first().tap();
  await settled(page);
  await press(page, '이어 하기');
  const asked = [];
  while (await settled(page), ['front', 'review'].includes(await where(page))) {
    asked.push(...await page.locator('.due-lemma').allTextContents());
    const before = await page.locator('.frame-body').innerHTML();
    await step(page);
    await page.waitForFunction((t) => document.querySelector('.frame-body')?.innerHTML !== t, before);
  }
  assert.ok(asked.length > 0);
  assert.deepEqual(asked.filter((w) => /[a-z]/.test(w)), ['meeting'], '영어는 기다리던 단어만 묻는다');
});

test('카드 뒷면의 쓰임: 영어는 단어를 줄 맞춘 연어, 비슷한 말의 다른 뜻, 격식의 짝, 틀린 꼴. 중국어는 눌러 듣는 연어, 양사를 넣은 말, 반대말, 대만에서 쓰는 말', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page, undefined, undefined, undefined, true);
  await flash(page, '영어');
  await round(page, {
    appointment: async () => {
      const words = useLine(page, 'colloc').locator('b');
      assert.deepEqual(await words.allTextContents(), ['appointment', 'appointment', 'appointment']);
      assert.equal(new Set(await words.evaluateAll((list) => list.map((b) => Math.round(b.getBoundingClientRect().x)))).size, 1, '단어가 한 줄로 선다');
      await useLine(page, 'near').locator('dt', { hasText: 'promise' }).waitFor();
      assert.deepEqual([await useLine(page, 'near').locator('dd i').allTextContents(), await useLine(page, 'near').locator('dd b').allTextContents()], [['약속'], ['다짐', '회의', '모임']], '같은 뜻은 흐리게, 다른 뜻은 짙게');
      assert.equal(await page.locator('.use-lines button').count(), 0, '영어에는 소리 표시가 없다');
    },
    'put up with': async () => {
      assert.match(await page.locator('.flash-ko').innerText(), /참다\s*구동사 · 분리 불가/);
      assert.equal(await page.locator('.use-line').count(), 3);
      assert.match(await useLine(page, 'formal').innerText(), /put up with[\s\S]*tolerate/);
      assert.equal(await useLine(page, 'error').locator('del').innerText(), 'put up the noise');
      await press(page, '자세히');
      await sheet(page).getByText('to accept something annoying').waitFor();
      await closeSheet(page);
      await sheetGone(page);
    },
    'spill the beans': async () => assert.deepEqual(await page.locator('.use-name').allTextContents(), ['글자대로', '영어 풀이']),
  });
  await flash(page, '중국어');
  await round(page, {
    雨傘: async () => {
      assert.equal((await useLine(page, 'measure').locator('b').innerText()).trim(), '把', '양사가 여럿이면 첫째');
      await useLine(page, 'measure').getByRole('button').tap();
      await said(page, '一把雨傘');
      await useLine(page, 'colloc').getByRole('button', { name: /^撐雨傘/ }).tap();
      await said(page, '撐雨傘');
    },
    便宜: async () => assert.match(await useLine(page, 'opposite').innerText(), /便宜\s*싸다\s*貴\s*비싸다/),
    地鐵: async () => {
      assert.equal(await page.locator('.use-line').first().getAttribute('data-kind'), 'tw', '대만에서 쓰는 말이 맨 앞');
      await useLine(page, 'tw').getByRole('button', { name: /^捷運/ }).tap();
      await said(page, '捷運');
    },
  });
});

test('중국어 듣기 카드의 플래시카드는 소리가 앞이다. 앞 장의 단추를 누르는 순간 다음 단어가 나고, 글자를 먼저 보면 몰랐음과 어려움뿐이다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page, undefined, undefined, undefined, true);
  await flash(page, '중국어');
  const { flash: list } = await practice(page);
  assert.ok(!(await page.locator('.flash').innerText()).includes(list[0].word), '글자가 보이지 않는다');
  await said(page, list[0].word);
  await press(page, '뜻 보기');
  await settled(page);
  await answer(page);
  await said(page, list[1].word);
  await settled(page);
  await press(page, '글자 보기');
  await page.locator('.flash').getByText(list[1].word, { exact: true }).waitFor();
  await press(page, '글자 가리기');
  assert.ok(!(await page.locator('.flash').innerText()).includes(list[1].word));
  await press(page, '뜻 보기');
  await settled(page);
  assert.equal(await page.locator('.grade').count(), 2);
  assert.match(await grade(page, 2).innerText(), /어려움\s*글자 봄 · /);
  await grade(page, 2).tap();
  await soon(async () => assert.equal((await rowsIn(page, 'log')).filter((e) => e.itemId === list[1].itemId && e.how === 'button').at(-1)?.grade, 2));
});

test('중국어 음성이 없으면 플래시카드는 글자가 앞이고, 글자를 본 것으로 세지 않는다', LIMIT, async () => {
  const phone = await kit.phone({ voice: 'none' });
  const page = await phone.open();
  await learning(page, undefined, undefined, undefined, true);
  await flash(page, '중국어');
  const { flash: list } = await practice(page);
  await page.locator('.flash-word', { hasText: list[0].word }).waitFor();
  assert.equal(await page.getByRole('button', { name: '글자 보기' }).count(), 0);
  await press(page, '뜻 보기');
  await settled(page);
  assert.equal(await page.locator('.grade').count(), 4);
});

test('플래시카드의 방향과 병음은 카드에서 바꾸고 다음에도 그대로다. 뜻이 앞이면 병음은 없다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await stocked(phone, ['雨傘', '散步', '蛋糕']);
  await pick(page);
  await lang(page, '중국어').tap();
  await kindOf(page, '플래시카드').tap();
  await startOf(page).tap();
  await settled(page);
  const [card] = (await practice(page)).flash;
  assert.equal(await page.locator('.flash-read').count(), 0);
  await page.getByRole('switch', { name: '병음' }).tap();
  await page.locator('.flash-read', { hasText: card.read }).waitFor();
  await page.getByRole('button', { name: '방향 단어 → 뜻' }).tap();
  await page.locator('.flash-ko', { hasText: card.ko }).waitFor();
  assert.deepEqual([await page.locator('.flash-word').count(), await page.getByRole('switch', { name: '병음' }).count()], [0, 0]);
  await press(page, '단어 보기');
  await page.locator('.flash-word', { hasText: card.word }).waitFor();
  await settled(page);
  await press(page, '연습 닫기');
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await page.getByRole('button', { name: /^연습 이어 하기/ }).tap();
  await page.getByRole('button', { name: '방향 뜻 → 단어' }).waitFor();
});

const row = (page, name) => page.locator('.today-row').filter({ has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) });
const above = async (page) => { await page.locator('.today-row').first().waitFor(); return page.locator('.today ol .today-name b').allTextContents(); };
const below = (page) => page.locator('.home-more .today-name b').allTextContents();
/** 지금 부분이 끝나 홈이 나올 때까지 */
async function toHome(page) {
  for (let i = 0; i < 80; i++) {
    await settled(page);
    if ((await where(page)) === 'home') return;
    await step(page);
  }
  throw new Error('홈에 이르지 못함');
}

test('홈: 부분을 하나씩 시작한다. 복습만 해도 되고, 마친 것은 표시되며 [오늘 시작]은 남은 것만 한다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone({ time: '2026-12-25T09:00' });
  let page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await settled(page);
  assert.deepEqual([await above(page), await below(page)], [['복습', '중국어 대화'], ['새 단어', '영어 글', '연습']]);
  assert.match(await row(page, '복습').innerText(), /\d+분/);
  // 복습을 건너뛰고 대화만 연다. 하다 멈추면 그 줄에 표시된다
  await row(page, '중국어 대화').tap();
  await settled(page);
  assert.equal(await where(page), 'listen');
  assert.equal(await page.getByRole('button', { name: '다른 것 하기' }).count(), 0, '이것만 하려고 열었다');
  await press(page, '홈으로');
  await settled(page);
  assert.equal(await row(page, '중국어 대화').getAttribute('data-begun'), 'true');
  await row(page, '복습').tap();
  await toHome(page);
  assert.equal(await row(page, '복습').getAttribute('data-done'), 'true');
  const [{ reviewed }] = (await rowsIn(page, 'days')).slice(-1);
  assert.match(await row(page, '복습').innerText(), new RegExp(`복습\\s*${reviewed}\\s`), '오늘 복습한 수');
  assert.deepEqual((await rowsIn(page, 'days')).at(-1).parts, ['review']);
  await page.locator('.today').getByText(/^남은 \d+분$/).waitFor();
  page = await reopen(phone, page);
  await settled(page);
  await page.getByRole('button', { name: /^(오늘 시작|이어 하기)$/ }).tap();
  await settled(page);
  assert.equal(await where(page), 'listen', '마친 복습은 다시 하지 않는다');
});

test('다른 것 하기: [오늘 시작]으로 온 대화에서 다른 부분으로 가고, 대화는 그 자리에 남는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await closeSheet(page);
  await row(page, '새 단어').tap();
  await page.getByRole('button', { name: /^\d+개 시작$/ }).waitFor();
  await press(page, '홈으로');
  await settled(page);
  await press(page, '오늘 시작');
  for (let i = 0; i < 40 && (await where(page)) !== 'listen'; i++) { await settled(page); await step(page); await settled(page); }
  await press(page, '다른 것 하기');
  await sheet(page).getByText('연습', { exact: true }).waitFor();
  await audit(page, '다른 것 하기');
  await sheet(page).getByRole('button', { name: /^연습/ }).tap();
  await page.getByRole('heading', { name: '연습' }).waitFor();
  await settled(page);
  await press(page, '뒤로');
  await settled(page);
  assert.equal(await row(page, '중국어 대화').getAttribute('data-begun'), 'true');
  await press(page, '이어 하기');
  await settled(page);
  assert.equal(await where(page), 'listen');
});

test('다른 것 하기: 대화에서 글로 바로 옮겨 읽고, 홈에서 대화를 다시 열면 하던 단계다. 두 부분이 같은 날의 기록에 남는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await row(page, '중국어 대화').waitFor();
  await press(page, '오늘 시작');
  for (let i = 0; i < 20 && (await where(page)) !== 'listen'; i++) { await settled(page); await step(page); await settled(page); }
  await press(page, '다른 것 하기');
  await sheet(page).getByRole('button', { name: /^영어 글/ }).tap();
  await page.getByText('The ferry had been out of service', { exact: false }).first().waitFor();
  await settled(page);
  assert.equal(await page.getByRole('dialog').count(), 0, '시트가 닫힌다');
  await page.getByRole('button', { name: /^(홈으로|닫기|멈추고)/ }).first().tap();
  await settled(page);
  assert.equal(await row(page, '중국어 대화').getAttribute('data-begun'), 'true');
  assert.equal(await row(page, '영어 글').getAttribute('data-begun'), 'true');
  const again = await reopen(phone, page);
  await row(again, '중국어 대화').tap();
  await settled(again);
  assert.equal(await where(again), 'listen', '하던 단계에서 이어진다');
});

test('내 조합: 주말에 할 것을 끄면 그날 [오늘 시작]에서 빠지고 아래에서 하나씩 할 수 있다. 하나는 남는다', LIMIT, async () => {
  const phone = await kit.phone({ time: '2026-12-26T09:00' });
  let page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await settled(page);
  await press(page, '주말에 할 것');
  const tick = (name) => sheet(page).getByRole('checkbox', { name });
  await tick('주말 복습').tap();
  assert.equal(await tick('주말 복습').getAttribute('aria-checked'), 'false');
  assert.ok(await tick('주말 중국어 대화').isDisabled(), '마지막 하나는 끌 수 없다');
  await audit(page, '내 조합');
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  assert.deepEqual([await above(page), (await below(page)).includes('복습')], [['중국어 대화'], true]);
  page = await reopen(phone, page);
  await settled(page);
  assert.deepEqual(await above(page), ['중국어 대화']);
  await press(page, '주말에 할 것');
  await tick('주말 복습').tap();
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  assert.deepEqual(await above(page), ['복습', '중국어 대화']);
});

test('새 단어: 언어와 구분을 정하면 그 구분의 단어만 묻는다. 켠 덱에 없는 구분은 누를 수 없다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english(), chinese());
  await newDeck(page);
  await newDeckIn(page, '중국어');
  await closeSheet(page);
  await row(page, '새 단어').tap();
  await settled(page);
  await page.getByRole('radio', { name: /^영어/ }).tap();
  const kinds = page.getByRole('radiogroup', { name: '구분' });
  await kinds.getByRole('radio', { name: /^단어/ }).and(page.locator(':disabled')).waitFor();
  await kinds.getByRole('radio', { name: /^구동사.*4$/ }).tap();
  await audit(page, '새 단어');
  await page.getByRole('button', { name: /^구동사 \d개 시작$/ }).tap();
  const seen = [];
  for (let i = 0; i < 10; i++) {
    await settled(page);
    const at = await where(page);
    if (at === 'home') break;
    if (at !== 'sorted') seen.push(await page.locator('.new-say').textContent({ timeout: 1000 }).catch(() => ''));
    await step(page);
  }
  assert.ok(seen.length > 0);
  assert.deepEqual(seen.filter((t) => !/give up|gave up|look after|run out|ran out|put off/i.test(t)), [], '구동사만');
  assert.equal(await where(page), 'home', '새 단어만 하고 홈으로');
});

for (const [name, options, size] of LOOKS) test(`${name}: 연습, 플래시카드, 새 단어의 모든 화면`, { timeout: 90_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await stocked(phone);
  const seen = [];
  const check = async (at) => {
    seen.push(...await audit(page, at));
    assert.equal(await overflowX(page), 0, at);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${at}.png` });
  };
  await check('홈');
  await press(page, '평일에 할 것');
  await check('내 조합');
  // 분을 정하면 모두 켜져 있어도 남고, 자동으로 돌리면 정한 것이 없는 것과 같다
  const mixOf = async () => (await rowsIn(page, 'settings')).find((r) => r.name === 'main').mix;
  const minutes = async (from, to) => { await sheet(page).getByRole('button', { name: `복습 시간 ${from}` }).tap(); await page.getByRole('menuitemradio', { name: to }).tap(); await sheet(page).getByRole('button', { name: `복습 시간 ${to}` }).waitFor(); };
  await minutes('자동', '10분');
  await check('내 조합의 분');
  await soon(async () => assert.deepEqual((await mixOf())?.minutes, { review: 10 }));
  await minutes('10분', '자동');
  await soon(async () => assert.equal(await mixOf(), undefined));
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  await newDeck(page);
  await closeSheet(page);
  await row(page, '새 단어').tap();
  await page.getByRole('button', { name: /^\d+개 시작$/ }).waitFor();
  await check('새 단어');
  await press(page, '홈으로');
  await settled(page);
  await pick(page);
  await lang(page, '영어').tap();
  await group(page, '구동사').tap();
  await kindOf(page, '플래시카드').tap();
  await check('연습 영어');
  await lang(page, '중국어').tap();
  await check('연습 중국어');
  await kindOf(page, '플래시카드').tap();
  await startOf(page).tap();
  await settled(page);
  await check('카드 앞');
  await press(page, '뜻 보기');
  await settled(page);
  await check('카드 뒤');
  await press(page, '몰랐음');
  await page.getByRole('heading', { name: '1장 완료' }).waitFor();
  await settled(page);
  await check('카드 완료');
  assert.deepEqual(seen.flatMap(copyFaults), []);
});

for (const [name, options, size] of LOOKS) test(`${name}: 단추 넷과 쓰임이 있는 모든 화면`, { timeout: 120_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  await learning(page, undefined, undefined, undefined, true);
  const seen = [];
  const check = async (at) => {
    seen.push(...await audit(page, at));
    assert.equal(await overflowX(page), 0, at);
    // 카드와 줄 안에서도 글자가 밖으로 나가지 않는다
    assert.deepEqual(await page.locator('.flash, .due, .grades, .use-line').evaluateAll((list) => list.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className)), [], at);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${at}.png` });
  };
  for (const [language, words] of [['영어', 6], ['중국어', 4]]) {
    await flash(page, language);
    const { flash: list } = await practice(page);
    for (let i = 0; i < list.length; i++) {
      await page.locator('.topbar .count', { hasText: `${i + 1} / ` }).waitFor();
      await settled(page);
      if (i === 1 && language === '중국어') { await check('소리가 앞인 카드'); await press(page, '글자 보기'); }
      await press(page, '뜻 보기');
      await settled(page);
      if (i < words) await check(`${list[i].word}의 뒤`);
      await answer(page, [3, 1, 2, 4][i % 4]);
    }
    await page.getByRole('heading', { name: `${list.length}장 완료` }).waitFor();
    await check(`${language} 한 판의 끝`);
    await settled(page);
    await page.getByRole('button', { name: '닫기' }).first().tap();
    await settled(page);
    await press(page, '홈으로');
    await settled(page);
  }
  assert.ok(seen.length > 0);
});

/** 손가락 하나로 민다: 브라우저가 세로 스크롤을 가져가는 것까지 진짜와 같다 */
async function drag(page, [x0, y0], [x1, y1], hold) {
  const cdp = await page.context().newCDPSession(page);
  const at = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await at('touchStart', x0, y0);
  for (let i = 1; i <= 8; i++) { await at('touchMove', x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8); await page.waitForTimeout(16); }
  await hold?.();
  await at('touchEnd');
  await cdp.detach();
}
for (const [look, options, size] of [['', {}, null], ['어두운 화면과 가장 큰 글자에서 ', { colorScheme: 'dark' }, 53]]) test(`${look}플래시카드를 밀어서 답한다: 오른쪽 알았음, 왼쪽 몰랐음. 덜 밀면 제자리, 세로로 읽어 내리는 것은 답이 아니고, 앞 장 다시로 거둔다`, { timeout: 90_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  let page = await phone.open();
  await learning(page, undefined, undefined, undefined, true);
  await press(page, '설정'); await settled(page);
  await page.getByRole('button', { name: /^연습/ }).tap(); await settled(page);
  await page.getByRole('switch', { name: '플래시카드 밀어서 답하기' }).tap();
  await press(page, '설정으로'); await press(page, '홈으로'); await settled(page);
  await flash(page, '영어', true);
  const shoot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${size ? 'big' : 'base'}-밀기-${name}.png` }); };
  const count = (n) => page.locator('.topbar .count', { hasText: new RegExp(`^${n} /`) }).waitFor();
  const grades = async () => (await rowsIn(page, 'running')).find((r) => r.name === 'practice').state.known;
  const back = async () => { await page.locator('.foot-stack').getByRole('button', { name: '뜻 보기' }).tap(); await settled(page); await page.locator('.swipe').waitFor(); };
  await back();
  assert.equal(await page.locator('.flash[data-first]').count(), 1, '처음 한 번만 살짝 움직인다');
  await page.waitForTimeout(1400);
  await audit(page, '밀 수 있는 뒷면');
  await shoot('1');
  // 덜 밀고 놓으면 제자리
  await drag(page, [120, 300], [180, 302]);
  await soon(async () => assert.equal(await page.locator('.swipe[data-move]').count(), 0));
  await count(1);
  // 세로로 움직이다 옆으로 가도 답이 아니다
  await drag(page, [180, 420], [230, 240]);
  await drag(page, [180, 240], [200, 420]);
  await count(1);
  await drag(page, [100, 300], [240, 306], async () => { assert.match(await page.locator('.swipe-say').innerText(), /^알았음/); await shoot('2'); });
  await count(2);
  await soon(async () => assert.deepEqual(await grades(), [true]));
  await settled(page);
  await back();
  assert.equal(await page.locator('.flash[data-first]').count(), 0);
  // 단추에서 밀기 시작해도 그 단추는 눌리지 않는다
  const button = await page.getByRole('button', { name: '단어 듣기' }).boundingBox();
  await drag(page, [button.x + 20, button.y + 20], [button.x - 130, button.y + 24], async () => { assert.match(await page.locator('.swipe-say').innerText(), /^몰랐음/); await shoot('3'); });
  await count(3);
  await soon(async () => assert.deepEqual(await grades(), [true, false]));
  await settled(page);
  await press(page, '앞 장 다시');
  await count(2);
  await soon(async () => assert.deepEqual(await grades(), [true]));
  assert.equal(await overflowX(page), 0);
});

test('자세히: 쓰임이 뜻 바로 아래에 모두 있다. 비슷한 말은 뜻과 함께, 양사는 여럿이면 모두, 중국어는 눌러 듣는다. 만나지 않은 단어도 같다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page, undefined, undefined, undefined, true);
  await notebook(page);
  const open = async (word) => { await page.getByRole('searchbox').fill(word); await page.locator('.nb-row > button', { hasText: word }).first().tap(); await sheet(page).locator('.item-ko').waitFor(); await settled(page); };
  const names = () => sheet(page).locator('.use-name').allTextContents();
  await open('appointment');
  await soon(async () => assert.match(await useLine(sheet(page), 'near').innerText(), /promise[\s\S]*약속, 다짐[\s\S]*meeting[\s\S]*회의, 모임/));
  const [uses, when] = [await sheet(page).locator('.use-lines').boundingBox(), await sheet(page).locator('.item-when').boundingBox()];
  assert.ok(uses.y + uses.height <= when.y, '쓰임이 기억 곡선보다 위에 있다');
  assert.equal(await sheet(page).getByRole('heading', { name: '풀이' }).count(), 0);
  await audit(page, '영어 단어의 자세히');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/자세히-영어.png` });
  await closeSheet(page); await sheetGone(page);
  await open('put up with');
  assert.deepEqual(await names(), ['쓰임', '흔한 오류', '영어 풀이']);
  assert.match(await useLine(sheet(page), 'formal').innerText(), /put up with[\s\S]*tolerate/);
  await closeSheet(page); await sheetGone(page);
  await open('雨傘');
  assert.ok((await useLine(sheet(page), 'measure').getByRole('button').count()) >= 2, '양사 모두');
  await audit(page, '중국어 단어의 자세히');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/자세히-중국어.png` });
  await useLine(sheet(page), 'colloc').getByRole('button', { name: /^撐雨傘/ }).tap();
  await said(page, '撐雨傘');
  await closeSheet(page); await sheetGone(page);
  // 자료에만 있는 단어
  await open('harbour');
  await soon(async () => assert.match(await useLine(sheet(page), 'near').innerText(), /port[\s\S]*dock/));
  assert.equal(await sheet(page).getByRole('button', { name: '복습에 넣기' }).count(), 1);
});
