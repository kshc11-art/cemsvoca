// 누름의 자잘한 규칙: 두 번 누름, 질문의 답, 문장 신고.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { answer, finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { entry } from '../store/lib.ts';
import { begin, chinese, english } from './lib/library.mjs';
import { sheetGone } from './lib/notebook.mjs';
import { addText, ARTICLE, onlyReading, tapWord } from './lib/reading.mjs';
import { dayOf, history, restore } from './lib/seed.mjs';

const kit = use();
const TODAY = dayOf('2026-12-24');

test('두 번 누름은 한 번만 반영되고 답을 건너뛰지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  const twice = async (locator) => {
    await settled(page);
    const box = await locator.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  };
  await twice(page.getByRole('button', { name: '오늘 시작' }));
  await page.locator('.frame-listen').waitFor();
  while ((await where(page)) !== 'lines') await step(page);
  await twice(page.getByRole('button', { name: '다음 줄' }));
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.count').textContent(), '2 / 5');
  while ((await where(page)) !== 'front') await step(page);
  await twice(page.getByRole('button', { name: '답 보기' }));
  await page.waitForTimeout(500);
  assert.equal(await where(page), 'judge', '답이 열린 채로 있다');
  await twice(page.getByRole('button', { name: /^됐음/ }));
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.count').textContent(), '2 / 2');
  const [progress] = await rowsIn(page, 'progress');
  assert.deepEqual(Object.values(progress.roles).map((r) => r.ok), [1]);
});

test('질문은 맞고 틀림을 보여 주고, 모두 맞힌 후 뜻을 열지 않으면 따라 말하기를 건너뛴다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await step(page);
  await page.locator('.question').waitFor();
  assert.equal(await page.getByRole('button', { name: '다음 질문' }).getAttribute('aria-disabled'), 'true');
  await page.locator('.option').nth(0).tap();
  assert.match(await page.locator('.option').nth(0).textContent(), /오답/);
  assert.match(await page.locator('.option').nth(1).textContent(), /정답/);
  await page.locator('.option').nth(1).tap({ force: true });
  assert.match(await page.locator('.option').nth(0).textContent(), /오답/, '처음 누른 것이 남는다');
  await press(page, '다음 질문');
  assert.ok((await finishDay(page)).includes('shadow'), '틀린 질문이 있으면 따라 말한다');

  const other = await kit.phone();
  const quick = await other.open();
  await firstRun(quick);
  await press(quick, '오늘 시작');
  assert.ok(!(await finishDay(quick)).includes('shadow'));
});

test('복습 도중에 여기까지를 누른 날은 이어 할 수 있고, 그동안 연습은 시작하지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 4 }));
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '홈으로');
  await press(page, '오늘은 여기까지');
  await page.getByRole('heading', { name: '오늘 여기까지' }).waitFor();
  await settled(page);
  await press(page, '닫기');
  await page.getByRole('button', { name: '이어 하기' }).waitFor();
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await press(page, '오늘 학습 이어 하기');
  await settled(page);
  assert.equal(await page.locator('.receipt').count(), 0);
  assert.notEqual(await where(page), 'done');
  await finishDay(page);
  assert.equal((await rowsIn(page, 'days')).find((r) => r.day === TODAY).done, true);
});

test('신고한 문장은 다시 나오지 않고, 그 화면의 판정은 남지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 3 }));
  await press(page, '오늘 시작');
  await settled(page);
  if (await page.locator('.wave').count()) await press(page, '답 보기');
  await press(page, '문장 제외');
  assert.deepEqual(await page.getByRole('menuitem').allInnerTexts(), ['답이 틀림', '어색한 문장', '모호한 물음']);
  await page.keyboard.press('Escape');
  await page.getByRole('menuitem').first().waitFor({ state: 'hidden' });
  assert.equal((await rowsIn(page, 'flags')).length, 0);
  await press(page, '문장 제외');
  await page.getByRole('menuitem', { name: '답이 틀림' }).tap();
  await page.waitForFunction(() => document.querySelector('.count')?.textContent.startsWith('2'));
  const [flag] = await rowsIn(page, 'flags');
  assert.equal(flag.kind, 'answer');
  const today = (await rowsIn(page, 'log')).filter((e) => e.day === TODAY);
  assert.deepEqual(today, []);
  await finishDay(page);
  assert.ok((await rowsIn(page, 'log')).filter((e) => e.day === TODAY).every((e) => e.sentenceRef !== flag.sentenceRef));
  // 이유와 함께 모아 복사한다
  await press(page, '닫기');
  await press(page, '설정'); await settled(page);
  await phone.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: /^제외한 문장 복사\s*1개와 이유/ }).tap();
  await page.getByRole('button', { name: /^제외한 문장 복사\s*복사됨/ }).waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^answer\t\S/);
});

test('줄 보기에서 잘못 연 뜻: [취소]하면 복습 대상에서 빠지고 보던 줄이 그대로다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'lines') await step(page);
  await settled(page);
  const cards = async () => (await rowsIn(page, 'cards')).map((c) => c.itemId);
  const at = await page.locator('.count').textContent();
  await page.locator('.turn-now button.word').last().tap();
  await page.locator('.gloss-when', { hasText: '내일부터 복습' }).waitFor();
  assert.equal((await cards()).length, 1);
  await audit(page, '연 뜻');
  const box = () => page.locator('.turn-now').boundingBox();
  const place = await box();
  await page.locator('.slip').getByRole('button', { name: /취소$/ }).tap();
  await page.locator('.gloss-when').waitFor({ state: 'detached' });
  assert.ok(await page.locator('.slip').isVisible(), '뜻은 열린 채로 있다');
  assert.deepEqual(await box(), place, '자리가 움직이지 않는다');
  assert.equal(await page.locator('.slip').getByRole('button', { name: /취소$/ }).count(), 0);
  assert.equal(await page.locator('.count').textContent(), at);
  await page.waitForTimeout(60);
  assert.deepEqual(await cards(), []);
  assert.ok(await page.evaluate(() => document.activeElement.matches('.slip')), '초점이 뜻에 남는다');
  // [취소]를 잘못 눌렀으면 다시 열어 되돌린다
  const word = page.locator('.turn-now button.word').last();
  await word.tap();
  await word.tap();
  await page.locator('.gloss-when', { hasText: '내일부터 복습' }).waitFor();
  await page.waitForTimeout(60);
  assert.equal((await cards()).length, 1);
  await press(page, '다음 줄');
  await settled(page);
  assert.notEqual(await page.locator('.count').textContent(), at);
});

test('복습의 답에서 잘못 연 뜻: [취소]하면 카드가 전의 것으로 돌아가고 답 화면이 그대로다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 6 }));
  await press(page, '오늘 시작');
  let [done, moved] = [0, 0];
  for (let i = 0; i < 30 && done < 1; i++) {
    await settled(page);
    if (await where(page) === 'judge') { await step(page); continue; }
    if (await where(page) !== 'front') break;
    await press(page, '답 보기');
    await settled(page);
    const [sentence, count] = [await page.locator('.words .vh').textContent(), await page.locator('.count').textContent()];
    // 묻지 않은 표현 가운데 복습 중인 것을 연다
    for (const word of await page.locator('.answer button.word:not([data-state="due"])').all()) {
      const before = await rowsIn(page, 'cards');
      await word.tap();
      await page.waitForTimeout(60);
      const undo = page.locator('.slip').getByRole('button', { name: /취소$/ });
      if (!(await undo.count())) { await word.tap(); continue; }
      const changed = (await rowsIn(page, 'cards')).filter((c) => JSON.stringify(c) !== JSON.stringify(before.find((b) => b.itemId === c.itemId && b.dir === c.dir)));
      moved = changed.length;
      assert.ok(moved > 0); // 연 말이 굳은 표현의 일부면 그 표현의 카드도 함께다
      await audit(page, '답에서 연 뜻');
      await undo.tap();
      await undo.waitFor({ state: 'detached' });
      await page.waitForTimeout(60);
      assert.deepEqual(await rowsIn(page, 'cards'), before);
      assert.deepEqual([await where(page), await page.locator('.words .vh').textContent(), await page.locator('.count').textContent()], ['review', sentence, count]);
      done += 1;
      break;
    }
    await answer(page);
  }
  assert.equal(done, 1, '되돌린 뜻이 하나 있다');
  assert.equal((await rowsIn(page, 'log')).filter((e) => e.src === 'undo').length <= moved, true);
});

for (const [look, options, size] of [['', {}, null], ['어두운 화면과 가장 큰 글자에서 ', { colorScheme: 'dark' }, 53]]) test(`${look}대화에서 누른 말의 쪽지: 소리, 읽기, 뜻, 짧은 쓰임, 자세히. 아무것도 밀지 않고, 바깥을 누르면 닫힌다`, { timeout: 120_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  const shoot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${size ? 'big' : 'base'}-쪽지-${name}.png` }); };
  const slip = page.locator('.slip');
  const drink = entry('喝', { lang: 'zh-TW', sheet: 'hsk', read: 'hē', ko: '마시다', attrs: { hsk: '1' }, by: { hsk: 'source' }, ex: [{ text: '你要不要喝一點熱水？', ko: '따뜻한 물 좀 마실래?' }], extra: { colloc: '喝水、喝茶', syn: '飲' } });
  await begin(page, chinese((l) => [...l, drink]));
  await press(page, '오늘 시작');
  while ((await where(page)) !== 'lines') await step(page);
  await settled(page);
  const word = page.locator('.turn-now button.word', { hasText: '喝' }).last();
  const places = () => page.locator('.turn-now, .foot-pair').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
  while (!(await word.count())) { await press(page, '다음 줄'); await settled(page); }
  await word.scrollIntoViewIfNeeded();
  const stood = await places();
  await word.tap();
  await slip.waitFor();
  await soon(async () => assert.match(await slip.innerText(), /^喝\s*hē[\s\S]*마시다[\s\S]*내일부터 복습[\s\S]*함께 쓰는 말[\s\S]*喝水/));
  assert.deepEqual(await places(), stood, '줄도 단추도 움직이지 않는다');
  assert.equal(await overflowX(page), 0);
  await audit(page, '대화의 쪽지'); await shoot('대화');
  await slip.getByRole('button', { name: '단어 듣기' }).tap();
  await page.waitForFunction(() => window.__said.at(-1) === '喝');
  await slip.getByRole('button', { name: '자세히' }).tap();
  await page.getByRole('dialog').locator('.item-ko', { hasText: '마시다' }).waitFor();
  await settled(page);
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  assert.ok(await slip.isVisible(), '자세히를 닫으면 쪽지로 돌아온다');
  await page.locator('.topbar .count').tap();
  await slip.waitFor({ state: 'detached' });
  // 지난 줄을 누르면 소리와 함께 번역이 쪽지로 나온다
  await press(page, '다음 줄'); await settled(page);
  const past = page.locator('.turn[data-state="past"] .turn-text').first();
  const was = await places();
  await past.tap();
  await slip.waitFor();
  assert.match(await slip.innerText(), /[가-힣]{2}/);
  if (!size) assert.deepEqual(await places(), was);
  // 두 쪽지가 함께 열려 있지 않다: 지금 줄의 말을 누르면 번역은 닫히고, 다시 지난 줄을 누르면 말의 쪽지가 닫힌다
  await page.locator('.turn-now button.word').last().tap();
  await page.locator('.slip-word').waitFor();
  assert.equal(await slip.count(), 1);
  await slip.getByRole('button', { name: '닫기' }).tap();
  await past.tap();
  await page.locator('.slip-ko').waitFor();
  assert.equal(await slip.count(), 1);
  await audit(page, '지난 줄의 번역'); await shoot('지난 줄');
  await slip.getByRole('button', { name: '닫기' }).tap();
  await slip.waitFor({ state: 'detached' });
});

for (const [look, options, size] of [['', {}, null], ['어두운 화면과 가장 큰 글자에서 ', { colorScheme: 'dark' }, 53]]) test(`${look}읽는 글의 쪽지: 뜻이 여럿이면 저마다 무엇인지 한 줄, 고른 뜻에는 쓰임과 자세히`, { timeout: 90_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  const shoot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${size ? 'big' : 'base'}-쪽지-${name}.png` }); };
  const slip = page.locator('.slip');
  await begin(page, english());
  await addText(page, ARTICLE);
  await onlyReading(page);
  await press(page, '오늘 시작');
  await settled(page);
  await tapWord(page, 'harbour');
  await slip.waitFor();
  assert.equal(await slip.locator('.sense b').first().innerText(), '항구');
  assert.ok((await slip.locator('.sense em').first().innerText()).length > 0);
  await audit(page, '글의 쪽지'); await shoot('글');
  await slip.locator('.sense', { hasText: '항구' }).tap();
  await slip.waitFor({ state: 'detached' });
  await page.waitForTimeout(600);
  await tapWord(page, 'harbour');
  await slip.waitFor();
  await soon(async () => assert.match(await slip.innerText(), /비슷한 말[\s\S]*port/));
  await audit(page, '고른 뜻이 있는 쪽지'); await shoot('글-고른 뒤');
  await slip.getByRole('button', { name: '자세히' }).tap();
  await page.getByRole('dialog').locator('.item-ko', { hasText: '항구' }).waitFor();
  await settled(page);
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  await slip.getByRole('button', { name: '단어 듣기' }).tap();
  await page.waitForFunction(() => window.__said.at(-1) === 'harbour');
  assert.equal(await overflowX(page), 0);
});
