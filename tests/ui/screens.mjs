// 며칠 학습한 뒤의 화면 점검: 표현장, 시트, 연습, 설정, 긴 글자. 규칙은 look.mjs와 같다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { colorOf, rowsIn, setTextSize, setVoice, soon } from './lib/harness.mjs';
import { answer, press, settled, step, where } from './lib/learner.mjs';
import { learning } from './lib/library.mjs';
import { builtinPacks, history, restore } from './lib/seed.mjs';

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
  await sheet(page).getByRole('button', { name: '단어', exact: true }).tap();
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

test('화자가 셋인 대화의 역할 말하기: 첫날은 첫째가 아닌 두 사람의 줄을 모두 말하고, 줄마다 그 사람의 이름이 있다. 상대의 말은 첫째의 것뿐이다', { timeout: 90_000 }, async () => {
  const packs = structuredClone(builtinPacks).slice(0, 1);
  const [pack] = packs;
  const [first, second] = pack.speakers;
  pack.speakers.push({ id: 'C', name: '朋友', roleKo: '함께 온 친구' });
  // 둘째 사람의 마지막 줄은 셋째 사람이 말한다
  const own = pack.lines.filter((l) => l.sp === second.id);
  own.at(-1).sp = 'C';
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 0, packs }));
  await press(page, '오늘 시작');
  const seen = [];
  for (let i = 0; i < 90 && await where(page) !== 'done'; i++) {
    await settled(page);
    if (await page.locator('.cue-who').count()) {
      const [who, title] = [await page.locator('.cue-who').innerText(), await page.locator('.cue').innerText()];
      if (seen.at(-1)?.title !== title) { seen.push({ who, title, turns: await page.locator('.partner .turn-who').allTextContents() }); await audit(page, `역할 ${seen.length}`); }
    }
    await step(page, { wrong: true });
  }
  assert.deepEqual(seen.map((x) => x.who.includes('朋友')), pack.lines.filter((l) => l.sp !== first.id).map((l) => l.sp === 'C'));
  assert.ok(seen.every((x) => x.turns.every((t) => t.includes(first.name))), JSON.stringify(seen.map((x) => x.turns)));
});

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

const part = async (page, name) => { await page.getByRole('button', { name: new RegExp(`^${name}`) }).tap(); await page.getByRole('heading', { name, level: 1 }).waitFor(); await settled(page); };
const choose = async (page, name, value) => { await page.getByRole('button', { name: new RegExp(`^${name} `) }).tap(); await page.getByRole('menuitemradio', { name: value, exact: true }).tap(); await page.getByRole('button', { name: `${name} ${value}` }).waitFor(); };

test('설정의 갈래: 바꾼 수가 이름 곁에 서고 그 갈래만 처음으로 돌아간다. 간단은 태그를 숨기고 순서는 건드리지 않는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await learning(page);
  await press(page, '설정');
  await settled(page);
  await page.getByRole('radio', { name: '보통' }).and(page.locator('[aria-checked="true"]')).waitFor();
  await part(page, '순서');
  for (const [name, value] of [['복습', '섞어서'], ['연습', '무작위'], ['새 단어', '덱의 순서'], ['카드 방향', '단어 → 뜻'], ['예문', '무작위']]) await page.getByRole('button', { name: `${name} ${value}` }).waitFor();
  await choose(page, '연습', '약한 것부터');
  await choose(page, '카드 방향', '두 방향 섞기');
  assert.equal(await page.locator('.pref[data-changed]').count(), 2);
  await press(page, '설정으로');
  await page.getByRole('button', { name: /^순서\s*바꿈 2/ }).waitFor();
  await page.getByRole('radio', { name: '간단' }).tap();
  await page.getByRole('button', { name: /^보이는 것\s*없음/ }).waitFor();
  await page.getByRole('button', { name: /^연습\s*새 종류 없음/ }).waitFor();
  await page.getByRole('button', { name: /^순서\s*바꿈 2/ }).waitFor();
  await page.getByRole('radio', { name: '모두' }).tap();
  await part(page, '하루');
  await page.getByRole('group', { name: '하루 새 단어' }).getByRole('button', { name: '5개 많게' }).tap();
  await page.getByRole('radio', { name: '30분' }).tap();
  await page.getByRole('group', { name: '하루 새 단어' }).getByRole('status').getByText('25').waitFor();
  page = await reopen(phone, page);
  await press(page, '설정');
  await settled(page);
  await page.getByRole('button', { name: /^하루\s*바꿈 1.*30분 · 새 단어 25 · 목표 20\/10\/10/s }).waitFor();
  await part(page, '순서');
  await press(page, '처음으로');
  assert.equal(await page.locator('.pref[data-changed]').count(), 0);
  await press(page, '설정으로');
  assert.equal(await page.getByRole('button', { name: /^순서\s*바꿈/ }).count(), 0);
});

test('연습의 순서: 무작위는 판마다 다르고 급한 것부터는 같다. 방향을 섞으면 앞면이 섞여 나온다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await learning(page, (_, today) => ({ dueDay: today + 9 }));
  const round = async () => {
    const seen = [];
    await page.getByRole('button', { name: /^연습/ }).first().tap();
    await settled(page);
    await page.getByRole('radio', { name: /^영어/ }).tap();
    await page.getByRole('radio', { name: /^플래시카드/ }).tap();
    await page.getByRole('button', { name: /^시작/ }).tap();
    for (let i = 0; i < 6; i++) {
      await page.locator('.topbar .count', { hasText: `${i + 1} / 6` }).waitFor();
      await settled(page);
      seen.push(await page.locator('.flash[data-front] :is(.flash-word, .flash-ko)').innerText());
      await page.getByRole('button', { name: /^(뜻|단어) 보기/ }).tap();
      await settled(page);
      await answer(page, 3);
    }
    await page.getByRole('heading', { name: '6장 완료' }).waitFor();
    await page.locator('.frame-foot').getByRole('button', { name: '닫기' }).tap();
    await settled(page);
    return seen.map((t) => t.split('\n')[0]);
  };
  const by = async (name, value) => { await page.getByRole('button', { name: /^연습/ }).first().tap(); await settled(page); await choose(page, name, value); await press(page, '뒤로'); await settled(page); };
  const mixes = [await round(), await round(), await round()];
  assert.ok(new Set(mixes.map(String)).size > 1, '무작위');
  await by('순서', '급한 것부터');
  assert.deepEqual(await round(), await round());
  await by('방향', '두 방향 섞기');
  const sides = await round();
  const isKo = (t) => /[가-힣]/.test(t);
  assert.ok(sides.some(isKo) && sides.some((t) => !isKo(t)), sides.join());
});

test('소리와 글자: 빠르기와 지역은 읽는 소리에, 밝기·색·크기·글꼴·병음은 화면에. 다시 열어도 같고 없는 음성의 지역은 누를 수 없다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone({ colorScheme: 'light' });
  await setVoice(phone);
  let page = await phone.open();
  await learning(page);
  const css = (name) => page.evaluate((v) => getComputedStyle(document.querySelector('.app')).getPropertyValue(v), name);
  const say = async () => {
    await page.getByRole('button', { name: /^표현장/ }).tap();
    await settled(page);
    await page.getByRole('searchbox').fill('杯');
    await page.locator('.nb-row > button', { hasText: '杯' }).first().tap();
    await sheet(page).locator('.uses').getByRole('button', { name: /듣기/ }).first().tap();
    await page.waitForFunction(() => window.__said.length > 0);
    const rate = await page.evaluate(() => window.__rates.at(-1));
    const hasRead = await sheet(page).locator('.piece-read').count();
    await closeSheet(page);
    await press(page, '홈으로');
    await settled(page);
    return [rate, hasRead > 0];
  };
  assert.deepEqual(await say(), [1, true], '처음의 빠르기는 그대로다');
  await press(page, '설정');
  await settled(page);
  await part(page, '소리와 글자');
  await choose(page, '빠르기', '조금 느리게');
  await page.getByRole('button', { name: /^중국어 / }).tap();
  assert.equal(await page.getByRole('menuitemradio', { name: /^중국 · 음성 없음/ }).getAttribute('aria-disabled'), 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: '숨김' }).tap();
  await page.getByRole('radio', { name: '고딕' }).tap();
  const base = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.pref')).fontSize));
  await page.getByRole('radio', { name: '크게' }).tap();
  assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.pref')).fontSize)) > base);
  await page.getByRole('radio', { name: '어둡게' }).tap();
  await page.getByRole('radio', { name: '파랑' }).tap();
  const look = async () => [await colorOf(page, 'var(--color-background-body)'), await css('--font-zh'), await page.locator('html').getAttribute('data-size')];
  const now = await look();
  assert.match(now[1].trim(), /^.PingFang TC/, `[${now[1]}]`);
  page = await reopen(phone, page);
  await settled(page);
  assert.deepEqual(await look(), now);
  assert.equal(await page.locator('meta[name="theme-color"]').first().getAttribute('content'), await page.locator('meta[name="theme-color"]').last().getAttribute('content'), '상태 표시줄도 정한 밝기다');
  assert.deepEqual(await say(), [0.85, false]);
});

test('설정의 연습: 켠 종류만 연습 화면에 서고, 보기의 수·힌트·성조·다시 내는 횟수를 판이 따른다. 목표는 하루에, 아이콘의 숫자는 켤 때에만 묻는다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone();
  await phone.context.addInitScript(() => {
    window.__asked = 0; window.__badge = null;
    let permission = 'default';
    window.Notification = { get permission() { return permission; }, requestPermission: async () => { window.__asked++; permission = 'granted'; return permission; } };
    navigator.setAppBadge = async (n) => { window.__badge = n; };
    navigator.clearAppBadge = async () => { window.__badge = 0; };
  });
  const page = await phone.open();
  await learning(page, undefined, undefined, undefined, true);
  const prefs = async () => (await rowsIn(page, 'settings')).find((r) => r.name === 'main').prefs;
  const kinds = page.getByRole('radiogroup', { name: '연습의 종류' });
  await press(page, '설정');
  await part(page, '연습');
  await page.getByRole('button', { name: '뜻', exact: true }).tap();
  await page.getByRole('radio', { name: '넷' }).tap();
  await page.getByRole('radio', { name: '2번' }).tap();
  for (const name of ['힌트', '병음은 성조까지', '드문 말 빼기', '최근 틀린 것 섞기']) await page.getByRole('switch', { name }).tap();
  await choose(page, '맞히면 저절로 다음', '1초 뒤');
  assert.equal(await page.locator('.pref[data-changed]').count(), 8);
  await soon(async () => {
    const { practice } = await prefs();
    assert.deepEqual({ ...practice, kinds: practice.kinds.includes('pickKo') }, { kinds: false, own: true, options: 4, again: 2, hint: false, tones: false, skipLow: true, mixWrong: true, auto: 1, swipe: false });
  });
  await press(page, '설정으로'); await press(page, '홈으로');
  await page.getByRole('button', { name: /^연습/ }).tap(); await settled(page);
  assert.equal(await kinds.getByRole('radio', { name: /^뜻 \d/ }).count(), 0);
  await kinds.getByRole('radio', { name: /^단어/ }).tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
  await settled(page);
  assert.equal(await page.locator('.opt').count(), 4);
  // 맞히면 정한 만큼 뒤에 저절로 다음
  const p = (await rowsIn(page, 'running')).find((r) => r.name === 'practice').state;
  await page.locator('.opt').nth(p.quiz[0].right[0]).tap();
  await page.locator('.topbar .count', { hasText: /^2 \// }).waitFor();
  // 더 보기를 열면 넘어가지 않는다
  await settled(page);
  await page.locator('.opt').nth(p.quiz[1].right[0]).tap();
  await press(page, '더 보기');
  await page.waitForTimeout(1500);
  assert.match(await page.locator('.topbar .count').innerText(), /^2 \//);
  await page.keyboard.press('Escape');
  await press(page, '다음'); await settled(page);
  await press(page, '연습 닫기');
  // 간단은 새 종류가 없다
  await press(page, '설정'); await page.getByRole('radio', { name: '간단' }).tap(); await press(page, '홈으로');
  await page.getByRole('button', { name: /^연습/ }).tap(); await settled(page);
  assert.equal(await kinds.getByRole('radio', { name: /^섞어서/ }).count(), 0);
  assert.equal(await kinds.getByRole('heading', { name: '고르기' }).count(), 0);
  await press(page, '뒤로');
  // 목표
  await press(page, '설정');
  await part(page, '하루');
  await page.getByRole('radio', { name: '60분' }).tap();
  await page.getByRole('switch', { name: '하루 목표' }).tap();
  await page.getByRole('group', { name: '구동사 목표' }).getByRole('button', { name: '5개 적게' }).tap();
  await page.getByRole('group', { name: '구동사 목표' }).getByRole('status').getByText('5', { exact: true }).waitFor();
  await soon(async () => assert.deepEqual((await prefs()).goal, { on: true, n: { word: 20, phrasal: 5, expr: 10 } }));
  await press(page, '설정으로');
  await page.getByRole('button', { name: /^하루\s*바꿈 1.*60분 · 새 단어 20 · 목표 20\/5\/10/s }).waitFor();
  // 아이콘의 숫자
  await part(page, '보이는 것');
  const badge = page.getByRole('switch', { name: '앱 아이콘에 기한인 수' });
  assert.equal(await badge.isChecked(), false);
  assert.equal(await page.evaluate(() => window.__asked), 0, '켜기 전에는 묻지 않는다');
  await badge.tap();
  await page.waitForFunction(() => window.__asked === 1 && window.__badge > 0);
  assert.equal(await badge.isChecked(), true);
  await badge.tap();
  await page.waitForFunction(() => window.__badge === 0);
});

for (const [name, options, size] of [['밝은 화면', {}], ['어두운 화면', { colorScheme: 'dark' }], ['가장 큰 글자', {}, 53]]) test(`설정의 화면들과 네 가지 색: ${name}`, { timeout: 120_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  await learning(page);
  const shot = async (at) => { await settled(page); await audit(page, at); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${at}.png` }); };
  for (const color of ['초록', '파랑', '갈색', '회색']) {
    await press(page, '설정');
    await shot(`설정 ${color}`);
    await part(page, '소리와 글자');
    await page.getByRole('radio', { name: color }).tap();
    await shot(`소리와 글자 ${color}`);
    if (color === '초록') for (const p of ['하루', '순서', '연습', '보이는 것']) { await press(page, '설정으로'); await part(page, p); await shot(p); }
    await press(page, '설정으로');
    await press(page, '홈으로');
    await shot(`홈 ${color}`);
    await page.getByRole('button', { name: /^연습/ }).first().tap();
    await shot(`연습 ${color}`);
    await press(page, '뒤로');
    await settled(page);
  }
});
