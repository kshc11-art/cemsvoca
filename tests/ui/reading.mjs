// 내 글 읽기: 붙여 넣기부터 영수증까지, 뜻 쪽지, 끊어 읽기, 읽던 자리, 언어별 단어 덱의 하루.
import assert from 'node:assert/strict';
import test from 'node:test';
import { entry } from '../store/lib.ts';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, setTime, waitForOffline } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { begin, bring, chinese, deckSheet, english, newDeck } from './lib/library.mjs';
import { closeSheet, notebook, sheet, sheetGone } from './lib/notebook.mjs';
import { ARTICLE, addText, LONG, onlyReading, readTo, tapWord, wordBox } from './lib/reading.mjs';

const kit = use();
const slip = (page) => page.locator('.slip');
const texts = async (page) => { await page.getByRole('button', { name: /^읽을 글/ }).tap(); await settled(page); };
const erase = async (page, title) => {
  await texts(page);
  await page.locator('.nb-row', { hasText: title }).locator('button').first().tap();
  await sheet(page).getByRole('button', { name: '글 삭제' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제' }).tap();
  await page.locator('.nb-row', { hasText: title }).waitFor({ state: 'detached' });
  await sheetGone(page);
  await press(page, '홈으로');
  await settled(page);
};

test('붙여 넣기부터 영수증까지: 제목은 첫 줄, 뜻을 선택하면 밑줄이 남고 내일부터 복습에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await texts(page);
  await audit(page, '글 없음');
  await press(page, '글 넣기');
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '넣기', exact: true }).getAttribute('aria-disabled'), 'true');
  await page.getByLabel('글', { exact: true }).fill('짧은 글');
  await page.getByText('영어가 아닌 글').waitFor();
  await page.getByLabel('글', { exact: true }).fill('Too short to read.');
  await page.getByText('20단어보다 짧은 글').waitFor();
  await page.getByLabel('글', { exact: true }).fill(ARTICLE.text);
  await page.getByText(/^\d+단어 · \d분$/).waitFor();
  assert.equal(await page.getByLabel('제목', { exact: true }).inputValue(), ARTICLE.title);
  await audit(page, '글 넣기');
  await press(page, '넣기');
  await page.locator('.texts').getByText(ARTICLE.title).waitFor();
  await audit(page, '글 목록');
  await press(page, '홈으로');
  await settled(page);
  await page.getByRole('button', { name: /^읽을 글.*1$/ }).waitFor();
  await onlyReading(page);
  assert.deepEqual(await page.locator('.timebar b').allTextContents(), ['복습', '읽기', '다시 읽기']);
  assert.equal(await page.locator('.page-title').textContent(), ARTICLE.title);
  await audit(page, '읽는 날의 홈');
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await where(page), 'read');
  assert.deepEqual(await page.locator('.mark[data-look="found"]').allTextContents(), ['gave up', 'put', 'off'], '넣을 때 찾은 표현, 떨어진 것도');
  await audit(page, '읽기');

  // 뜻을 연다: 누른 단어가 든 표현이 먼저
  await tapWord(page, 'gave');
  await slip(page).waitFor();
  assert.equal(await slip(page).locator('.slip-word').textContent(), 'give up');
  await audit(page, '뜻 쪽지');
  await slip(page).getByRole('button', { name: /포기하다/ }).tap();
  await slip(page).waitFor({ state: 'detached' });
  assert.deepEqual(await page.locator('.mark[data-look="picked"]').allTextContents(), ['gave up']);
  // 자료에 없는 단어: 직접 입력, 표시만
  await tapWord(page, 'fennick');
  await slip(page).getByText('뜻 없음').waitFor();
  await press(page, '뜻 입력');
  await slip(page).getByLabel('뜻', { exact: true }).fill('배를 매는 줄');
  await audit(page, '뜻 입력');
  await press(page, '넣기');
  await tapWord(page, 'skerrils');
  await press(page, '표시만');
  assert.equal(await page.locator('.mark[data-look="unknown"]').textContent(), 'skerrils');
  // 자료실에 없는 말은 사전에서 찾고, 그렇다고 적는다
  await tapWord(page, 'ladder');
  await slip(page).locator('.sense small', { hasText: '사전' }).first().waitFor();
  await audit(page, '사전의 뜻');
  await slip(page).getByRole('button', { name: '닫기' }).tap();
  assert.equal(await page.locator('.mark[data-look="picked"]').count(), 2, '열어만 본 것은 표시가 남지 않는다');
  await readTo(page, 'done');
  const paper = await page.locator('.receipt').innerText();
  assert.match(paper, /새로 넣은 표현\s+2/);
  assert.match(paper, new RegExp(ARTICLE.title));
  assert.match(paper, /100단어에 뜻 확인 2\.\d번/, '열어만 본 하나까지 넷');
  await audit(page, '영수증');
  await press(page, '닫기');
  await notebook(page);
  for (const word of ['give up', 'fennick']) assert.equal(await page.locator('.nb-row', { hasText: word }).locator('.nb-when').textContent(), '대기');
});

test('뜻 쪽지는 누른 줄을 가리지 않고, 열고 닫아도 글이 움직이지 않으며, 화면 아래쪽에서는 위로 열린다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  const lines = () => page.locator('.passage p').evaluateAll((list) => list.map((p) => { const b = p.getBoundingClientRect(); return [b.top, b.height]; }));
  const before = await lines();
  const seen = new Set();
  for (const word of ARTICLE.taps) {
    const box = await wordBox(page, word);
    if (!box || box.y + box.height > 790 || box.y < 60) continue;
    await tapWord(page, word, { scroll: false });
    await slip(page).waitFor();
    const paper = await slip(page).boundingBox();
    const isBelow = paper.y >= box.y + box.height - 1;
    assert.ok(isBelow || paper.y + paper.height <= box.y + 1, `${word}: 줄 ${box.y}~${box.y + box.height}, 쪽지 ${paper.y}~${paper.y + paper.height}`);
    assert.ok(paper.y >= 0 && paper.y + paper.height <= 812, `${word}: 화면 안`);
    assert.deepEqual(await lines(), before, `${word}: 글이 움직이지 않음`);
    seen.add(isBelow ? '아래' : '위');
    // 빈 곳을 누르면 닫힌다
    await page.touchscreen.tap(8, box.y + box.height / 2);
    await slip(page).waitFor({ state: 'detached' });
  }
  assert.deepEqual([...seen].sort(), ['아래', '위']);
  assert.equal(await overflowX(page), 0);
});

test('읽은 시간은 쪽지가 열린 동안과 화면을 떠난 동안을 빼고, 뜻을 선택해도 자리와 시간이 이어진다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await addText(page, LONG);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  const top = () => page.locator('.frame-main').evaluate((m) => Math.round(m.scrollTop));
  await page.locator('.frame-main').evaluate((m, by) => m.scrollBy(0, by), (await wordBox(page, 'gave', 2)).y - 300);
  const kept = await top();
  assert.ok(kept > 200, String(kept));
  await tapWord(page, 'gave', { scroll: false, nth: 2 });
  await slip(page).getByRole('button', { name: /포기하다/ }).tap();
  await slip(page).waitFor({ state: 'detached' });
  assert.equal(await top(), kept, '뜻을 선택해도 보던 자리 그대로');
  await press(page, '홈으로');
  await settled(page);
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  await press(page, '이어 하기');
  await settled(page);
  assert.ok(Math.abs((await top()) - kept) < 30, `앱을 닫았다 열어도 읽던 곳 ${await top()}`);
  const place = () => page.evaluate(() => JSON.parse(localStorage.getItem('cems.reading')).ms);
  await tapWord(page, 'gave', { scroll: false, nth: 2 });
  await slip(page).waitFor();
  await press(page, '홈으로');
  const stopped = await place();
  await press(page, '이어 하기');
  await settled(page);
  await tapWord(page, 'gave', { scroll: false, nth: 2 });
  await page.waitForTimeout(900);
  await press(page, '홈으로');
  assert.ok((await place()) - stopped < 700, '쪽지가 열린 시간은 세지 않는다');
});

test('쪽지의 단추를 두 번 눌러도 그 뒤에 있던 [다 읽음]이 눌리지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  for (const gap of [80, 250, 400]) {
    await tapWord(page, 'ladder', { scroll: false });
    await slip(page).locator('.sense').first().tap();
    await slip(page).waitFor({ state: 'detached' });
    await page.waitForTimeout(600);
    await tapWord(page, 'ladder', { scroll: false });
    const undo = slip(page).getByRole('button', { name: '선택 취소' });
    await undo.waitFor();
    const [over, under] = [await undo.boundingBox(), await page.getByRole('button', { name: '다 읽음' }).boundingBox()];
    const [x, y] = [over.x + over.width / 2, Math.max(over.y, under.y) + 6];
    assert.ok(y < Math.min(over.y + over.height, under.y + under.height), '[선택 취소]가 [다 읽음] 위에 있다');
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(gap);
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(300);
    assert.equal(await where(page), 'read', `${gap}ms 뒤의 두 번째 누름`);
  }
  await page.waitForTimeout(400);
  await press(page, '다 읽음');
  await settled(page);
  assert.notEqual(await where(page), 'read', '쉬고 누르면 된다');
});

test('기록되지 않은 선택은 내일부터 복습이라 하지 않고, 쪽지가 열린 채로 알린다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await page.waitForTimeout(60);
  // 하루가 싣지 않은 카드라고 적혀 있는데 그 카드가 없는 경우: 엔진이 선택을 받지 않는다
  await page.evaluate(() => new Promise((done, fail) => {
    const open = indexedDB.open('cems');
    open.onsuccess = () => {
      const store = open.result.transaction('running', 'readwrite').objectStore('running');
      store.get('day').onsuccess = (e) => { const row = e.target.result; row.state.elsewhere = ['en:harbour:uw1|read']; store.put(row); };
      store.transaction.oncomplete = () => { open.result.close(); done(); };
      store.transaction.onabort = () => fail(store.transaction.error);
    };
  }));
  page = await goBack(phone, page);
  await page.evaluate(() => { window.said = []; new MutationObserver(() => { for (const el of document.querySelectorAll('[aria-live]')) if (el.textContent) window.said.push(el.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await tapWord(page, 'harbour');
  await slip(page).locator('.sense', { hasText: '항구' }).first().tap();
  await slip(page).getByText('기록 안 됨').waitFor();
  await audit(page, '받지 않은 선택');
  assert.equal(await page.locator('.mark[data-look="picked"]').count(), 0);
  assert.deepEqual(await rowsIn(page, 'cards'), []);
  assert.ok(!(await page.evaluate(() => window.said)).some((t) => /내일부터 복습/.test(t)));
  await slip(page).getByRole('button', { name: '닫기' }).tap();
  await slip(page).waitFor({ state: 'detached' });
});

test('쪽지가 열리면 초점이 그 안으로 가고, Esc로 닫으면 누른 표현으로 돌아온다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  const at = () => page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent);
  await tapWord(page, 'harbour');
  await slip(page).locator('.sense').first().waitFor();
  await page.waitForFunction(() => document.activeElement.matches('.slip'));
  assert.equal(await at(), 'harbour 뜻');
  await page.keyboard.press('Escape');
  await slip(page).waitFor({ state: 'detached' });
  const mark = page.locator('.mark', { hasText: 'gave up' });
  await mark.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.matches('.slip'));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await slip(page).waitFor({ state: 'detached' });
  assert.ok(await mark.evaluate((m) => m === document.activeElement));
});

test('큰 글자: [넣기]를 누를 수 없는 이유가 화면 안에 보인다', LIMIT, async () => {
  const phone = await kit.phone();
  await setTextSize(phone, 53);
  const page = await phone.open();
  await firstRun(page);
  await texts(page);
  await press(page, '글 넣기');
  await settled(page);
  await page.getByLabel('글', { exact: true }).fill('Too short.');
  const why = page.getByText('20단어보다 짧은 글');
  await why.waitFor();
  const { bottom } = await why.evaluate((el) => el.getBoundingClientRect());
  assert.ok(bottom <= await page.locator('.frame-foot').evaluate((el) => el.getBoundingClientRect().top), '아래 단추에 가리지 않는다');
  await audit(page, '큰 글자의 글 넣기');
});

test('잘못 선택한 뜻은 그 자리에서 거두고, 다른 뜻을 선택하면 바뀐다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  const picked = () => page.locator('.mark[data-look="picked"]').allTextContents();
  const cards = async () => (await rowsIn(page, 'cards')).map((c) => c.itemId);
  await tapWord(page, 'ladder');
  const senses = slip(page).locator('li:not(.slip-more) .sense');
  await senses.first().waitFor();
  assert.ok(await senses.count() >= 1);
  await senses.first().tap();
  assert.deepEqual(await picked(), ['ladder']);
  const first = await cards();
  assert.equal(first.length, 1);
  // 다시 열면 선택한 뜻이 표시되어 있다
  await tapWord(page, 'ladder');
  await slip(page).locator('.sense[aria-pressed="true"]').waitFor();
  await audit(page, '선택한 뜻');
  await press(page, '뜻 입력');
  await slip(page).getByLabel('뜻', { exact: true }).fill('배에 거는 줄사다리');
  await press(page, '넣기');
  const second = await cards();
  assert.equal(second.length, 1);
  assert.notDeepEqual(second, first, '앞의 뜻은 없어지고 새 뜻으로 바뀐다');
  await tapWord(page, 'ladder');
  assert.match(await slip(page).locator('.sense[aria-pressed="true"]').textContent(), /줄사다리/);
  await press(page, '선택 취소');
  assert.deepEqual([await picked(), await cards()], [[], []]);
  // 찾아 둔 표현은 점선으로 돌아가고, 표시만 한 곳도 거둔다
  await tapWord(page, 'gave');
  await senses.first().tap();
  await tapWord(page, 'gave');
  await press(page, '선택 취소');
  assert.deepEqual(await page.locator('.mark[data-look="found"]').allTextContents(), ['gave up', 'put', 'off']);
  await tapWord(page, 'skerrils');
  await press(page, '표시만');
  await tapWord(page, 'skerrils');
  await press(page, '표시 취소');
  assert.equal(await page.locator('.mark[data-look="unknown"]').count(), 0);
});

test('끊어 읽기: 긴 문장을 덩어리 하나씩 열고, 열어도 자리가 움직이지 않는다. 다 열면 소리를 듣는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await readTo(page, 'chunk');
  const places = () => page.locator('.passage p').evaluateAll((list) => list.map((p) => Math.round(p.getBoundingClientRect().top)));
  const before = await places();
  assert.ok(before.length >= 3);
  assert.equal(await page.locator('.chunk:not(.chunk-wait)').count(), 1);
  assert.equal(await page.getByRole('button', { name: '문장 듣기' }).getAttribute('aria-disabled'), 'true');
  await audit(page, '끊어 읽기');
  while (await page.getByRole('button', { name: '다음 부분' }).count()) await press(page, '다음 부분');
  assert.equal(await page.locator('.chunk-wait').count(), 0);
  assert.deepEqual(await places(), before);
  const said = () => page.evaluate(() => [window.__said.at(-1), window.__rates.at(-1)]);
  await press(page, '느리게');
  assert.deepEqual(await said(), [(await page.locator('.passage p').allTextContents()).join(' '), 0.75]);
  await audit(page, '다 연 문장');
});

test('다음 읽는 날: 전에 읽은 글을 다시 읽고 지난번과의 차이가 영수증에 나온다. 글을 지워도 복습은 남는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'gave');
  await slip(page).getByRole('button', { name: /포기하다/ }).tap();
  await readTo(page, 'done', { ms: 40_000 });
  assert.match(await page.locator('.receipt').innerText(), /분당 \d+단어/);
  await press(page, '닫기');
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  await page.getByRole('button', { name: /^읽을 글.*글 넣기$/ }).waitFor();
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await where(page), 'front');
  assert.match(await page.locator('.words .vh').textContent(), /gave up/, '누른 그 문장으로 묻는다');
  await press(page, '답 보기');
  await settled(page);
  await audit(page, '글의 문장으로 하는 복습');
  await press(page, '다음');
  await settled(page);
  assert.equal(await where(page), 'read');
  await page.getByText(/다시 읽기 · \d+단어 · 지난번 분당 \d+단어/).waitFor();
  await readTo(page, 'done', { ms: 30_000 });
  assert.match(await page.locator('.receipt').innerText(), /다시 읽기 · 지난번보다 \+\d+/);
  await press(page, '닫기');
  await texts(page);
  await page.locator('.nb-row button').first().tap();
  await sheet(page).getByText('분당 단어').waitFor();
  await audit(page, '글 자세히');
  await sheet(page).getByRole('button', { name: '글 삭제' }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제' }).tap();
  await page.getByText('넣은 글 없음').waitFor();
  assert.deepEqual((await rowsIn(page, 'packs')).filter((p) => p.kind === 'reading'), []);
  await press(page, '홈으로');
  await notebook(page);
  assert.equal(await page.locator('.nb-row', { hasText: 'give up' }).count(), 1);
});

/** 넣은 글의 제목들(저장소). 지운 글이 다시 저장되면 여기에 나온다 */
const kept = async (page) => (await rowsIn(page, 'packs')).filter((p) => p.kind === 'reading').map((p) => p.title).sort();
const THREE = ['The First Page', 'The Second Page', 'The Third Page'].map((title) => ({ title, text: ARTICLE.text.replace(ARTICLE.title, title) }));
/** 하루를 끝까지 하며 나온 글의 제목들 */
const goOn = async (page, until = 'done') => {
  const seen = [];
  for (let i = 0; i < 60; i++) {
    await settled(page);
    const at = await where(page);
    if (at === until) return seen;
    if (at === 'read') seen.push(await page.locator('.read-title').textContent());
    await step(page);
    await page.waitForTimeout(40);
  }
  throw new Error(`${until}에 이르지 못함`);
};
const nextDay = async (phone, page, day) => {
  await setTime(phone, `2026-12-${day}T09:00`);
  const again = await reopen(phone, page);
  await again.locator('.home-date').waitFor();
  await press(again, '오늘 시작');
  await settled(again);
  return again;
};
/** 앱을 닫았다가 열고 하던 하루로 */
const goBack = async (phone, page) => {
  const again = await reopen(phone, page);
  await again.locator('.home-date').waitFor();
  await press(again, '이어 하기');
  await settled(again);
  return again;
};

test('하루 도중에 다음 글이나 읽던 글을 지움: 이어 해도, 앱을 닫았다가 열어도 다시 나오거나 저장되지 않는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  const [first, next, spare] = THREE;
  for (const text of THREE) await addText(page, text);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'gave');
  await slip(page).locator('.sense').first().tap();
  await readTo(page, 'done');
  await press(page, '닫기');
  // 둘째 날: 복습 화면에서 나와 오늘 이어질 글을 지운다
  page = await nextDay(phone, page, 25);
  assert.equal(await where(page), 'front');
  await press(page, '홈으로');
  await settled(page);
  await erase(page, next.title);
  await audit(page, '다음 글을 지운 홈');
  await press(page, '이어 하기');
  await settled(page);
  await press(page, '답 보기');
  await press(page, '다음');
  await settled(page);
  assert.equal(await where(page), 'read');
  page = await goBack(phone, page);
  assert.deepEqual(await goOn(page), [first.title], '다시 읽기만 남는다');
  assert.ok(!(await page.locator('.receipt').innerText()).includes(next.title));
  await press(page, '닫기');
  await settled(page);
  assert.deepEqual(await kept(page), [first.title, spare.title]);
  // 셋째 날: 읽던 글을 지운다
  page = await nextDay(phone, page, 26);
  await goOn(page, 'read');
  assert.equal(await page.locator('.read-title').textContent(), spare.title);
  await tapWord(page, 'diesel');
  await slip(page).locator('.sense, .slip-more').first().waitFor();
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  await erase(page, spare.title);
  await audit(page, '읽던 글을 지운 홈');
  assert.deepEqual(await kept(page), [first.title]);
  page = await goBack(phone, page);
  assert.deepEqual(await goOn(page), [first.title]);
  assert.ok(!(await page.locator('.receipt').innerText()).includes(spare.title));
  await press(page, '닫기');
  await settled(page);
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  assert.deepEqual(await kept(page), [first.title]);
  assert.deepEqual(phone.errors, []);
});

test('다 읽은 글을 하루 도중에 지움: 오늘 읽은 것도, 전에 읽어 오늘 다시 읽을 것도 남은 하루와 영수증에서 빠진다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  const [first, second] = THREE;
  for (const text of [first, second]) await addText(page, text);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'gave');
  await slip(page).locator('.sense').first().tap();
  await readTo(page, 'done');
  await press(page, '닫기');
  // 둘째 날: 둘째 글을 다 읽고 첫 글을 다시 읽는 화면에서 나와, 방금 읽은 글을 지운다
  page = await nextDay(phone, page, 25);
  await goOn(page, 'read');
  assert.equal(await page.locator('.read-title').textContent(), second.title);
  await tapWord(page, 'ladder');
  await slip(page).locator('.sense').first().tap();
  await press(page, '다 읽음');
  for (let i = 0; i < 40 && (await settled(page), await where(page)) === 'chunk'; i++) { await step(page); await page.waitForTimeout(40); }
  assert.equal(await page.locator('.read-title').textContent(), first.title);
  await press(page, '홈으로');
  await settled(page);
  await erase(page, second.title);
  await audit(page, '오늘 읽은 글을 지운 홈');
  page = await goBack(phone, page);
  assert.deepEqual(await goOn(page), [first.title]);
  assert.ok(!(await page.locator('.receipt').innerText()).includes(second.title));
  await audit(page, '읽은 글을 지운 영수증');
  await press(page, '닫기');
  await settled(page);
  assert.deepEqual(await kept(page), [first.title]);
  // 셋째 날: 지운 글에서 선택한 말의 복습에서 나와, 오늘 다시 읽을 글을 지운다
  page = await nextDay(phone, page, 26);
  assert.equal(await where(page), 'front');
  assert.match(await page.locator('.words .vh').textContent(), /ladder/, '글을 지워도 그 문장으로 묻는다');
  await press(page, '홈으로');
  await settled(page);
  await erase(page, first.title);
  await press(page, '이어 하기');
  assert.deepEqual(await goOn(page), []);
  await press(page, '닫기');
  await settled(page);
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  assert.deepEqual(await kept(page), []);
  await audit(page, '글을 모두 지우고 마친 홈');
  await notebook(page);
  for (const word of ['give up', 'ladder']) assert.equal(await page.locator('.nb-row', { hasText: word }).count(), 1);
  assert.deepEqual(phone.errors, []);
});

test('잘못 넣은 글을 지우고 다시 넣으면 그 글이 오늘의 글이 되어 그날 읽는다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '홈으로');
  await settled(page);
  await erase(page, ARTICLE.title);
  await page.locator('.home-scene').getByText('읽을 글 없음', { exact: true }).waitFor();
  await audit(page, '글이 없는 홈');
  const right = 'The Right One';
  await addText(page, { title: right, text: ARTICLE.text.replace(ARTICLE.title, right) });
  assert.equal(await page.locator('.page-title').textContent(), right);
  assert.equal(await page.locator('.stamp').count(), 0, '아직 읽지 않은 글이다');
  await audit(page, '다시 열린 하루의 홈');
  page = await goBack(phone, page);
  assert.equal(await page.locator('.read-title').textContent(), right);
  assert.deepEqual(await goOn(page), [right]);
  await press(page, '닫기');
  await settled(page);
  await page.locator('.stamp').waitFor();
});

test('하루 도중에 넣어 오늘의 글이 된 글에도 전에 찾아본 말의 표시와 다음 날짜가 있다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await newDeck(page, { preset: '자주 쓰는 단어' });
  await closeSheet(page);
  await addText(page, { title: 'No Such Word', text: ARTICLE.text.replace(ARTICLE.title, 'No Such Word').replaceAll('harbour', 'landing') });
  await onlyReading(page);
  // harbour를 모른다고 하고, 다음 날 한 번 맞힌다
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await settled(page);
  await page.locator('.results-row button').first().tap();
  await goOn(page);
  await press(page, '닫기');
  page = await nextDay(phone, page, 25);
  await goOn(page);
  await press(page, '닫기');
  // 셋째 날: 다시 읽기만 있는 하루를 열어 둔 채 글을 넣는다
  page = await nextDay(phone, page, 26);
  await press(page, '홈으로');
  await settled(page);
  await addText(page, { title: 'Added Today', text: ARTICLE.text.replace(ARTICLE.title, 'Added Today') });
  page = await goBack(phone, page);
  for (let i = 0; i < 40 && !((await settled(page), await where(page)) === 'read' && await page.locator('.read-title').textContent() === 'Added Today'); i++) { await step(page); await page.waitForTimeout(40); }
  assert.equal(await page.locator('.read-title').textContent(), 'Added Today');
  assert.deepEqual(await page.locator('.mark[data-look="met"]').allTextContents(), ['harbour']);
  await tapWord(page, 'harbour');
  assert.match(await slip(page).locator('.sense', { hasText: '항구' }).first().textContent(), /다시/, '다음에 나오는 날');
});

test('읽을 글이 없고 기다리는 표현만 있는 날도 시작할 수 있다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'gave');
  await slip(page).locator('.sense').first().tap();
  await readTo(page, 'done');
  await press(page, '닫기');
  await settled(page);
  await erase(page, ARTICLE.title);
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  assert.notEqual(await page.getByRole('button', { name: '오늘 시작' }).getAttribute('aria-disabled'), 'true');
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await where(page), 'front');
  assert.match(await page.locator('.words .vh').textContent(), /gave up/);
});

test('이미 복습에 있는 말을 잘못 선택하면 [선택 취소]가 표시와 그날의 몰랐음을 함께 되돌린다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await newDeck(page, { preset: '자주 쓰는 단어' });
  await closeSheet(page);
  for (const text of THREE) await addText(page, text);
  await onlyReading(page);
  const harbour = async () => { const { shown: _shown, lastRef: _ref, ...card } = (await rowsIn(page, 'cards')).find((c) => /harbour/.test(c.itemId)); return card; };
  const picked = () => page.locator('.mark[data-look="picked"]').allTextContents();
  const choose = async () => { await tapWord(page, 'harbour'); await slip(page).locator('.sense', { hasText: '항구' }).first().tap(); await slip(page).waitFor({ state: 'detached' }); };
  // 첫날: 단어 덱에서 모른다고 해 기다리는 말
  await press(page, '오늘 시작');
  await settled(page);
  assert.match(await page.locator('.words .vh').textContent(), /harbour/);
  await press(page, '답 보기');
  await settled(page);
  await page.locator('.results-row button').first().tap();
  await goOn(page, 'read');
  const waiting = await harbour();
  assert.equal(waiting.status, 'candidate');
  await choose();
  assert.deepEqual(await picked(), ['harbour']);
  await tapWord(page, 'harbour');
  await slip(page).locator('.sense[aria-pressed="true"]').waitFor();
  await press(page, '선택 취소');
  assert.deepEqual([await picked(), await harbour()], [[], waiting], '덱에서 기다리던 것은 그대로다');
  await readTo(page, 'done');
  await press(page, '닫기');
  // 둘째 날에 한 번 맞히고, 셋째 날에는 기한이 아닌 말
  page = await nextDay(phone, page, 25);
  await press(page, '답 보기');
  await press(page, '다음');
  await goOn(page);
  await press(page, '닫기');
  page = await nextDay(phone, page, 26);
  await goOn(page, 'read');
  const known = await harbour();
  assert.equal(known.status, 'active');
  await choose();
  assert.notEqual((await harbour()).s, known.s, '몰랐음이 적혔다');
  await tapWord(page, 'harbour');
  await audit(page, '되돌릴 수 있는 선택');
  await press(page, '선택 취소');
  assert.deepEqual([await picked(), await harbour()], [[], known]);
  assert.deepEqual((await rowsIn(page, 'log')).filter((e) => /harbour/.test(e.itemId)).map((e) => e.src).slice(-2), ['lookup', 'undo']);
  // 바뀐 것이 없으면 되돌릴 것도 없다
  await tapWord(page, 'harbour');
  await slip(page).locator('.sense').first().waitFor();
  assert.equal(await slip(page).getByRole('button', { name: '선택 취소' }).count(), 0);
  await slip(page).getByRole('button', { name: '닫기' }).tap();
  await slip(page).waitFor({ state: 'detached' });
  // 잘못 거두었으면 그날 다시 선택할 수 있다. 넣을 때부터 걸려 있던 말도 같다
  await choose();
  assert.deepEqual([await picked(), (await harbour()).s === known.s], [['harbour'], false]);
  await tapWord(page, 'harbour');
  await press(page, '선택 취소');
  await readTo(page, 'done');
  await press(page, '닫기');
  await settled(page);
  await addText(page, { title: 'After Learning', text: ARTICLE.text.replace(ARTICLE.title, 'After Learning') });
  page = await nextDay(phone, page, 27);
  await goOn(page, 'read');
  const held = await harbour();
  assert.deepEqual(await page.locator('.mark[data-look="met"]').allTextContents(), ['harbour']);
  for (let i = 0; i < 2; i++) {
    await choose();
    assert.deepEqual(await picked(), ['harbour'], `${i + 1}번째 선택`);
    await tapWord(page, 'harbour');
    await press(page, '선택 취소');
    assert.deepEqual([await picked(), await harbour()], [[], held]);
  }
});

test('견본으로 해 보기: 처음에는 글 한 편을 붙여 넣은 글과 같은 길로 읽어 본다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await texts(page);
  await press(page, '견본으로 해 보기');
  await page.locator('.texts .nb-row').waitFor();
  assert.equal(await page.getByRole('button', { name: '견본으로 해 보기' }).count(), 0);
  await press(page, '홈으로');
  await onlyReading(page);
  await press(page, '오늘 시작');
  await readTo(page, 'done');
});

test('시간이 다 되면 여기까지가 나오고, 다음 읽는 날 그다음 문단부터 잇는다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await addText(page, LONG);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '여기까지' }).count(), 0);
  await page.locator('.frame-main').evaluate((m) => m.scrollTo(0, 420));
  await setTime(phone, '2026-12-24T09:25');
  await page.getByRole('button', { name: '여기까지' }).waitFor({ timeout: 8000 });
  assert.equal(await page.locator('.frame-main').evaluate((m) => m.scrollTop), 420);
  await audit(page, '여기까지');
  await press(page, '여기까지');
  await page.getByRole('heading', { name: '오늘 완료' }).waitFor();
  await press(page, '닫기');
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  await settled(page);
  const next = await page.locator('.passage p:not(.read-before)').first().evaluate((p) => ({ para: Number(p.dataset.para), top: p.getBoundingClientRect().top }));
  assert.ok(next.para > 1 && next.top > 40 && next.top < 120, JSON.stringify(next));
  await audit(page, '이어 읽기');
});

test('언어마다 단어 덱 하나: 읽는 날은 영어 덱, 대화하는 날은 중국어 덱의 단어를 확인한다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english(), chinese());
  await newDeck(page);
  await closeSheet(page);
  await newDeck(page, { lang: '중국어' });
  assert.deepEqual(await sheet(page).locator('.group h3').allTextContents(), ['대화·글', '영어 단어', '중국어 단어']);
  assert.deepEqual(await sheet(page).locator('.deck[data-on]').count(), 2, '두 언어의 덱이 함께 켜져 있다');
  await sheet(page).getByText(/오늘 쉼/).waitFor();
  await audit(page, '덱 둘');
  await closeSheet(page);
  await addText(page, ARTICLE);
  const rest = () => page.locator('.leader', { hasText: '오늘 쉼' }).locator('span').first().textContent();
  assert.equal(await rest(), '영어 표현', '첫날은 중국어 대화');
  assert.deepEqual((await page.locator('.leader > span:first-child').allTextContents()).slice(0, 2), ['중국어 자주 쓰는 단어', '영어 표현'], '오늘 하는 덱이 먼저');
  await audit(page, '덱 둘의 홈');
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await page.locator('.wave').count(), 1, '중국어 단어를 소리로 확인한다');
  await press(page, '홈으로');
  await page.getByRole('button', { name: '오늘은 여기까지' }).tap();
  await press(page, '닫기');
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  assert.equal(await rest(), '중국어 자주 쓰는 단어', '다음 날은 영어 읽기');
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await page.locator('.words[data-script="latin"]').count(), 1);
});

test('비행기 모드: 글을 넣고, 읽고, 사전에서 처음 찾고, 영수증까지 간다', LIMIT, async () => {
  const phone = await kit.phone();
  kit.site.cache = 'no-store';
  let page = await phone.open();
  await firstRun(page);
  await waitForOffline(page);
  kit.site.online = false;
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'ladder');
  await slip(page).locator('.sense', { hasText: '사다리' }).tap();
  await readTo(page, 'done');
  assert.match(await page.locator('.receipt').innerText(), /새로 넣은 표현\s+1/);
});

for (const [name, prepare] of [['글자 200%', (p) => p.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }))], ['손쉬운 사용의 가장 큰 글자', (p) => setTextSize(p, 53)]]) {
  test(`${name}: 글 넣기, 읽기, 쪽지, 끊어 읽기, 영수증`, LIMIT, async () => {
    const phone = await kit.phone();
    await prepare(phone);
    const page = await phone.open();
    await firstRun(page);
    await addText(page, ARTICLE);
    await onlyReading(page);
    await audit(page, '홈');
    await press(page, '오늘 시작');
    await settled(page);
    await audit(page, '읽기');
    await tapWord(page, 'mooring');
    await slip(page).waitFor();
    const [paper, box] = [await slip(page).boundingBox(), await wordBox(page, 'mooring')];
    assert.ok(paper.y >= box.y + box.height - 1 || paper.y + paper.height <= box.y + 1, '줄을 가리지 않는다');
    await audit(page, '쪽지');
    await slip(page).getByRole('button', { name: '닫기' }).tap();
    await readTo(page, 'chunk');
    await audit(page, '끊어 읽기');
    await readTo(page, 'done');
    await audit(page, '영수증');
    assert.equal(await overflowX(page), 0);
  });
}

// 빈칸이 없어 줄을 바꿀 곳이 없는 글자
const UNBROKEN = { title: 'https://example.com/a/very/long/address/that/does/not/break/anywhere?query=one', word: 'Superextraordinarilylongwordthatneverendsandneverwrapsonthephonescreen', ko: '띄어쓰기없이붙여적은아주긴뜻이라서줄을바꿀곳이하나도없는데도화면을넘지않는다' };

test('빈칸 없는 긴 주소와 단어: 읽기, 쪽지, 끊어 읽기, 단어 확인, 복습, 영수증, 목록과 자세히가 옆으로 넘치지 않는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  const { title, word, ko } = UNBROKEN;
  const long = (lang) => (list) => [entry(word, { lang, ko, sheet: lang === 'en' ? 'word' : 'hsk', read: lang === 'en' ? '' : word.toLowerCase(), attrs: { priority: 'P1' }, by: { priority: 'source' }, extra: { syn: title }, ex: [{ text: lang === 'en' ? `We found the ${word} at ${title} last week.` : `我們在${title}看到${word}。`, ko: `${ko} ${title}` }], z: 9999 }), ...list];
  await begin(page, { ...english(long('en')), name: `${word}.xlsx` }, chinese(long('zh-TW')));
  await press(page, '설정');
  await settled(page);
  await audit(page, '설정');
  await press(page, '홈으로');
  await settled(page);
  await newDeck(page, { preset: '자주 쓰는 단어', lang: '영어' });
  await closeSheet(page);
  await newDeck(page, { preset: '자주 쓰는 단어', lang: '중국어' });
  await audit(page, '덱');
  await closeSheet(page);
  await addText(page, { title, text: `${title}\n\nThe team wrote ${word} on the wall, and everybody who walked past the harbour that week stopped to read it aloud. They kept the full story at ${title}&page=two for anyone who had missed it, because nobody could remember how it began or who had started it.` });
  await texts(page);
  await audit(page, '글 목록');
  await page.locator('.texts button').first().tap();
  await sheet(page).getByRole('button', { name: '글 삭제' }).waitFor();
  await audit(page, '글 자세히');
  await closeSheet(page);
  await press(page, '홈으로');
  await settled(page);
  await audit(page, '홈, 중국어 단어와 대화');
  await press(page, '오늘 시작');
  await settled(page);
  for (let i = 0; i < 2; i++) {
    const day = ['중국어', '영어'][i];
    assert.equal(await where(page), 'front');
    await audit(page, `${day} 단어`);
    await press(page, '답 보기');
    await settled(page);
    await audit(page, `${day} 단어의 답`);
    await page.locator('.results-row button').first().tap();
    await settled(page);
    if (i) break;
    await press(page, '홈으로');
    await page.getByRole('button', { name: '오늘은 여기까지' }).tap();
    await press(page, '닫기');
    await setTime(phone, '2026-12-25T09:00');
    page = await reopen(phone, page);
    await page.locator('.page-title').waitFor();
    await audit(page, '홈, 읽는 날');
    await press(page, '오늘 시작');
    await settled(page);
  }
  for (let i = 0; i < 40 && await where(page) !== 'read'; i++) { await step(page); await page.waitForTimeout(40); await settled(page); }
  await audit(page, '읽기');
  // 화면의 오른쪽 끝에 있는 글자도 눌린다
  const edge = await page.locator('.passage > p').first().evaluate((p) => { p.scrollIntoView(); const r = document.createRange(); r.selectNodeContents(p); const b = [...r.getClientRects()].sort((x, y) => y.right - x.right)[0]; return { x: b.right - 6, y: b.y + b.height / 2 }; });
  assert.ok(edge.x < 375 - 12, '줄이 화면 안에서 끝난다');
  await page.touchscreen.tap(edge.x, edge.y);
  await slip(page).waitFor();
  await audit(page, '쪽지');
  await slip(page).getByRole('button', { name: '닫기' }).tap();
  await tapWord(page, 'harbour');
  await slip(page).locator('.sense').first().tap();
  await press(page, '다 읽음');
  await settled(page);
  if (await where(page) === 'chunk') await audit(page, '끊어 읽기');
  await readTo(page, 'done');
  await audit(page, '영수증');
  await press(page, '닫기');
  await settled(page);
  await audit(page, '마친 홈');
  await notebook(page);
  await audit(page, '표현장');
  for (const at of ['영어', '중국어']) {
    await page.locator('.nb-row', { hasText: word }).nth(at === '영어' ? 0 : 1).locator('button').first().tap();
    await sheet(page).locator('.item-word').waitFor();
    await audit(page, `${at} 자세히`);
    await closeSheet(page);
  }
  await setTime(phone, '2026-12-26T09:00');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  await press(page, '오늘 시작');
  await settled(page);
  await audit(page, '복습');
  await press(page, '답 보기');
  await settled(page);
  assert.equal(await where(page), 'review');
  await audit(page, '복습의 답');
});
