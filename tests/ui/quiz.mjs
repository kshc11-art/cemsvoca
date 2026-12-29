// 고르기, 쳐 넣기, 짝(0.12.0): 누르면 답이고, 답한 뒤에 아무것도 움직이지 않는다. 단어와 문장은 이 시험을 위해 지은 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { entry } from '../store/lib.ts';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { press, settled } from './lib/learner.mjs';
import { learning } from './lib/library.mjs';
import { card, notebook } from './lib/notebook.mjs';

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
  await notebook(page);
  await page.getByRole('button', { name: /^연습 \d/ }).tap();
  await settled(page);
  if (lang) { await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: new RegExp(`^${lang}`) }).tap(); await settled(page); }
  await page.getByRole('radiogroup', { name: '연습의 종류' }).getByRole('radio', { name: new RegExp(`^${name}`) }).tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
  await page.locator('.topbar .count').waitFor({ timeout: 4000 }).catch(async (e) => { await page.screenshot({ path: '/tmp/claude-0/s/649290227317/scratchpad/t12/r/fail.png' }); throw e; });
  await settled(page);
}
/** 모든 연습의 종류를 켠 사람 */
const phoneWith = async (options, size) => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  page.on('pageerror', (e) => console.log('PE', e.stack)); page.on('console', (m) => { if (m.type() === 'error') console.log('CE', m.text()); });
  await learning(page, () => ({}), '2026-12-24', MORE, true);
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
      await press(page, '연습 닫기'); await settled(page);
      await press(page, '홈으로'); await settled(page);
    }
  });
}
