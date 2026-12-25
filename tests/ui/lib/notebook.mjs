// 표현장과 연습의 시험이 함께 쓰는 손짓.
import { rowsIn } from './harness.mjs';
import { press, settled, where } from './learner.mjs';

export const card = async (page, itemId, dir = 'listen') => (await rowsIn(page, 'cards')).find((c) => c.itemId === itemId && c.dir === dir);
export const notebook = async (page) => { await page.getByRole('button', { name: /^표현장/ }).tap(); await settled(page); };
export const quick = (page, name) => page.getByRole('group', { name: '빠른 필터' }).getByRole('button', { name: new RegExp(`^${name}`) });
export const rows = (page) => page.locator('.nb-row');
/** 단추의 이름에 있는 수. 켠 글자의 너비를 맞추느라 글이 두 번 들어 있어 이름으로 읽는다 */
export const numberIn = async (locator) => Number((await locator.getAttribute('aria-label')).match(/\d+/)[0]);
export const allRows = async (page) => page.waitForFunction((n) => document.querySelectorAll('.nb-row').length === n, await numberIn(quick(page, '전체')));
export const sheet = (page) => page.getByRole('dialog');
/** 시트가 다 내려가 뒤의 화면을 다시 쓸 수 있는 때 */
export const sheetGone = (page) => page.waitForFunction(() => !document.querySelector('dialog[open]'));
export const closeSheet = async (page) => {
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  // 덱 시트는 홈의 새 단어 안에 있다: 닫으면 홈까지 돌아온다
  if (viaWords.delete(page)) { await press(page, '홈으로'); await settled(page); }
};
/** 홈에서 새 단어를 거쳐 덱 시트를 연 화면 */
export const viaWords = new WeakSet();
/** 홈의 주문서에서 점선 위에 있는 줄의 이름 */
export const partsOf = (page) => page.locator('.today ol .today-name b').allTextContents();

/** 연습을 정하는 화면에서 종류를 정한다 */
export const kindOf = (page, name) => page.getByRole('radio', { name: new RegExp(`^${name}`) });
/** 표현장의 [연습]에서 종류를 정해 시작 */
export async function startRound(page, kind = '뜻 떠올리기') {
  await page.getByRole('button', { name: /^연습 \d/ }).tap();
  await settled(page);
  await kindOf(page, kind).tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
  await page.locator('.topbar .count').waitFor();
  await settled(page);
}

/** 연습을 끝까지. miss: 답 화면마다 부름 */
export async function practise(page, miss) {
  for (let i = 0; i < 40; i++) {
    await settled(page);
    if (await page.getByRole('heading', { name: '연습 완료' }).isVisible()) return;
    const at = await where(page);
    if (at === 'front') await press(page, '답 보기');
    else if (at === 'review') { await miss?.(page); await press(page, '다음'); } else await page.locator('.results-row button').last().tap();
  }
  throw new Error('연습 완료에 이르지 못함');
}

/** 맨 위에 열린 시트(시트 위에 시트가 열릴 수 있다) */
export const topSheet = (page) => page.locator('dialog[open]').last();
/** [고치기]를 눌러 그 시트를 연다 */
export async function openFix(page, root = page) {
  await settled(page);
  await root.getByRole('button', { name: '고치기', exact: true }).first().tap();
  await topSheet(page).getByRole('heading', { name: '고치기' }).waitFor();
  return topSheet(page);
}
/** 닫힌 시트의 내용까지 치워진 때 */
export const fixGone = (page) => page.waitForFunction(() => !document.querySelector('.fix-part'));
export async function saveFix(page) {
  const n = await page.locator('dialog[open]').count();
  await topSheet(page).getByRole('button', { name: '저장' }).tap();
  await page.waitForFunction((was) => document.querySelectorAll('dialog[open]').length < was, n);
  await fixGone(page);
}
