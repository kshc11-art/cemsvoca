import test from 'node:test';
import assert from 'node:assert/strict';
import type { Known, LibFile, Table } from '../../src/engine/index.ts';
import { matchTags, tagsOf } from '../../src/engine/libkeys.ts';
import { checkLibFile, columnName, planUpload, recognize } from '../../src/engine/upload.ts';

const HEAD21 = ['Word', 'POS', 'Meaning1_EN', 'Meaning1_KO', 'Synonyms', 'Antonyms_EN', 'Antonyms_KO', 'L1', 'L2', 'Formality', 'Currency', 'Medium', 'Style_Tags', 'CEFR', 'Frequency', 'Priority', 'TOEFL_Rel', 'Example1', 'Example2', 'Key_Collocation', 'Common_Error'];
const HEAD19 = ['Phrasal_Verb', 'Base_Verb', 'Particle', 'Meaning1_EN', 'Meaning1_KO', 'Transparency', 'Category', 'Formality', 'Currency', 'Medium', 'Style_Tags', 'Formal_Equivalent', 'Separable', 'CEFR', 'Frequency', 'Priority', 'Example1', 'Example2', 'Common_Error'];
const HEAD17 = ['Expression', 'L1', 'L2', 'L3', 'Function', 'Meaning_KO', 'Formality', 'Currency', 'Medium', 'Style_Tags', 'Example1', 'Example2', 'Similar_Expr', 'Common_Error', 'CEFR', 'Frequency', 'Priority'];
const ZH = ['Traditional_CH(CHT)', 'Simplified_CH(CHS)', 'Pinyin', 'Meaning_KO', 'POS', 'Measure_CHT(명사일 경우)', 'Example_CHT', 'Example_KO', 'Synonym_CHT (콤마로 구분)', 'HSK', 'Register', '비고'];

const word = (w: string, ko: string, ex1 = '', ex2 = '', more: Partial<Record<string, string>> = {}): string[] =>
  HEAD21.map((h) => ({ Word: w, Meaning1_KO: ko, Example1: ex1, Example2: ex2, ...more } as Record<string, string>)[h] ?? '');
const opts = (known: Record<string, Known> = {}) => ({ lang: 'en' as const, name: 'words.xlsx', bytes: 10, sha256: 'x', at: 1, known });
const sheet = (rows: string[][], name = 'Vocabulary'): Table[] => [{ name, rows: [['어휘 제목'], HEAD21, ...rows] }];
const plan = (rows: string[][], known: Record<string, Known> = {}) => {
  const t = sheet(rows);
  return planUpload(recognize(t), t, opts(known));
};

test('열 이름: 괄호 앞까지, 공백과 밑줄 없이, 소문자', () => {
  assert.equal(columnName('Measure_CHT(명사일 경우)'), 'measurecht');
  assert.equal(columnName(' Meaning1 KO '), 'meaning1ko');
});

test('머리글이 둘째 줄인 시트, 옛 올리기 형식의 21·19·17열, 자료가 아닌 시트', () => {
  const tables: Table[] = [
    { name: 'Vocabulary', rows: [['제목'], HEAD21, word('apple', '사과')] },
    { name: 'Phrasal_Verbs', rows: [HEAD19] },
    { name: 'Expressions', rows: [HEAD17] },
    { name: 'Dashboard', rows: [['진도판', '', ''], ['Word', '수']] },
    { name: 'Lists', rows: [['POS', 'L1', 'CEFR', 'Frequency']] },
    { name: 'Chinese', rows: [ZH] },
  ];
  const r = recognize(tables);
  assert.deepEqual(r.map((x) => [x.kind, x.headerRow]), [['word', 1], ['phrase', 0], ['phrase', 0], ['skip', 0], ['skip', 0], ['zh', 0]]);
  for (const x of r.slice(0, 3)) assert.ok(x.cols.every((c) => c.to !== 'ignore'), `${x.sheet}: 모든 열이 배정됨`);
  assert.deepEqual(r[5]!.cols.find((c) => c.name.startsWith('Measure')), { name: 'Measure_CHT(명사일 경우)', to: 'extra', key: 'measure' });
  assert.equal(r[0]!.cols.filter((c) => c.to === 'lemma').length, 1);
});

test('옛 학습 기록 열은 들이지 않는다', () => {
  const t: Table[] = [{ name: 'V', rows: [[...HEAD21, 'stability', 'nextReview', 'reviewCount'], [...word('apple', '사과', 'She ate an apple after lunch.'), '12.5', '2026-01-01', '7']] }];
  const r = recognize(t);
  assert.deepEqual(r[0]!.cols.slice(-3).map((c) => c.to), ['ignore', 'ignore', 'ignore']);
  const e = planUpload(r, t, opts()).entries[0]!;
  assert.ok(!JSON.stringify(e).includes('12.5'));
});

test('틀 문장: 같은 틀이 3행이면 셋 다 빠지고 2행이면 남는다', () => {
  const p = plan([
    word('apple', '사과', 'The apple is essential to the whole plan.'),
    word('bridge', '다리', 'The bridge is essential to the whole plan.'),
    word('cloud', '구름', 'The cloud is essential to the whole plan.'),
    word('door', '문', 'We painted the door a bright green.'),
    word('egg', '달걀', 'We painted the egg a bright green.'),
  ]);
  const kinds = (row: number) => p.problems.filter((x) => x.row === row).map((x) => x.kind);
  assert.deepEqual([kinds(3), kinds(4), kinds(5), kinds(6), kinds(7)], [['frame-example'], ['frame-example'], ['frame-example'], [], []]);
  assert.deepEqual(p.entries.map((e) => e.ex.length), [0, 0, 0, 1, 1]);
  assert.deepEqual(p.entries.map((e) => e.tags.includes('use:deck')), [false, false, false, true, true]);
  assert.equal(p.counts.deckable, 2);
});

test('자리 표시, 조각, 기본형 없는 예문은 빠지고 쓸 예문이 없으면 덱에 들지 않는다', () => {
  const p = plan([
    word('apple', '사과', 'TEMPLATE for apple goes right here.', 'Red apple.'),
    word('pear', '배', 'She ate an apple after lunch.'),
    word('plum', '자두'),
    word('fig', '무화과', 'A ripe fig fell from the old tree.', 'Fig jam.'),
  ]);
  const kinds = (row: number) => p.problems.filter((x) => x.row === row).map((x) => x.kind).sort();
  assert.deepEqual(kinds(3), ['fragment-example', 'placeholder-example']);
  assert.deepEqual(kinds(4), ['example-without-word']);
  assert.deepEqual(kinds(5), ['no-example']);
  assert.deepEqual(kinds(6), ['fragment-example']);
  assert.deepEqual(p.entries.map((e) => e.ex.length), [0, 0, 0, 1]);
  assert.equal(p.counts.deckable, 1);
  assert.equal(p.counts.added, 4);
});

test('빈 속성 칸에 기본값을 넣지 않고 모든 속성은 추정으로 들어온다', () => {
  const p = plan([word('apple', '사과', 'She ate an apple after lunch.', '', { CEFR: 'A1', Style_Tags: 'Academic, Legal' }), word('pear', '배')]);
  assert.deepEqual(p.entries[0]!.attrs, { cefr: 'A1', style: 'Academic|Legal' });
  assert.deepEqual(p.entries[1]!.attrs, {});
  assert.equal(p.entries[0]!.by, undefined);
  assert.ok(Object.values(p.upload.sheets[0]!.cols).every((c) => c.by === 'guess'));
  assert.ok(p.entries[0]!.tags.includes('cefr:A1') && !p.entries[0]!.tags.includes('cefr!:A1'));
  assert.ok(p.entries[0]!.tags.includes('style:Legal') && p.entries[0]!.tags.includes('sheet:word'));
});

test('같은 낱말 두 행은 뜻 번호 1, 2. 같은 뜻의 되풀이와 뜻·기본형 없는 행, 오류 값은 들이지 않는다', () => {
  const p = plan([word('bank', '은행'), word('Bank', '둑'), word('bank', '은행'), word('', '뜻만'), word('pear', ''), word('#N/A', '오류'), word('x'.repeat(2001), '김')]);
  assert.deepEqual(p.entries.map((e) => e.id), ['en:bank:uw1', 'en:bank:uw2']);
  assert.equal(p.entries[1]!.sense, 2);
  assert.deepEqual(p.problems.filter((x) => x.kind !== 'no-example').map((x) => x.kind), ['duplicate-key', 'no-lemma', 'no-meaning', 'error-value', 'too-long']);
  assert.deepEqual(p.counts, { rows: 7, added: 2, changed: 0, same: 0, skipped: 5, deckable: 0 });
});

test('구동사 시트와 표현 시트의 같은 표현은 한 갈래에서 뜻 번호가 이어진다', () => {
  const pv = HEAD19.map((h) => ({ Phrasal_Verb: 'give up', Meaning1_KO: '포기하다' } as Record<string, string>)[h] ?? '');
  const ex = HEAD17.map((h) => ({ Expression: 'Give  up', Meaning_KO: '그만두다' } as Record<string, string>)[h] ?? '');
  const t: Table[] = [{ name: 'P', rows: [HEAD19, pv] }, { name: 'E', rows: [HEAD17, ex] }];
  assert.deepEqual(planUpload(recognize(t), t, opts()).entries.map((e) => [e.id, e.kind]), [['en:give up:up1', 'expr'], ['en:give up:up2', 'expr']]);
});

test('다시 올리기: 같은 내용은 그대로, 바뀐 뜻은 rev + 1, 없어진 행은 removed, 정리본의 행은 건너뛴다', () => {
  const rows = [word('apple', '사과', 'She ate an apple after lunch.'), word('pear', '배')];
  const first = plan(rows);
  const known: Record<string, Known> = Object.fromEntries(first.entries.map((e) => [e.id, { rev: e.rev, clean: false, sum: e.sum, upload: e.upload }]));
  const again = plan(rows, known);
  assert.deepEqual(again.counts, { rows: 2, added: 0, changed: 0, same: 2, skipped: 0, deckable: 1 });
  assert.deepEqual(again.entries.map((e) => e.rev), [1, 1]);
  const edited = plan([word('apple', '사과, 능금', 'She ate an apple after lunch.')], known);
  assert.deepEqual([edited.counts.changed, edited.entries[0]!.rev, edited.removed], [1, 2, ['en:pear:uw1']]);
  const clean = plan(rows, { ...known, 'en:apple:uw1': { rev: 3, clean: true }, 'en:other:uw1': { rev: 1, clean: false, upload: 'up:en:else.xlsx' } });
  assert.deepEqual(clean.entries.map((e) => e.id), ['en:pear:uw1']);
  assert.deepEqual(clean.problems.map((x) => x.kind), ['in-clean', 'no-example']);
  assert.deepEqual(clean.removed, [], '다른 파일의 행과 정리본의 행은 없어진 것으로 세지 않는다');
});

test('중국어: 예문과 번역이 짝이고, 같은 글자라도 읽기가 다르면 다른 뜻 번호', () => {
  const row = (trad: string, pinyin: string, ko: string, ex = '', exKo = ''): string[] =>
    ZH.map((h) => ({ 'Traditional_CH(CHT)': trad, Pinyin: pinyin, Meaning_KO: ko, Example_CHT: ex, Example_KO: exKo, HSK: '2' } as Record<string, string>)[h] ?? '');
  const t: Table[] = [{ name: 'Chinese', rows: [ZH, row('還', 'hái', '아직', '他還沒有回家呢。', '그는 아직 집에 오지 않았다.'), row('還', 'huán', '돌려주다', '還書。', '책을 돌려주다.'), row('一石二鳥', 'yī shí èr niǎo', '일석이조')] }];
  const p = planUpload(recognize(t), t, { ...opts(), lang: 'zh-TW', region: 'CN' });
  assert.deepEqual(p.entries.map((e) => [e.id, e.kind, e.ex.length]), [['zh:還:uw1', 'word', 1], ['zh:還:uw2', 'word', 0], ['zh:一石二鳥:uw1', 'expr', 0]]);
  assert.deepEqual(p.entries[0]!.ex[0], { text: '他還沒有回家呢。', ko: '그는 아직 집에 오지 않았다.' });
  assert.equal(p.entries[0]!.read, 'hái');
  assert.equal(p.upload.region, 'CN');
  assert.deepEqual(p.problems.map((x) => x.kind), ['fragment-example', 'no-example']);
  assert.equal(planUpload(recognize(t), t, opts()).entries.length, 0, '영어로 올리면 중국어 시트는 들이지 않는다');
});

test('ID 열이 있으면 그 뜻 번호를 쓴다: 번호가 비어 있어도 있는 행과 겹치지 않고, ID 없는 새 줄은 남은 번호를 받는다', () => {
  const head = ['Traditional_CH\n(번체)', 'Pinyin', 'Meaning_KO\n(뜻)', 'Example_CHT', 'ID\n(바꾸지 않음)'];
  const t: Table[] = [{ name: 'Chinese', rows: [head,
    ['塊', 'kuài', '원', '這杯紅茶三十塊。', 'zh:塊:uw1'],
    ['塊', 'kuài', '새로 넣은 뜻', '請給我一塊蛋糕。', ''],
    ['塊', 'kuài', '덩이, 조각', '桌上有一塊蛋糕。', 'zh:塊:uw3'],
    ['糕', 'gāo', '떡', '這塊糕很好吃。', 'zh:塊:uw9']] }];
  const known = { 'zh:塊:uw1': { rev: 1, clean: true }, 'zh:塊:uw3': { rev: 1, clean: true } };
  const p = planUpload(recognize(t), t, { ...opts(known), lang: 'zh-TW' });
  assert.deepEqual(p.entries.map((e) => [e.id, e.ko]), [['zh:塊:uw2', '새로 넣은 뜻'], ['zh:糕:uw1', '떡']], '있는 두 행은 건너뛰고, 새 줄은 비어 있는 번호를 받고, 다른 단어의 ID는 믿지 않는다');
  assert.deepEqual(p.problems.map((x) => x.kind), ['in-clean', 'in-clean']);
});

test('ID 열: 구동사 시트의 줄이 단어로 합쳐져 있으면(uw) 그 ID를 그대로 쓴다', () => {
  const t: Table[] = [{ name: 'Phrasal_Verbs', rows: [['Phrasal_Verb', 'Meaning', 'Example1', 'ID'], ['figure out', '해결하다', 'We could not figure out the last question.', 'en:figure out:uw2']] }];
  const p = planUpload(recognize(t), t, opts({ 'en:figure out:uw2': { rev: 1, clean: true } }));
  assert.deepEqual([p.entries.length, p.problems.map((x) => x.kind)], [0, ['in-clean']]);
});

const file = (): LibFile => ({
  format: 'cems-lib-1', lang: 'en', name: '영어', madeAt: '2026-12-24', attrs: { cefr: { label: 'CEFR', values: ['A1', 'A2'] } },
  entries: [{ id: 'en:apple:uw1', rev: 1, lang: 'en', kind: 'word', lemma: 'apple', key: 'apple', ko: '사과', attrs: { cefr: 'A1' }, by: { cefr: 'source' }, ex: [{ text: 'She ate an apple after lunch.', ai: true }], tags: ['lang:en', 'kind:word', 'cefr:A1', 'cefr!:A1', 'use:deck'] }],
});

test('정리본 검사: 바른 파일은 통과하고 틀린 파일은 사유가 나온다', () => {
  assert.equal(checkLibFile(file()).ok, true);
  const extra = file();
  extra.entries[0]!.tags.push('sheet:word', 'tw:other');
  assert.equal(checkLibFile(extra).ok, true, '시트 종류와 대만 표시는 더할 수 있다');
  const listed = file();
  listed.attrs.cefr!.src = '공개 목록';
  delete listed.entries[0]!.by;
  assert.equal(checkLibFile(listed).ok, true, '값마다의 출처가 없으면 속성의 출처 이름이 있는 열은 확인된 값이다');
  const broken: [string, (f: any) => void][] = [
    ['format', (f) => { f.format = 'cems-lib-2'; }],
    ['lang', (f) => { f.lang = 'fr'; }],
    ['id 중복', (f) => { f.entries.push(structuredClone(f.entries[0])); }],
    ['ko 없음', (f) => { f.entries[0].ko = ''; }],
    ['by의 값', (f) => { f.entries[0].by.cefr = 'maybe'; }],
    ['태그', (f) => { f.entries[0].ko = '<b>사과</b>'; }],
    ['태그', (f) => { f.entries[0].ex[0].text = 'An <i>apple</i> a day keeps them away.'; }],
    ['use:deck', (f) => { f.entries[0].ex = []; }],
    ['kind', (f) => { f.entries[0].kind = 'idiom'; }],
    ['lang이 파일과 다름', (f) => { f.entries[0].lang = 'zh-TW'; }],
    ['모르는 토막', (f) => { f.entries[0].tags.push('level:easy'); }],
    ['토막 빠짐', (f) => { f.entries[0].tags = f.entries[0].tags.filter((t: string) => t !== 'cefr!:A1'); }],
    ['모르는 토막', (f) => { f.entries[0].by = {}; }],
    ['찾지 못함', (f) => { f.entries[0].ex[0].text = 'She bought three pears at the market.'; }],
    ['찾지 못함', (f) => { f.entries[0].ex[0].at = [3, 300]; }],
    ['seg', (f) => { Object.assign(f.entries[0].ex[0], { seg: ['An'], read: ['ān'] }); }],
  ];
  for (const [why, mutate] of broken) {
    const f = file();
    mutate(f);
    const r = checkLibFile(f);
    assert.ok(!r.ok && r.errors.some((e) => e.includes(why)), `${why}: ${r.ok ? '통과함' : r.errors.join(' / ')}`);
  }
  assert.equal(checkLibFile('글자').ok, false);
  // 활용된 표현은 찾아지고, 찾지 못하는 것은 자리를 주거나 쓰지 않는 예문으로 둔다
  const with_ = (ex: object) => { const f = file(); f.entries[0]!.ex = [{ ...f.entries[0]!.ex[0]!, ...ex }]; return checkLibFile(f).ok; };
  assert.equal(with_({ text: 'She peeled and ate it slowly.', at: [18, 20] }), true);
  assert.equal(with_({ text: '사과', bad: true }), false, 'use:deck 토막이 남아 있으면 거짓이다');
  const zh = (seg: string[], read: string[]) => {
    const ex = [{ text: '你帶雨傘了嗎？', seg, read }];
    const body = { id: 'zh:雨傘:uw1', rev: 1, lang: 'zh-TW' as const, kind: 'word' as const, lemma: '雨傘', key: '雨傘', read: 'yǔsǎn', ko: '우산', attrs: {}, ex };
    const r = checkLibFile({ format: 'cems-lib-1', lang: 'zh-TW', name: 'x', madeAt: '2027-01-01', attrs: {}, entries: [{ ...body, tags: tagsOf(body) }] });
    return r.ok ? 'ok' : r.errors.join();
  };
  assert.equal(zh(['你', '帶', '雨傘', '了', '嗎', '？'], ['nǐ', 'dài', 'yǔsǎn', 'le', 'ma', '']), 'ok');
  assert.match(zh(['你', '帶', '雨傘', '了', '嗎'], ['nǐ', 'dài', 'yǔsǎn', 'le', 'ma']), /seg를 이으면/);
  assert.match(zh(['你', '帶', '雨傘', '了', '嗎', '？'], ['nǐ', 'dài', '', 'le', 'ma', '']), /한자에는 병음/);
});

test('시트 종류: 기본형 열의 이름이 토막이 되고, 같은 종류의 정리본 행과 같은 덱 조건에 든다', () => {
  const kinds = { Word: ['word', 'word'], Phrasal_Verb: ['phrasalverb', 'expr'], Idiom: ['idiom', 'expr'], Collocation: ['collocation', 'expr'], Expression: ['expression', 'expr'], Form: ['pattern', 'pattern'] } as const;
  for (const [head, [name, kind]] of Object.entries(kinds)) {
    const t: Table[] = [{ name: 'S', rows: [[head, 'Meaning1_KO', 'Example1'], ['look after', '돌보다', 'They look after the garden every day.']] }];
    const row = planUpload(recognize(t), t, opts()).entries[0]!;
    const { upload: _u, n: _n, sum: _s, ...clean } = row;
    const checked = checkLibFile({ format: 'cems-lib-1', lang: 'en', name: '시험', madeAt: '2027-01-01', attrs: {}, entries: [clean] });
    assert.deepEqual(checked.ok ? [] : checked.errors, [], name);
    for (const q of [{ lang: 'en' as const, sheet: [name] }, { lang: 'en' as const, kind: [kind] }]) assert.ok(matchTags(row.tags, q), `${name} ${JSON.stringify(q)}`);
  }
});
