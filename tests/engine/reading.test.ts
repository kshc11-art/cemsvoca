// 내 글 읽기의 규칙(0.4.0). 글은 이 시험을 위해 새로 지은 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { DictEntry, LibEntry, Snapshot } from '../../src/engine/index.ts';
import { tagsOf } from '../../src/engine/index.ts';
import { TEXT, applyFound, chunkLines, countWords, cutsOf, findInText, lemmaKeys, lookup, lookupKeys, phraseKeys, phraseKeysOf, planText, sentencesOf } from '../../src/engine/reading.ts';
import { at, world } from './helpers.ts';

const DAY = 24_000;
const SAMPLE = `When the bakery on Mill Street changed hands last spring, most of the neighbors took it for granted that the new owner, a quiet man who had spent twenty years fixing ship engines, would give up within a month. He did not.

He got up at three every morning, burned the first few batches, and kept at it. Mr. Hale, who ran the U.S. post office next door, said "It smells better every week." By autumn the line outside his door ran around the corner, and nobody remembered ever having doubted him.`;

const empty = (): Snapshot => world([]).s;
const phrase = (lemma: string, ko: string, o: Partial<LibEntry> = {}): LibEntry => {
  const e: LibEntry = { id: `en:${lemma}:up1`, rev: 1, lang: 'en', kind: 'expr', lemma, key: lemma, ko, attrs: {}, ex: [{ text: `They did ${lemma} again before the long winter came.` }], tags: [], upload: 'u', n: 0, ...o };
  return { ...e, tags: tagsOf(e) };
};

test('문장 나누기: 약어와 머리글자에서 끊지 않고 따옴표 뒤에서 끊는다', () => {
  assert.deepEqual(sentencesOf('Mr. Hale ran the U.S. post office. He said "It works." Then J. K. left at 3 p.m. and came back.'), [
    'Mr. Hale ran the U.S. post office.', 'He said "It works."', 'Then J. K. left at 3 p.m. and came back.',
  ]);
  assert.deepEqual(sentencesOf('Why not? Because it rained... A lot!'), ['Why not?', 'Because it rained...', 'A lot!']);
});

test('글 넣기: 문단과 문장으로 나뉘고 줄을 이으면 원문과 같다', () => {
  const plan = planText(SAMPLE, '', empty(), at(DAY));
  assert.equal(plan.problem, undefined);
  assert.equal(plan.packs.length, 1);
  const p = plan.packs[0]!;
  assert.deepEqual([p.kind, p.lang, p.draft, p.source.type, p.source.private, p.coverage], ['reading', 'en', true, 'pasted', true, 'selected']);
  assert.deepEqual(p.lines.map((l) => l.para), [1, 1, 2, 2, 2]);
  const joined = [1, 2].map((n) => p.lines.filter((l) => l.para === n).map((l) => l.text).join(' ')).join('\n\n');
  assert.equal(joined, SAMPLE);
  assert.equal(plan.words, countWords(SAMPLE));
  assert.ok(p.title.startsWith('When the bakery on Mill Street'));
  assert.equal(planText(SAMPLE, ' 빵집 ', empty(), at(DAY)).packs[0]!.title, '빵집');
});

test('글 넣기: 601단어는 두 편, 한 문단이 길면 문장 경계에서, 줄바꿈으로 꺾인 문단은 이어 붙인다', () => {
  const para = (n: number, tag: string) => Array.from({ length: n / 10 }, (_, i) => `The ${tag} river ran past nine old houses number ${i}.`).join(' ');
  const two = planText(`${para(300, 'green')}\n\n${para(300, 'blue')}\n\nOne more.`, '강', empty(), at(DAY));
  assert.deepEqual(two.packs.map((p) => p.lines.reduce((n, l) => n + countWords(l.text), 0)), [600, 2]);
  assert.deepEqual(two.packs.map((p) => p.title), ['강 (1/2)', '강 (2/2)']);
  assert.notEqual(two.packs[0]!.id, two.packs[1]!.id);
  const long = planText(para(900, 'grey'), '', empty(), at(DAY));
  assert.deepEqual(long.packs.map((p) => p.lines.reduce((n, l) => n + countWords(l.text), 0)), [600, 300]);
  const wrapped = planText('The river ran past nine old\nstone houses and a mill. It was\nquiet there every single day of that year.\n\nNobody came again.', '', empty(), at(DAY));
  assert.deepEqual(wrapped.packs[0]!.lines.map((l) => [l.para, l.text]), [[1, 'The river ran past nine old stone houses and a mill.'], [1, 'It was quiet there every single day of that year.'], [2, 'Nobody came again.']]);
});

test('글 넣기: 빈 글, 짧은 글, 영어가 아닌 글, 너무 긴 글은 받지 않는다', () => {
  const s = empty();
  assert.equal(planText('  \n ', '', s, at(DAY)).problem, 'empty');
  assert.equal(planText('Too short to read.', '', s, at(DAY)).problem, 'short');
  assert.equal(planText('이것은 한국어로 쓴 글이다. '.repeat(20), '', s, at(DAY)).problem, 'not-english');
  assert.equal(planText('word '.repeat(TEXT.maxWords + 1), '', s, at(DAY)).problem, 'long');
});

test('기본형 찾기: 규칙 활용의 꼬리와 불규칙 목록', () => {
  const has = (word: string, lemma: string) => assert.ok(lemmaKeys('en', word).includes(lemma), `${word} → ${lemma}: ${lemmaKeys('en', word)}`);
  for (const [w, l] of [['batches', 'batch'], ['engines', 'engine'], ['changed', 'change'], ['burned', 'burn'], ['stopped', 'stop'], ['fixing', 'fix'], ['making', 'make'], ['running', 'run'],
    ['studies', 'study'], ['carried', 'carry'], ['happier', 'happy'], ['biggest', 'big'], ['quietly', 'quiet'], ['happily', 'happy'], ["owner's", 'owner'], ['Neighbors', 'neighbor'], ['ties', 'tie']]) has(w!, l!);
  for (const [w, l] of [['took', 'take'], ['kept', 'keep'], ['ran', 'run'], ['spent', 'spend'], ['got', 'get'], ['children', 'child'], ['better', 'good'], ['was', 'be'], ['criteria', 'criterion']]) has(w!, l!);
  assert.equal(lemmaKeys('en', 'took')[0], 'take', '불규칙이 먼저');
  assert.equal(lemmaKeys('en', 'batch')[0], 'batch', '꼴 그대로가 꼬리를 뗀 것보다 먼저');
  assert.deepEqual(lemmaKeys('zh-TW', '還是'), ['還是']);
});

test('표현의 열쇠: 이은 말은 첫 단어와 끝 단어의 활용을 허용하고, 떨어진 구동사는 사이 세 단어까지', () => {
  const text = 'She took it for granted and gave the whole idea up at once.';
  const keys = (word: string) => phraseKeys('en', text, text.indexOf(word));
  assert.ok(keys('granted').some((k) => k.key === 'take it for granted'));
  assert.ok(keys('took').some((k) => k.key === 'take it for granted'));
  const sep = keys('gave').find((k) => k.key === 'give up')!;
  assert.deepEqual(sep.r.map(([a, b]) => text.slice(a, b)), ['gave', 'up']);
  assert.ok(keys('up').some((k) => k.key === 'give up'));
  assert.ok(!phraseKeys('en', 'He gave one two three four up.', 3).some((k) => k.key === 'give up'), '사이가 네 단어면 아니다');
  assert.ok(keys('granted')[0]!.key.split(' ').length >= keys('granted').at(-1)!.key.split(' ').length, '긴 것부터');
  assert.ok(phraseKeysOf(planText(SAMPLE, '', empty(), at(DAY)).packs[0]!).includes('change hands'));
});

test('글에서 찾기: 자료실의 표현에 밑줄, 긴 표현이 이기고, 이미 만난 단어도 걸린다', () => {
  const s = empty();
  const pack = planText(SAMPLE, '', s, at(DAY)).packs[0]!;
  const lib = [phrase('change hands', '주인이 바뀌다'), phrase('take it for granted', '당연하게 여기다'), phrase('give up', '그만두다'), phrase('take it', '받아들이다'), phrase('keep at it', '계속하다')];
  const found = findInText(pack, s, lib);
  const shown = found.map((f) => [f.line, f.entry!.key, f.r.map(([a, b]) => pack.lines.find((l) => l.id === f.line)!.text.slice(a, b)).join(' … ')]);
  assert.deepEqual(shown, [['L1', 'change hands', 'changed hands'], ['L1', 'take it for granted', 'took it for granted'], ['L1', 'give up', 'give up'], ['L3', 'keep at it', 'kept at it']]);
  const next = applyFound(pack, found, s, '내 자료');
  assert.deepEqual(next.items.map((it) => [it.id, it.kind, it.by]), [['en:change hands:up1', 'expr', 'library'], ['en:take it for granted:up1', 'expr', 'library'], ['en:give up:up1', 'expr', 'library'], ['en:keep at it:up1', 'expr', 'library']]);
  assert.equal(next.lines[0]!.spans.length, 3);
  assert.equal(next.variants!.length, 4);
  assert.deepEqual(pack.lines[0]!.spans, [], '넘겨받은 묶음은 그대로');
  // 전에 만난 단어(다른 글에서 뜻을 선택한 것)는 새 글에서도 걸린다
  const met: Snapshot = { ...s, items: [{ id: 'en:batch:d1', rev: 1, kind: 'word', lemma: 'batch', ko: '한 판', by: 'dict', lang: 'en' }] };
  assert.deepEqual(findInText(pack, met, []).map((f) => [f.line, f.itemId]), [['L3', 'en:batch:d1']]);
});

const DICT: DictEntry[] = [
  { key: 'batch', ko: ['한 묶음', '한 판'] }, { key: 'quiet', ko: ['조용한'] }, { key: 'quietly', ko: [], base: 'quiet' },
  { key: 'run', ko: ['달리다', '운영하다', '흐르다', '출마하다'] }, { key: 'give up', ko: ['포기하다'] },
];

test('뜻 찾기: 내 것, 자료실, 사전, 바탕말의 순서. 표현이 단어보다 먼저, 세 개까지', () => {
  const s = empty();
  const lib = [phrase('give up', '그만두다'), { ...phrase('give', '주다'), id: 'en:give:uw1', kind: 'word' as const }];
  const pack = applyFound(planText(SAMPLE, '', s, at(DAY)).packs[0]!, findInText(planText(SAMPLE, '', s, at(DAY)).packs[0]!, s, lib), s);
  const text = pack.lines[0]!.text;
  const give = lookup(pack, 0, text.indexOf('give up'), s, lib, DICT);
  assert.deepEqual(give.senses.map((x) => [x.from, x.lemma, x.ko, x.kind]), [['mine', 'give up', '그만두다', 'expr'], ['library', 'give', '주다', 'word'], ['dict', 'give up', '포기하다', 'expr']]);
  assert.equal(give.senses[0]!.itemId, 'en:give up:up1');
  const ran = lookup(pack, 4, pack.lines[4]!.text.indexOf('ran'), s, [], DICT);
  assert.deepEqual([ran.senses.map((x) => x.ko), ran.more.map((x) => x.ko)], [['달리다', '운영하다', '흐르다'], ['출마하다']]);
  assert.deepEqual(ran.senses.map((x) => x.from), ['dict', 'dict', 'dict']);
  const q = planText('He spoke quietly about the old harbour and the many people who had worked there for most of their long lives.', '', s, at(DAY)).packs[0]!;
  assert.deepEqual(lookup(q, 0, q.lines[0]!.text.indexOf('quietly'), s, [], DICT).senses.map((x) => [x.from, x.lemma, x.ko]), [['dict-base', 'quiet', '조용한']]);
  // 전에 선택한 뜻이 자료실과 사전보다 먼저
  const met: Snapshot = { ...s, items: [{ id: 'en:run:d1', rev: 1, kind: 'word', lemma: 'run', ko: '흐르다', by: 'dict', lang: 'en' }] };
  assert.deepEqual(lookup(pack, 4, pack.lines[4]!.text.indexOf('ran'), met, [], DICT).senses.map((x) => [x.from, x.ko]), [['mine', '흐르다'], ['dict', '달리다'], ['dict', '운영하다']]);
  assert.deepEqual(lookup(pack, 0, text.indexOf(','), s, [], DICT).senses, [], '낱말이 아닌 자리');
  assert.ok(lookupKeys(pack, 0, text.indexOf('spent'))!.keys.includes('spend'));
});

test('끊어 읽기: 20단어 이상인 문장만, 쉼표와 접속사와 관계사 앞에서, 덩어리는 3단어 이상', () => {
  const text = planText(SAMPLE, '', empty(), at(DAY)).packs[0]!.lines[0]!.text;
  const cuts = cutsOf('en', text);
  const chunks = [0, ...cuts].map((from, i, all) => text.slice(from, all[i + 1] ?? text.length).trim());
  assert.deepEqual(chunks, [
    'When the bakery on Mill Street changed hands last spring,', 'most of the neighbors took it for granted', 'that the new owner,',
    'a quiet man', 'who had spent twenty years fixing ship engines,', 'would give up within a month.',
  ]);
  assert.deepEqual(cutsOf('en', 'He got up at three every morning, burned the first few batches, and kept at it.'), [], '16단어는 끊지 않는다');
  assert.ok(chunks.every((c) => countWords(c) >= TEXT.chunkMin));
});

test('끊어 읽을 문장: 뜻을 연 곳이 있는 것부터 긴 순서로 3개까지', () => {
  const long = (tag: string, n: number) => `The ${tag} owner said that ${Array.from({ length: n }, (_, i) => `word${String.fromCharCode(97 + i)}`).join(' ')}, and then everyone went home because it was late.`;
  const pack = planText([long('first', 10), 'Short one here.', long('second', 14), long('third', 12), long('fourth', 16)].join(' '), '', empty(), at(DAY)).packs[0]!;
  assert.deepEqual(chunkLines(pack, new Set()), [2, 3, 4]);
  pack.lines[0]!.spans.push({ item: 'x', r: [[4, 9]] });
  assert.deepEqual(chunkLines(pack, new Set(['x'])), [0, 2, 4]);
});
