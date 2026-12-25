// 자료실과 덱의 모든 화면 점검: 문구 규칙, 누르는 영역, 대비, 넘침. 규칙은 look.mjs와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { overflowX, setTextSize } from './lib/harness.mjs';
import { firstRun, press, settled } from './lib/learner.mjs';
import { bring, chinese, deckSheet, english, inSheet, pick, table, target } from './lib/library.mjs';
import { closeSheet, notebook, sheet, sheetGone } from './lib/notebook.mjs';

const kit = use();

/** 가져오기에서 단어 확인, 검색, 필터까지 지나며 화면마다 점검한다 */
async function newScreens(page) {
  const seen = [];
  const check = async (name) => seen.push(...await audit(page, name));
  await firstRun(page);
  await press(page, '설정');
  await settled(page);
  await pick(page, '표.csv', '이름,나이\n가,3');
  await page.getByRole('alert').waitFor();
  await check('읽지 못한 파일');
  await settled(page);
  await press(page, '설정으로');
  await settled(page);
  await bring(page, english());
  await bring(page, chinese());
  await pick(page, '단어 모음.xlsx', table());
  await page.getByRole('button', { name: /^가져오기 \d/ }).waitFor();
  await check('엑셀 미리 보기');
  await press(page, /^가져오기 \d/, false);
  await page.getByRole('heading', { name: '가져오기 완료' }).waitFor();
  await check('가져오기 완료');
  await settled(page);
  await press(page, '닫기');
  await settled(page);
  await check('설정');
  await page.getByRole('button', { name: /중국어 단어 자료/ }).tap();
  await page.getByRole('alertdialog').waitFor();
  await check('삭제 확인');
  await press(page, '취소');
  await sheetGone(page);
  await press(page, '홈으로');
  await deckSheet(page);
  await check('덱 시트');
  await inSheet(page, '새 덱').tap();
  await target(page).fill('2026-12-25');
  await sheet(page).getByText(/일 늦음/).waitFor();
  await check('새 덱');
  await inSheet(page, /조건과 순서/, false).tap();
  await sheet(page).getByRole('group', { name: '격식' }).waitFor();
  await check('조건과 순서');
  await inSheet(page, /적용$/, false).tap();
  await inSheet(page, '만들기').tap();
  await sheet(page).locator('.deck-late').waitFor();
  await check('늦은 덱');
  // 긴 이름도 덱 시트와 홈에서 넘치지 않는다.
  await inSheet(page, '영어 표현 수정').tap();
  await sheet(page).getByLabel('이름').fill('2027년 봄 여행에서 쓸 영어 표현과 숙어 모음');
  await check('덱 수정');
  await inSheet(page, '덱 삭제').tap();
  await page.getByRole('alertdialog').waitFor();
  await check('덱 삭제 확인');
  await page.getByRole('alertdialog').getByRole('button', { name: '취소' }).tap();
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
  await inSheet(page, '저장').tap();
  await sheet(page).locator('.deck-late').waitFor();
  await check('긴 이름의 덱');
  await closeSheet(page);
  await check('홈');
  await press(page, '오늘 시작');
  await settled(page);
  await check('단어 확인 앞면');
  await press(page, '답 보기');
  await settled(page);
  await check('단어 확인 뒷면');
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await press(page, '홈으로');
  await notebook(page);
  await check('표현장');
  await page.getByRole('searchbox').fill('a');
  await page.locator('.nb-lib').first().waitFor();
  await check('자료실 결과');
  await page.getByRole('searchbox').fill('harbour');
  await page.getByRole('heading', { name: '자료실 2' }).waitFor();
  await page.locator('.nb-lib .nb-row button').first().tap();
  await sheet(page).getByRole('heading', { name: '다른 뜻' }).waitFor();
  await sheet(page).locator('.attr').first().tap();
  await check('자료실 단어 자세히');
  await sheet(page).getByRole('button', { name: '복습에 넣기' }).tap();
  await closeSheet(page);
  await press(page, '필터');
  await check('필터');
  assert.equal(await overflowX(page), 0);
  // 만드는 쪽의 말은 화면에 나오지 않는다.
  for (const text of seen) assert.doesNotMatch(text, /정리본|토막|갈래|묶음|낱말/, text);
}

const twice = (phone) => phone.context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; }));
for (const [name, options, prepare] of [
  ['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['글자 200%', {}, twice], ['손쉬운 사용의 가장 큰 글자', {}, (phone) => setTextSize(phone, 53)],
]) {
  test(`${name}: 가져오기, 덱, 단어 확인, 검색, 필터`, LIMIT, async () => {
    const phone = await kit.phone(options);
    await prepare?.(phone);
    await newScreens(await phone.open());
  });
}
