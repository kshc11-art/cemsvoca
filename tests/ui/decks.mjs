// 덱: 새 덱의 제안과 조건, 홈의 줄, 단어 확인에서 다음 날의 복습까지, 답 화면의 표시.
import assert from 'node:assert/strict';
import test from 'node:test';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTextSize, setTime, soon } from './lib/harness.mjs';
import { entry } from '../store/lib.ts';
import { finishDay, press, settled, step, where } from './lib/learner.mjs';
import { begin, chinese, deckSheet, english, inSheet, newDeck } from './lib/library.mjs';
import { closeSheet, notebook, sheet, sheetGone, partsOf } from './lib/notebook.mjs';

const kit = use();
const count = (page) => sheet(page).locator('.deck-count');
const said = (page) => page.evaluate(() => window.__said);
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test('새 덱: 첫 제안, 조건과 수, 확인된 값만, 만든 후 홈의 줄. 단추는 하나다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english(), chinese());
  await deckSheet(page);
  await sheet(page).getByText('만든 덱 없음').waitFor();
  await inSheet(page, '새 덱').tap();
  // 처음 화면에는 담을 것, 이름, 목표일뿐이다. 영어의 첫 제안은 표현이다.
  await count(page).getByText('10개').waitFor();
  assert.equal(await inSheet(page, '표현').getAttribute('aria-pressed'), 'true');
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 표현');
  assert.equal(await sheet(page).getByRole('switch').count(), 0);
  await sheet(page).getByRole('radio', { name: '중국어' }).tap();
  await count(page).getByText('4개').waitFor();
  assert.equal(await inSheet(page, '자주 쓰는 단어').getAttribute('aria-pressed'), 'true');
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '중국어 자주 쓰는 단어');
  // 대만에서 달리 말하는 단어는 HSK를 조건으로 할 때만 들어간다.
  await inSheet(page, '전체').tap();
  await count(page).getByText('7개').waitFor();
  await inSheet(page, 'HSK 단어').tap();
  await count(page).getByText('8개').waitFor();

  await sheet(page).getByRole('radio', { name: '영어' }).tap();
  await inSheet(page, '자주 쓰는 단어').tap();
  await count(page).getByText('7개').waitFor();
  await inSheet(page, /조건과 순서/, false).tap();
  await sheet(page).getByRole('group', { name: 'CEFR' }).getByRole('button', { name: /^B1/ }).tap();
  await inSheet(page, '2개 적용').waitFor();
  await sheet(page).getByRole('switch', { name: '확인된 값만' }).tap();
  await inSheet(page, '1개 적용').tap();
  await count(page).getByText('1개').waitFor();
  assert.equal(await inSheet(page, '직접 정함').getAttribute('aria-pressed'), 'true');
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 단어');
  // 표현 덱의 조건을 열면 '표현'이 켜져 있고, 조건을 바꾸어도 표현 덱이다.
  await inSheet(page, '표현').tap();
  await count(page).getByText('10개').waitFor();
  await inSheet(page, /조건과 순서/, false).tap();
  const kinds = sheet(page).getByRole('group', { name: '종류', exact: true }).getByRole('button');
  await kinds.first().waitFor();
  assert.deepEqual(await kinds.evaluateAll((list) => list.map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])), [['단어 12', 'false'], ['표현 10', 'true']]);
  await sheet(page).getByRole('group', { name: '격식' }).getByRole('button', { name: /^중립/ }).tap();
  await inSheet(page, '8개 적용').tap();
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 표현');
  await inSheet(page, /조건과 순서/, false).tap();
  await sheet(page).getByRole('group', { name: '표현 종류' }).getByRole('button', { name: /^구동사/ }).tap();
  await inSheet(page, '4개 적용').tap();
  assert.equal(await sheet(page).getByLabel('이름').inputValue(), '영어 구동사');
  await inSheet(page, '표현').tap();
  await count(page).getByText('10개').waitFor();
  await sheet(page).getByLabel('이름').fill('여행 표현');
  await inSheet(page, '만들기').tap();
  await sheet(page).getByRole('switch', { name: '여행 표현' }).waitFor();
  await sheet(page).getByText('0 / 10').first().waitFor();
  await sheet(page).getByText('표현 · 파일순').waitFor();
  await closeSheet(page);
  assert.deepEqual(await partsOf(page), ['새 단어', '중국어 대화']);
  await page.locator('.today').getByText('買飲料').waitFor();
  assert.deepEqual(await page.locator('.frame-foot button').allTextContents(), ['오늘 시작']);
  const [deck] = await rowsIn(page, 'decks');
  assert.deepEqual([deck.name, deck.kind, deck.on, deck.query.not], ['여행 표현', 'words', true, ['tw:other']]);
});

test('단어 확인: 몰랐던 단어만 다음 날 복습에 나오고, 이어서 대화로 간다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.equal(await where(page), 'front');
  assert.match(await page.locator('.new-say').textContent(), /give up/);
  assert.equal(await page.locator('.new-say b').textContent(), 'give up');
  assert.doesNotMatch(await page.locator('.frame').innerText(), /포기하다/, '앞면에는 뜻이 없다');
  await press(page, '뜻 보기');
  await page.getByText('포기하다').waitFor();
  assert.equal(await page.locator('.attrs').textContent(), 'CEFR B2? 추정', '중립은 답 화면에 보이지 않는다');
  const unknown = () => page.getByRole('button', { name: '몰랐음, 내일' });
  const known = () => page.getByRole('button', { name: '쉬움, 복습 없음' });
  await settled(page);
  await unknown().dblclick();
  await settled(page);
  assert.equal((await rowsIn(page, 'items')).filter((it) => it.by === 'library').length, 1, '두 번 눌러도 한 단어다');
  await page.locator('.count', { hasText: /^1 \/ / }).waitFor();
  // 도중에 닫아도 그 자리다.
  page = await reopen(phone, page);
  await press(page, '이어 하기');
  await page.locator('.count', { hasText: /^1 \/ / }).waitFor();
  await press(page, '뜻 보기');
  await settled(page);
  await known().tap();
  let n = 2;
  for (; await where(page) === 'front'; n++) { await settled(page); await press(page, '뜻 보기'); await settled(page); await known().tap(); await settled(page); }
  assert.equal(n, 10);
  // 다 보면 결과가 한 번 나오고, 거기서 대화로 간다
  assert.equal(await where(page), 'sorted');
  await press(page, '중국어 대화로');
  await settled(page);
  assert.equal(await where(page), 'listen');
  assert.deepEqual((await rowsIn(page, 'cards')).map((c) => [c.itemId, c.status, c.dir]), [['en:give up:up1', 'candidate', 'read']]);
  await finishDay(page);
  await page.locator('.entry', { hasText: '단어 확인' }).getByText('10').waitFor();
  assert.equal(await page.getByText('낱말').count(), 0);
  await press(page, '닫기');
  // 홈의 수는 처음부터 새 수다.
  await page.getByRole('button', { name: /^새 단어 10/ }).waitFor();

  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.match(await page.locator('.words .vh').textContent(), /give up/);
  await press(page, '답 보기');
  await page.locator('.due-main', { hasText: 'give up' }).waitFor();
});

for (const [name, size, more] of [['', null, {}], ['어두운 화면과 가장 큰 글자에서 ', 53, { colorScheme: 'dark' }]]) {
  test(`${name}새 단어 한 장: 뜻을 열어도 단어와 문장이 그 자리이고, 네 답의 날이 적혀 있고, 앞 단어로 돌아갈 수 있고, 끝에 새로 배운 단어가 열린다`, { timeout: 120_000 }, async () => {
    const phone = await kit.phone(more);
    if (size) await setTextSize(phone, size);
    const page = await phone.open();
    for (const lang of ['영어', '중국어']) {
      const isZh = lang === '중국어';
      if (!isZh) await begin(page, english(), chinese());
      await newDeck(page, { lang, preset: '자주 쓰는 단어' });
      await closeSheet(page);
      await page.getByRole('button', { name: /^새 단어/ }).tap();
      await settled(page);
      await page.getByRole('radio', { name: new RegExp(`^${lang}`) }).tap();
      await page.getByRole('button', { name: /개 시작$/ }).tap();
      await settled(page);
      const word = () => page.locator('.new-word').innerText();
      const places = () => page.evaluate(() => ['.new-word', '.new-line', '.new-says', '.frame-foot'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top)));
      const left = async () => Number(await page.locator('.new-far b').innerText());
      const grade = (g) => page.locator(`.grade[data-grade="${g}"]`);
      const [first, before, rest] = [await word(), await places(), await left()];
      await audit(page, `${lang} 새 단어의 앞`); await shot(page, `${name}${lang}-앞`);
      await press(page, '뜻 보기');
      await settled(page);
      if (!size) assert.deepEqual(await places(), before, '채워질 뿐 움직이지 않는다');
      await audit(page, `${lang} 새 단어의 뒤`); await shot(page, `${name}${lang}-뒤`);
      assert.match((await page.locator('.grade').allTextContents()).join('|'), /^몰랐음내일\|어려움12\.27\.\|알았음1\.\d+\. 한 번\|쉬움복습 없음$/);
      await page.locator('.new-acts').getByRole('button', { name: '자세히' }).tap();
      await sheet(page).locator('.item-ko').waitFor();
      assert.equal(await sheet(page).getByRole('button', { name: '복습에 넣기' }).count(), 0, '넣는 것은 네 답이 한다');
      await closeSheet(page);
      await page.getByRole('button', { name: '북마크' }).tap();
      // 어려움은 오늘의 수에 든다. 거두면 그 단어가 다시 나오고 남은 것이 없다
      await grade(2).tap();
      await settled(page);
      await page.locator('.count', { hasText: /^1 \/ / }).waitFor();
      assert.equal(await left(), rest - 1);
      await press(page, '앞 단어 다시');
      await settled(page);
      assert.deepEqual([await word(), await left()], [first, rest]);
      await page.locator('.count', { hasText: /^0 \/ / }).waitFor();
      assert.equal((await rowsIn(page, 'cards')).filter((c) => c.itemId.startsWith(isZh ? 'zh' : 'en')).length, 0);
      // 넷을 돌아가며 끝까지
      const given = [];
      for (let i = 0; await where(page) === 'front'; i++) {
        await press(page, '뜻 보기');
        await settled(page);
        const g = [1, 2, 3, 4][i % 4];
        given.push([await word(), g]);
        await grade(g).tap();
        await settled(page);
      }
      // 마지막 답도 거둘 수 있다: 끝에 멈추어 있다
      await press(page, '앞 단어 다시');
      await settled(page);
      assert.equal(await word(), given.at(-1)[0]);
      await press(page, '뜻 보기');
      await settled(page);
      await grade(given.at(-1)[1]).tap();
      await settled(page);
      const news = given.filter(([, g]) => g < 3);
      assert.equal(await page.locator('.new-n b').innerText(), String(news.length));
      assert.deepEqual(await page.locator('.flash-days b .num').allTextContents(), [1, 2, 3, 4].map((g) => String(given.filter((x) => x[1] === g).length)));
      assert.match(await page.locator('.flash-left').innerText(), new RegExp(`${rest}\\D+${rest - given.length}$`));
      assert.deepEqual((await page.locator('.over-row b').allTextContents()).sort(), news.map(([w]) => w).sort());
      await audit(page, `${lang} 새 단어의 끝`); await shot(page, `${name}${lang}-끝`);
      await page.locator('.over-row').first().tap();
      await sheet(page).locator('.item-ko').waitFor();
      await closeSheet(page);
      const stars = (await rowsIn(page, 'marks')).filter((m) => m.star && m.itemId.startsWith(isZh ? 'zh' : 'en'));
      assert.equal(stars.length, 1, '만나기 전에 단 북마크도 남는다');
      await press(page, `${news.length}장 한 번 더`);
      await settled(page);
      await page.locator('.count', { hasText: `1 / ${news.length}` }).waitFor();
      await press(page, '연습 닫기');
      await settled(page);
      assert.equal(await where(page), 'home');
    }
  });
}

test('새 단어의 문장 제외: 뜻을 연 채로 다음 예문이 나오고, 거두면 돌아오고, 쓸 예문이 없어지면 세지 않고 지나간다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page, { preset: '자주 쓰는 단어' });
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '뜻 보기');
  await settled(page);
  const line = () => page.locator('.new-say').innerText();
  const [word, first] = [await page.locator('.new-word').innerText(), await line()];
  const out = async () => { await press(page, '문장 제외'); await page.getByRole('menuitem', { name: '어색한 문장' }).tap(); };
  await out();
  await soon(async () => assert.notEqual(await line(), first));
  await page.locator('.new-ko', { hasText: '항구' }).waitFor();
  assert.deepEqual((await rowsIn(page, 'flags')).map((f) => [f.kind, f.resolved]), [['odd', false]]);
  await audit(page, '문장을 제외한 새 단어');
  await press(page, '제외한 문장 다시');
  await soon(async () => assert.equal(await line(), first));
  assert.deepEqual((await rowsIn(page, 'flags')).map((f) => f.resolved), [true]);
  await out();
  await soon(async () => assert.notEqual(await line(), first));
  await out();
  await soon(async () => assert.notEqual(await page.locator('.new-word').innerText(), word));
  await settled(page);
  await page.locator('.count', { hasText: /^0 \/ / }).waitFor();
  assert.deepEqual(await rowsIn(page, 'cards'), []);
  await press(page, '제외한 문장 다시');
  await settled(page);
  assert.equal(await page.locator('.new-word').innerText(), word);
});

const EN45 = 'apple basket button carpet castle ceiling cereal charcoal chimney cinnamon cottage cousin curtain cushion daisy drawer feather fence forest garlic gravel hammer honey insect island jacket kettle kitten lantern lemon meadow mirror mitten orchard oven parcel pebble pigeon pillow planet pocket pumpkin raisin ribbon saddle'.split(' ');
const ZH22 = [['蘋果', 'píngguǒ', '사과'], ['香蕉', 'xiāngjiāo', '바나나'], ['葡萄', 'pútáo', '포도'], ['西瓜', 'xīguā', '수박'], ['檸檬', 'níngméng', '레몬'], ['草莓', 'cǎoméi', '딸기'], ['椅子', 'yǐzi', '의자'], ['桌子', 'zhuōzi', '책상'], ['窗戶', 'chuānghù', '창문'], ['枕頭', 'zhěntou', '베개'], ['毛巾', 'máojīn', '수건'], ['牙刷', 'yáshuā', '칫솔'], ['鏡子', 'jìngzi', '거울'], ['剪刀', 'jiǎndāo', '가위'], ['鑰匙', 'yàoshi', '열쇠'], ['手套', 'shǒutào', '장갑'], ['襪子', 'wàzi', '양말'], ['帽子', 'màozi', '모자'], ['圍巾', 'wéijīn', '목도리'], ['口袋', 'kǒudài', '주머니'], ['盒子', 'hézi', '상자'], ['瓶子', 'píngzi', '병']];
const many = (lang) => (lang === '영어' ? english(() => EN45.map((w, i) => entry(w, { ko: `뜻 ${i + 1}`, ex: [{ text: `She left the ${w} on the table.`, ko: '탁자 위에 두고 갔다.' }] })))
  : chinese(() => ZH22.map(([w, read, ko]) => entry(w, { lang: 'zh-TW', sheet: 'hsk', read, ko, ex: [{ text: `我找不到${w}。`, ko: `${ko}, 못 찾겠어.` }] }))));

for (const [name, size, more] of [['', null, {}], ['어두운 화면과 가장 큰 글자에서 ', 53, { colorScheme: 'dark' }]]) {
  test(`${name}아는 단어 먼저 빼기: 스무 개씩, 누른 것은 새 단어로 남아 먼저 나오고 나머지는 넘긴 말이 된다. 한 쪽 되돌릴 수 있다`, { timeout: 120_000 }, async () => {
    const phone = await kit.phone(more);
    if (size) await setTextSize(phone, size);
    const page = await phone.open();
    await begin(page, many('영어'), many('중국어'));
    for (const lang of ['영어', '중국어']) {
      const all = lang === '영어' ? 45 : 22;
      await newDeck(page, { lang, preset: '전체' });
      await closeSheet(page);
      await page.getByRole('button', { name: /^새 단어/ }).tap();
      await settled(page);
      await page.getByRole('radio', { name: new RegExp(`^${lang}`) }).tap();
      await audit(page, `${lang} 새 단어로 가는 길`); await shot(page, `${name}${lang}-빼기로`);
      await page.getByRole('button', { name: /^아는 단어 먼저 빼기/ }).tap();
      await settled(page);
      const cells = page.locator('.scan > button');
      const range = () => page.locator('.count').innerText();
      const mine = async (store) => (await rowsIn(page, store)).filter((x) => (x.itemId ?? x.id).startsWith(lang === '영어' ? 'en' : 'zh') && (x.passed !== undefined || store === 'cards'));
      assert.deepEqual([await cells.count(), await range()], [20, '1~20']);
      const page1 = await cells.locator('b').allTextContents();
      const heights = () => cells.evaluateAll((list) => list.map((b) => Math.round(b.getBoundingClientRect().top)));
      const before = await heights();
      for (const i of [1, 6]) await cells.nth(i).tap();
      if (!size) assert.deepEqual(await heights(), before, '뜻이 나와도 줄이 움직이지 않는다');
      assert.match(await cells.nth(1).innerText(), lang === '영어' ? /뜻 \d+/ : /[가-힣]/);
      await page.locator('.scan-sum', { hasText: '아는 것 18' }).waitFor();
      await audit(page, `${lang} 빼기`); await shot(page, `${name}${lang}-빼기`);
      await press(page, `다음 ${Math.min(20, all - 20)}개`);
      await settled(page);
      assert.equal(await range(), `21~${Math.min(40, all)}`);
      await soon(async () => assert.equal((await mine('items')).length, 18));
      assert.deepEqual(await mine('cards'), [], '가르기만 한다');
      // 되돌리면 누른 것까지 그대로다
      await press(page, '앞의 쪽 다시');
      await settled(page);
      assert.deepEqual([await range(), await cells.locator('b').allTextContents()], ['1~20', page1]);
      assert.equal(await page.locator('.scan > [aria-pressed="true"]').count(), 2);
      await soon(async () => assert.equal((await mine('items')).length, 0));
      for (let left = all; left > 0; left -= 20) { await press(page, left > 20 ? `다음 ${Math.min(20, left - 20)}개` : '완료'); await settled(page); }
      await page.getByRole('heading', { name: '모두 봄' }).waitFor();
      await audit(page, `${lang} 빼기의 끝`);
      await page.locator('.foot-stack').getByRole('button', { name: '닫기' }).tap();
      await settled(page);
      assert.equal(await page.getByRole('button', { name: /^아는 단어 먼저 빼기/ }).count(), 1, '누른 둘은 아직 새 단어다');
      // 새 단어에는 누른 말이 누른 차례로 먼저
      await page.getByRole('button', { name: '2개 시작' }).tap();
      await settled(page);
      assert.equal(await page.locator('.new-word').innerText(), page1[1]);
      await press(page, '홈으로');
      await settled(page);
    }
    await notebook(page);
    await page.getByRole('group', { name: '빠른 필터' }).getByRole('button', { name: '넘긴 말 63' }).waitFor();
  });
}

test('설정 [새 단어 뜻 바로 보기]: 앞을 건너뛰고 뜻까지 한 번에 보인다. 앞 단어로도 돌아간다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '설정');
  await settled(page);
  await page.getByRole('button', { name: /^보이는 것/ }).tap();
  await settled(page);
  await page.getByRole('switch', { name: '새 단어 뜻 바로 보기' }).tap();
  await audit(page, '설정의 보이는 것');
  await press(page, '설정으로');
  await press(page, '홈으로');
  await press(page, '오늘 시작');
  await settled(page);
  await page.locator('.new-ko', { hasText: '포기하다' }).waitFor();
  await page.locator('.grade').first().tap();
  await settled(page);
  assert.equal(await page.getByRole('button', { name: '뜻 보기' }).count(), 0);
  await press(page, '앞 단어 다시');
  await settled(page);
  await page.locator('.new-ko', { hasText: '포기하다' }).waitFor();
  assert.deepEqual(await rowsIn(page, 'cards'), []);
});

test('중국어의 새 단어는 글자와 소리로 함께 만나고, 문장의 낱말을 나누어 그 단어만 표시한다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, chinese());
  await newDeck(page);
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  assert.deepEqual(await said(page), ['雨傘'], '글자와 함께 단어의 소리가 난다');
  assert.doesNotMatch(await page.locator('.frame').innerText(), /우산|yǔsǎn/, '앞면에는 뜻도 병음도 없다');
  await press(page, '뜻 보기');
  assert.deepEqual(await said(page), ['雨傘', '外面下雨，你帶雨傘了嗎？'], '여는 누름이 문장을 읽는다');
  await page.locator('.new-read', { hasText: 'yǔsǎn' }).waitFor();
  assert.equal(await page.locator('.word[data-state="key"]').textContent(), '雨傘');
  assert.ok(await page.locator('.word').count() > 4);
  await page.getByText('밖에 비가 오는데 우산 가져왔어?').waitFor();
  assert.equal(await page.locator('.attrs').textContent(), 'TOCFL 準備二HSK 2');
});

test('AI가 쓴 예문, 확인이 필요한 뜻, 중립이 아닌 격식은 답 화면에 표시된다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  const lib = english((list) => list.map((e) => (e.lemma === 'harbour' && !e.sense ? { ...e, ex: [...e.ex].reverse(), check: true, attrs: { ...e.attrs, register: '격식' }, tags: e.tags.map((t) => t.replace('register:중립', 'register:격식')) } : e)));
  await begin(page, lib);
  await newDeck(page, { preset: '자주 쓰는 단어' });
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  await press(page, '뜻 보기');
  await page.locator('.paper').getByText('뜻 확인 필요').waitFor();
  assert.equal(await page.locator('.new-under .ai-mark').textContent(), 'AI');
  assert.equal(await page.locator('.attrs').textContent(), 'CEFR B1시험격식? 추정');
  await settled(page);
  await page.getByRole('button', { name: /^몰랐음/ }).tap();
  await settled(page);
  await finishDay(page);
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  for (let i = 0; i < 9 && !(await page.locator('.due', { hasText: 'harbour' }).count()); i++) await step(page);
  await page.locator('.due', { hasText: 'harbour' }).getByText('뜻 확인 필요').waitFor();
  assert.equal(await page.locator('.answer .ai-mark').count(), 1);
});

test('급수의 줄: 덱의 단어가 급수마다 어디까지 왔는지 보이고, 누르면 그 덱의 그 급수만 표현장에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english(), chinese());
  // 만난 단어: TOCFL의 급수가 있는 둘과 없는 하나, 영어 하나
  await notebook(page);
  for (const word of ['雨傘', '蛋糕', '亂', 'ladder']) {
    await page.getByRole('searchbox').fill(word);
    await press(page, `${word} 넣기`);
  }
  await press(page, '홈으로');
  await settled(page);
  await newDeck(page, { preset: '전체', lang: '중국어' });
  const levels = sheet(page).locator('.levels li');
  await levels.first().waitFor();
  assert.equal(await sheet(page).locator('.levels h4').textContent(), 'TOCFL');
  assert.deepEqual((await levels.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()), ['準備二 0 / 2', '入門 0 / 3', '基礎 0 / 1', '급수 없음 0 / 1']);
  assert.equal(await levels.locator('button').count(), 2, '만난 단어가 없는 급수는 열 것이 없다');
  await inSheet(page, '準備二, 전체 2, 대기 2').tap();
  await sheetGone(page);
  await settled(page);
  const words = async () => (await page.locator('.nb-word [lang]').allTextContents()).sort();
  assert.deepEqual(await words(), ['蛋糕', '雨傘'].sort());
  assert.deepEqual(await page.locator('.nb-chips button').allInnerTexts(), ['중국어 전체', 'TOCFL 準備二']);
  // 켠 조건은 하나씩 지울 수 있다. 덱만 남기면 덱의 단어 모두다
  await press(page, 'TOCFL 準備二 지우기');
  assert.deepEqual(await words(), ['亂', '蛋糕', '雨傘'].sort());
  await press(page, '홈으로');
  await settled(page);
  await deckSheet(page);
  await inSheet(page, '급수 없음, 전체 1, 대기 1').tap();
  await sheetGone(page);
  assert.deepEqual(await words(), ['亂']);
  // 영어 덱은 CEFR로
  await press(page, '홈으로');
  await settled(page);
  await newDeck(page, { preset: '자주 쓰는 단어', lang: '영어' });
  await sheet(page).locator('.levels h4', { hasText: 'CEFR' }).waitFor();
  await inSheet(page, 'A2, 전체 3, 대기 1').tap();
  await sheetGone(page);
  assert.deepEqual(await words(), ['ladder']);
});
