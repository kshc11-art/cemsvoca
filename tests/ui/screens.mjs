// 며칠 학습한 뒤의 화면 점검: 표현장, 시트, 연습, 설정, 긴 글자. 규칙은 look.mjs와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { press, settled, step, where } from './lib/learner.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const nine = await history({ days: 9 });
const sheet = (page) => page.getByRole('dialog');
const closeSheet = async (page) => { await sheet(page).getByRole('button', { name: '닫기' }).tap(); await page.waitForFunction(() => !document.querySelector('dialog[open]')); };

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
  // 북마크 단추의 별과 수는 한 줄이다.
  const [star, count] = await Promise.all(['.icon', '.num'].map((name) => page.locator('.nb-quick button').last().locator(name).first().boundingBox()));
  assert.ok(Math.abs(star.y + star.height / 2 - count.y - count.height / 2) < 3);
  await press(page, '필터');
  await sheet(page).getByRole('button', { name: '단어' }).tap();
  await audit(page, '필터 시트');
  await sheet(page).getByRole('button', { name: /개 보기/ }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await audit(page, '필터를 켠 표현장');
  await page.locator('.nb-row > button').nth(2).tap();
  await sheet(page).locator('.item-word').waitFor();
  await audit(page, '자세히');
  await closeSheet(page);
  await page.getByRole('searchbox').fill('qvostik');
  await page.getByRole('heading', { name: '해당 표현 없음' }).waitFor();
  await audit(page, '빈 결과');
  await press(page, '필터 지우기');
  await page.getByRole('button', { name: /^연습 / }).tap();
  await settled(page);
  await audit(page, '연습');
  await page.getByRole('radio', { name: /^뜻 떠올리기/ }).tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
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

for (const [name, options] of [['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }]]) {
  test(`${name}: 표현장, 시트, 연습, 설정`, LIMIT, async () => {
    const phone = await kit.phone(options);
    const page = await phone.open();
    await restore(page, nine);
    await laterScreens(page);
  });
}

test('긴 제목, 긴 문장, 긴 뜻이 넘치지 않는다', LIMIT, async () => {
  const long = await history({ days: 1, edit: (s) => {
    const [pack] = s.packs;
    pack.title = '在機場的便利商店買飲料';
    pack.titleKo = '공항 안의 편의점에서 음료수를 사면서 봉투와 빨대가 필요한지 묻고 답하기';
    pack.speakers[0].name = '便利商店店員';
    for (const line of pack.lines) line.ko = '큰 컵으로 하시겠어요, 아니면 작은 컵으로 하시겠어요? 얼음과 설탕의 양도 함께 말씀해 주시면 준비해 드리겠습니다.';
    for (const item of pack.items) {
      item.ko = '아니면(둘 가운데 하나를 물을 때 쓰며, 평서문의 또는과는 다른 말)';
      if (item.kind === 'word') item.read = 'zhuāngchuángshuāngyī'; // 자료의 가장 긴 읽기(152px)보다 조금 길다
    }
  } });
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, long);
  await audit(page, '홈');
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '답 보기');
  await settled(page);
  await audit(page, '답');
  await page.getByRole('button', { name: /자세히$/ }).first().tap();
  await sheet(page).locator('.item-word').waitFor();
  await audit(page, '자세히');
  await closeSheet(page);
  while (await page.locator('.pick, .wave').count()) { await step(page); await settled(page); }
  await audit(page, await where(page));
  await press(page, '홈으로');
  await page.getByRole('button', { name: /^표현장/ }).tap();
  await settled(page);
  await audit(page, '표현장');
});

