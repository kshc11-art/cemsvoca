// 자료실과 덱의 시험이 함께 쓰는 자료와 손짓. 낱말과 문장은 모두 이 시험을 위해 지은 것이다.
import { gzipSync } from 'node:zlib';
import { FEED, promote } from '../../../src/engine/index.ts';
import { REPO } from '../../store/github.ts';
import { entry, file } from '../../store/lib.ts';
import { workbook } from '../../store/xlsx.ts';
import { sheet, viaWords } from './notebook.mjs';
import { firstRun, press, settled } from './learner.mjs';
import { dayOf, history, restore } from './seed.mjs';

const EXPR = [
  ['give up', '포기하다', 'We will not give up the garden this year.', 'phrasalverb'],
  ['look after', '돌보다', 'Two students look after the school rabbits.', 'phrasalverb'],
  ['run out of', '다 써 버리다', 'They ran out of paint before lunch.', 'phrasalverb'],
  ['put off', '미루다', 'She put off the meeting until Friday.', 'phrasalverb'],
  ['by the way', '그런데 말이야', 'By the way, your bicycle is still here.', 'expression'],
  ['on the whole', '전체적으로 보면', 'On the whole, the trip was a good idea.', 'expression'],
  ['piece of cake', '식은 죽 먹기', 'The last question was a piece of cake.', 'idiom'],
  ['break the ice', '어색함을 풀다', 'A short game helped break the ice.', 'idiom'],
  ['heavy rain', '많은 비', 'Heavy rain kept the boats in the harbour.', 'collocation'],
  ['make progress', '나아지다', 'The band is starting to make progress.', 'collocation'],
];
const WORDS = [
  ['harbour', '항구', 'The harbour was quiet at sunrise.', 'P1', 'B1', 'source'], ['ladder', '사다리', 'He leaned the ladder against the wall.', 'P1', 'A2', 'source'],
  ['orchard', '과수원', 'Their orchard has forty apple trees.', 'P2', 'C1', 'guess'], ['lantern', '등불', 'A paper lantern hung over the door.', 'P1', 'B2', 'guess'],
  ['blanket', '담요', 'The cat slept under a wool blanket.', 'P1', 'A2', 'source'], ['compass', '나침반', 'Bring a compass for the mountain walk.', 'P2', 'B2', 'source'],
  ['whisper', '속삭이다', 'They whisper so the baby can sleep.', 'P1', 'B1', 'guess'], ['gravel', '자갈', 'Fresh gravel covered the garden path.', 'P3', 'C1', 'guess'],
  ['pottery', '도자기', 'She sells pottery at the Sunday market.', 'P2', 'B2', 'guess'], ['voyage', '긴 항해', 'The voyage took eleven days in all.', 'P1', 'B2', 'source'],
  ['kettle', '주전자', 'Please fill the kettle with cold water.', 'P1', 'A2', 'guess'], ['meadow', '풀밭', 'Three horses crossed the wide meadow.', 'P2', 'B2', 'source'],
];

/** 영어 단어 열둘과 표현 열. 둘째 뜻 하나와 예문 없는 단어 하나가 더 있다 */
export const english = (edit = (list) => list) => file(edit([
  ...WORDS.map(([lemma, ko, text, priority, cefr, by], i) => entry(lemma, {
    ko, pos: '명사', attrs: { priority, cefr, register: i % 6 === 5 ? '격식' : '중립', ...(i % 2 === 0 && { list: '시험' }) }, by: { priority: 'calc', cefr: by, register: 'guess', list: 'source' },
    ex: [{ text }, { text: `Nobody in the office mentioned the ${lemma} again.`, ko: '사무실의 누구도 다시 말하지 않았다.', ai: true }], z: 5 - i / 10,
    ...(lemma === 'harbour' && { extra: { syn: 'port, dock', error: '*harber (X) = harbour' } }), ...(lemma === 'lantern' && { check: true }),
  })),
  ...EXPR.map(([lemma, ko, text, sheetName]) => entry(lemma, {
    ko, kind: 'expr', sheet: sheetName, attrs: { cefr: 'B2', register: sheetName === 'idiom' ? '비격식' : '중립' }, by: { cefr: 'guess', register: 'guess' }, ex: [{ text }],
  })),
  entry('harbour', { ko: '마음에 품다', sense: 2, attrs: { cefr: 'C1' }, by: { cefr: 'guess' }, ex: [] }),
  entry('trellis', { ko: '격자 울타리', attrs: { priority: 'P3' }, by: { priority: 'calc' }, ex: [] }),
]), { name: '영어 단어 자료' });

const ZH_ATTRS = {
  priority: { label: '우선순위', values: ['P1', 'P2', 'P3'], src: '계산' }, tocfl: { label: 'TOCFL', values: ['N1', 'N2', 'L1', 'L2'], src: 'TOCFL' }, hsk: { label: 'HSK', values: ['1', '2', '3', '7-9'], src: 'HSK 3.0' },
};
const ZH = [
  ['雨傘', 'yǔsǎn', '우산', '外面下雨，你帶雨傘了嗎？', '밖에 비가 오는데 우산 가져왔어?', 'P1', 'N2', '2'], ['冰箱', 'bīngxiāng', '냉장고', '牛奶在冰箱裡面。', '우유는 냉장고 안에 있다.', 'P1', 'L1', '3'],
  ['鑰匙', 'yàoshi', '열쇠', '我找不到我家的鑰匙。', '우리 집 열쇠를 찾을 수 없다.', 'P2', 'L1', '3'], ['散步', 'sànbù', '산책하다', '晚飯以後我們去散步。', '저녁을 먹고 산책하러 간다.', 'P1', 'L1', '2'],
  ['鄰居', 'línjū', '이웃', '我的鄰居養了三隻貓。', '내 이웃은 고양이 세 마리를 키운다.', 'P2', 'L2', '3'], ['蛋糕', 'dàngāo', '케이크', '生日的時候要吃蛋糕。', '생일에는 케이크를 먹어야지.', 'P1', 'N2', '2'],
];
/** 단어 나눔과 병음이 든 예문. 나머지 단어의 예문에는 없다 */
export const READ = { 散步: [['晚飯', 'wǎnfàn'], ['以後', 'yǐhòu'], ['我們', 'wǒmen'], ['去', 'qù'], ['散步', 'sànbù'], ['。', '']] };
const readOf = (lemma) => READ[lemma] && { seg: READ[lemma].map(([t]) => t), read: READ[lemma].map(([, r]) => r) };
/** 중국어 단어 여섯. 첫 뜻 없이 둘째 뜻만 있는 단어와, 대만에서 다르게 말하는 단어가 하나씩 더 있다 */
export const chinese = (edit = (list) => list) => file(edit([
  ...ZH.map(([lemma, read, ko, text, koText, priority, tocfl, hsk], i) => entry(lemma, { lang: 'zh-TW', sheet: 'hsk', read, ko, pos: '명사', attrs: { priority, tocfl, hsk }, by: { priority: 'calc', tocfl: 'source', hsk: 'source' }, ex: [{ text, ko: koText, ...readOf(lemma) }], z: 900 - i })),
  entry('亂', { lang: 'zh-TW', sheet: 'hsk', sense: 2, read: 'luàn', ko: '함부로', attrs: { hsk: '3' }, by: { hsk: 'source' }, ex: [{ text: '不要在路上亂丟東西。', ko: '길에 함부로 물건을 버리지 마라.' }] }),
  entry('地鐵', { lang: 'zh-TW', sheet: 'hsk', read: 'dìtiě', ko: '지하철', attrs: { hsk: '2' }, by: { hsk: 'source' }, extra: { tw: '捷運' }, more: ['tw:other'], ex: [{ text: '我每天坐地鐵去買傘。', ko: '지하철을 타고 우산을 사러 간다.' }] }),
]), { lang: 'zh-TW', name: '중국어 단어 자료', attrs: ZH_ATTRS });

export const packed = (lib) => gzipSync(JSON.stringify(lib));

/** 엑셀 하나: 새 단어 둘, 정리본에 있는 단어 하나, 뜻 없는 줄 하나, 쓸 예문이 없는 단어 하나, 새 구동사 하나, 자료가 아닌 시트 하나 */
export const table = () => workbook({
  Words: [
    ['Word', 'POS', 'Meaning1_KO', 'CEFR', 'Example1'],
    ['pebble', 'noun', '조약돌', 'B2', 'He kept a smooth pebble in his pocket.'],
    ['saddle', 'noun', '안장', '', 'The old saddle needs a new strap.'],
    ['harbour', 'noun', '항구', 'B1', 'The harbour is closed this evening.'],
    ['thicket', 'noun', '', 'C1', 'A fox ran into the thicket.'],
    ['anvil', 'noun', '모루', 'C1', 'Too short.'],
  ],
  Verbs: [['Phrasal_Verb', 'Meaning1_KO', 'Example1'], ['set off', '길을 떠나다', 'We set off before the sun was up.']],
  Notes: [['할 일', '메모'], ['표지', '']],
});

/** 설정의 [가져오기]로 파일 하나를 넣는다 */
export async function pick(page, name, bytes) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^파일에서 가져오기/ }).tap()]);
  await chooser.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
}

/** 설정에서 정리본 하나를 가져오고 설정으로 돌아온다 */
export async function bring(page, lib) {
  await pick(page, '자료.cemslib', packed(lib));
  await page.getByRole('button', { name: /^가져오기 \d/ }).tap();
  await page.getByRole('heading', { name: '가져오기 완료' }).waitFor();
  await page.getByRole('button', { name: '닫기' }).tap();
  await settled(page);
}

/** 뒷면에 보일 칸이 든 단어(0.10.0): 함께 쓰는 말, 비슷한 말, 격식의 짝, 쓰임, 흔한 오류, 글자 그대로, 양사, 반대말 */
export const RICH = {
  en: [
    entry('appointment', { ko: '약속, 예약', pos: '명사', attrs: { cefr: 'B1', priority: 'P2', register: '중립', topic: '일상', list: 'TOEFL 목록' }, by: { cefr: 'source', priority: 'calc', register: 'guess', topic: 'guess', list: 'source' }, z: 4.1, ex: [{ text: 'She made an appointment with the dentist for Friday.', ko: '그녀는 금요일에 치과를 예약했다.' }], extra: { colloc: 'make an appointment, cancel an appointment, appointment book', syn: 'promise, meeting', topic2: 'Work' } }),
    entry('promise', { ko: '약속, 다짐', ex: [{ text: 'He kept the promise he made to the twins.' }] }), entry('meeting', { ko: '회의, 모임', ex: [{ text: 'The meeting starts after the second bell.' }] }),
    entry('put up with', { ko: '참다', kind: 'expr', sheet: 'phrasalverb', ex: [{ text: 'We put up with the noise all summer.', ko: '우리는 여름 내내 소음을 참았다.' }], extra: { formal: 'tolerate', usage: 'put up with + 명사', error: '*put up the noise (X)', separable: '불가', transparency: '불투명', en: 'to accept something annoying' } }),
    entry('tolerate', { ko: '용인하다', ex: [{ text: 'They tolerate loud music on weekends.' }] }),
    entry('spill the beans', { ko: '비밀을 털어놓다', kind: 'expr', sheet: 'idiom', ex: [{ text: 'Please do not spill the beans before the party.', ko: '파티 전에 비밀을 말하지 마.' }], extra: { literal: 'drop a jar of beans', en: 'to tell a secret' } }),
  ],
  zh: [
    entry('雨傘', { lang: 'zh-TW', sheet: 'hsk', read: 'yǔsǎn', ko: '우산', pos: '명사', attrs: { tocfl: 'N2', hsk: '2', priority: 'P1' }, by: { tocfl: 'source', hsk: 'source', priority: 'calc' }, z: 30, ex: [{ text: '外面下雨，你帶雨傘了嗎？', ko: '밖에 비 오는데 우산 가져왔어?' }], extra: { measure: '把, 支', colloc: '帶雨傘、撐雨傘', simp: '雨伞' } }),
    entry('便宜', { lang: 'zh-TW', sheet: 'hsk', read: 'piányí', ko: '싸다', ex: [{ text: '這家的水果比較便宜。', ko: '이 집 과일이 더 싸다.' }], extra: { colloc: '價格便宜、便宜貨', ant: '貴' } }),
    entry('貴', { lang: 'zh-TW', sheet: 'hsk', read: 'guì', ko: '비싸다', ex: [{ text: '這把椅子太貴了。', ko: '이 의자는 너무 비싸다.' }] }),
    entry('地鐵', { lang: 'zh-TW', sheet: 'hsk', read: 'dìtiě', ko: '지하철', extra: { tw: '捷運', colloc: '坐地鐵、地鐵站' }, ex: [{ text: '我每天坐地鐵上班。', ko: '나는 매일 지하철로 출근한다.' }] }),
  ],
};
/** 이미 복습 중인 단어(RICH와 more)와 낱말 파일이 있는 첫 화면. card(단어): 그 카드에 덮어쓸 것. null이면 카드 없이 만난 단어. inOrder: 섞지 않고 급한 것부터 */
export async function learning(page, card = () => ({}), day = '2026-12-24', more = [], inOrder = false) {
  const today = dayOf(day);
  await restore(page, await history({ days: 1, until: day, inOrder, edit: (s) => {
    s.cards = [];
    for (const e of [...RICH.en, ...RICH.zh, ...more]) {
      const { item, variants } = promote(e, '낱말 파일', today - 20);
      s.items.push(item);
      s.variants.push(...variants);
      const own = card(e.lemma, today);
      if (own?.passed) Object.assign(item, { passed: own.passed }); // 목록에서 넘긴 말: 카드가 없다
      else if (own) s.cards.push({ itemId: e.id, dir: e.lang === 'en' ? 'read' : 'listen', status: 'active', evidenceAt: [today - 20], srcRef: variants[0].id, s: 9, d: 5, lastDay: today - 9, lastGrade: 3, reps: 3, lapses: 0, shown: {}, dueDay: today, ...own });
    }
  } }));
  await press(page, '설정');
  await settled(page);
  await bring(page, english((l) => [...l, ...RICH.en, ...more.filter((e) => e.lang === 'en')]));
  await bring(page, chinese((l) => [...l.filter((e) => !['雨傘', '地鐵'].includes(e.lemma)), ...RICH.zh, ...more.filter((e) => e.lang !== 'en')]));
  await press(page, '홈으로');
  await settled(page);
}

export const fact = (scope, name) => scope.locator('.facts > div').filter({ has: scope.page().locator('dt', { hasText: new RegExp(`^${name}`) }) }).locator('dd');

/** 자료를 가져오고 홈까지 */
export async function begin(page, ...libs) {
  await firstRun(page);
  await press(page, '설정');
  await settled(page);
  for (const lib of libs) await bring(page, lib);
  await press(page, '홈으로');
  await settled(page);
}
export const inSheet = (page, name, exact = true) => sheet(page).getByRole('button', { name, exact });
export const target = (page) => sheet(page).getByLabel('목표일', { exact: true });
/** 홈 → 새 단어 → 덱(처음에는 [덱 켜기]) */
export const openDecks = async (page) => {
  await page.getByRole('button', { name: /^새 단어/ }).tap();
  await settled(page);
  await page.getByRole('button', { name: /^덱/ }).tap();
  viaWords.add(page);
};
export const deckSheet = async (page) => { await openDecks(page); await sheet(page).getByRole('heading', { name: '덱', exact: true }).waitFor(); };
/** 홈에서 새 덱을 만들고 덱 시트에 머문다 */
export async function newDeck(page, { preset, lang } = {}) {
  await deckSheet(page);
  await inSheet(page, '새 덱').tap();
  if (lang) await sheet(page).getByRole('radio', { name: lang }).tap();
  if (preset) await inSheet(page, preset).tap();
  await inSheet(page, '만들기').tap();
  await sheet(page).getByRole('heading', { name: '덱', exact: true }).waitFor();
}

/** 앱이 부르는 GitHub의 진짜 주소를 이 컴퓨터 안의 대역으로. 그 요청과 그 실패만 빼고 바깥 요청과 화면 오류를 그대로 본다. phone.wait: 답을 붙들어 둘 때 */
export async function toGithub(phone, github) {
  await phone.context.route('https://api.github.com/**', async (route) => {
    const url = route.request().url().replace('https://api.github.com', github.api).replace(FEED.repo, REPO);
    await phone.wait?.(route.request().url());
    const response = await route.fetch({ url }).catch(() => null);
    await (response ? route.fulfill({ response }) : route.abort());
  });
  const { external, errors } = phone;
  phone.context.on('request', () => { external.splice(0, external.length, ...external.filter((u) => !u.startsWith('https://api.github.com/'))); });
  phone.context.on('console', () => { errors.splice(0, errors.length, ...errors.filter((e) => !/Failed to load resource/.test(e))); });
}
export const keyScreen = async (page) => { await page.getByRole('button', { name: /^자료 받기/ }).tap(); await page.getByRole('heading', { name: '자료 저장소의 열쇠' }).waitFor(); await settled(page); };
/** 아이폰의 붙여 넣기: 글자를 치지 않고 paste 사건으로 온다 */
export const paste = (page, text) => page.getByLabel('열쇠', { exact: true }).evaluate((el, value) => {
  const data = new DataTransfer();
  data.setData('text', value);
  el.focus();
  if (el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, value);
}, text);
