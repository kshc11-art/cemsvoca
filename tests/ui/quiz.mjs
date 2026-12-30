// 고르기, 쳐 넣기, 짝(0.12.0): 누르면 답이고, 답한 뒤에 아무것도 움직이지 않는다. 단어와 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { entry } from '../store/lib.ts';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { press, settled } from './lib/learner.mjs';
import { learning } from './lib/library.mjs';
import { card } from './lib/notebook.mjs';

const kit = use();
const en = (lemma, ko, text, more = {}) => entry(lemma, { ko, pos: '명사', attrs: { cefr: 'B1' }, by: { cefr: 'source' }, ex: [{ text }], ...more });
const zh = (lemma, read, ko, text, koText, extra) => entry(lemma, { lang: 'zh-TW', sheet: 'hsk', read, ko, pos: '명사', attrs: { tocfl: 'L1' }, by: { tocfl: 'source' }, ex: [{ text, ko: koText }], extra });
/** 짝의 문제가 만들어지는 단어들: 연어, 양사, 간체 */
const MORE = [
  en('cottage', '작은 시골집', 'The cottage by the pond has a green door.', { extra: { colloc: 'a thatched cottage, rent a cottage for a week, cottage garden' } }),
  en('bucket', '양동이', 'She carried a bucket of apples home.'), en('curtain', '커튼', 'The curtain moved a little in the wind.'), en('pillow', '베개', 'Two cats slept on one pillow.'),
  zh('鋼琴', 'gāngqín', '피아노', '客廳裡有一架鋼琴。', '거실에 피아노가 한 대 있다.', { measure: '架、臺', simp: '钢琴', colloc: '彈鋼琴、鋼琴老師' }), zh('電燈', 'diàndēng', '전등', '走廊的電燈又壞了。', '복도의 전등이 또 고장 났다.', { measure: '盞', simp: '电灯' }),
  zh('襯衫', 'chènshān', '셔츠', '他把白色的襯衫燙好了。', '그는 흰 셔츠를 다려 놓았다.', { measure: '件', simp: '衬衫' }), zh('樹葉', 'shùyè', '나뭇잎', '樹葉掉在門口。', '나뭇잎이 문 앞에 떨어졌다.', { measure: '片', simp: '树叶' }),
  zh('報紙', 'bàozhǐ', '신문', '爺爺每天早上看報紙。', '할아버지는 매일 아침 신문을 보신다.', { measure: '份、張', simp: '报纸' }), zh('項鍊', 'xiàngliàn', '목걸이', '這條項鍊是阿姨送的。', '이 목걸이는 이모가 준 것이다.', { measure: '條', simp: '项链' }),
];
const practice = async (page) => (await rowsIn(page, 'running')).find((r) => r.name === 'practice')?.state ?? null;
/** 저장된 판이 n번째 답까지 따라온 뒤의 모습 */
const saved = (page, answers) => soon(async () => { const p = await practice(page); assert.equal(p.results.length, answers); return p; });
const logs = async (page) => (await rowsIn(page, 'log')).filter((e) => e.src === 'drill');
const opt = (page, i) => page.locator('.opt').nth(i);
const note = (page) => page.locator('.quiz-foot > p').innerText();
/** 화면에 선 것들의 자리 */
const places = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v)); }));

async function start(page, name, lang) {
  await page.getByRole('button', { name: /^연습/ }).tap();
  await settled(page);
  if (lang) { await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: new RegExp(`^${lang}`) }).tap(); await settled(page); }
  await page.getByRole('radiogroup', { name: '연습의 종류' }).getByRole('radio', { name: new RegExp(`^${name}(?! 쓰기)`) }).tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
  await page.locator('.topbar .count').waitFor();
  await settled(page);
}
/** 모든 연습의 종류를 켠 사람 */
const phoneWith = async (options, size, card = () => ({})) => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  page.on('pageerror', (e) => console.log('PE', e.stack)); page.on('console', (m) => { if (m.type() === 'error') console.log('CE', m.text()); });
  await learning(page, card, '2026-12-24', MORE, true);
  await press(page, '설정'); await settled(page);
  await page.getByRole('radio', { name: '모두', exact: true }).tap();
  await press(page, '홈으로'); await settled(page);
  return { phone, page };
};
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const LOOKS = [['', {}, null], ['어두운 화면과 가장 큰 글자에서 ', { colorScheme: 'dark' }, 53]];

test('뜻 고르기: 누르면 답이고, 아무것도 움직이지 않고, 틀리면 복습에 반영되고, 거둘 수 있다', LIMIT, async () => {
  const { page, phone } = await phoneWith();
  await start(page, '뜻 \\d', '영어');
  const p = await practice(page);
  assert.deepEqual([p.kind, p.mode, p.quiz[0].kind], ['quiz', 'pickKo', 'pickKo']);
  const [first] = p.quiz;
  const before = await card(page, first.itemId, 'read');
  assert.equal(await page.locator('.opt').count(), first.options.length);
  assert.deepEqual(await page.locator('.opt').allInnerTexts(), first.options.map((o) => o.text), '답하기 전에는 뜻만');
  await audit(page, '뜻 고르기의 앞');
  await shot(page, 'ko-1');
  const stood = await places(page, '.ask, .opt, .quiz-foot button');
  const wrong = first.options.findIndex((_, i) => !first.right.includes(i));
  await opt(page, wrong).tap();
  await page.getByRole('button', { name: '다음', exact: true }).waitFor();
  assert.deepEqual(await places(page, '.ask, .opt, .quiz-foot button'), stood, '답한 뒤에도 같은 자리');
  assert.match(await note(page), /^몰랐음.*내일 다시$/s);
  assert.match(await opt(page, wrong).innerText(), new RegExp(first.options[wrong].other.text), '보기마다 그 단어');
  assert.equal(await opt(page, first.right[0]).getAttribute('data-is'), 'right');
  await audit(page, '뜻 고르기의 뒤');
  await shot(page, 'ko-2');
  let now = await saved(page, 1);
  assert.equal(now.quiz.length, p.quiz.length + 1, '틀린 것은 끝에 한 번 더');
  assert.equal((await card(page, first.itemId, 'read')).lastGrade, 1);
  // 거두면 전의 모습이고, 맞힘은 기록만 남는다
  await press(page, '앞의 답 거두기'); await settled(page);
  now = await saved(page, 0);
  assert.deepEqual(await card(page, first.itemId, 'read'), before);
  await opt(page, first.right[0]).tap();
  assert.equal(await note(page), '기록만');
  await saved(page, 1);
  assert.deepEqual(await card(page, first.itemId, 'read'), before, '맞힌 고르기는 일정에 닿지 않는다');
  await press(page, '다음'); await settled(page);
  assert.equal(await page.locator('.topbar .count').innerText(), `2 / ${p.first}`);
  // 모름은 틀린 답이고 누른 보기가 없다
  await press(page, '모름');
  assert.match(await note(page), /^몰랐음/);
  assert.equal(await page.locator('.opt[data-is="wrong"]').count(), 0);
  await saved(page, 2);
  const last = (await logs(page)).at(-1);
  assert.deepEqual([last.drill.kind, last.drill.ok, 'pick' in last.drill], ['pickKo', false, false]);
  // 앱을 닫았다 열어도 이어진다
  const again = await reopen(phone, page);
  await settled(again);
  await again.getByRole('button', { name: /^연습/ }).tap(); await settled(again);
  await again.getByRole('button', { name: /^이어 하기/ }).tap(); await settled(again);
  assert.equal(await again.locator('.topbar .count').innerText(), `3 / ${p.first}`);
});

test('연습 화면: 섞어서가 처음에 선택되어 있고, 갈래마다 한 줄, 그 언어에 있고 낼 것이 있는 종류만, 대상보다 적은 종류에만 수', LIMIT, async () => {
  const { page } = await phoneWith();
  await page.getByRole('button', { name: /^연습/ }).tap(); await settled(page);
  const menu = page.getByRole('radiogroup', { name: '연습의 종류' });
  const names = async () => Object.fromEntries(await menu.locator('.menu-row').evaluateAll((els) => els.map((el) => [el.querySelector('h3').textContent, [...el.querySelectorAll('.chip')].map((b) => b.firstChild.textContent)])));
  assert.equal(await menu.getByRole('radio').first().getAttribute('aria-checked'), 'true');
  assert.match(await menu.getByRole('radio').first().innerText(), /^섞어서/);
  await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: '영어' }).tap();
  await soon(async () => assert.deepEqual(await names(), { 카드: ['플래시카드', '뜻 떠올리기'], 고르기: ['뜻', '단어', '빈칸', '듣고'], '쳐 넣기': ['철자', '받아쓰기', '연어 쓰기', '문장 쓰기'], 짝: ['연어', '불변화사'] }));
  const chip = (name) => menu.getByRole('radio', { name: new RegExp(`^${name}(?! 쓰기)`) });
  assert.equal(await chip('철자').innerText(), '철자', '대상 모두가 나오면 수를 적지 않는다');
  assert.match(await chip('연어').innerText(), /^연어\s*2$/);
  await audit(page, '연습 화면의 영어'); await shot(page, '연습-영어');
  await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: '중국어' }).tap();
  await soon(async () => assert.deepEqual(await names(), { 카드: ['플래시카드', '뜻 떠올리기'], 고르기: ['뜻', '단어', '빈칸', '듣고'], '쳐 넣기': ['병음', '받아쓰기', '연어 쓰기', '문장 쓰기'], 짝: ['연어', '양사', '간체'], '그 밖': ['성조', '문장 순서'] }));
  await audit(page, '연습 화면의 중국어'); await shot(page, '연습-중국어');
  // 구분을 좁히면 그 구분에 낼 것이 있는 것만
  await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: '영어' }).tap();
  await page.getByRole('group', { name: '구분' }).getByRole('button', { name: /^구동사/ }).tap();
  await soon(async () => assert.deepEqual((await names()).짝, ['불변화사']));
  // 보통에는 없고, 설정에서 하나만 켜면 그것만 보인다
  await page.locator('.topbar button').first().tap(); await settled(page); await press(page, '설정'); await settled(page);
  await page.getByRole('radio', { name: '보통', exact: true }).tap();
  await page.getByRole('button', { name: /^연습/ }).first().tap(); await settled(page);
  await page.getByRole('button', { name: '문장 쓰기', exact: true }).tap();
  await press(page, '설정으로'); await press(page, '홈으로'); await settled(page);
  await page.getByRole('button', { name: /^연습/ }).first().tap(); await settled(page);
  for (const [lang, first] of [['영어', '철자'], ['중국어', '병음']]) {
    await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: lang }).tap();
    if (lang === '영어' && await page.getByRole('group', { name: '구분' }).getByRole('button', { name: /^구동사/ }).getAttribute('aria-pressed') === 'true') await page.getByRole('group', { name: '구분' }).getByRole('button', { name: /^구동사/ }).tap();
    await soon(async () => { const now = await names(); assert.deepEqual([now['쳐 넣기'], now.짝], [[first, '받아쓰기', '문장 쓰기'], undefined], lang); });
  }
});

for (const [look, options, size] of LOOKS) {
  const id = size ? 'big' : 'base';
  test(`${look}고르기의 네 가지: 영어와 중국어의 앞과 뒤`, { timeout: 150_000 }, async () => {
    const { page } = await phoneWith(options, size);
    for (const [name, lang] of [['단어 \\d', '영어'], ['빈칸 \\d', '영어'], ['듣고 \\d', '영어'], ['뜻 \\d', '중국어'], ['단어 \\d', '중국어'], ['빈칸 \\d', '중국어'], ['듣고 \\d', '중국어']]) {
      const at = `${lang}-${name.slice(0, 2).trim()}`;
      await start(page, name, lang);
      const { quiz: [quiz] } = await practice(page);
      assert.equal(await overflowX(page), 0, at);
      await audit(page, `${at} 앞`);
      await shot(page, `${id}-${at}-1`);
      const sel = '.ask, .opt, .quiz-foot button';
      const stood = await places(page, sel);
      if (quiz.kind === 'pickHear') { assert.equal(await page.evaluate(() => window.__said.at(-1)), quiz.show.say, '시작을 누른 그 순간에 난다'); assert.equal(await page.locator('.ask').getByText(quiz.show.say).count(), 0, '글자는 답한 뒤에'); }
      await opt(page, quiz.options.findIndex((_, i) => !quiz.right.includes(i))).tap();
      await page.getByRole('button', { name: '다음', exact: true }).waitFor();
      if (!size) assert.deepEqual(await places(page, sel), stood, `${at}: 답한 뒤에도 같은 자리`);
      if (quiz.kind === 'pickBlank') assert.equal(await note(page), '기록만', '빈칸의 틀림은 기록만');
      else assert.match(await note(page), /^몰랐음/, at);
      assert.equal(await overflowX(page), 0, at);
      await audit(page, `${at} 뒤`);
      await shot(page, `${id}-${at}-2`);
      await leave(page);
    }
  });
}

const input = (page) => page.locator('[data-quiz-input]');
const focused = (page) => input(page).evaluate((el) => el === document.activeElement);
/** 저장된 지금 문제 */
const now = async (page) => { const p = await practice(page); return p.quiz[p.at]; };
const leave = async (page) => { await press(page, '연습 닫기'); await settled(page); };
/** 성조 부호를 숫자로: 시험이 치는 병음 */
const digits = (read) => read.normalize('NFD').replace(/([a-z\u0308]+?)([\u0300\u0301\u0304\u030c])([a-z]*?)(?=[bpmfdtlgkhjqxzcsrwy][a-z]*[\u0300\u0301\u0304\u030c]|$)/g, (_, a, m, b) => `${a}${b}${{ '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 }[m]}`);

for (const [look, options, size] of LOOKS) {
  const id = size ? 'big' : 'base';
  test(`${look}철자: 칸에 초점이 먼저 있고, 한 글자 다르면 어려움, 틀리면 기록만, 힌트는 첫 글자`, { timeout: 90_000 }, async () => {
    const { page } = await phoneWith(options, size);
    await start(page, '철자', '영어');
    assert.equal(await focused(page), true, '누른 그 순간에 자판이 열린다');
    let quiz = await now(page);
    assert.equal(await page.locator('.type-ko').innerText(), quiz.show.ko);
    await audit(page, '철자의 앞'); await shot(page, `${id}-철자-1`);
    // 한 글자 다르게
    const near = `${quiz.answer.slice(0, -1)}${quiz.answer.at(-1) === 'x' ? 'y' : 'x'}`;
    await input(page).pressSequentially(near);
    await shot(page, `${id}-철자-2`);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    assert.match(await note(page), /^한 글자 다름.*어려움 .+/s);
    await audit(page, '한 글자 다른 철자'); await shot(page, `${id}-철자-3`);
    assert.equal((await card(page, quiz.itemId, 'read')).lastGrade, 2);
    await press(page, '다음'); await settled(page);
    assert.equal(await focused(page), true, '다음 문제에서도');
    // 힌트를 보고 맞히면 어려움
    quiz = await now(page);
    await press(page, '힌트');
    assert.equal(await focused(page), true, '힌트가 자판을 닫지 않는다');
    assert.equal((await page.locator('.type-line u').textContent()).replace(/·/g, '_'), quiz.hint.first);
    await audit(page, '철자의 힌트'); await shot(page, `${id}-철자-4`);
    await input(page).pressSequentially(quiz.answer.toUpperCase());
    await press(page, '확인');
    assert.match(await note(page), /^힌트 봄.*어려움/s);
    await press(page, '다음'); await settled(page);
    // 틀리면 기록만
    quiz = await now(page);
    await input(page).pressSequentially('zzz');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    assert.equal(await note(page), '기록만');
    assert.equal((await logs(page)).at(-1).drill.said, 'zzz');
    await audit(page, '틀린 철자'); await shot(page, `${id}-철자-5`);
    assert.equal(await overflowX(page), 0);
  });

  test(`${look}병음: 음절마다 칸에 들어가고, 성조는 단추로 붙이고, 단추가 자판을 닫지 않는다`, { timeout: 90_000 }, async () => {
    const { page } = await phoneWith(options, size);
    await start(page, '병음', '중국어');
    assert.equal(await focused(page), true);
    let quiz = await now(page);
    const typed = digits(quiz.answer);
    const parts = typed.match(/[a-zü]+\d?/g);
    assert.equal(parts.length, [...quiz.show.word].length, typed);
    await audit(page, '병음의 앞'); await shot(page, `${id}-병음-1`);
    for (const [i, part] of parts.entries()) {
      await input(page).pressSequentially(part.replace(/\d/, ''));
      const tone = Number(part.at(-1)) || 5;
      await page.getByRole('group', { name: '성조' }).getByRole('button', { name: ['1성', '2성', '3성', '4성', '경성'][tone - 1] }).tap();
      assert.equal(await focused(page), true, '성조 단추가 초점을 빼앗지 않는다');
      if (!i) await shot(page, `${id}-병음-2`);
    }
    assert.equal((await page.locator('.syl > span').allInnerTexts()).join(''), quiz.answer);
    await press(page, '확인');
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    assert.equal(await note(page), '기록만');
    assert.equal(await page.locator('.syl[data-is="right"]').count(), parts.length);
    await press(page, '다음'); await settled(page);
    // 성조만 다름: 숫자로 쳐도 된다. 보인 성조와 친 성조를 겹쳐 그린다
    quiz = await now(page);
    const other = digits(quiz.answer).replace(/\d/, (d) => (Number(d) % 4) + 1);
    await input(page).pressSequentially(other);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    assert.match(await note(page), /^성조만 다름/);
    assert.equal(await page.locator('.syl[data-is="wrong"] path[data-was]').count(), 1);
    await audit(page, '성조만 다른 병음'); await shot(page, `${id}-병음-3`);
    assert.equal(await overflowX(page), 0);
  });

  test(`${look}받아쓰기: 소리를 듣고 영어는 철자, 중국어는 병음이나 글자`, { timeout: 90_000 }, async () => {
    const { page } = await phoneWith(options, size);
    for (const lang of ['영어', '중국어']) {
      await start(page, '받아쓰기', lang);
      const quiz = await now(page);
      assert.equal(await page.evaluate(() => window.__said.at(-1)), quiz.show.say);
      assert.equal(await page.locator('.frame-main').getByText(quiz.show.say).count(), 0, '글자는 답한 뒤에');
      await audit(page, `${lang} 받아쓰기의 앞`); await shot(page, `${id}-받아-${lang}-1`);
      await input(page).fill(quiz.show.say);
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: '다음', exact: true }).waitFor();
      assert.equal(await note(page), '기록만');
      assert.equal((await logs(page)).at(-1).drill.ok, true);
      await audit(page, `${lang} 받아쓰기의 뒤`); await shot(page, `${id}-받아-${lang}-2`);
      await leave(page);
    }
  });

  test(`${look}문장 쓰기: 영어는 내 문장과 원래 문장을 나란히, 중국어는 음절마다 견준다. 틀렸다고 하지 않고 기록만 남는다`, { timeout: 120_000 }, async () => {
    const { page } = await phoneWith(options, size);
    const before = await rowsIn(page, 'cards');
    await start(page, '문장 쓰기', '영어');
    let quiz = await now(page);
    assert.match(await page.locator('.type-line-ko').innerText(), /[가-힣]/);
    assert.equal(await page.locator('.frame-main').getByText(quiz.answer).count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-quiz-input')), true);
    await audit(page, '영어 문장 쓰기의 앞'); await shot(page, `${id}-문장-en-1`);
    // 한 단어를 빼고 하나를 바꾼다: 내 것에는 바꾼 단어만, 원래 것에는 없던 단어만 표시된다
    const words = quiz.answer.split(' ');
    await input(page).fill(words.flatMap((w, i) => (i === 1 ? [] : i === 2 ? ['zzz'] : [w])).join(' '));
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    const both = page.locator('.order-both section');
    const bare = (w) => w.replace(/[^\p{L}\p{N}'-]/gu, '');
    assert.deepEqual(await both.nth(0).locator('[data-other]').allTextContents(), ['zzz']);
    assert.deepEqual(await both.nth(1).locator('[data-other]').allTextContents(), [bare(words[1]), bare(words[2])]);
    assert.equal(await both.nth(1).locator('p').innerText(), quiz.answer, '부호까지 원래 문장 그대로');
    assert.equal(await note(page), '원래 문장과 다름 · 기록만');
    assert.doesNotMatch(await page.locator('.frame').innerText(), /틀림/);
    await audit(page, '영어 문장 쓰기의 답'); await shot(page, `${id}-문장-en-2`);
    await page.getByRole('button', { name: '다음', exact: true }).tap();
    await settled(page);
    // 모르면 원래 문장만
    await page.getByRole('button', { name: '모름', exact: true }).tap();
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    assert.equal(await both.count(), 1);
    await leave(page);
    await start(page, '문장 쓰기', '중국어');
    quiz = await now(page);
    const read = quiz.answer.split(/\s/).slice(1).join(' ');
    const boxes = page.locator('.syl');
    assert.equal(await boxes.count(), quiz.hint.length);
    await audit(page, '중국어 문장 쓰기의 앞');
    // 첫 음절의 성조만 다르게
    const tone = { '\u0304': '\u0301', '\u0301': '\u0304', '\u030c': '\u0300', '\u0300': '\u030c' };
    await input(page).fill(read.normalize('NFD').replace(/[\u0304\u0301\u030c\u0300]/, (m) => tone[m]).normalize('NFC'));
    await shot(page, `${id}-문장-zh-1`);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    assert.equal(await page.locator('.syl[data-is="wrong"]').count(), 1);
    assert.equal(await note(page), '성조만 다름 · 기록만');
    assert.equal(await both.locator('p').innerText(), quiz.answer.split(/\s/)[0]);
    await audit(page, '중국어 문장 쓰기의 답'); await shot(page, `${id}-문장-zh-2`);
    await page.getByRole('button', { name: '다음', exact: true }).tap();
    await settled(page);
    // 글자로 쳐도 받는다
    quiz = await now(page);
    await input(page).fill(quiz.answer.split(/\s/)[0]);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: '다음', exact: true }).waitFor();
    assert.deepEqual([await note(page), (await logs(page)).at(-1).drill.ok], ['기록만', true]);
    // 끝까지: 다른 것을 틀림으로 세지 않는다
    await page.getByRole('button', { name: '다음', exact: true }).tap();
    for (let i = 0; i < 40 && !(await page.locator('.over-n').count()); i++) { await settled(page); await page.getByRole('button', { name: '모름', exact: true }).tap(); await page.getByRole('button', { name: '다음', exact: true }).tap(); }
    await settled(page);
    assert.match(await page.locator('.over-n').innerText(), /문장 · 원래와 같음 1/);
    assert.equal(await page.locator('.over-words [data-x]').count(), 0);
    assert.doesNotMatch(await page.locator('.frame').innerText(), /틀림/);
    await audit(page, '문장 쓰기의 끝'); await shot(page, `${id}-문장-끝`);
    await page.locator('.topbar').getByRole('button', { name: '연습 닫기' }).tap();
    await settled(page);
    assert.deepEqual(await rowsIn(page, 'cards'), before, '카드는 그대로다');
  });

  test(`${look}연어 쓰기: 빈칸이 답으로 채워질 뿐 줄이 움직이지 않는다`, { timeout: 90_000 }, async () => {
    const { page } = await phoneWith(options, size);
    for (const lang of ['영어', '중국어']) {
      await start(page, '연어 쓰기', lang);
      const quiz = await now(page);
      const lemma = quiz.answer.split(lang === '영어' ? '\n' : ' ')[0];
      const gaps = page.locator('.spine .gap');
      const at = async () => (await places(page, '.spine .gap'));
      assert.equal(await gaps.count(), quiz.show.lines.length);
      assert.doesNotMatch(await page.locator('.spine').innerText(), new RegExp(lemma), '빈칸에 답이 보이지 않는다');
      const before = await at();
      await audit(page, `${lang} 연어 쓰기의 앞`); await shot(page, `${id}-연어-${lang}-1`);
      await input(page).fill(lemma);
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: '다음', exact: true }).waitFor();
      assert.deepEqual(await gaps.allTextContents(), quiz.show.lines.map(() => lemma));
      if (!size) assert.deepEqual(await at(), before);
      assert.equal(await note(page), '기록만');
      await audit(page, `${lang} 연어 쓰기의 답`); await shot(page, `${id}-연어-${lang}-2`);
      await leave(page);
    }
  });

  test(`${look}짝: 연어, 불변화사, 양사, 간체`, { timeout: 120_000 }, async () => {
    const { page } = await phoneWith(options, size);
    for (const [name, lang] of [['연어', '영어'], ['불변화사', '영어'], ['연어', '중국어'], ['양사', '중국어'], ['간체', '중국어']]) {
      const at = `${lang}-${name}`;
      await start(page, name, lang);
      const quiz = await now(page);
      await audit(page, `${at} 앞`); await shot(page, `${id}-${at}-1`);
      if (name === '연어') assert.equal(await page.locator('.spine > li').count(), quiz.show.lines.length);
      const sel = '.ask, .opt, .quiz-foot button';
      const stood = await places(page, sel);
      await opt(page, quiz.options.findIndex((_, i) => !quiz.right.includes(i))).tap();
      await page.getByRole('button', { name: '다음', exact: true }).waitFor();
      if (!size) assert.deepEqual(await places(page, sel), stood, `${at}: 답한 뒤에도 같은 자리`);
      assert.equal(await note(page), '기록만', at);
      assert.equal(await page.locator('.opt[data-is="right"]').count(), quiz.right.length);
      assert.equal(await overflowX(page), 0, at);
      await audit(page, `${at} 뒤`); await shot(page, `${id}-${at}-2`);
      await leave(page);
    }
  });
}

/** 지금 문제에 답하고 [다음]까지. isRight: 맞게 할지 */
async function solve(page, isRight) {
  const quiz = await now(page);
  const n = (await practice(page)).results.length;
  if (quiz.form === 'choice') await opt(page, isRight ? quiz.right[0] : quiz.options.findIndex((_, i) => !quiz.right.includes(i))).tap();
  else { await input(page).fill(isRight ? (quiz.lang === 'en' ? quiz.answer : quiz.answer.replace(/^[\u4e00-\u9fff]+ /, '')) : 'zzz'); await page.keyboard.press('Enter'); }
  await page.getByRole('button', { name: '다음', exact: true }).waitFor();
  const p = await saved(page, n + 1);
  await press(page, '다음'); await settled(page);
  return { quiz, result: p.results.at(-1) };
}
/** 카드가 없는 말, 자주 틀린 말, 익은 말 */
const STATES = (lemma, today) => (['pillow', '項鍊'].includes(lemma) ? null : ['bucket', '襯衫'].includes(lemma) ? { lastGrade: 1, lapses: 2 } : ['cottage', 'put up with', '鋼琴'].includes(lemma) ? { s: 40, lastDay: today - 30, dueDay: today } : {});

for (const [look, options, size] of LOOKS) {
  const id = size ? 'big' : 'base';
  test(`${look}섞어서: 말의 상태마다 맞는 종류로 묻고, 틀리면 다른 종류로 다시 묻고, 끝에 복습에 반영된 것과 기록만 남은 것을 나누어 보인다`, { timeout: 150_000 }, async () => {
    const { page } = await phoneWith(options, size, STATES);
    for (const [lang, word] of [['영어', 'pillow'], ['중국어', '項鍊']]) {
      const at = `섞어서-${lang}`;
      await start(page, '섞어서', lang);
      const p = await practice(page);
      assert.equal(p.mode, 'mix');
      const kinds = Object.fromEntries(p.quiz.map((q) => [p.items[q.itemId].lemma, q.kind]));
      assert.equal(kinds[word], lang === '영어' ? 'pickKo' : 'pickHear', '카드가 없는 말은 알아보기');
      assert.equal(kinds[lang === '영어' ? 'bucket' : '襯衫'], 'pickBlank', '자주 틀린 말은 문장의 빈칸');
      assert.ok(new Set(Object.values(kinds)).size > 2, JSON.stringify(kinds));
      const done = [];
      // 카드가 없는 말과 둘째, 셋째를 틀린다. 다시 나오면 맞힌다
      while (await page.getByRole('button', { name: /^(모름|다음)$/ }).count()) {
        const quiz = await now(page);
        const n = done.length;
        done.push(await solve(page, n >= p.first || !(n === 1 || n === 2 || p.items[quiz.itemId].lemma === word)));
      }
      const end = await practice(page);
      const again = end.quiz.slice(end.first);
      assert.ok(again.length >= 2);
      // 다른 종류로 물을 재료가 있으면 다른 종류로
      const moved = again.filter((q) => p.spare[p.quiz.findIndex((x) => x.itemId === q.itemId)]);
      assert.ok(moved.length);
      for (const q of moved) assert.notEqual(q.kind, p.quiz.find((x) => x.itemId === q.itemId).kind, '다시 물을 때는 다른 종류');
      const right = end.results.slice(0, end.first).filter((r) => r.ok).length;
      assert.match(await page.locator('.over-n').innerText(), new RegExp(`^${right}[\\s\\S]*/ ${end.first} 맞힘 · 다시 맞힘 ${again.length}`));
      const counted = end.results.slice(0, end.first).filter((r) => r.counted !== 'none').length;
      const over = page.locator('.over');
      assert.match(await over.first().innerText(), new RegExp(`^복습에 반영[\\s\\S]*${counted}`));
      assert.equal(await over.first().locator('li').count(), counted);
      assert.equal(await page.locator('.over-words > button').count(), end.first - counted);
      assert.equal(await overflowX(page), 0);
      await audit(page, `${at}의 끝`); await shot(page, `${id}-${at}-끝`);
      // 어느 단어든 열린다
      for (const row of [over.first().locator('.over-row').first(), page.locator('.over-words > button').first(), over.last().getByRole('button', { name: `${word} 자세히` })]) {
        await row.tap();
        await page.getByRole('dialog').locator('.item-ko').waitFor();
        await settled(page);
        await page.getByRole('dialog').getByRole('button', { name: '닫기' }).tap();
        await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      }
      // 카드 없이 틀린 말은 복습에 넣을 수 있다
      assert.match(await over.last().innerText(), new RegExp(`복습에 없는 말[\\s\\S]*${word}`));
      await press(page, '1개 복습에 넣기'); await settled(page);
      const item = end.quiz.find((q) => end.items[q.itemId].lemma === word).itemId;
      await soon(async () => assert.equal((await card(page, item, lang === '영어' ? 'read' : 'listen'))?.status, 'candidate'));
      await page.getByRole('status').filter({ hasText: '복습에 넣음 1' }).waitFor();
      await press(page, '닫기'); await settled(page);
    }
  });
}
