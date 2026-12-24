// 모든 화면의 점검: 문구 규칙, 누르는 영역, 이름, 대비, 넘침. 전화기 크기와 밝기, 글자 크기를 바꿔 가며 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { setSafeArea } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const nine = await history({ days: 9 });
const size = (width, height) => ({ viewport: { width, height }, screen: { width, height } });
const sheet = (page) => page.getByRole('dialog');
const closeSheet = async (page) => { await sheet(page).getByRole('button', { name: '닫기' }).tap(); await page.waitForFunction(() => !document.querySelector('dialog[open]')); };

/** 첫날을 지나며 화면마다 점검한다 */
async function firstDay(page) {
  const seen = new Set();
  const check = async (name) => { if (!seen.has(name)) { seen.add(name); await audit(page, name); } };
  await check('첫 실행');
  await firstRun(page);
  await check('홈');
  await press(page, '오늘 시작');
  for (let i = 0; i < 40; i++) {
    await settled(page);
    const at = await where(page);
    await check(at);
    if (at === 'done') break;
    if (at === 'lines' && !seen.has('뜻')) {
      await page.locator('.turn-now button.word').last().tap();
      await press(page, '줄 뜻');
      await check('뜻');
    }
    await step(page, { wrong: true });
    if (at === 'questions') continue;
  }
  await press(page, '닫기');
  await check('홈 완료');
  return seen;
}

/** 아흐레 학습한 전화기에서 표현장, 시트, 연습, 복습, 설정을 돌며 점검한다 */
async function laterScreens(page) {
  await audit(page, '홈');
  await press(page, '설정');
  await audit(page, '설정');
  await page.getByRole('button', { name: /백업 복원/ }).tap();
  await page.getByRole('alertdialog').waitFor();
  await audit(page, '복원 확인');
  await press(page, '취소');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await press(page, '홈으로');
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await settled(page);
  await audit(page, '표현장');
  await press(page, '필터');
  await sheet(page).getByRole('button', { name: '낱말' }).tap();
  await audit(page, '필터 시트');
  await sheet(page).getByRole('button', { name: /개 보기/ }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await audit(page, '필터를 켠 표현장');
  await page.locator('.nb-row > button').nth(2).tap();
  await sheet(page).locator('.item-word').waitFor();
  await audit(page, '자세히');
  await closeSheet(page);
  await page.getByRole('searchbox').fill('zzz');
  await page.getByRole('heading', { name: '해당 표현 없음' }).waitFor();
  await audit(page, '빈 결과');
  await press(page, '필터 지우기');
  await page.getByRole('button', { name: /^연습 / }).tap();
  await sheet(page).getByRole('button', { name: '시작' }).waitFor();
  await audit(page, '연습 시트');
  await sheet(page).getByRole('button', { name: '시작' }).tap();
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    await settled(page);
    const at = await where(page);
    if (!seen.has(at)) await audit(page, `연습 ${at}`);
    if (at === 'review' && !seen.has(at)) { await page.locator('.due-main').first().tap(); await audit(page, '연습에서 몰랐음'); }
    seen.add(at);
    await step(page);
  }
  await settled(page);
  await press(page, '연습 그만');
  await page.getByRole('heading', { name: '연습 완료' }).waitFor();
  await audit(page, '연습 완료');
}

for (const [name, options] of [
  ['375x812 밝은 화면', {}], ['375x812 어두운 화면', { colorScheme: 'dark' }], ['430x932', size(430, 932)], ['1024x768', size(1024, 768)],
]) {
  test(`${name}: 첫날의 모든 화면`, LIMIT, async () => {
    const phone = await kit.phone(options);
    const page = await phone.open();
    await setSafeArea(page, { top: 0, bottom: 34 });
    const seen = await firstDay(page);
    for (const at of ['listen', 'questions', 'lines', '뜻', 'shadow', 'front', 'judge', 'done']) assert.ok(seen.has(at), at);
  });
}

for (const [name, options] of [['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }]]) {
  test(`${name}: 표현장, 시트, 연습, 설정`, LIMIT, async () => {
    const phone = await kit.phone(options);
    const page = await phone.open();
    await restore(page, nine);
    await laterScreens(page);
  });
}

test('아이폰 SE 높이와 가로 화면에서도 단추에 닿는다', LIMIT, async () => {
  for (const [w, h] of [[375, 667], [812, 375]]) {
    const phone = await kit.phone(size(w, h));
    const page = await phone.open();
    await firstRun(page);
    const start = await page.getByRole('button', { name: '오늘 시작' }).boundingBox();
    assert.ok(start.y + start.height <= h, `${w}x${h}`);
    await press(page, '오늘 시작');
    await finishDay(page, { wrong: true });
  }
});
