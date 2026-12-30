// 첫날의 모든 화면 점검: 문구 규칙, 누르는 영역, 이름, 대비, 넘침. 전화기 크기와 밝기를 바꿔 가며 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { setSafeArea } from './lib/harness.mjs';
import { finishDay, firstRun, press, settled, step, where } from './lib/learner.mjs';

const kit = use();
const size = (width, height) => ({ viewport: { width, height }, screen: { width, height } });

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
      await check('쪽지');
      await page.locator('.slip').getByRole('button', { name: '닫기' }).tap();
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
