// 자료실: 단어 파일 가져오기, 미리 보기의 수, 틀린 파일, 검색과 자세히, 삭제, 누른 백업, 속성 필터.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { rowsIn, setTime } from './lib/harness.mjs';
import { answer, finishDay, firstRun, lookAll, press, settled, where } from './lib/learner.mjs';
import { begin, bring, chinese, english, fact, newDeck, packed, pick, table } from './lib/library.mjs';
import { closeSheet, notebook, numberIn, quick, rows, sheet, sheetGone } from './lib/notebook.mjs';
import { builtinPacks, restoreFile } from './lib/seed.mjs';
import { entry } from '../store/lib.ts';

const kit = use();
const title = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor();
const settings = async (page) => { await press(page, '설정'); await settled(page); };
const facts = async (page, i) => page.locator('.facts').nth(i).locator('> div').evaluateAll((list) => list.map((el) => [el.querySelector('dt').textContent, el.querySelector('dd').textContent].join(' ')));
const search = async (page, q) => { await page.getByRole('searchbox').fill(q); };
const libRows = (page) => page.locator('.nb-lib .nb-row');

test('자료를 가져오면 표현장은 그대로이고 검색에 자료실 결과가 나온다. 복습에 넣으면 대기가 된다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await finishDay(page, { look: lookAll });
  await press(page, '닫기');
  await notebook(page);
  const before = await numberIn(quick(page, '전체'));
  await press(page, '홈으로');

  await settings(page);
  await pick(page, '자료.cemslib', packed(english()));
  await title(page, '영어 단어 자료');
  await page.getByRole('button', { name: '가져오기 24' }).waitFor();
  assert.deepEqual([await facts(page, 0), await facts(page, 1)], [['새로 24'], ['덱에 쓸 수 있음 22', '검색에만 나옴 2']]);
  assert.deepEqual(await rowsIn(page, 'library'), [], '누르기 전에는 저장하지 않는다');
  await press(page, '가져오기 24');
  await title(page, '가져오기 완료');
  assert.deepEqual(await facts(page, 0), ['자료실 24', '표현장 만난 후 표시']);
  await settled(page);
  await press(page, '닫기');
  await page.getByRole('button', { name: /영어 단어 자료/ }).filter({ hasText: '영어 24' }).waitFor();

  await press(page, '홈으로');
  await notebook(page);
  assert.equal(await numberIn(quick(page, '전체')), before, '만난 표현의 수는 그대로다');
  await search(page, 'harb');
  await page.getByRole('heading', { name: '자료실 2' }).waitFor();
  assert.deepEqual(await libRows(page).locator('.nb-ko').allTextContents(), ['항구', '마음에 품다']);
  await libRows(page).first().locator('> button').first().tap();
  const detail = sheet(page);
  await detail.locator('.item-word').waitFor();
  await detail.getByRole('heading', { name: '다른 뜻' }).waitFor();
  assert.equal(await detail.locator('.item-others li > span').textContent(), '마음에 품다');
  assert.deepEqual(await detail.locator('.use-line[data-kind="near"] .use-say').allTextContents(), ['port', 'dock']);
  assert.deepEqual([await detail.locator('.use-line[data-kind="error"] del').textContent(), await detail.locator('.use-line[data-kind="error"] b').textContent()], ['harber', 'harbour']);
  assert.equal(await detail.locator('.ai-mark').count(), 1, 'AI가 쓴 예문에만 표시');
  // 확인된 값에는 물음표가 없고, 누르면 출처가 나온다.
  assert.equal(await detail.locator('.attr', { hasText: 'CEFR' }).textContent(), 'CEFR B1');
  await detail.locator('.attr', { hasText: 'CEFR' }).tap();
  await detail.getByText('CEFR · 공개 목록').waitFor();
  await detail.locator('.attr', { hasText: '중립' }).tap();
  await detail.getByText('격식 · 추정 · 근거 목록 없음').waitFor();
  await detail.getByRole('button', { name: '복습에 넣기' }).tap();
  await detail.getByText('내일부터 복습').waitFor();
  await closeSheet(page);
  // 검색하는 동안 그 줄은 제자리에 남아 언제부터인지 알린다. 다시 찾으면 만난 표현으로 위의 목록에 있고 자료실 결과에는 없다.
  await libRows(page).first().getByText('내일부터').waitFor();
  await search(page, 'harbou');
  await search(page, 'harbour');
  await page.locator('.nb-row', { hasText: 'harbour' }).filter({ hasText: '대기' }).waitFor();
  assert.equal(await libRows(page).count(), 0);
  const card = (await rowsIn(page, 'cards')).find((c) => c.itemId === 'en:harbour:uw1');
  assert.deepEqual([card.status, card.dir], ['candidate', 'read']);

  // 쓸 예문이 없는 단어도 넣을 수 있다. 문장이 생길 때까지 기다린다.
  await search(page, 'trellis');
  await libRows(page).first().getByText('예문 없음').waitFor();
  await libRows(page).first().locator('> button').first().tap();
  await detail.getByRole('button', { name: '복습에 넣기' }).tap();
  await detail.getByRole('heading', { name: '쓸 문장 없음' }).waitFor();
  await detail.getByRole('button', { name: '문장 더하기' }).waitFor();
  assert.equal(await detail.getByText('내일부터').count(), 0, '문장이 없으면 내일 나오지 않는다');
});

test('첫 뜻이 없는 단어도 검색과 자세히에 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await settings(page);
  await bring(page, chinese());
  await press(page, '홈으로');
  await notebook(page);
  await search(page, '亂');
  await libRows(page).first().locator('> button').first().tap();
  await sheet(page).getByText('함부로', { exact: true }).waitFor();
  assert.equal(await sheet(page).getByRole('heading', { name: '다른 뜻' }).count(), 0);
  await sheet(page).getByRole('button', { name: '복습에 넣기' }).tap();
  await sheet(page).getByText('내일부터 복습').waitFor();
  await closeSheet(page);
  // 병음을 성조 없이 쳐도 찾고, 대만에서 달리 말하는 단어에는 그 말이 붙는다.
  await search(page, 'ditie');
  await libRows(page).first().locator('> button').first().tap();
  await sheet(page).getByText('대만: 捷運').waitFor();
});

test('엑셀: 시트와 문제의 수, 이미 있는 줄, 저장 후 다시 넣으면 새로운 것이 없다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await settings(page);
  await bring(page, english());
  await pick(page, '단어 모음.xlsx', table());
  await title(page, '단어 모음.xlsx');
  await page.getByRole('button', { name: '가져오기 4' }).waitFor();
  assert.deepEqual(await facts(page, 0), ['새로 4', '이미 있음 1']);
  assert.deepEqual(await facts(page, 1), ['Words단어 5', 'Verbs표현 1', 'Notes 제외']);
  assert.deepEqual(await facts(page, 2), ['뜻 없음 1']);
  assert.deepEqual(await facts(page, 3), ['너무 짧은 예문 1']);
  await press(page, '가져오기 4');
  await title(page, '가져오기 완료');
  assert.deepEqual(await facts(page, 0), ['자료실 28', '표현장 만난 후 표시']);
  await settled(page);
  await press(page, '닫기');
  await settled(page);
  // 파일의 다섯 줄이 아니라 저장된 네 단어다.
  await page.getByRole('button', { name: /단어 모음\.xlsx/ }).filter({ hasText: '영어 4' }).waitFor();
  await pick(page, '단어 모음.xlsx', table());
  await page.getByRole('button', { name: '새로운 것 없음' }).waitFor();
  assert.deepEqual(await facts(page, 0), ['새로 0', '이미 있음 5']);
  assert.ok(await page.getByRole('button', { name: '새로운 것 없음' }).isDisabled());

  // 엑셀에서 온 값은 근거 목록이 없으므로 추정이다.
  await press(page, '설정으로');
  await press(page, '홈으로');
  await notebook(page);
  await search(page, 'pebble');
  await libRows(page).first().locator('> button').first().tap();
  assert.equal(await sheet(page).locator('.attr', { hasText: 'CEFR' }).textContent(), 'CEFR B2? 추정');
});

test('틀린 파일은 사유가 나오고 저장된 것이 없다. 백업과 대화 파일도 같은 단추로 받는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await settings(page);
  const broken = english();
  broken.entries[0].tags.push('level:easy');
  for (const [name, bytes, said] of [
    ['표.csv', '이름,나이\n가,3', '단어와 뜻 열이 있는 시트 없음'], ['a.cemslib', packed(broken), '내용이 맞지 않는 자료 파일'], ['b.xlsx', table().subarray(0, 900), '손상된 파일'],
    ['c.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), '옛 엑셀 형식 · xlsx로 저장 후 다시'], ['d.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]), '엑셀, CSV, 학습 자료 파일 아님'],
  ]) {
    await pick(page, name, bytes);
    await page.getByRole('alert').getByText(said).waitFor();
    await page.getByText('바뀐 것 없음').waitFor();
    assert.doesNotMatch(await page.locator('main').textContent(), /토막/);
    await settled(page);
    await press(page, '설정으로');
    await settled(page);
  }
  assert.deepEqual([await rowsIn(page, 'library'), await rowsIn(page, 'uploads')], [[], []]);
  // 다른 파일로 다시 할 수 있다.
  await pick(page, '표.csv', '이름,나이\n가,3');
  await page.getByRole('alert').waitFor();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page, '다른 파일 선택')]);
  await chooser.setFiles({ name: '자료.cemslib', mimeType: 'application/octet-stream', buffer: packed(english()) });
  await page.getByRole('button', { name: '가져오기 24' }).waitFor();
});

test('자료실 삭제: 만난 표현과 복습은 남는다. 누른 백업에 자료실까지 들어 있고 가져오기로도 복원한다', LIMIT, async () => {
  const phone = await kit.phone({ acceptDownloads: true });
  let page = await phone.open();
  await firstRun(page);
  await settings(page);
  await bring(page, english());
  await press(page, '홈으로');
  await notebook(page);
  await search(page, 'lantern');
  await libRows(page).first().locator('> button').first().tap();
  await sheet(page).getByText('뜻 확인 필요').waitFor();
  await sheet(page).getByRole('button', { name: '복습에 넣기' }).tap();
  await closeSheet(page);
  await press(page, '홈으로');

  await settings(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /백업 저장/ }).tap()]);
  assert.equal(download.suggestedFilename(), 'cems-backup-20261224.json.gz');
  const bytes = await readFile(await download.path());
  assert.equal(JSON.parse(gunzipSync(bytes)).state.library?.length ?? JSON.parse(gunzipSync(bytes)).content.library.length, 24);
  await page.getByText(/백업 완료/).first().waitFor();

  await page.getByRole('button', { name: /영어 단어 자료/ }).tap();
  await page.getByRole('alertdialog').getByText('자료실에서 삭제 · 만난 표현과 복습은 그대로').waitFor();
  await page.getByRole('alertdialog').getByRole('button', { name: '삭제' }).tap();
  await page.locator('.set-report').getByText('영어 단어 자료 삭제').last().waitFor();
  assert.equal((await rowsIn(page, 'library')).length, 0);
  assert.deepEqual([(await rowsIn(page, 'items')).some((it) => it.id === 'en:lantern:uw1'), (await rowsIn(page, 'cards')).length], [true, 1]);

  // [가져오기]로 백업을 받으면 복원인지 묻는다.
  await sheetGone(page);
  await pick(page, '백업.json.gz', bytes);
  await page.getByRole('alertdialog').getByRole('button', { name: '교체' }).tap();
  await page.getByText(/복원 완료 · 12\.24\. 백업/).first().waitFor();
  assert.equal((await rowsIn(page, 'library')).length, 24);

  // 누르지 않은 옛 백업도 받는다.
  page = await reopen(phone, page);
  await settings(page);
  await restoreFile(page, gunzipSync(bytes).toString());
  await page.getByText(/복원 완료 · 12\.24\. 백업/).first().waitFor();
  assert.equal((await rowsIn(page, 'library')).length, 24);
});

test('속성 필터: 그룹마다 수가 보이고, 확인된 값만 켜면 추정이 빠지고, 이름표로 끈다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await begin(page, english());
  await newDeck(page, { preset: '자주 쓰는 단어' });
  await sheet(page).getByRole('switch', { name: '중국어 대화' }).tap();
  await closeSheet(page);
  await press(page, '오늘 시작');
  await settled(page);
  // 자주 쓰는 단어 일곱을 모두 확인한다.
  for (; await where(page) === 'front';) { await press(page, '뜻 보기'); await settled(page); await page.getByRole('button', { name: /^알았음/ }).tap(); await settled(page); }
  await finishDay(page);
  await press(page, '닫기');
  await notebook(page);
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length === 7);
  await press(page, '필터');
  const cefr = sheet(page).getByRole('group', { name: 'CEFR' });
  assert.deepEqual(await cefr.getByRole('button').evaluateAll((list) => list.map((b) => b.getAttribute('aria-label') ?? b.textContent)), ['A2 3', 'B1 2', 'B2 2', '미지정']);
  await cefr.getByRole('button', { name: /^A2/ }).tap();
  await sheet(page).getByRole('button', { name: '3개 보기' }).waitFor();
  await sheet(page).getByRole('switch', { name: '확인된 값만' }).tap();
  await cefr.getByRole('button', { name: 'A2 2' }).waitFor();
  await sheet(page).getByRole('button', { name: '2개 보기' }).tap();
  await sheetGone(page);
  assert.equal(await rows(page).count(), 2);
  const chips = page.getByRole('group', { name: '켠 필터' }).getByRole('button');
  assert.deepEqual(await chips.allTextContents(), ['CEFR A2', '확인된 값만']);
  await chips.nth(1).tap();
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length === 3);
  await chips.nth(0).tap();
  await page.waitForFunction(() => document.querySelectorAll('.nb-row').length === 7);
  // 속성이 없는 표현은 '미지정'으로 찾는다. 연습도 켠 필터 그대로다.
  await press(page, '필터');
  await sheet(page).getByRole('group', { name: '목록' }).getByRole('button', { name: '미지정' }).tap();
  const n = Number((await sheet(page).getByRole('button', { name: /개 보기$/ }).textContent()).match(/\d+/)[0]);
  await sheet(page).getByRole('button', { name: /개 보기$/ }).tap();
  await sheetGone(page);
  assert.equal(await rows(page).count(), n);
  await page.getByRole('button', { name: '목록 미지정 지우기' }).waitFor();
});

test('필터를 켠 채 검색해도 이미 만난 말은 자료실 결과로 나오지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  // 내장 대화에 있는 말 하나와, 같은 글자가 든 새 말 하나
  const word = builtinPacks[0].items.find((it) => it.kind === 'word' && !it.name && it.lemma.length > 1);
  const own = chinese();
  own.entries.push(...[[word.lemma, word.read, word.ko], [`${word.lemma}卡`, `${word.read}kǎ`, '시험용 새 말']].map(([lemma, read, ko]) => entry(lemma, { lang: 'zh-TW', sheet: 'hsk', read, ko, attrs: { hsk: '2' }, by: { hsk: 'source' }, ex: [{ text: `大家今天也說${lemma}。`, ko: '시험 문장' }] })));
  await begin(page, own);
  await press(page, '오늘 시작');
  await finishDay(page, { look: lookAll });
  await press(page, '닫기');
  await notebook(page);
  const results = async () => { await page.locator('.nb-lib').waitFor(); return libRows(page).locator('.nb-word > [lang]').allTextContents(); };
  await search(page, word.lemma);
  assert.deepEqual(await results(), [`${word.lemma}卡`]);
  await search(page, '');
  await quick(page, '북마크').tap();
  await search(page, word.lemma);
  assert.deepEqual(await results(), [`${word.lemma}卡`]);
});

test('자료실 예문의 병음: 있으면 대화의 줄처럼 조각마다 보이고, 없으면 글자만 나눈다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await begin(page, chinese());
  await newDeck(page);
  await sheet(page).getByRole('switch', { name: '중국어 대화' }).tap();
  await closeSheet(page);
  await press(page, '오늘 시작');
  const pieces = () => page.locator('.words .piece').evaluateAll((list) => list.map((p) => [p.querySelector('.piece-text').textContent, p.querySelector('.piece-read')?.textContent ?? null]));
  const seen = {};
  for (let i = 0; i < 4; i++) {
    await settled(page);
    assert.equal(await page.locator('.piece-read:not([data-later])').count(), 0, '앞면에는 병음이 없다');
    await press(page, '뜻 보기');
    await settled(page);
    seen[await page.locator('.new-word').textContent()] = await pieces();
    await audit(page, '단어 확인의 답');
    await page.getByRole('button', { name: /^몰랐음/ }).tap();
  }
  assert.deepEqual(seen['散步'], [['晚飯', 'wǎnfàn'], ['以後', 'yǐhòu'], ['我們', 'wǒmen'], ['去', 'qù'], ['散步', 'sànbù']]);
  assert.ok(seen['冰箱'].length > 3 && seen['冰箱'].every(([, read]) => read === null), JSON.stringify(seen['冰箱']));
  await finishDay(page);
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await press(page, '오늘 시작');
  const next = {};
  for (let i = 0; i < 4; i++) {
    await settled(page);
    await press(page, '답 보기');
    await settled(page);
    next[(await page.locator('.due-lemma').first().textContent())] = await pieces();
    await answer(page);
  }
  assert.deepEqual(next['散步'], seen['散步'], '복습의 답도 같다');
  await page.getByRole('heading', { name: '오늘 완료' }).waitFor();
  await press(page, '닫기');
  await notebook(page);
  await page.locator('.nb-row > button', { hasText: '散步' }).tap();
  assert.deepEqual(await sheet(page).locator('.uses .piece').evaluateAll((l) => l.map((p) => p.querySelector('.piece-read').textContent)), ['wǎnfàn', 'yǐhòu', 'wǒmen', 'qù', 'sànbù']);
  await audit(page, '자세히');
  await closeSheet(page);
  await page.locator('.nb-row > button', { hasText: '冰箱' }).tap();
  assert.equal(await sheet(page).locator('.uses .use-text').textContent(), '牛奶在冰箱裡面。');
});
