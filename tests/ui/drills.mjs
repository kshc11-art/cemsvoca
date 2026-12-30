// 채점하는 연습: 성조, 문장 순서, 빈칸, 대화를 한 날의 끝의 성조. 맞히면 저절로 넘어가고 틀리면 멈춘다. 단어와 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dump } from '../store/device.ts';
import { audit, copyFaults } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, setTime, soon } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled } from './lib/learner.mjs';
import { begin, chinese, english } from './lib/library.mjs';
import { kindOf, notebook, startRound } from './lib/notebook.mjs';
import { ARTICLE, addText, onlyReading, readTo, tapWord } from './lib/reading.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const practice = async (page) => (await rowsIn(page, 'running')).find((r) => r.name === 'practice')?.state ?? null;
const count = (page) => page.locator('.topbar .count').textContent();
/** 화면에 보이는 연습과 문제. 저장이 화면을 따라온 뒤에 읽는다 */
const round = (page) => soon(async () => { const p = await practice(page); assert.equal(p.at + 1, Number((await count(page)).split(' ')[0])); return p; });
const drillAt = async (page) => { const p = await round(page); return p.drills[p.at]; };
const at = (page, n, of) => page.locator('.topbar .count', { hasText: new RegExp(`^${n} / ${of}$`) }).waitFor();
const TONES = ['1성', '2성', '3성', '4성', '경성'];
const tap = async (page, tones) => { for (const t of tones) await page.locator('.tone-keys').getByRole('button', { name: TONES[t - 1], exact: true }).tap(); };
const wrongOf = (tones) => tones.map((t) => (t % 4) + 1);
const kind = kindOf;
const said = (page) => page.evaluate(() => window.__said);

/** 표현장의 연습에서 종류를 정해 시작 */
async function start(page, name) {
  await startRound(page, name);
}
/** 며칠을 한 사람의 표현장 */
async function learned(phone) {
  const page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await settled(page);
  await notebook(page);
  return page;
}

for (const [name, options, size] of [['', {}, null], ['어두운 화면과 가장 큰 글자에서 ', { colorScheme: 'dark' }, 53]]) test(`${name}마친 대화와 글을 다시 연다: 몇 번이든 듣고 줄마다 따라 말하고 문장을 듣는다. 저장된 것은 하나도 바뀌지 않는다`, { timeout: 90_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const shoot = async (at) => { assert.equal(await overflowX(page), 0, at); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${size ? '큰 글자' : '밝은 화면'}-${at}.png` }); };
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await press(page, '오늘 시작');
  await finishDay(page);
  await press(page, '닫기');
  await settled(page);
  await setTime(phone, '2026-12-25T09:00');
  await page.reload();
  await settled(page);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await readTo(page, 'done');
  await press(page, '닫기');
  await settled(page);
  await notebook(page);
  // 앞의 저장이 모두 끝난 모습
  let before = await page.evaluate(dump);
  await soon(async () => { await page.waitForTimeout(150); const last = before; before = await page.evaluate(dump); assert.deepEqual(before, last); });
  await shoot('표현장의 줄');
  await page.getByRole('button', { name: /^마친 대화와 글/ }).tap();
  await settled(page);
  const rows = page.locator('.nb-row');
  assert.equal(await rows.count(), 2);
  assert.match(await rows.first().innerText(), new RegExp(`${ARTICLE.title}[\\s\\S]*오늘[\\s\\S]*영어 글`));
  assert.match(await rows.last().innerText(), /12\.24\.[\s\S]*중국어 대화/);
  await audit(page, '마친 대화와 글');
  await shoot('마친 대화와 글');
  // 글: 누른 문장의 소리와 전체
  await rows.first().locator('button').tap();
  await settled(page);
  await audit(page, '소리 내어 읽기');
  await shoot('소리 내어 읽기');
  await page.locator('.say').nth(1).tap();
  const second = await page.locator('.say').nth(1).textContent();
  await page.waitForFunction((t) => window.__said.at(-1) === t, second);
  const from = (await said(page)).length;
  await press(page, '전체 듣기');
  await page.waitForFunction((n) => window.__said.length > n + 2, from);
  await press(page, '목록으로');
  await settled(page);
  // 대화: 글 없이 듣기는 몇 번이든, 그다음 줄마다
  await rows.last().locator('button').tap();
  await settled(page);
  assert.equal(await page.locator('.frame-main [lang|="zh"]:visible').filter({ hasText: /[\u4e00-\u9fff]{4}/ }).count(), 0, '글이 보이지 않는다');
  for (let i = 0; i < 4; i++) { await page.getByRole('button', { name: /^(다시 )?듣기$/ }).tap(); await page.getByRole('button', { name: '다시 듣기', exact: true }).waitFor(); }
  await shoot('다시 듣기');
  await press(page, '줄마다 따라 말하기');
  await settled(page);
  await audit(page, '따라 말하기');
  while (await page.getByRole('button', { name: '다음 줄' }).count()) { await press(page, '다음 줄'); await settled(page); }
  await page.locator('.foot-pair').getByRole('button', { name: '목록으로' }).tap();
  await settled(page);
  assert.equal(await rows.count(), 2);
  await press(page, '표현장으로');
  await settled(page);
  assert.deepEqual((await page.evaluate(dump)).stores, before.stores);
});

/** 네 음절이고 소리 나는 성조가 적힌 것과 다른 단어를 넣는다 */
const four = (list) => list.map((e) => (e.lemma === '散步' ? { ...e, id: 'zh:一模一樣:w1', key: '一模一樣', lemma: '一模一樣', read: 'yīmúyīyàng', ko: '아주 똑같다', ex: [{ text: '這兩把傘一模一樣。', ko: '이 두 우산은 아주 똑같다.' }] } : e));

test('성조: 보고 누른다. 맞히면 소리를 내고 저절로 다음 문제로, 틀리면 맞는 성조를 보이며 멈춘다. 잘못 누른 답은 거둔다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await learned(phone);
  await start(page, '성조');
  const { drills } = await round(page);
  const total = drills.length;
  const i = drills.findIndex((d, k) => d.mode === 'see' && drills[k + 1]?.mode === 'see');
  assert.ok(i >= 0, drills.map((d) => d.mode).join());
  for (let k = 0; k < i; k++) { await at(page, k + 1, total); await settled(page); await tap(page, drills[k].tones); }
  await at(page, i + 1, total);
  await settled(page);
  // 답은 하기 전에 화면 어디에도 없다
  await page.locator('.tone-word', { hasText: drills[i].word }).waitFor();
  assert.ok(!(await page.locator('.frame').innerText()).includes(drills[i].read));
  await tap(page, drills[i].tones);
  await at(page, i + 2, total);
  assert.ok((await said(page)).includes(drills[i].word), '맞힌 단어의 소리');
  // 틀리면 멈추고, 그 자리에서 맞는 읽기와 소리가 나온다
  const drill = drills[i + 1];
  const own = async () => (await rowsIn(page, 'cards')).filter((c) => c.itemId === drill.itemId && c.dir === 'produce');
  const before = await own();
  await settled(page);
  await tap(page, wrongOf(drill.tones));
  await page.locator('.tone-said b', { hasText: drill.read }).waitFor();
  assert.equal((await page.locator('.tone-slot b').allTextContents()).join(''), drill.read.replace(/[\s']/g, '').toLowerCase(), '본 문제는 적힌 성조');
  assert.equal((await said(page)).at(-1), drill.word);
  // 틀린 말은 그 자리에서 자세히까지 열린다
  await page.locator('.drill-learn').getByRole('button', { name: '자세히' }).tap();
  await page.getByRole('dialog').locator('.item-ko').waitFor();
  await settled(page);
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await page.waitForTimeout(1500);
  assert.equal(await count(page), `${i + 2} / ${total}`, '틀린 화면은 저절로 넘어가지 않는다');
  await settled(page);
  await press(page, '잘못 누름');
  await soon(async () => assert.equal((await practice(page)).results.length, i + 1, '거둔 답은 세지 않는다'));
  await soon(async () => assert.deepEqual(await own(), before, '말하기에 적은 것도 거둔다'));
  await settled(page);
  await tap(page, drill.tones);
  await at(page, i + 3, total);
  // 저절로 넘어간 뒤에도 다음 답을 하기 전까지 거둘 수 있다
  await settled(page);
  await press(page, '앞 문제 다시');
  await at(page, i + 2, total);
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '앞 문제 다시' }).count(), 0, '하나까지만');
  // 하던 자리에서 이어 한다
  page = await reopen(phone, page);
  await settled(page);
  await notebook(page);
  await press(page, `연습 이어 하기 ${i + 2} / ${total}`);
  for (let k = i + 1; k < total; k++) { await at(page, k + 1, total); await settled(page); await tap(page, drills[k].tones); }
  await page.getByRole('heading', { name: '연습 완료' }).waitFor();
  assert.match(await page.locator('.receipt').innerText(), new RegExp(`맞힌 성조\\s+${total} / ${total}`));
  await press(page, '닫기');
  await page.getByRole('button', { name: /^연습 \d+$/ }).waitFor();
});

test('듣는 성조: 글자와 병음을 보이지 않고, 다음 문제의 소리는 답을 누른 그 재생에 이어진다', LIMIT, async () => {
  const phone = await kit.phone({ voiceMs: 200 });
  const page = await phone.open();
  await begin(page, chinese());
  await notebook(page);
  for (const word of ['雨傘', '蛋糕', '散步']) {
    await page.getByRole('searchbox').fill(word);
    await press(page, `${word} 넣기`);
  }
  await page.getByRole('searchbox').fill('');
  await start(page, '성조');
  const { drills } = await round(page);
  assert.deepEqual(drills.map((d) => d.mode), ['hear', 'hear', 'hear']);
  await page.waitForFunction((w) => window.__said.at(-1) === w, drills[0].word);
  const text = await page.locator('.frame').innerText();
  for (const hidden of [drills[0].word, ...drills[0].syllables, drills[0].ko]) assert.ok(!text.includes(hidden), hidden);
  const labels = await page.locator('.frame [aria-label]').evaluateAll((list) => list.map((x) => x.getAttribute('aria-label')));
  for (const hidden of [drills[0].word, ...drills[0].syllables]) assert.ok(!labels.some((x) => x.includes(hidden)), `이름표: ${hidden}`);
  const calls = await page.evaluate(() => window.__calls.length);
  await tap(page, drills[0].tones);
  await page.locator('.tone-word', { hasText: drills[0].word }).waitFor();
  await at(page, 2, 3);
  assert.deepEqual((await said(page)).slice(-2), [drills[0].word, drills[1].word]);
  const later = (await page.evaluate((n) => window.__calls.slice(n), calls)).filter(([what]) => what === 'speak');
  assert.equal(later[0][1], 'click', '소리는 누른 순간에 시작한다');
  // 틀리면 들은 단어의 글자와 읽기가 나온다. 듣고 틀린 것은 카드에 적지 않는다
  await settled(page);
  const cards = await rowsIn(page, 'cards');
  await tap(page, wrongOf(drills[1].tones));
  await page.locator('.tone-said b', { hasText: drills[1].read }).waitFor();
  await soon(async () => assert.equal((await practice(page)).results.length, 2));
  assert.deepEqual(await rowsIn(page, 'cards'), cards);
  await settled(page);
  await press(page, '다음');
  await page.waitForFunction((w) => window.__said.at(-1) === w, drills[2].word);
});

test('바뀌는 성조: 들은 문제의 맞은 칸에는 누른 성조가, 틀린 칸에는 소리 나는 성조가 있다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, chinese(four));
  await notebook(page);
  await page.getByRole('searchbox').fill('一模一樣');
  await press(page, '一模一樣 넣기');
  await page.getByRole('searchbox').fill('');
  await start(page, '성조');
  // 적힌 것은 yī mú yī yàng, 소리는 yì mú yí yàng. 첫 一을 3성으로, 셋째 一을 들은 대로 2성으로
  await tap(page, [3, 2, 2, 4]);
  await page.locator('.tone-said b').waitFor();
  const slots = await page.locator('.tone-slot').evaluateAll((list) => list.map((el) => [el.dataset.state, el.innerText.replace(/\s+/g, ' ').trim()]));
  assert.deepEqual(slots, [['wrong', 'yǐ yì 4성'], ['right', 'mú 2성'], ['right', 'yí 2성'], ['right', 'yàng 4성']]);
  assert.match(await page.locator('.tone-said').innerText(), /yīmúyīyàng[\s\S]*말할 때 yì mú yí yàng/);
  assert.match(await page.locator('.tone-slot').first().getAttribute('aria-label'), /3성, 맞는 성조 4성/);
});

test('중국어 음성이 없는 기기에서는 듣는 문제도 글자를 보인다', LIMIT, async () => {
  const phone = await kit.phone({ voice: 'none' });
  const page = await phone.open();
  await begin(page, chinese());
  await notebook(page);
  await page.getByRole('searchbox').fill('雨傘');
  await press(page, '雨傘 넣기');
  await page.getByRole('searchbox').fill('');
  await start(page, '성조');
  await page.locator('.tone-word', { hasText: '雨傘' }).waitFor();
  assert.deepEqual(await page.locator('.tone-slot').allInnerTexts(), ['yu', 'san']);
  await tap(page, [3, 3]);
  await page.getByRole('heading', { name: '연습 완료' }).waitFor();
});

test('문장 순서: 조각을 놓고 맞춰 본다. 순서가 다르면 두 문장을 나란히 보이고, 맞을 수 없는 순서와 모르는 순서를 가려 말한다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await learned(phone);
  await start(page, '문장 순서');
  const drill = await drillAt(page);
  const piece = (text) => page.locator('.order-bank .order-piece:not([disabled])').filter({ hasText: text }).first();
  const check = page.getByRole('button', { name: '맞춰 보기' });
  assert.equal(await check.getAttribute('aria-disabled'), 'true');
  const other = [...drill.right.slice(1), drill.right[0]];
  for (const x of other) await piece(x).tap();
  await check.tap();
  // 첫 조각을 끝으로 보내면 마침표가 가운데에 온다: 맞을 수 없는 순서
  const says = () => page.locator('.order-both .note').textContent();
  await page.locator('.order-both').waitFor();
  assert.equal(await says(), '원래 문장과 다름');
  const texts = (await page.locator('.order-both p[lang]').allTextContents()).map((t) => t.replace(/\s/g, ''));
  assert.deepEqual(texts, [other.join(''), drill.right.join('')].map((t) => t.replace(/\s/g, '')));
  assert.doesNotMatch(await page.locator('.frame').innerText(), /틀림/);
  await settled(page);
  await press(page, '다시 놓기');
  await settled(page);
  assert.equal(await page.locator('.order-tray .order-piece').count(), drill.pieces.length, '놓던 것에서 고친다');
  const clear = async () => { for (let i = 0; i < drill.pieces.length; i++) await page.locator('.order-tray .order-piece').first().tap(); };
  await clear();
  for (const x of [drill.right[1], drill.right[0], ...drill.right.slice(2)]) await piece(x).tap();
  await check.tap();
  await page.locator('.order-both').waitFor();
  assert.equal(await says(), '원래 문장과 다름 · 다른 순서도 되는 때가 있음');
  await settled(page);
  await press(page, '다시 놓기');
  await settled(page);
  await clear();
  for (const x of drill.right) await piece(x).tap();
  await check.tap();
  await page.getByText('원래 문장과 같음').waitFor();
  await page.locator('.topbar .count', { hasText: /^2 / }).waitFor();
});

test('연습의 종류를 눌러도 줄이 움직이지 않는다', LIMIT, async () => {
  const page = await learned(await kit.phone());
  await page.getByRole('button', { name: /^연습 / }).tap();
  await settled(page);
  const top = async () => { await page.waitForTimeout(80); return Math.round((await kind(page, '성조').boundingBox()).y); };
  await kind(page, '뜻 떠올리기').tap();
  const was = await top();
  await kind(page, '성조').tap();
  assert.equal(await top(), was);
});

test('빈칸을 틀린 뒤 [다음]을 누르면 다음 문제의 칸에 이어 쓴다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  const [head, ...rest] = ARTICLE.text.split('\n\n');
  await addText(page, { ...ARTICLE, text: [head, 'The crew ran out of blue paint before noon.', ...rest].join('\n\n') });
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  for (const [word, ko] of [['ran', /다 써 버리다/], ['gave', /포기하다/]]) { await tapWord(page, word); await page.locator('.slip').getByRole('button', { name: ko }).tap(); await settled(page); }
  await readTo(page, 'done');
  await press(page, '닫기');
  await settled(page);
  await notebook(page);
  await start(page, '내 글의 빈칸');
  await press(page, '모름');
  await settled(page);
  await press(page, '다음');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '답');
});

test('빈칸과 영어의 긴 문장: 읽은 글의 표현을 쳐 넣고, 덩어리를 차례로 놓는다. 글이 없을 때는 그 종류가 없다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await notebook(page);
  await page.getByRole('searchbox').fill('ladder');
  await press(page, 'ladder 넣기');
  await page.getByRole('searchbox').fill('');
  await page.getByRole('button', { name: /^연습 / }).tap();
  await settled(page);
  assert.equal(await kind(page, '내 글의 빈칸').count(), 0, '낼 것이 없는 종류는 보이지 않는다');
  assert.equal(await kind(page, '성조').count(), 0, '영어에는 성조가 없다');
  await press(page, '뒤로');
  await settled(page);
  await press(page, '홈으로');
  await settled(page);
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'gave');
  await page.locator('.slip').getByRole('button', { name: /포기하다/ }).tap();
  await readTo(page, 'done');
  await press(page, '닫기');
  await settled(page);
  await notebook(page);
  await start(page, '내 글의 빈칸');
  const box = page.getByLabel('답', { exact: true });
  assert.doesNotMatch(await page.locator('.frame').innerText(), /gave up/);
  await page.getByText('포기하다 · 단어 2개').waitFor();
  await box.fill('gave in');
  await press(page, '확인');
  await page.locator('.cloze b', { hasText: 'gave up' }).waitFor();
  await page.locator('.cloze-mine del', { hasText: 'gave in' }).waitFor();
  await page.locator('.drill-learn').getByRole('button', { name: '자세히' }).waitFor();
  await settled(page);
  await press(page, '다시 쓰기');
  await settled(page);
  assert.equal(await box.inputValue(), 'gave in');
  await press(page, '모름');
  await page.locator('.cloze b', { hasText: 'gave up' }).waitFor();
  assert.equal(await page.locator('.cloze-mine').count(), 0);
  await settled(page);
  await press(page, '다시 쓰기');
  await settled(page);
  // 한 글자만 다르면 맞은 것이지만 멈추어 다른 곳을 보인다
  await box.fill('gage up');
  await press(page, '확인');
  await page.getByText('맞음 · 글자만 다름').waitFor();
  assert.equal(await page.locator('.cloze-mine del').innerText(), 'gage up');
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.cloze b').innerText(), 'gave up', '저절로 넘어가지 않는다');
  await audit(page, '한 글자만 다른 빈칸');
  await press(page, '다시 쓰기');
  await settled(page);
  await box.fill('Give up');
  await box.press('Enter');
  await page.getByRole('heading', { name: '연습 완료' }).waitFor();
  assert.match(await page.locator('.receipt').innerText(), /맞힌 빈칸\s+1 \/ 1/);
  await press(page, '닫기');
  await settled(page);
  await start(page, '문장 순서');
  const drill = await drillAt(page);
  assert.equal(drill.lang, 'en');
  await page.getByRole('heading', { name: '긴 문장의 순서' }).waitFor();
  for (const x of drill.right) await page.locator('.order-bank .order-piece', { hasText: x }).first().tap();
  await press(page, '맞춰 보기');
  await page.getByText('원래 문장과 같음').waitFor();
});

test('대화를 한 날의 끝: 성조가 몇 개인지 알리고, 건너뛰기가 답하기만큼 쉽다. 하면 완료 화면이 저절로 나온다', LIMIT, async () => {
  for (const isSkipped of [false, true]) {
    const phone = await kit.phone();
    const page = await phone.open();
    await firstRun(page);
    await press(page, '오늘 시작');
    await finishDay(page, { tones: 'stop' });
    await page.getByText(/^오늘 대화의 성조 \d개$/).waitFor();
    const { tones, record } = await soon(async () => { const { state } = (await rowsIn(page, 'running')).find((r) => r.name === 'day'); assert.ok(state.tones); return state; });
    assert.ok(record.done, '누르지 않아도 하루는 마친 것이다');
    assert.ok(tones.drills.length <= 3);
    if (isSkipped) await press(page, '건너뛰기');
    else for (const [i, d] of tones.drills.entries()) { await at(page, i + 1, tones.drills.length); await settled(page); await tap(page, d.tones); }
    await page.locator('h1', { hasText: '오늘 완료' }).waitFor();
    await soon(async () => assert.equal((await rowsIn(page, 'log')).filter((e) => e.src === 'drill').length, isSkipped ? 0 : tones.drills.length));
  }
});

test('답이 나와도 음절의 칸은 제자리다', LIMIT, async () => {
  for (const size of [{ width: 375, height: 812 }, { width: 320, height: 568 }]) {
    const phone = await kit.phone({ viewport: size, screen: size, voiceMs: 1500 });
    const page = await phone.open();
    await begin(page, chinese(four));
    await notebook(page);
    for (const word of ['一模一樣', '雨傘']) { await page.getByRole('searchbox').fill(word); await press(page, `${word} 넣기`); }
    await page.getByRole('searchbox').fill('');
    await start(page, '성조');
    const top = async () => Math.round((await page.locator('.tone-slots').boundingBox()).y);
    const before = await top();
    const { drills } = await round(page);
    await tap(page, wrongOf(drills[0].tones));
    await page.locator('.tone-said b').waitFor();
    assert.equal(await top(), before, `틀림 ${size.width}`);
    await settled(page);
    await press(page, '잘못 누름');
    await settled(page);
    await tap(page, drills[0].tones);
    await page.locator('.tone-said b').waitFor();
    assert.equal(await top(), before, `맞음 ${size.width}`);
    await at(page, 2, 2);
    assert.equal(await top(), before, `다음 문제 ${size.width}`);
  }
});

const twice = (phone) => phone.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }));
for (const [name, options, prepare] of [
  ['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['너비 320', { viewport: { width: 320, height: 568 }, screen: { width: 320, height: 568 } }], ['글자 200%', {}, twice], ['손쉬운 사용의 가장 큰 글자', {}, (phone) => setTextSize(phone, 53)],
]) {
  test(`${name}: 채점하는 연습의 모든 화면`, { timeout: 90_000 }, async () => {
    const phone = await kit.phone({ ...options, voiceMs: 1500 });
    await prepare?.(phone);
    const page = await phone.open();
    const seen = [];
    const check = async (where) => {
      seen.push(...await audit(page, where));
      assert.equal(await overflowX(page), 0, where);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${where}.png` });
    };
    await begin(page, chinese(four));
    await notebook(page);
    for (const word of ['一模一樣', '雨傘']) { await page.getByRole('searchbox').fill(word); await press(page, `${word} 넣기`); }
    await page.getByRole('searchbox').fill('');
    await page.getByRole('button', { name: /^연습 / }).tap();
    await settled(page);
    await kind(page, '성조').tap();
    await check('연습의 종류');
    await page.getByRole('button', { name: /^시작/ }).tap();
    await page.locator('.topbar .count').waitFor();
    await settled(page);
    const { drills } = await round(page);
    const four4 = drills.findIndex((d) => d.syllables.length === 4);
    assert.equal(drills.length, 2);
    if (four4 === 1) { await tap(page, drills[0].tones); await at(page, 2, 2); await settled(page); }
    await check('듣는 성조');
    await tap(page, [2, 2]);
    await check('누르는 중');
    await tap(page, [1, 1]);
    await settled(page);
    await check('틀린 성조');
    await press(page, '잘못 누름');
    await settled(page);
    await tap(page, drills[four4].tones);
    await page.locator('.tone-said b', { hasText: drills[four4].read }).waitFor();
    await check('맞힌 성조');
    if (four4 === 0) { await at(page, 2, 2); await settled(page); await tap(page, drills[1].tones); }
    await page.getByRole('heading', { name: '연습 완료' }).waitFor();
    await check('성조의 완료');
    assert.deepEqual(seen.flatMap(copyFaults), []);
  });

  test(`${name}: 순서와 하루의 끝의 화면`, { timeout: 90_000 }, async () => {
    const phone = await kit.phone(options);
    await prepare?.(phone);
    const page = await phone.open();
    const seen = [];
    const check = async (where) => {
      seen.push(...await audit(page, where));
      assert.equal(await overflowX(page), 0, where);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${where}.png` });
    };
    await firstRun(page);
    await press(page, '오늘 시작');
    await finishDay(page, { tones: 'stop' });
    await settled(page);
    await check('하루의 끝');
    await press(page, '건너뛰기');
    await settled(page);
    await press(page, '닫기');
    await settled(page);
    await notebook(page);
    await start(page, '문장 순서');
    await check('순서 놓기 전');
    const { pieces, right } = await drillAt(page);
    const bank = page.locator('.order-bank .order-piece:not([disabled])');
    await bank.first().tap();
    await check('순서 놓는 중');
    await page.locator('.order-tray .order-piece').first().tap();
    for (const x of [...right.slice(1), right[0]]) await bank.filter({ hasText: x }).first().tap();
    assert.equal(await page.locator('.order-tray .order-piece').count(), pieces.length);
    await press(page, '맞춰 보기');
    await settled(page);
    await check('순서가 다름');
    assert.deepEqual(seen.flatMap(copyFaults), []);
  });
}
