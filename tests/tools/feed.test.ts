// 비공개 저장소의 도구(tools/library.ts, textbook.ts): 지어낸 자료로 만든 폴더에서 돌리고, 나온 for-app/을 앱이 바로 받는 데까지 본다
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { githubFeed } from '../../src/device/feed.ts';
import type { FeedIndex } from '../../src/engine/feedTypes.ts';
import { adopt, fixCsv, fixItem, fixLine } from '../../src/engine/index.ts';
import type { Changes, FixRow, Snapshot } from '../../src/engine/index.ts';
import { createFeed } from '../../src/store/feed.ts';
import { readLibFile } from '../../src/store/libfile.ts';
import { at } from '../engine/helpers.ts';
import { newDevice, openApp } from '../store/device.ts';
import { DIR, KEY, REPO, startGithub } from '../store/github.ts';
import { readTable } from '../../src/store/table.ts';
import { editWorkbook } from '../../tools/xlsx.ts';
import { book, unzipped, workbook } from '../store/xlsx.ts';

const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
let root = '';
before(() => { root = mkdtempSync(path.join(tmpdir(), 'cems-tools-')); });
after(() => rmSync(root, { recursive: true, force: true }));

const put = (name: string, data: string | Buffer) => { mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); writeFileSync(path.join(root, name), data); };
const runIn = (dir: string, tool: string, ...more: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [new URL(`../../tools/${tool}.ts`, import.meta.url).pathname, dir, ...more], { encoding: 'utf8' });
  return { status, said: stdout + stderr };
};
const run = (tool: string, ...more: string[]) => runIn(root, tool, ...more);
const offered = () => Object.fromEntries((existsSync(path.join(root, DIR)) ? readdirSync(path.join(root, DIR)) : []).sort().map((name) => [name, readFileSync(path.join(root, DIR, name))]));
const index = (): FeedIndex => JSON.parse(readFileSync(path.join(root, DIR, 'index.json'), 'utf8'));
const today = new Date().toLocaleDateString('sv');

// ── 지어낸 단어 자료 ──────────────────────────
const SETTINGS = {
  books: [{ lang: 'en', file: 'a.xlsx', name: '시험 낱말', out: 'words-en.cemslib', title: '영어 낱말' }, { lang: 'zh-TW', file: 'b.xlsx', name: '시험 단어', out: 'words-zh.cemslib', title: '중국어 낱말' }],
  sheets: { One: { word: 'Head', cls: 'w', tag: 'word' }, Many: { word: 'Head', cls: 'p', tag: 'idiom' }, Zh: { word: 'Zi', cls: 'w', tag: 'hsk' } },
  removed: 'Gone', attrOrder: ['level'],
  attrs: { en: { level: { column: 'Level', label: '급수', values: ['A', 'B'], src: '지어낸 목록', by: '', byColumn: 'Level_By' } }, 'zh-TW': {} },
  extra: { en: { syn: 'Same' }, 'zh-TW': {} },
};
const HEAD = ['Head (낱말)', 'Meaning', 'Level', 'Level_By', 'Example1', 'Example1_KO', 'Example1_Form', 'More', 'Order', 'ID'];
const en = (o: { one?: string[][]; gone?: string[][] } = {}) => workbook({
  One: [HEAD, ...(o.one ?? [['badoki', '바도키', 'A', '목록', 'They saw two badokis by the river.', '강가에서 바도키 둘을 보았다.', 'badokis', '', '2', 'en:badoki:uw1'], ['lumeno', '루메노', 'B', '추정', '', '', '', 'syn: badoki', '1', 'en:lumeno:uw1']])],
  Many: [HEAD, ['sola te', '솔라테', '', '', 'Nobody wants to sola te here.', '', '', '', '3', 'en:sola te:up1']],
  Memo: [['아무 말'], ['앱에 넣지 않는 시트']], Gone: [['Removed_ID', 'Into_ID'], ...(o.gone ?? [])],
});
const zhWord = (zi: string, pinyin: string, ko: string, example = '', read = '') => [zi, pinyin, ko, 'N', example, example && '지어낸 번역', read, `zh:${zi}:uw1`];
const zh = workbook({ Zh: [['Zi', 'Pinyin', 'Meaning_KO', 'POS', 'Example_CHT', 'Example_KO', 'Example_Read', 'ID'],
  zhWord('雨傘', 'yǔsǎn', '우산', '我的雨傘是藍色的。', '我/wǒ 的/de 雨傘/yǔsǎn 是/shì 藍色/lánsè 的/de 。'), zhWord('下雨', 'xiàyǔ', '비가 오다'), zhWord('帽子', 'màozi', '모자', '他的帽子太大了。', '他/tā 的/de 帽子')], Gone: [['Removed_ID']] });

test('단어 자료: 엑셀 둘에서 앱이 읽는 파일 둘과 목록을 만들고, 다시 돌리면 그대로다', async () => {
  put('library/설정.json', JSON.stringify(SETTINGS));
  put('library/a.xlsx', en());
  put('library/b.xlsx', zh);
  const { status, said } = run('library');
  assert.equal(status, 0, said);
  const first = offered();
  assert.deepEqual(Object.keys(first), ['index.json', 'words-en.cemslib', 'words-zh.cemslib']);
  assert.deepEqual(index().files.map((f) => [f.name, f.kind, f.lang, f.title, f.count]), [['words-en.cemslib', 'lib', 'en', '영어 낱말', 3], ['words-zh.cemslib', 'lib', 'zh-TW', '중국어 낱말', 3]]);
  const words = await readLibFile(new Uint8Array(first['words-en.cemslib']!));
  // Order의 순서. 활용된 형태의 자리, More에 적은 비슷한 말, 급수와 그 근거
  assert.deepEqual(words.entries.map((e) => [e.id, e.kind, e.attrs, e.by, e.extra, e.ex[0]?.at]), [
    ['en:lumeno:uw1', 'word', { level: 'B' }, { level: 'guess' }, { syn: 'badoki' }, undefined], ['en:badoki:uw1', 'word', { level: 'A' }, { level: 'source' }, undefined, [13, 20]], ['en:sola te:up1', 'expr', {}, undefined, undefined, undefined],
  ]);
  const chars = await readLibFile(new Uint8Array(first['words-zh.cemslib']!));
  assert.deepEqual(chars.entries.map((e) => e.ex[0]?.read?.join(' ')), ['wǒ de yǔsǎn shì lánsè de ', undefined, undefined]);
  assert.match(said, /단어\/병음이 예문과 다름/);
  assert.equal(run('library').status, 0);
  assert.deepEqual(offered(), first);
});

test('단어 자료: 표가 틀리면 어디인지 말하고 파일을 만들지 않는다', () => {
  const before = offered();
  const row = ['badoki', '바도키', 'A', '목록', '', '', '', '', '', 'en:badoki:uw1'];
  const cases: [Parameters<typeof en>[0], RegExp][] = [
    [{ one: [row, ['zemeno', '제메노', '', '', '', '', '', '', '', '']], gone: [['en:lumeno:uw1']] }, /One 3행: ID 비어 있음. ID 열에 기재할 값: en:zemeno:uw1/],
    [{ one: [row] }, /줄이 없어진 ID en:lumeno:uw1. 'Gone' 시트의 Removed_ID에/],
    [{ one: [row.with(2, 'C')], gone: [['en:lumeno:uw1']] }, /One 2행: badoki: Level의 값 'C'/],
    [{ one: [row.with(4, 'Nothing is here at all.')], gone: [['en:lumeno:uw1']] }, /Example1에서 단어를 찾지 못함/],
  ];
  for (const [change, why] of cases) {
    put('library/a.xlsx', en(change));
    const { status, said } = run('library');
    assert.equal(status, 1);
    assert.match(said, why);
    assert.deepEqual(offered(), before);
  }
  put('library/a.xlsx', en());
});

// ── 앱에서 고친 것을 엑셀에 넣기 ─────────────────

test('엑셀의 칸 고치기: 그 칸만 바뀌고 서식, 다른 칸, 다른 시트, 다른 파일은 그대로다', async () => {
  // 엑셀이 저장한 모양: 칸마다 자리와 서식이 있고 글은 모음에 있다. 셋째 줄은 비어 있고 B4는 아예 없다
  const cells = '<row r="1" ht="30"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" s="2" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" s="5" t="s"><v>3</v></c><c r="C2" s="6"/></row><row r="4"><c r="A4"><v>7</v></c><c r="C4" t="inlineStr"><is><t>끝</t></is></c></row>';
  const core = { name: 'docProps/core.xml', text: '<cp:coreProperties><dcterms:modified xsi:type="dcterms:W3CDTF">2020-01-02T03:04:05Z</dcterms:modified></cp:coreProperties>' };
  const made = book(cells, { name: 'S &amp; &quot;1&quot;', strings: ['말', '뜻', 'badoki', '옛 뜻'].map((t) => `<si><t>${t}</t></si>`).join(''), more: [core, { name: 'xl/other.bin', text: '그대로'.repeat(50) }] });
  const change = editWorkbook(Buffer.from(made), [
    { sheet: 'S & "1"', row: 2, column: 1, value: '새 뜻 <둘째> & "셋"\n줄 바꿈 _x0041_' }, { sheet: 'S & "1"', row: 4, column: 1, value: ' 가운데 ' }, { sheet: 'S & "1"', row: 2, column: 3, value: '넷째 열' },
    { sheet: 'S & "1"', row: 4, column: 2, value: '' }, { sheet: 'S & "1"', row: 1, column: 0, value: '이름' },
  ], '2027-01-03');
  const [table] = await readTable(new Uint8Array(change), 'x.xlsx');
  assert.deepEqual(table!.rows, [['이름', '뜻'], ['badoki', '새 뜻 <둘째> & "셋"\n줄 바꿈 _x0041_', '', '넷째 열'], [], ['7', ' 가운데 ']]);
  const text = unzipped(change);
  assert.match(text['xl/worksheets/sheet1.xml']!, /<c r="B2" s="5" t="inlineStr">/);
  assert.match(text['docProps/core.xml']!, />2027-01-03T00:00:00Z</);
  assert.equal(text['xl/other.bin'], '그대로'.repeat(50));
  // 자리가 적히지 않은 파일(다른 프로그램이 만든 것)도 된다
  const bare = editWorkbook(workbook({ 가: [['a', 'b'], ['c', 'd']], 나: [['e']] }), [{ sheet: '가', row: 2, column: 1, value: 'D' }, { sheet: '나', row: 1, column: 2, value: 'g' }], '2027-01-03');
  assert.deepEqual((await readTable(new Uint8Array(bare), 'y.xlsx')).map((t) => t.rows), [[['a', 'b'], ['c', 'D']], [['e', '', 'g']]]);
  assert.throws(() => editWorkbook(workbook({ 가: [['a']] }), [{ sheet: '없음', row: 1, column: 0, value: 'x' }], '2027-01-03'), /없음/);
  assert.throws(() => editWorkbook(workbook({ 가: [['a']] }), [{ sheet: '가', row: 9, column: 0, value: 'x' }], '2027-01-03'), /9/);
});

test('앱에서 고친 것(CSV)을 엑셀에 넣는다: 고친 칸, 전의 값, 고친 내용. 어긋난 줄은 넣지 않고 말한다', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cems-fixes-'));
  const save = (name: string, data: string | Buffer) => { mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); writeFileSync(path.join(dir, name), data); };
  const tables = async (name: string) => Object.fromEntries((await readTable(new Uint8Array(readFileSync(path.join(dir, 'library', name))), name)).map((t) => {
    const names = t.rows[0]!.map((c) => c.split(' ')[0]!);
    return [t.name, t.rows.slice(1).map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? '']).filter(([, v]) => v)))];
  }));
  type Line = [id: string, lemma: string, field: FixRow['field'], n: number | string, sentence: string, old: string, now: string, day: number];
  const csv = (...lines: Line[]) => `\ufeff${fixCsv(lines.map(([id, lemma, field, n, of, old, now, day]): FixRow => ({ id, lang: id.startsWith('zh') ? 'zh-TW' : 'en', lemma, field, ...(n && { ref: typeof n === 'number' ? `v:${id}:${n}` : n }), ...(of && { of }), old, now, at: Date.UTC(2027, 0, day, 3) })), 540)}`;
  const enHead = ['Head (낱말)', 'Meaning (뜻)', 'Check', 'Example1', 'Example1_KO', 'Example1_AI', 'Example1_Form', 'Example2', 'Example2_KO', 'Example2_Form', 'ID', 'Changed', 'Old_Meaning_KO', 'Old_Example1'];
  const ladder = ['ladder', '사다리차', 'Y', 'He bought two ladders.', '그는 사다리를 샀다.', 'AI', 'ladders', 'The ladder fell.', '', '', 'en:ladder:uw1', '앞의 일', '', ''];
  save('library/설정.json', JSON.stringify(SETTINGS));
  save('library/a.xlsx', workbook({
    One: [enHead, ladder, ['kettle', '주전자', '', 'The kettle is hot.', '주전자가 뜨겁다.', '', '', 'Nobody filled the kettle.', '', '', 'en:kettle:uw1', '', '원래 뜻', ''], ['spoon', '숟가락', '', 'A spoon is here.', '', '', '', '', '', '', 'en:spoon:uw1']],
    Many: [['Head', 'Meaning', 'Example1', 'ID', 'Changed'], ['get up', '일어나다', 'He gets up early.', 'en:get up:up1', '']],
    Gone: [['Removed_ID'], ['en:fork:uw1']],
  }));
  const zhHead = ['Zi', 'Pinyin', 'Meaning_KO', 'Example_CHT', 'Example_KO', 'Example_Read', 'Example_Read_By', 'Example_Read_Check', 'Taiwan_Other', 'ID', 'Changed', 'Old_Pinyin'];
  save('library/b.xlsx', workbook({ Zh: [zhHead, ['垃圾', 'lājī', '쓰레기', '這是一百五十個垃圾嗎？', '이것은 쓰레기인가요?', '這/zhè 是/shì 一百五十/yìbǎi_wǔshí 個/ge 垃圾/lājī 嗎/ma ？', '자동', '垃', '', 'zh:垃圾:uw1', '', ''], ['打的', 'dǎdī', '택시를 타다', '我們打的去吧。', '', '', '', '', '', 'zh:打的:uw1', '', '']], Gone: [['Removed_ID']] }));
  assert.equal(runIn(dir, 'library').status, 0);
  const said = ['He bought two ladders.', 'The ladder fell.', 'The kettle is hot.', 'A spoon is here.', '這是一百五十個垃圾嗎？'];
  save('고침.csv', csv(
    ['en:ladder:uw1', 'ladder', 'ko', 0, '', '사다리차', '사다리, "발판"', 2],
    ['en:ladder:uw1', 'ladder', 'ex.text', 1, said[0]!, said[0]!, 'He carried two old ladders, slowly.', 2],
    ['en:ladder:uw1', 'ladder', 'ex.ko', 1, said[1]!, '', '사다리가 넘어졌다.', 2], // 앱의 자리는 이제 다르다: 글로 찾는다
    ['en:kettle:uw1', 'kettle', 'ko', 0, '', '주전자', '물 끓이는 주전자', 3],
    ['en:kettle:uw1', 'kettle', 'ex.removed', 1, said[2]!, said[2]!, '', 3],
    ['en:spoon:uw1', 'spoon', 'ko', 0, '', '국자', '수저', 3],
    ['en:spoon:uw1', 'spoon', 'ex.text', 1, said[3]!, said[3]!, 'A fork is here.', 3],
    ['en:fork:uw1', 'fork', 'ko', 0, '', '포크', '쇠스랑', 3],
    ['zh:垃圾:uw1', '垃圾', 'read', 0, '', 'lājī', 'lèsè', 3],
    ['zh:垃圾:uw1', '垃圾', 'ex.read', 1, said[4]!, 'zhè shì yìbǎi_wǔshí ge lājī ma ', 'zhè shì yìbǎi_wǔshí ge lèsè ma ', 3],
    ['zh:打的:uw1', '打的', 'tw', 0, '', '', 'other', 3],
    // 둘째 시트에는 번역과 형태의 열이 없다
    ['en:get up:up1', 'get up', 'ex.ko', 1, 'He gets up early.', '', '그는 일찍 일어난다.', 3], ['en:get up:up1', 'get up', 'ex.text', 1, 'He gets up early.', 'He gets up early.', 'Nobody was getting up early.', 3],
    ['en:quiet:d1', 'quiet', 'ko', 0, '', '조용하다', '고요하다', 3],
    ['zh:對:t1', '對', 'ko', 0, '', '맞다', '그렇다', 3], ['zh:喝:o1', '喝', 'ko', 0, '', '마시다', '들이켜다', 3],
    ['zh.d.bok1-0111/L3', '', 'ex.ko', 'zh.d.bok1-0111/L3', '外面下雨嗎？', '밖에 비 와요?', '지금 밖에 비 와요?', 3],
  ));
  save('textbook/등록부.json', JSON.stringify({ items: { 'zh:對:t1': { rev: 1, kind: 'word', lemma: '對', read: 'duì', ko: '맞다', pos: 'Vs' } }, packs: {} }));
  save('textbook/판단.txt', '[BOK1-L01-D1]\n');
  const done = runIn(dir, 'library', path.join(dir, '고침.csv'));
  assert.equal(done.status, 0, done.said);
  assert.match(done.said, /엑셀에 넣음 10, 이미 있음 0, 넣지 않음 3/);
  assert.match(done.said, /en:spoon:uw1 뜻: 엑셀은 '숟가락', 앱이 본 것은 '국자'/);
  assert.match(done.said, /en:spoon:uw1 예문 1: 'A fork is here\.'에서 단어를 찾지 못함/);
  assert.match(done.said, /en:fork:uw1 뜻: 지운 말\('Gone' 시트에 있음\)/);
  assert.match(done.said, /사전에서 선택하거나 직접 넣은 뜻 1/);
  assert.match(done.said, /판단\.txt에 넣을 것 2\n.*\[단어\] 對:t1 \| duì \| 그렇다 \| Vs\n.*\[BOK1-L01-D1\] 고침 \| 3 \| 번역 \| 밖에 비 와요\? \| 지금 밖에 비 와요\?/);
  assert.match(done.said, /앱에 든 대화 .*1\n.*zh:喝:o1/);
  const { One, Many } = await tables('a.xlsx');
  assert.deepEqual(Many, [{ Head: 'get up', Meaning: '일어나다', Example1: 'Nobody was getting up early.', ID: 'en:get up:up1', Changed: "직접 고침 2027-01-03: 예문 1 번역 더함; 직접 고침 2027-01-03: 예문 1('He gets up early.' 에서)", Example1_KO: '그는 일찍 일어난다.' }]);
  assert.deepEqual(One, [
    { Head: 'ladder', Meaning: '사다리, "발판"', Example1: 'He carried two old ladders, slowly.', Example1_KO: '그는 사다리를 샀다.', Example1_AI: 'AI', Example1_Form: 'ladders', Example2: 'The ladder fell.', Example2_KO: '사다리가 넘어졌다.', ID: 'en:ladder:uw1',
      Changed: "앞의 일; 직접 고침 2027-01-02: 뜻(확인 표시 뺌); 직접 고침 2027-01-02: 예문 1; 직접 고침 2027-01-02: 예문 2 번역 더함", Old_Meaning_KO: '사다리차', Old_Example1: 'He bought two ladders.' },
    { Head: 'kettle', Meaning: '물 끓이는 주전자', Example2: 'Nobody filled the kettle.', ID: 'en:kettle:uw1', Changed: "직접 고침 2027-01-03: 뜻('주전자' 에서); 직접 고침 2027-01-03: 예문 1 뺌", Old_Meaning_KO: '원래 뜻', Old_Example1: 'The kettle is hot.\n주전자가 뜨겁다.' },
    { Head: 'spoon', Meaning: '숟가락', Example1: 'A spoon is here.', ID: 'en:spoon:uw1' },
  ]);
  assert.deepEqual((await tables('b.xlsx')).Zh, [
    { Zi: '垃圾', Pinyin: 'lèsè', Meaning_KO: '쓰레기', Example_CHT: said[4], Example_KO: '이것은 쓰레기인가요?', Example_Read: '這/zhè 是/shì 一百五十/yìbǎi_wǔshí 個/ge 垃圾/lèsè 嗎/ma ？', Example_Read_By: '직접', ID: 'zh:垃圾:uw1',
      Changed: "직접 고침 2027-01-03: 병음; 직접 고침 2027-01-03: 예문 1 병음('垃圾/lājī' 에서)", Old_Pinyin: 'lājī' },
    { Zi: '打的', Pinyin: 'dǎdī', Meaning_KO: '택시를 타다', Example_CHT: '我們打的去吧。', Taiwan_Other: 'Y', ID: 'zh:打的:uw1', Changed: '직접 고침 2027-01-03: 대만에서 쓰지 않음' },
  ]);
  const words = await readLibFile(new Uint8Array(readFileSync(path.join(dir, DIR, 'words-en.cemslib'))));
  assert.deepEqual(words.entries.slice(0, 3).map((e) => [e.ko, e.check, e.ex.map((x) => x.text)]), [['사다리, "발판"', undefined, ['He carried two old ladders, slowly.', 'The ladder fell.']], ['물 끓이는 주전자', undefined, ['Nobody filled the kettle.']], ['숟가락', undefined, ['A spoon is here.']]]);
  // 같은 표를 다시 넣으면 엑셀도 자료도 그대로다
  const names = ['library/a.xlsx', 'library/b.xlsx', `${DIR}/words-en.cemslib`, `${DIR}/words-zh.cemslib`];
  const files = () => names.map((name) => readFileSync(path.join(dir, name)));
  const first = files();
  assert.match(runIn(dir, 'library', path.join(dir, '고침.csv')).said, /엑셀에 넣음 0, 이미 있음 10, 넣지 않음 3/);
  assert.deepEqual(files(), first);
  // 고친 것 때문에 자료의 검사에 걸리면 엑셀도 그대로다
  save('나쁨.csv', csv(['en:kettle:uw1', 'kettle', 'ex.ko', 2, 'Nobody filled the kettle.', '', '아무도 채우지 않았다.', 4], ['en:spoon:uw1', 'spoon', 'ko', 0, '', '숟가락', '<b>숟가락</b>', 4], ['en:ladder:uw1', 'ladder', 'ex.ko', 2, 'The ladder fell.', '사다리가 넘어졌다.', '<i>사다리</i>가 넘어졌다.', 4]));
  const refused = runIn(dir, 'library', path.join(dir, '나쁨.csv'));
  assert.equal(refused.status, 1);
  assert.match(refused.said, /나쁨\.csv 3행: 'spoon'의 뜻 '<b>숟가락<\/b>': 태그가 든 글자\. '<b>'처럼 <와 >로 둘러싼 것은 넣을 수 없음/);
  assert.match(refused.said, /나쁨\.csv 4행: 'ladder'의 예문 2 번역 '<i>사다리<\/i>가 넘어졌다\.': 태그가 든 글자/);
  assert.doesNotMatch(refused.said, /entries\[/);
  assert.deepEqual(files(), first);
  assert.match(runIn(dir, 'library', path.join(dir, 'library/설정.json')).said, /고친 것의 표가 아님/);
  rmSync(dir, { recursive: true });
});

test('고리 한 바퀴: 앱에서 고친 것을 내보내 도구에 넣고, 만든 파일을 받으면 고침이 모두 지워지고 값은 그대로다', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cems-loop-'));
  const save = (name: string, data: string | Buffer) => { mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); writeFileSync(path.join(dir, name), data); };
  save('library/설정.json', JSON.stringify(SETTINGS));
  save('library/a.xlsx', workbook({
    One: [['Head', 'Meaning', 'Example1', 'Example1_KO', 'Example2', 'Example2_KO', 'ID', 'Changed'], ['ladder', '사다리차', 'The ladder is old.', '사다리가 낡았다.', 'She held the ladder.', '그녀는 사다리를 잡았다.', 'en:ladder:uw1', ''], ['kettle', '주전자', 'The kettle is hot.', '', 'Fill the kettle, please.', '', 'en:kettle:uw1', '']],
    Gone: [['Removed_ID']],
  }));
  save('library/b.xlsx', workbook({ Zh: [['Zi', 'Pinyin', 'Meaning_KO', 'Example_CHT', 'Example_KO', 'Example_Read', 'Taiwan_Other', 'ID', 'Changed'], ['垃圾', 'lājī', '쓰레기', '這是一百五十個垃圾嗎？', '번역', '這/zhè 是/shì 一百五十/yìbǎi_wǔshí 個/ge 垃圾/lājī 嗎/ma ？', '', 'zh:垃圾:uw1', ''], ['打的', 'dǎdī', '택시를 타다', '我們打的去吧。', '', '', '', 'zh:打的:uw1', '']], Gone: [['Removed_ID']] }));
  assert.equal(runIn(dir, 'library').status, 0);
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  const bring = async () => { for (const name of ['words-en', 'words-zh']) { const bytes = new Uint8Array(readFileSync(path.join(dir, DIR, `${name}.cemslib`))); await app.library.saveLibFile(await readLibFile(bytes), bytes.length, 's', Date.now()); } };
  await bring();
  const c = at(21_000);
  const change = async (make: (s: Snapshot) => Changes) => app.saveChanges(make((await app.loadSnapshot()).snapshot));
  for (const id of ['en:ladder:uw1', 'zh:垃圾:uw1']) { const [e] = await app.library.entries([id]); await change((s) => adopt(s, e!, c)); }
  const [kettle, taxi] = [(await app.library.entries(['en:kettle:uw1']))[0]!, (await app.library.entries(['zh:打的:uw1']))[0]!];
  await change((s) => fixItem(s, 'en:ladder:uw1', { ko: '사다리' }, c));
  await change((s) => fixLine(s, 'v:en:ladder:uw1:1', { text: 'That ladder is old, "very" old.', ko: '저 사다리는 아주 낡았다.' }, c));
  await change((s) => ({ ...NOTHING, flags: [{ sentenceRef: 'v:en:ladder:uw1:2', at: c.ms, kind: 'odd', resolved: false }], marks: s.marks }));
  await change((s) => fixItem(s, 'zh:垃圾:uw1', { read: 'lèsè' }, c));
  await change((s) => fixLine(s, 'v:zh:垃圾:uw1:1', { read: ['zhè', 'shì', 'yìbǎi wǔshí', 'ge', 'lèsè', 'ma', ''] }, c));
  await change((s) => fixItem(s, kettle.id, { ko: '물 끓이는 주전자' }, c, kettle));
  await change((s) => fixItem(s, taxi.id, { tw: true }, c, taxi));
  const seen = async () => { const { snapshot: s } = await app.loadSnapshot(); const out = new Set(s.flags.filter((x) => !x.resolved).map((x) => x.sentenceRef)); return [s.items.map((i) => [i.id, i.ko, i.read]).sort(), s.variants.filter((v) => !out.has(v.id)).map((v) => [v.text, v.ko, v.read?.join(' ')]).sort(), (await app.library.entries([kettle.id]))[0]!.ko]; };
  const before = await seen();
  assert.equal((await app.fixes()).length, 8);
  const { name, text } = await app.exportFixes();
  save(name, text);
  const done = runIn(dir, 'library', path.join(dir, name));
  assert.match(done.said, /엑셀에 넣음 8, 이미 있음 0, 넣지 않음 0/, done.said);
  await bring();
  assert.deepEqual(await seen(), before);
  const { snapshot } = await app.loadSnapshot();
  assert.deepEqual([snapshot.marks, snapshot.flags.filter((x) => x.fix)], [[], []]);
  assert.deepEqual(await app.fixes(), [], '원본에서 뺀 문장의 제외도 다시 내보내지 않는다');
  assert.ok((await app.library.entries([taxi.id]))[0]!.tags.includes('tw:other'));
  rmSync(dir, { recursive: true });
});

// ── 지어낸 책 ────────────────────────────────
const LINES = [['你買什麼？', 'Nǐ mǎi shénme?', '뭐 사요?'], ['我買雨傘。', 'Wǒ mǎi yǔsǎn.', '우산 사요.'], ['外面下雨嗎？', 'Wàimiàn xiàyǔ ma?', '밖에 비 와요?'], ['對，下雨了。', 'Duì, xiàyǔ le.', '네, 비가 와요.']];
const WORDS: [string, string, string, string, string][] = [['外面', 'wàimiàn', '밖', 'outside', 'N'], ['下雨', 'xiàyǔ', '비가 오다', 'to rain', 'V-sep'], ['雨傘', 'yǔsǎn', '우산', 'umbrella', 'N'], ['帽子', 'màozi', '모자', 'hat', 'N']];
const example = (id: string, targetText: string, translationKo: string) => ({ targetText, translationKo, sourceTypes: ['BOKGrammarExample'], sourceRefs: [{ id }], lessons: ['BOK1-L01'] });
const SEED = {
  vocabulary: WORDS.map(([zi, Pinyin, Meaning_KO, Meaning_EN, POS]) => ({ Traditional_CH: zi, Pinyin, Meaning_KO, Meaning_EN, POS, tags: ['BOK'], 비고: `지어낸 책1 L1; PDF p.3; English: ${Meaning_EN}` })),
  grammar: [],
  examples: [
    ...LINES.map(([targetText, pinyin, translationKo], i) => ({ targetText, pinyin, translationKo, sourceTypes: ['BOKDialogue'], sourceRefs: [{ id: `BOK1-L01-D1-0${i + 1}` }], lessons: ['BOK1-L01'] })),
    example('BOK1-L01-G01-E01', '你買帽子嗎？', '모자 사요?'), example('BOK1-L01-G01-E02', '外面有雨傘嗎？', '밖에 우산이 있어요?'), example('BOK1-L01-G01-E03', '你買雨傘嗎？', '우산 사요?'),
  ],
};
const JUDGED = `# 지어낸 책
[자료]
책 | 지어낸 책 | BOK
대화와 단어표 | content/seed.json
내보낼 파일 | talks-zh.packs.json | 지어낸 대화
병음이 교재의 것인 권 | 1
이름인 뜻 | 사람 이름

[BOK1-L01-D1]
조각 | 1-4 | 我買雨傘 | 비 오는 날의 가게
사람 | 店員 | 점원 | 1 3 | 묻는 사람
사람 | 客人 | 손님 | 2 4 | 사는 사람
`;

const MORE = `
[단어]
你:o1
我:o1
什麼:o1
買:t1 | mǎi | 사다 | V
嗎:t1 | ma | 문장을 물음으로 바꿈 | Ptc
對:t1 | duì | 맞다 | Vs
了:t1 | le | 벌써 달라짐 | Ptc
有:t1 | yǒu | 있다 | V

[문형]
…嗎:t1 | … ma | …하니? | BOK1-L01-G01
`;

test('교재: 정하지 않은 것이 있으면 물음만 내고, 정하면 묶음과 등록부를 만든다', () => {
  put('content/seed.json', JSON.stringify(SEED));
  put('textbook/판단.txt', JUDGED);
  const before = offered();
  const asked = run('textbook');
  assert.equal(asked.status, 2, asked.said);
  assert.match(asked.said, /정할 것 7\n- 단어 你 .*내장 대화의 뜻과 견줄 것: zh:你:o1/);
  assert.deepEqual([offered(), existsSync(path.join(root, 'textbook/등록부.json'))], [before, false]);

  put('textbook/판단.txt', JUDGED + MORE);
  const made = run('textbook');
  assert.equal(made.status, 0, made.said);
  const first = offered();
  const { packs } = JSON.parse(first['talks-zh.packs.json']!.toString());
  assert.deepEqual(packs.map((p: { id: string; rev: number; title: string; source: unknown }) => [p.id, p.rev, p.title, p.source]), [['zh.d.bok1-0111', 1, '我買雨傘', { type: 'textbook', name: '교재 1권 1과', private: true }]]);
  assert.deepEqual(packs[0].lines[2].seg, ['外面', '下雨', '嗎', '？']);
  assert.deepEqual(packs[0].lines[2].read, ['wàimiàn', 'xiàyǔ', 'ma', '']);
  assert.ok(packs[0].tryouts.length > 0);
  assert.deepEqual(index().files.map((f) => [f.name, f.title, f.count, f.name.startsWith('talks') ? f.madeAt : '']), [['talks-zh.packs.json', '지어낸 대화', 1, today], ['words-en.cemslib', '영어 낱말', 3, ''], ['words-zh.cemslib', '중국어 낱말', 3, '']]);

  // 다시 돌리면 그대로이고, 고치면 그 묶음의 버전만 오른다
  const registry = readFileSync(path.join(root, 'textbook/등록부.json'));
  assert.equal(run('textbook').status, 0);
  assert.deepEqual([offered(), readFileSync(path.join(root, 'textbook/등록부.json'))], [first, registry]);
  put('textbook/판단.txt', JUDGED.replace('비 오는 날의 가게', '우산 사기') + MORE);
  assert.match(run('textbook').said, /버전을 올린 것 1\n- zh\.d\.bok1-0111/);
  assert.equal(JSON.parse(offered()['talks-zh.packs.json']!.toString()).packs[0].rev, 2);
});

test('교재: 이미 내보낸 ID가 대화에서 없어지면 멈추고 묻는다. 어느 ID로 바뀌었는지 적어야 만든다', () => {
  const [judged, registry] = ['판단.txt', '등록부.json'].map((name) => readFileSync(path.join(root, 'textbook', name), 'utf8')) as [string, string];
  const before = offered();
  const files = () => [offered(), readFileSync(path.join(root, 'textbook/등록부.json'), 'utf8')];
  const other = judged.replace('對:t1 | duì | 맞다', '對:t2 | duì | 그렇다(대답)');
  put('textbook/판단.txt', other);
  const asked = run('textbook');
  assert.equal(asked.status, 2, asked.said);
  assert.match(asked.said, /^정할 것 1\n- zh\.d\.bok1-0111에서 對:t1\(맞다\)이 없어짐.*\[바뀐 ID\]에 기재: zh\.d\.bok1-0111 \| 對:t1 \| 對:t2 \| 까닭$/m);
  assert.deepEqual(files(), [before, registry], '아무 파일도 쓰지 않는다');
  // 그 대화에 없는 새 ID, 까닭 없는 줄
  const says = (line: string) => { put('textbook/판단.txt', `${other}\n[바뀐 ID]\n${line}\n`); return run('textbook'); };
  const wrong = says('zh.d.bok1-0111 | 對:t1 | 對:t3 | 뜻을 바로잡음');
  assert.deepEqual([wrong.status, files()], [2, [before, registry]]);
  assert.match(wrong.said, /새 ID 對:t3이 그 대화에 없음/);
  const bare = says('zh.d.bok1-0111 | 對:t1 | 對:t2');
  assert.deepEqual([bare.status, files()], [1, [before, registry]]);
  assert.match(bare.said, /까닭/);
  const made = says('zh.d.bok1-0111 | 對:t1 | 對:t2 | 뜻을 바로잡음');
  assert.equal(made.status, 0, made.said);
  const ids = () => JSON.parse(offered()['talks-zh.packs.json']!.toString()).packs[0].items.map((i: { id: string }) => i.id);
  assert.deepEqual([ids().includes('zh:對:t1'), ids().includes('zh:對:t2')], [false, true]);
  assert.ok(JSON.parse(readFileSync(path.join(root, 'textbook/등록부.json'), 'utf8')).items['zh:對:t1'], '등록부에는 남는다');
  assert.equal(run('textbook').status, 0, '적은 줄은 두어도 된다');

  // 대화가 통째로 없어져도 묻는다
  put('textbook/판단.txt', other.replace(/\[BOK1-L01-D1\][\s\S]*?\n\n/, ''));
  assert.match(run('textbook').said, /^- 대화 zh\.d\.bok1-0111이 없어짐/m);

  // 비공개 저장소에서는 커밋한 것이 내보낸 것이다: 커밋하기 전에 고쳐 가며 만드는 동안에는 묻지 않는다
  const git = (...args: string[]) => assert.equal(spawnSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args]).status, 0, args[0]);
  put('textbook/판단.txt', judged);
  git('init', '-q');
  git('add', 'textbook');
  git('commit', '-qm', 'x');
  assert.equal(run('textbook').status, 0, '커밋된 대화가 없으면 물을 것이 없다');
  git('add', DIR);
  git('commit', '-qm', 'y');
  put('textbook/판단.txt', other);
  assert.equal(run('textbook').status, 2);
  rmSync(path.join(root, '.git'), { recursive: true });
  // 뒤의 시험을 위해 되돌린다
  put('textbook/등록부.json', registry);
  put('textbook/판단.txt', judged);
  for (const [name, bytes] of Object.entries(before)) put(`${DIR}/${name}`, bytes);
  assert.equal(run('textbook').status, 0);
  assert.deepEqual(files(), [before, registry]);
});

test('도구가 놓은 폴더를 앱이 바로 받는다', async () => {
  const github = await startGithub(offered());
  try {
    const app = openApp(newDevice());
    await app.loadSnapshot();
    await app.secrets.set('github', KEY);
    const feed = createFeed({ source: githubFeed({ api: github.api }), store: app });
    const place = { repo: REPO, dir: DIR };
    const list = await feed.look(place);
    assert.ok(list.ok);
    assert.deepEqual(list.feed.index, index());
    for (const file of list.feed.files!) assert.equal((await feed.receive(place, file)).ok, true, file.name);
    const { snapshot } = await app.loadSnapshot();
    assert.deepEqual([snapshot.uploads!.map((u) => [u.name, u.stored]).sort(), snapshot.packs.some((p) => p.id === 'zh.d.bok1-0111'), Object.keys(snapshot.settings.feed!.got).length], [[['시험 낱말', 3], ['시험 단어', 3]], true, 3]);
  } finally { await github.close(); }
});

test('목록: 폴더에서 지운 파일은 다음에 만들 때 빠진다. 이름은 영문이어야 한다', () => {
  rmSync(path.join(root, DIR, 'talks-zh.packs.json'));
  assert.equal(run('library').status, 0);
  assert.deepEqual(index().files.map((f) => f.name), ['words-en.cemslib', 'words-zh.cemslib']);
  assert.equal(run('textbook').status, 0);
});

test('내보낼 이름이 틀리거나 비어 있으면 첫 파일을 쓰기 전에, 무엇을 고칠지 한 줄로 말한다', () => {
  const before = offered();
  const [one, two] = SETTINGS.books;
  // 첫째는 옳은 새 이름, 둘째가 틀림: 첫째도 쓰지 않아야 한다
  const books: [object[], RegExp][] = [
    [[{ ...one, out: 'words-en2.cemslib' }, { ...two, out: '낱말.cemslib' }], /^설정\.json의 books '낱말\.cemslib': 앱이 받는 이름은 영문 소문자, 숫자, -이고 끝은 \.cemslib$/m],
    [[{ ...one, out: 'words-en2.cemslib' }, { ...two, title: ' ' }], /^설정\.json의 books 'words-zh\.cemslib': 앱의 목록에 보일 이름이 비어 있음$/m],
    [[{ ...one, out: 'words-en2.cemslib' }, { ...two, out: undefined }], /^설정\.json의 books '': 앱이 받는 이름은/m],
    [[{ ...one, out: 'words-zh.cemslib' }, two!], /^설정\.json의 books 'words-zh\.cemslib': 같은 이름이 둘$/m],
  ];
  const isPlain = ({ status, said }: ReturnType<typeof run>, why: RegExp) => { assert.equal(status, 1, said); assert.match(said, why); assert.doesNotMatch(said, /\n\s+at /, '도구의 안쪽이 아니라 고칠 곳만'); assert.deepEqual(offered(), before); };
  for (const [change, why] of books) {
    put('library/설정.json', JSON.stringify({ ...SETTINGS, books: change }));
    isPlain(run('library'), why);
  }
  const at = JUDGED.split('\n').findIndex((l) => l.startsWith('내보낼 파일')) + 1;
  for (const [line, why] of [['내보낼 파일 | talks-zh.packs.json', "'talks-zh.packs.json': 앱의 목록에 보일 이름이 비어 있음"], ['내보낼 파일 | 대화.json | 지어낸 대화', "'대화.json': 앱이 받는 이름은 영문 소문자, 숫자, -이고 끝은 .packs.json"]] as const) {
    put('textbook/판단.txt', JUDGED.replace(/^내보낼 파일.*$/m, line) + MORE);
    isPlain(run('textbook'), new RegExp(`^판단\\.txt ${at}줄: ${why.replaceAll('.', '\\.')}$`, 'm'));
  }
});
