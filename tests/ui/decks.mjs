// 덱: 새 덱의 제안과 조건, 홈의 줄, 단어 확인에서 다음 날의 복습까지, 답 화면의 표시.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, deckSheet, english, inSheet, newDeck } from './lib/library.mjs';
import { closeSheet, notebook, sheet, sheetGone } from './lib/notebook.mjs';

const kit = use();
const count = (page) => sheet(page).locator('.deck-count');
const said = (page) => page.evaluate(() => window.__said);

test('새 덱: 첫 제안, 조건과 수, 확인된 값만, 만든 후 홈의 줄. 단추는 하나다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english(), chinese());
  await deckSheet(page);
  await sheet(page).getByText('만든 덱 없음').waitFor();
  await inSheet(page, '새 덱').tap();
  // 처음 화면에는 담을 것, 이름, 목표일뿐이다. 영어의 첫 제안은 표현이다.
  await count(page).getByText('10개').waitFor();
  assert.equal(await inSheet(page, '표현').getAttribute('aria-pressed'), 'true');
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 표현');
  assert.equal(await sheet(page).getByRole('switch').count(), 0);
  await sheet(page).getByRole('radio', { name: '중국어' }).tap();
  await count(page).getByText('4개').waitFor();
  assert.equal(await inSheet(page, '자주 쓰는 단어').getAttribute('aria-pressed'), 'true');
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '중국어 자주 쓰는 단어');
  // 대만에서 달리 말하는 단어는 HSK를 조건으로 할 때만 들어간다.
  await inSheet(page, '전체').tap();
  await count(page).getByText('7개').waitFor();
  await inSheet(page, 'HSK 단어').tap();
  await count(page).getByText('8개').waitFor();

  await sheet(page).getByRole('radio', { name: '영어' }).tap();
  await inSheet(page, '자주 쓰는 단어').tap();
  await count(page).getByText('7개').waitFor();
  await inSheet(page, /조건과 순서/, false).tap();
  await sheet(page).getByRole('group', { name: 'CEFR' }).getByRole('button', { name: /^B1/ }).tap();
  await inSheet(page, '2개 적용').waitFor();
  await sheet(page).getByRole('switch', { name: '확인된 값만' }).tap();
  await inSheet(page, '1개 적용').tap();
  await count(page).getByText('1개').waitFor();
  assert.equal(await inSheet(page, '직접 정함').getAttribute('aria-pressed'), 'true');
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 단어');
  // 표현 덱의 조건을 열면 '표현'이 켜져 있고, 조건을 바꾸어도 표현 덱이다.
  await inSheet(page, '표현').tap();
  await count(page).getByText('10개').waitFor();
  await inSheet(page, /조건과 순서/, false).tap();
  const kinds = sheet(page).getByRole('group', { name: '종류', exact: true }).getByRole('button');
  await kinds.first().waitFor();
  assert.deepEqual(await kinds.evaluateAll((list) => list.map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])), [['단어 12', 'false'], ['표현 10', 'true']]);
  await sheet(page).getByRole('group', { name: '격식' }).getByRole('button', { name: /^중립/ }).tap();
  await inSheet(page, '8개 적용').tap();
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 표현');
  await inSheet(page, /조건과 순서/, false).tap();
  await sheet(page).getByRole('group', { name: '표현 종류' }).getByRole('button', { name: /^구동사/ }).tap();
  await inSheet(page, '4개 적용').tap();
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 구동사');
  await inSheet(page, '표현').tap();
  await count(page).getByText('10개').waitFor();
  await sheet(page).getByLabel('이름').fill('여행 표현');
  await inSheet(page, '만들기').tap();
  await sheet(page).getByRole('switch', { name: '여행 표현' }).waitFor();
  await sheet(page).getByText('0 / 10').first().waitFor();
  await sheet(page).getByText('표현 · 파일순').waitFor();
  await closeSheet(page);
  await page.getByRole('button', { name: /여행 표현.*0 \/ 10/ }).waitFor();
  assert.deepEqual(await page.locator('.timebar b').allTextContents(), ['복습', '단어', '대화', '써 보기']);
  assert.equal(await page.locator('.scene .tag-title').textContent(), '買飲料', '대화 과정은 그대로 오늘의 물건이다');
  assert.deepEqual(await page.locator('.frame-foot button').allTextContents(), ['오늘 시작']);
  const [deck] = await rowsIn(page, 'decks');
  assert.deepEqual([deck.name, deck.kind, deck.on, deck.query.not], ['여행 표현', 'words', true, ['tw:other']]);
});

test('단어 확인: 몰랐던 단어만 다음 날 복습에 나오고, 이어서 대화로 간다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await where(page), 'front');
  assert.match(await page.locator('.words .vh').textContent(), /give up/);
  assert.equal(await page.locator('.word[data-state="key"]').textContent(), 'giveup');
  assert.equal(await page.getByText('포기하다').count(), 0, '앞면에는 뜻이 없다');
  await press(page, '답 보기');
  await page.getByText('포기하다').waitFor();
  assert.equal(await page.locator('.attrs').textContent(), 'CEFR B2? 추정', '중립은 답 화면에 보이지 않는다');
  const unknown = () => page.getByRole('button', { name: '몰랐음, 내일부터 복습' });
  const known = () => page.getByRole('button', { name: '알았음, 복습 없음' });
  await settled(page);
  await unknown().dblclick();
  await settled(page);
  assert.equal((await rowsIn(page, 'items')).filter((it) => it.by === 'library').length, 1, '두 번 눌러도 한 단어다');
  await page.getByText('2번째').waitFor();
  // 도중에 닫아도 그 자리다.
  page = await reopen(phone, page);
  await press(page, '이어 하기');
  await page.getByText('2번째').waitFor();
  await press(page, '답 보기');
  await settled(page);
  await known().tap();
  let n = 2;
  for (; await where(page) === 'front'; n++) { await settled(page); await press(page, '답 보기'); await settled(page); await known().tap(); await settled(page); }
  assert.equal(n, 10);
  assert.equal(await where(page), 'listen', '확인을 마치면 대화가 이어진다');
  assert.deepEqual((await rowsIn(page, 'cards')).map((c) => [c.itemId, c.status, c.dir]), [['en:give up:up1', 'candidate', 'read']]);
  await finishDay(page);
  await page.locator('.entry', { hasText: '단어 확인' }).getByText('10').waitFor();
  assert.equal(await page.getByText('낱말').count(), 0);
  await press(page, '닫기');
  // 홈의 수는 처음부터 새 수다.
  await page.getByRole('button', { name: /영어 표현.*10 \/ 10/ }).waitFor();

  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.match(await page.locator('.words .vh').textContent(), /give up/);
  await press(page, '답 보기');
  await page.locator('.due-main', { hasText: 'give up' }).waitFor();
});

test('중국어 단어는 소리로 묻고, 문장의 낱말을 나누어 그 단어만 표시한다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, chinese());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await page.getByRole('heading', { name: '소리만 듣고 뜻 떠올리기' }).waitFor();
  assert.deepEqual(await said(page), ['外面下雨，你帶雨傘了嗎？'], '누르자마자 소리가 난다');
  await press(page, '다시 듣기');
  await press(page, '답 보기');
  assert.equal(await page.locator('.word[data-state="key"]').textContent(), '雨傘');
  assert.ok(await page.locator('.word').count() > 4);
  await page.getByText('밖에 비가 오는데 우산 가져왔어?').waitFor();
  assert.equal(await page.locator('.attrs').textContent(), 'TOCFL 準備二HSK 2');
});

test('AI가 쓴 예문, 확인이 필요한 뜻, 중립이 아닌 격식은 답 화면에 표시된다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  const lib = english((list) => list.map((e) => (e.lemma === 'harbour' && !e.sense ? { ...e, ex: [...e.ex].reverse(), check: true, attrs: { ...e.attrs, register: '격식' }, tags: e.tags.map((t) => t.replace('register:중립', 'register:격식')) } : e)));
  await begin(page, lib);
  await newDeck(page, { preset: '자주 쓰는 단어' });
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await page.locator('.check-card').getByText('뜻 확인 필요').waitFor();
  assert.equal(await page.locator('.answer .ai-mark').textContent(), 'AI');
  assert.equal(await page.locator('.attrs').textContent(), 'CEFR B1시험격식? 추정');
  await settled(page);
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await finishDay(page);
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  for (let i = 0; i < 9 && !(await page.locator('.due', { hasText: 'harbour' }).count()); i++) await step(page);
  await page.locator('.due', { hasText: 'harbour' }).getByText('뜻 확인 필요').waitFor();
  assert.equal(await page.locator('.answer .ai-mark').count(), 1);
});

test('급수의 줄: 덱의 단어가 급수마다 어디까지 왔는지 보이고, 누르면 그 덱의 그 급수만 표현장에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english(), chinese());
  // 만난 단어: TOCFL의 급수가 있는 둘과 없는 하나, 영어 하나
  await notebook(page);
  for (const word of ['雨傘', '蛋糕', '亂', 'ladder']) {
    await page.getByRole('searchbox').fill(word);
    await press(page, `${word} 넣기`);
  }
  await press(page, '홈으로');
  await settled(page);
  await newDeck(page, { preset: '전체', lang: '중국어' });
  const levels = sheet(page).locator('.levels li');
  await levels.first().waitFor();
  assert.equal(await sheet(page).locator('.levels h4').textContent(), 'TOCFL');
  assert.deepEqual((await levels.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()), ['準備二 0 / 2', '入門 0 / 3', '基礎 0 / 1', '급수 없음 0 / 1']);
  assert.equal(await levels.locator('button').count(), 2, '만난 단어가 없는 급수는 열 것이 없다');
  await inSheet(page, '準備二, 전체 2, 대기 2').tap();
  await sheetGone(page);
  await settled(page);
  const words = async () => (await page.locator('.nb-word [lang]').allTextContents()).sort();
  assert.deepEqual(await words(), ['蛋糕', '雨傘'].sort());
  assert.deepEqual(await page.locator('.nb-chips button').allInnerTexts(), ['중국어 전체', 'TOCFL 準備二']);
  // 켠 조건은 하나씩 지울 수 있다. 덱만 남기면 덱의 단어 모두다
  await press(page, 'TOCFL 準備二 지우기');
  assert.deepEqual(await words(), ['亂', '蛋糕', '雨傘'].sort());
  await press(page, '홈으로');
  await settled(page);
  await deckSheet(page);
  await inSheet(page, '급수 없음, 전체 1, 대기 1').tap();
  await sheetGone(page);
  assert.deepEqual(await words(), ['亂']);
  // 영어 덱은 CEFR로
  await press(page, '홈으로');
  await settled(page);
  await newDeck(page, { preset: '자주 쓰는 단어', lang: '영어' });
  await sheet(page).locator('.levels h4', { hasText: 'CEFR' }).waitFor();
  await inSheet(page, 'A2, 전체 3, 대기 1').tap();
  await sheetGone(page);
  assert.deepEqual(await words(), ['ladder']);
});
