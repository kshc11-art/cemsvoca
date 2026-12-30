// 자료를 문장으로(0.14.0): 예문 보관함(찾기, 별표, 소리, 단어의 쪽지)과 자료 점검, 복습에 나온 연어. 단어와 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { entry } from '../store/lib.ts';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { press, settled } from './lib/learner.mjs';
import { learning } from './lib/library.mjs';
import { closeSheet, notebook, sheet, sheetGone, topSheet } from './lib/notebook.mjs';

const kit = use();
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const LOOKS = [['', {}, null], ['어두운 화면과 가장 큰 글자에서 ', { colorScheme: 'dark' }, 53]];
const zh = (lemma, read, ko, more) => entry(lemma, { lang: 'zh-TW', sheet: 'hsk', read, ko, ...more });
/** 만난 말에 더할 것: 교재에서 온 예문, 번역 없는 예문, 뜻이 같은 두 말, 個뿐인 양사 */
const MORE = [
  zh('打算', 'dǎsuàn', '~할 생각이다', { ex: [{ text: '我打算下個月去海邊。', ko: '다음 달에 바닷가에 갈 생각이다.', seg: ['我', '打算', '下', '個', '月', '去', '海邊', '。'], read: ['wǒ', 'dǎsuàn', 'xià', 'ge', 'yuè', 'qù', 'hǎibiān', ''] },
    { text: '你週末打算做什麼？', ko: '주말에 뭐 할 생각이야?', tb: true, ref: 'b1', at: [3, 5], seg: ['你', '週末', '打算', '做', '什麼', '？'], read: ['nǐ', 'zhōumò', 'dǎsuàn', 'zuò', 'shénme', ''] }] }),
  zh('盒子', 'hézi', '상자', { ex: [{ text: '桌上的盒子是空的。', ko: '' }], extra: { measure: '個' } }), zh('箱子', 'xiāngzi', '상자', { ex: [{ text: '搬家的箱子還沒打開。', ko: '이사 상자를 아직 열지 않았다.' }] }),
  entry('rung', { ko: '사다리의 한 단', ex: [{ text: 'The third rung feels loose.', ko: '' }] }),
];
const rows = (page) => page.locator('.bank > li');
const search = (page) => page.getByRole('searchbox');
const chip = (page, name) => page.getByRole('group', { name: '예문의 갈래' }).getByRole('button', { name: new RegExp(`^${name} `) });
const numberOf = async (locator) => Number((await locator.getAttribute('aria-label')).match(/(\d+)$/)[1]);
const tab = (page, name) => page.getByRole('radio', { name: new RegExp(`^${name}`) });
async function openBank(page) { await notebook(page); await page.getByRole('button', { name: /^예문 보관함/ }).tap(); await settled(page); }

for (const [look, options, size] of LOOKS) test(`${look}예문 보관함: 만난 말의 예문, 교재, 대화를 두 언어로 찾고 듣고, 별표가 남고, 누른 단어의 쪽지와 자세히가 열린다`, { timeout: 120_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  let page = await phone.open();
  await learning(page, undefined, undefined, MORE);
  await notebook(page);
  const total = Number((await page.getByRole('button', { name: /^예문 보관함/ }).innerText()).match(/\d+/)[0]);
  await page.getByRole('button', { name: /^예문 보관함/ }).tap();
  await settled(page);
  let sum = 0;
  for (const lang of ['영어', '중국어']) {
    await tab(page, lang).tap();
    const all = await numberOf(chip(page, '전체'));
    sum += all;
    await soon(async () => assert.equal(await rows(page).count(), all));
    const parts = await page.getByRole('group', { name: '예문의 갈래' }).getByRole('button').evaluateAll((els) => els.slice(2).map((el) => Number(el.getAttribute('aria-label').match(/\d+$/)[0])));
    assert.equal(parts.reduce((a, b) => a + b, 0), all, '갈래의 합');
    await audit(page, `${lang} 보관함`); await shot(page, `${look}${lang}-보관함`);
    assert.equal(await overflowX(page), 0);
  }
  assert.equal(sum, total, '표현장의 수와 같다');
  // 글자, 성조 없는 병음, 우리말로. 갈래로 좁힌다
  for (const [q, want] of [['打算', 2], ['dasuan', 2], ['바닷가', 1], ['週末', 1]]) {
    await search(page).fill(q);
    await soon(async () => assert.equal(await rows(page).count(), want, q));
  }
  await search(page).fill('dasuan');
  await chip(page, '교재').tap();
  await soon(async () => assert.equal(await rows(page).count(), 1));
  assert.match(await rows(page).innerText(), /주말에 뭐 할 생각이야\?[\s\S]*교재/);
  // 별표: 나갔다 와도, 앱을 다시 열어도 남고 맨 앞에 선다
  await rows(page).getByRole('button', { name: '별표' }).tap();
  await soon(async () => assert.equal((await rowsIn(page, 'flags')).filter((f) => f.star).length, 1));
  await rows(page).getByRole('button', { name: '문장 듣기' }).tap();
  assert.equal(await page.evaluate(() => window.__said.at(-1)), '你週末打算做什麼？');
  page = await reopen(phone, page);
  await openBank(page);
  await tab(page, '중국어').tap();
  await soon(async () => assert.match(await rows(page).first().innerText(), /주말에 뭐 할/));
  await chip(page, '별표').tap();
  await soon(async () => assert.equal(await rows(page).count(), 1));
  // 누른 단어의 쪽지: 줄이 움직이지 않는다. 자세히까지
  const row = rows(page).first();
  const at = () => row.locator('.word').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  const before = await at();
  await row.locator('.word', { hasText: '打算' }).tap();
  const slip = page.locator('.slip');
  await slip.waitFor();
  assert.match(await slip.innerText(), /打算[\s\S]*~할 생각이다/);
  if (!size) assert.deepEqual(await at(), before);
  await audit(page, '보관함의 쪽지'); await shot(page, `${look}보관함의 쪽지`);
  await slip.getByRole('button', { name: '자세히' }).tap();
  await sheet(page).locator('.item-ko', { hasText: '~할 생각이다' }).waitFor();
  await closeSheet(page);
  await slip.getByRole('button', { name: '닫기' }).tap();
  await slip.waitFor({ state: 'detached' });
  // 자료에 없는 말은 없다고 한다
  await row.locator('.word', { hasText: '週末' }).tap();
  await slip.waitFor();
  assert.match(await slip.innerText(), /뜻 없음/);
  await slip.getByRole('button', { name: '닫기' }).tap();
  await row.getByRole('button', { name: '별표' }).tap();
  await page.getByRole('heading', { name: '별표 없음' }).waitFor();
  await audit(page, '별표 없음');
});

test('아직 만나지 않은 단어의 예문도 찾는다. 별표를 달면 적은 글이 없어도 남고, 쪽지에서 복습에 넣을 수 있다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await learning(page, undefined, undefined, MORE);
  // 표현장에서 찾던 글로 바로 연다
  await notebook(page);
  await search(page).fill('sunrise');
  assert.equal(await page.getByRole('button', { name: /^예문에서/ }).count(), 0, '만난 말의 예문에는 없다');
  await search(page).fill('打算');
  await page.getByRole('button', { name: /^예문에서 2/ }).tap();
  await settled(page);
  assert.deepEqual([await search(page).inputValue(), await rows(page).count(), await tab(page, '중국어').isChecked()], ['打算', 2, true]);
  await tab(page, '영어').tap();
  await search(page).fill('sunrise');
  await soon(async () => assert.equal(await rows(page).count(), 1));
  assert.match(await rows(page).innerText(), /The harbour was quiet at sunrise\.[\s\S]*새 단어/);
  await rows(page).getByRole('button', { name: '별표' }).tap();
  await soon(async () => assert.equal((await rowsIn(page, 'flags')).filter((f) => f.star).length, 1));
  page = await reopen(phone, page);
  await openBank(page);
  await tab(page, '영어').tap();
  await chip(page, '별표').tap();
  await soon(async () => assert.match(await rows(page).innerText(), /quiet at sunrise/));
  await rows(page).locator('.word', { hasText: 'harbour' }).tap();
  const slip = page.locator('.slip');
  await slip.waitFor();
  await audit(page, '새 단어의 쪽지');
  assert.match(await slip.innerText(), /harbour[\s\S]*항구/);
  // 뜻이 둘이면 누른 뜻의 자세히에서 넣는다
  await slip.locator('li .sense', { hasText: '항구' }).tap();
  await sheet(page).getByRole('button', { name: '복습에 넣기' }).tap();
  await soon(async () => assert.ok((await rowsIn(page, 'cards')).some((c) => c.itemId.startsWith('en:harbour') && c.status === 'candidate')));
  await closeSheet(page);
});

for (const [look, options, size] of LOOKS) test(`${look}자료 점검: 빈 곳만 세고, 줄을 누르면 고치기가 열리고, 고치면 그 줄이 없어진다. 뜻이 같은 말과 個뿐인 양사는 뒤에 있고 세지 않는다`, { timeout: 90_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  // 예문의 번역이 모두 있는 말만 남기고, 빈 곳은 둘(영어 하나, 중국어 하나)
  await learning(page, (lemma) => (MORE.some((e) => e.lemma === lemma) ? {} : null), undefined, MORE);
  await press(page, '설정');
  await settled(page);
  const line = page.getByRole('button', { name: /^자료 점검/ });
  const gaps = Number((await line.innerText()).match(/손볼 것 (\d+)/)[1]);
  await line.tap();
  await settled(page);
  const kinds = page.getByRole('group', { name: '손볼 것' }).getByRole('button');
  const numbers = {};
  for (const lang of ['영어', '중국어']) {
    await tab(page, lang).tap();
    numbers[lang] = await kinds.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    assert.match(numbers[lang][0], /^(번역|예문) 없음/, '빈 곳이 먼저 열린다');
    assert.equal(await kinds.first().getAttribute('aria-pressed'), 'true');
    await audit(page, `${lang} 자료 점검`); await shot(page, `${look}${lang}-점검`);
  }
  const count = (list) => list.filter((x) => !/^(뜻이 같은|양사)/.test(x)).reduce((n, x) => n + Number(x.match(/\d+$/)[0]), 0);
  assert.equal(count(numbers['영어']) + count(numbers['중국어']), gaps, '갈피와 설정의 수는 빈 곳만');
  assert.deepEqual(numbers['중국어'].slice(-2), ['뜻이 같은 말 1', '양사 個뿐 1']);
  await kinds.filter({ hasText: '뜻이 같은 말' }).tap();
  assert.deepEqual(await page.locator('.check-twins button').evaluateAll((els) => els.map((el) => el.firstChild.textContent)), ['盒子', '箱子']);
  await audit(page, '뜻이 같은 말');
  await page.locator('.check-twins button').first().tap();
  await sheet(page).locator('.item-ko', { hasText: '상자' }).waitFor();
  await closeSheet(page);
  await kinds.filter({ hasText: '번역 없음' }).tap();
  const mine = page.locator('.check-list .ed-open', { hasText: '桌上的盒子是空的。' });
  await mine.tap();
  await topSheet(page).getByLabel('번역').fill('책상 위의 상자는 비어 있다.');
  await topSheet(page).getByRole('button', { name: '저장' }).tap();
  await sheetGone(page);
  await mine.waitFor({ state: 'detached' });
  await press(page, '설정으로');
  await settled(page);
  assert.match(await page.getByRole('button', { name: /^자료 점검/ }).innerText(), new RegExp(`손볼 것 ${gaps - 1}`));
});

for (const [look, options, size] of LOOKS) {
  test(`${look}복습에 문장 대신 연어가 나온다: 영어는 읽고, 중국어는 듣는다. 제외하면 자세히에서 되돌린다`, LIMIT, async () => {
    for (const [lemma, lang] of [['appointment', 'en'], ['雨傘', 'zh-TW']]) {
      const phone = await kit.phone(options);
      if (size) await setTextSize(phone, size);
      const page = await phone.open();
      // 간격이 7일을 넘고 판정이 셋째인 카드 하나만
      await learning(page, (l) => (l === lemma ? { s: 9, reps: 3 } : null));
      await press(page, '오늘 시작');
      await settled(page);
      const phrase = lang === 'en' ? await page.locator('.words .vh').textContent() : await page.evaluate(() => window.__said.at(-1));
      assert.ok(phrase.includes(lemma) && phrase !== lemma && phrase.length < 24, phrase);
      await audit(page, '연어의 앞');
      await press(page, '답 보기');
      await settled(page);
      await page.getByRole('button', { name: '연어 듣기' }).waitFor();
      await audit(page, '연어의 답'); await shot(page, `연어-${lang}`);
      await press(page, '연어 제외');
      await page.getByRole('menuitem', { name: '모호한 물음' }).tap();
      await soon(async () => assert.match((await rowsIn(page, 'flags')).find((f) => !f.resolved)?.sentenceRef ?? '', /^c:/));
      await page.getByRole('button', { name: /^(닫기|홈으로|멈추고)/ }).first().tap();
      await settled(page);
      if (!(await page.locator('.home-date').count())) await press(page, '홈으로');
      await notebook(page);
      await page.locator('.nb-row > button', { hasText: lemma }).first().tap();
      await sheet(page).getByRole('heading', { name: '제외한 연어' }).waitFor();
      await audit(page, '제외한 연어');
      await sheet(page).getByRole('button', { name: '되돌리기' }).tap();
      await soon(async () => assert.ok((await rowsIn(page, 'flags')).every((f) => f.resolved)));
      await phone.context.close();
    }
  });
}
