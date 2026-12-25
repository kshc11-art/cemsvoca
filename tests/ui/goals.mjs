// 덱 시트: 늦은 덱의 세 가지 방법, 단어 덱만 켠 날, 하나만 켜기, 보류 되돌리기, 가져온 직후의 덱, 이름 수정과 삭제, 하루 도중에 끄기.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled, where } from './lib/learner.mjs';
import { begin, chinese, deckSheet, english, fact, inSheet, newDeck, packed, pick, target } from './lib/library.mjs';
import { closeSheet, sheet, sheetGone, partsOf, viaWords } from './lib/notebook.mjs';

const kit = use();

test('늦은 덱: 세 가지 방법이 나오고, 목표일을 바꾸면 사라진다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  // 20분에 대화와 함께면 하루 5개로 어림한다. 표현 10개를 하루에 마칠 수 없다.
  await begin(page, english());
  await deckSheet(page);
  await inSheet(page, '새 덱').tap();
  await target(page).fill('2026-12-25');
  await sheet(page).getByText(/예상 12\.26\. · 하루 10개/).waitFor();
  await sheet(page).getByText('1일 늦음').waitFor();
  await inSheet(page, '만들기').tap();
  const late = () => sheet(page).locator('.deck-late button');
  await late().first().waitFor();
  assert.deepEqual(await late().allTextContents(), ['목표일 12.26.로', '하루 30분으로', '이 덱만 켜기']);
  await closeSheet(page);
  await page.getByRole('button', { name: /^새 단어.*1일 늦음/ }).waitFor();
  await deckSheet(page);
  await late().nth(0).tap();
  await sheet(page).getByText('늦음').waitFor({ state: 'detached' });
  assert.equal(await late().count(), 0);
  assert.equal(await target(page).inputValue(), '2026-12-26');
  await target(page).fill('2026-12-25');
  await late().nth(2).tap();
  await late().first().waitFor({ state: 'detached' });
  assert.equal(await sheet(page).getByRole('switch', { name: '중국어 대화' }).isChecked(), false);
  await closeSheet(page);
  // 단어 덱만 켠 날의 홈: 대화가 없다
  assert.deepEqual(await partsOf(page), ['새 단어']);
  await press(page, '오늘 시작');
  await finishDay(page);
  await page.getByRole('heading', { name: '오늘 완료' }).waitFor();
  await press(page, '닫기');
  await page.getByRole('img', { name: '12.24. 완료' }).waitFor();

  // 다 마친 덱은 목표일이 지나도 늦지 않는다.
  await setTime(phone, '2026-12-28T09:00');
  page = await reopen(phone, page);
  await page.getByRole('button', { name: /영어 표현.*10 \/ 10/ }).tap();
  await sheet(page).locator('.deck-more').waitFor();
  assert.deepEqual([await sheet(page).getByText(/늦음|예상/).count(), await late().count()], [0, 0]);
});

test('단어 덱은 언어마다 하나씩 켜지고, 오늘을 시작한 후에 켠 덱도 그날 새 단어로 할 수 있다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english(), chinese());
  await newDeck(page);
  const add = async (lang, preset) => {
    await inSheet(page, '새 덱').tap();
    await sheet(page).getByRole('radio', { name: lang }).tap();
    if (preset) await inSheet(page, preset).tap();
    await inSheet(page, '만들기').tap();
    await sheet(page).getByRole('heading', { name: '덱', exact: true }).waitFor();
  };
  await add('중국어');
  const on = (name) => sheet(page).getByRole('switch', { name }).isChecked();
  await sheet(page).getByRole('switch', { name: '중국어 자주 쓰는 단어' }).waitFor();
  assert.deepEqual([await on('영어 표현'), await on('중국어 자주 쓰는 단어')], [true, true], '언어가 다르면 함께 켜진다');
  await add('영어', '자주 쓰는 단어');
  assert.deepEqual([await on('영어 표현'), await on('영어 자주 쓰는 단어'), await on('중국어 자주 쓰는 단어')], [false, true, true], '같은 언어의 앞 덱만 꺼진다');
  // 영어 덱만 남기고 하루를 시작한 후에 다른 영어 덱을 켠다
  await sheet(page).getByRole('switch', { name: '중국어 자주 쓰는 단어' }).tap();
  await sheet(page).locator('.deck[data-on]', { hasText: '중국어 자주' }).waitFor({ state: 'detached' });
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '홈으로');
  await deckSheet(page);
  await sheet(page).getByRole('switch', { name: '영어 표현' }).tap();
  await sheet(page).locator('.deck[data-on]', { hasText: '영어 표현' }).waitFor();
  assert.deepEqual([await on('영어 표현'), await on('영어 자주 쓰는 단어')], [true, false]);
  await closeSheet(page);
  await page.getByRole('button', { name: /^새 단어/ }).tap();
  await page.getByRole('button', { name: /^\d+개 시작$/ }).tap();
  await settled(page);
  assert.match(await page.locator('.words .vh').textContent(), /give up/);
  await press(page, '홈으로');
  await press(page, '오늘은 여기까지');
  await page.locator('.receipt').waitFor();
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.match(await page.locator('.words .vh').textContent(), /give up/);
});

test('보류한 단어는 덱 시트에서 한 번에 되돌린다. 자료를 가져온 직후에는 덱 만들기로 이어진다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '설정');
  await settled(page);
  await pick(page, '자료.cemslib', packed(english()));
  await press(page, '가져오기 24');
  await page.getByRole('heading', { name: '가져오기 완료' }).waitFor();
  await settled(page);
  await press(page, '덱 만들기');
  await inSheet(page, '만들기').tap();
  await sheet(page).getByRole('switch', { name: '영어 표현' }).waitFor();
  await closeSheet(page);
  await page.locator('.home-date').waitFor();
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await settled(page);
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await press(page, '홈으로');
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await settled(page);
  await page.locator('.nb-row > button', { hasText: 'give up' }).tap();
  await sheet(page).getByRole('button', { name: '복습에서 빼기' }).tap();
  await sheet(page).getByText('직접 뺌').waitFor();
  await closeSheet(page);
  await press(page, '홈으로');
  await deckSheet(page);
  assert.match(await fact(sheet(page), '보류').textContent(), /^1/);
  await inSheet(page, '다시 복습').tap();
  await fact(sheet(page), '보류').waitFor({ state: 'detached' });
  await fact(sheet(page), '대기').getByText('1').waitFor();
  assert.deepEqual((await rowsIn(page, 'cards')).map((c) => c.status), ['candidate']);
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
});

test('덱 수정: 이름을 바꾸고, 지우면 끈 것과 같으며 복습은 남는다. 과정은 지울 수 없다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english(), chinese());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await settled(page);
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await press(page, '홈으로');

  await deckSheet(page);
  assert.equal(await inSheet(page, '중국어 대화 수정').count(), 0);
  await inSheet(page, '영어 표현 수정').tap();
  const save = inSheet(page, '저장');
  assert.ok(await save.isDisabled(), '바뀐 것이 없으면 저장할 것도 없다');
  await sheet(page).getByLabel('이름').fill('   ');
  assert.ok(await save.isDisabled());
  await sheet(page).getByLabel('이름').fill(' 여행 표현 ');
  await save.tap();
  await sheet(page).getByRole('switch', { name: '여행 표현' }).waitFor();
  await closeSheet(page);
  await page.getByRole('button', { name: /^새 단어/ }).tap();
  await page.getByRole('button', { name: /^덱.*여행 표현/ }).waitFor();
  await press(page, '홈으로');
  await settled(page);

  // 하루의 줄에는 남은 확인을 하지 않는다는 표시만 는다.
  const kept = async () => {
    const [cards, log, days, items] = await Promise.all(['cards', 'log', 'days', 'items'].map((name) => rowsIn(page, name)));
    return { cards, log, days: days.map(({ checkDone: _, ...day }) => day), items: items.filter((it) => it.by === 'library') };
  };
  const before = await kept();
  await deckSheet(page);
  await inSheet(page, '여행 표현 수정').tap();
  await inSheet(page, '덱 삭제').tap();
  await page.getByRole('alertdialog').getByText('복습 중인 표현은 그대로').waitFor();
  await page.getByRole('alertdialog').getByRole('button', { name: '취소' }).tap();
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
  assert.equal((await rowsIn(page, 'decks')).length, 1);
  await inSheet(page, '덱 삭제').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제' }).tap();
  await sheet(page).getByText('만든 덱 없음').waitFor();
  await closeSheet(page);
  assert.equal(await page.getByRole('button', { name: /여행 표현/ }).count(), 0);
  assert.deepEqual([await rowsIn(page, 'decks'), await kept()], [[], before]);

  // 다음 날: 단어 확인은 없고, 몰랐던 단어는 복습에 나온다. 다시 열어도 덱은 없다.
  await press(page, '오늘은 여기까지');
  await page.locator('.receipt').waitFor();
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  assert.deepEqual(await partsOf(page), ['복습', '중국어 대화']);
  await press(page, '오늘 시작');
  await settled(page);
  assert.match(await page.locator('.words .vh').textContent(), /give up/);
  assert.equal(await page.getByText(/번째$/).count(), 0);
});

test('자료를 지운 후에도 남은 덱을 끄거나 지울 수 있다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '설정');
  await settled(page);
  await page.getByRole('button', { name: /영어 단어 자료/ }).tap();
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제' }).tap();
  await page.locator('.set-report').getByText('영어 단어 자료 삭제').last().waitFor();
  await sheetGone(page);
  await press(page, '홈으로');
  await page.getByRole('button', { name: /^새 단어/ }).tap();
  await page.getByRole('button', { name: /^덱.*자료 없음.*영어 표현/ }).tap();
  viaWords.add(page);
  await sheet(page).getByText('단어 자료 없음').waitFor();
  await inSheet(page, '영어 표현 수정').tap();
  await inSheet(page, '덱 삭제').tap();
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제' }).tap();
  await inSheet(page, '영어 표현 수정').waitFor({ state: 'detached' });
  await closeSheet(page);
  assert.deepEqual(await rowsIn(page, 'decks'), []);
});

test('단어 확인 도중에 덱을 끄면 그날은 더 묻지 않는다. 다시 켜면 다시 할 것에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await settled(page);
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await press(page, '홈으로');
  assert.deepEqual(await partsOf(page), ['새 단어', '중국어 대화']);
  await deckSheet(page);
  await sheet(page).getByRole('switch', { name: '영어 표현' }).tap();
  await sheet(page).locator('.deck[data-on] .deck-more').waitFor({ state: 'detached' });
  await closeSheet(page);
  assert.deepEqual(await partsOf(page), ['중국어 대화']);
  await press(page, '이어 하기');
  assert.equal(await where(page), 'listen', '남은 단어를 묻지 않고 대화로 간다');
  await press(page, '홈으로');
  await deckSheet(page);
  await sheet(page).getByRole('switch', { name: '영어 표현' }).tap();
  await sheet(page).locator('.deck[data-on]', { hasText: '영어 표현' }).waitFor();
  await closeSheet(page);
  assert.deepEqual(await partsOf(page), ['새 단어', '중국어 대화']);
});
