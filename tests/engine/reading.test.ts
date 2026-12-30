// 내 글 읽기의 규칙(0.4.0). 글은 이 시험을 위해 새로 지은 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Card, DayState, PartId, Changes, DictEntry, Drill, DrillState, LibEntry, Pack, ReadStep, Sense, Snapshot } from '../../src/engine/index.ts';
import { applyToDay, startPart, checkOf, deckOfDay, dispatch, homeSummary, makeDeck, markItem, promote, notebook, notebookCounts, readOf, removeText, restoreLost, setDeck, startDay, stepOf, tagsOf } from '../../src/engine/index.ts';
import { TEXT, applyFound, chunkLines, cutsOf, findInText, lookup, lookupKeys, planText, sentencesOf } from '../../src/engine/reading.ts';
import { countWords, lemmaKeys, phraseKeys, phraseKeysOf } from '../../src/engine/forms.ts';
import { ZH, ace, at, beginner, builtin, rng, runDay, save, world, steady } from './helpers.ts';
import { answerDrill, applyToPractice, backDrill, drillOf, holdItem, resumeItem, startDrill, adopt, cardKey, checkPack, dueOn, fixCsv, fixEntry, fixItem, fixLine, fixRows, memoryOf, refix, sentenceId, titleOf, unfix } from '../../src/engine/index.ts';
import { sameMeaning } from '../../src/engine/decks.ts';
import { emptyChanges } from '../../src/engine/plan.ts';
const NO_CHANGES = emptyChanges();
import { buildIndex } from '../../src/engine/sentences.ts';
import { buildReview } from '../../src/engine/review.ts';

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

test('기본형 찾기: 앞에 말이 붙은 불규칙 활용, -men, -ying, 수', () => {
  const has = (word: string, base: string) => assert.ok(lemmaKeys('en', word).includes(base), `${word} → ${base}: ${lemmaKeys('en', word).join()}`);
  for (const [word, base] of [['withheld', 'withhold'], ['underwent', 'undergo'], ['rebuilt', 'rebuild'], ['misled', 'mislead'], ['fishermen', 'fisherman'], ['lying', 'lie'], ['tying', 'tie'], ['beaten', 'beat'], ['proven', 'prove'], ['shown', 'show']] as const) has(word, base);
  assert.equal(countWords('It cost 12,000 won, about 3.5 percent more.'), 8);
});

test('표현의 열쇠: 이은 말은 첫 단어와 끝 단어의 활용을 허용하고, 떨어진 구동사는 사이 세 단어까지', () => {
  const text = 'She took it for granted and gave the whole idea up at once.';
  const keys = (word: string) => phraseKeys('en', text, text.indexOf(word));
  assert.ok(keys('granted').some((k) => k.key === 'take it for granted'));
  assert.ok(keys('took').some((k) => k.key === 'take it for granted'));
  const sep = keys('gave').find((k) => k.key === 'give up')!;
  assert.deepEqual(sep.r.map(([a, b]) => text.slice(a, b)), ['gave', 'up']);
  assert.ok(keys('up').some((k) => k.key === 'give up'));
  // 구동사가 아닌 것: 전치사의 목적어가 이어질 때, 쉼표를 건널 때, 사이에 다른 불변화사가 있을 때
  const near = (t: string, word: string) => phraseKeys('en', t, t.indexOf(word)).map((k) => k.key);
  assert.ok(near('They put it on and left.', 'put').includes('put on'));
  assert.ok(near('She will pick him up near the station.', 'pick').includes('pick up'));
  for (const t of ['We put objects on wood.', 'We put it on the table.', 'They put, as always, on.', 'We put boxes away on it.']) assert.ok(!near(t, 'put').includes('put on'), t);
  assert.ok(!near('It can only get better from here.', 'better').includes('get good'));
  const s = empty();
  const rows = [phrase('hand in', '제출하다'), phrase('put on', '입다', { extra: { separable: '가능' } }), phrase('look after', '돌보다'), phrase('look over', '훑어보다', { extra: { separable: '불가' } })];
  const found = (t: string) => findInText(planText(`${t} This line is only here because a text needs at least twenty words before the plan takes it at all.`, '', s, at(DAY)).packs[0]!, s, rows).map((f) => f.entry!.lemma);
  assert.deepEqual(found('He kept his hands in his pockets.'), [], '명사 자리');
  assert.deepEqual(found('We hand in the forms on Monday.'), ['hand in']);
  assert.deepEqual(found('She put the old coat on.'), ['put on']);
  assert.deepEqual(found('I look the paper over.'), [], '나눌 수 없는 구동사');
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
  // 글은 항목을 들지 않는다: 자리(ID)만 걸린다. 누르기 전의 밑줄은 항목이 아니다
  assert.deepEqual([next.items, next.variants], [[], undefined]);
  assert.deepEqual(next.lines.flatMap((l) => l.spans.map((sp) => sp.item)), ['en:change hands:up1', 'en:take it for granted:up1', 'en:give up:up1', 'en:keep at it:up1']);
  assert.equal(next.lines[0]!.spans.length, 3);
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
  assert.deepEqual(give.senses.map((x) => [x.from, x.lemma, x.ko, x.kind]), [['library', 'give up', '그만두다', 'expr'], ['library', 'give', '주다', 'word'], ['dict', 'give up', '포기하다', 'expr']]);
  // 누르지 않은 밑줄: 뜻은 자료실의 행에서 오고 자리는 걸린 자리 그대로다. 그 행이 자료실에서 고쳐지면 고친 뜻이 나온다
  assert.deepEqual([give.senses[0]!.itemId, give.senses[0]!.entry?.id, give.senses[0]!.r], [undefined, 'en:give up:up1', pack.lines[0]!.spans[0]!.r]);
  assert.equal(lookup(pack, 0, text.indexOf('give up') + 5, s, [{ ...lib[0]!, ko: '포기하다, 그만두다' }], []).senses[0]!.ko, '포기하다, 그만두다');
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

test('뜻의 순서: 앞 단어와 꼴로 품사를 어림해 맞는 뜻을 앞에 둔다. 자료실의 뜻은 어긋날 때만 뒤로 간다', () => {
  const s = empty();
  const row = (lemma: string, ko: string, pos: string): LibEntry => ({ ...phrase(lemma, ko), id: `en:${lemma}:uw1`, kind: 'word', pos });
  const lib = [row('filter', '필터', '명사'), row('freeze', '얼다', '동사'), row('decline', '감소하다', '동사'), row('swerve', '급회전; 방향을 틀다', '명사'), row('large', '큰', '형용사')];
  const dict: DictEntry[] = [
    { key: 'filter', ko: ['여과기', '거르다'], pos: 'nv' }, { key: 'freeze', ko: ['얼다', '동결'], pos: 'vn' }, { key: 'freezer', ko: ['냉동고'], pos: 'n' }, { key: 'decline', ko: ['쇠퇴'], pos: 'n' },
    { key: 'swerve', ko: ['틀다'], pos: 'v' }, { key: 'pet', ko: ['쓰다듬다', '애완동물'], pos: 'vn' }, { key: 'complicated', ko: ['복잡하다'], pos: 'a' }, { key: 'complicate', ko: ['복잡하게 하다'], pos: 'v' }, { key: 'large', ko: ['크다'], pos: 'a' },
  ];
  const text = 'We had to filter the water, and the filter was old. The pet hid behind the freezer near the old freezer\'s door while larger lakes froze. It is a complicated story of decline, but the decline was slow, and the river began to swerve. She sold the frozen peas. From Farm to Filter.';
  const pack = planText(text, '', s, at(DAY)).packs[0]!;
  const tap = (word: string, nth = 0): string[] => {
    const spots = pack.lines.flatMap((l, line) => [...l.text.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map((m) => [line, m.index] as const));
    const [line, where] = spots[nth]!;
    const l = lookup(pack, line, where, s, lib, dict);
    return [...l.senses, ...l.more].map((x) => x.ko);
  };
  assert.deepEqual(tap('filter'), ['거르다', '필터', '여과기'], 'to 뒤는 동사');
  assert.deepEqual(tap('filter', 1), ['필터', '여과기', '거르다'], '관사 뒤는 자료실의 명사가 맞다');
  assert.deepEqual(tap('Filter'), ['필터', '여과기', '거르다'], '제목의 대문자는 어림하지 않는다');
  assert.deepEqual(tap('pet'), ['애완동물', '쓰다듬다']);
  assert.equal(tap('freezer')[0], '냉동고', '-er은 비교급일 때만 활용이다');
  assert.equal(tap('larger')[0], '큰');
  assert.equal(tap('freezer', 1)[0], '냉동고');
  assert.equal(tap('froze')[0], '얼다');
  assert.equal(tap('frozen')[0], '얼다', '관사 뒤의 분사');
  assert.equal(tap('decline', 1)[0], '감소하다', '-하다는 명사 자리에서도 뜻이 통한다');
  assert.equal(tap('swerve')[0], '급회전; 방향을 틀다');
  assert.equal(tap('complicated')[0], '복잡하다');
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
  const cut = (t: string) => [0, ...cutsOf('en', t)].map((from, i, all) => t.slice(from, all[i + 1] ?? t.length).trim());
  assert.deepEqual(cut('The library (closed since the flood of last winter) will open again in less than two weeks with new books and chairs for everybody.'), [
    'The library', '(closed since the flood of last winter)', 'will open again in less than two weeks', 'with new books and chairs for everybody.',
  ], '여는 괄호는 뒤에 붙고 less than과 books and chairs는 나누지 않는다');
  assert.deepEqual(cut('They sold 12,000 tickets in a single day, and the people who stood outside in the cold rain were told to come back tomorrow.')[0], 'They sold 12,000 tickets in a single day,');
});

test('끊어 읽을 문장: 뜻을 연 곳이 있는 것부터 긴 순서로 3개까지', () => {
  const long = (tag: string, n: number) => `The ${tag} owner said that ${Array.from({ length: n }, (_, i) => `word${String.fromCharCode(97 + i)}`).join(' ')}, and then everyone went home because it was late.`;
  const pack = planText([long('first', 10), 'Short one here.', long('second', 14), long('third', 12), long('fourth', 16)].join(' '), '', empty(), at(DAY)).packs[0]!;
  assert.deepEqual(chunkLines(pack, new Set()), [2, 3, 4]);
  pack.lines[0]!.spans.push({ item: 'x', r: [[4, 9]] });
  assert.deepEqual(chunkLines(pack, new Set(['x'])), [0, 2, 4]);
});

// ── 읽는 날 ────────────────────────────────────────────────

const EN = 'en.reading';
/** 새로 지은 글 n편(편마다 낱말이 다르다). 첫 문장은 20단어가 넘어 끊어 읽기에 나온다 */
function story(n: number): string {
  const who = ['baker', 'sailor', 'teacher', 'farmer', 'painter', 'driver'][n % 6];
  return `When the old ${who} of story ${n} came back to the harbour last spring, most of the neighbours believed that he would leave again within a month, because nobody had stayed for long. He did not leave.

He repaired the roof, planted beans behind the shed, and learned the names of every child on the street. By autumn nobody remembered why they had doubted him.`;
}
function readingWorld(texts: number, minutes: 10 | 20 | 30 = 20) {
  const w = world([], minutes);
  w.s.settings.courses = [EN];
  for (let i = 0; i < texts; i++) w.s.packs.push(...planText(story(i), `글 ${i}`, w.s, at(DAY - 1, i)).packs);
  return w;
}
const dictSense = (pack: { lines: { text: string }[] }, line: number, word: string, ko: string, o: Partial<Sense> = {}): Sense => {
  const a = pack.lines[line]!.text.indexOf(word);
  return { from: 'dict', lemma: word, ko, kind: 'word', r: [[a, a + word.length]], newId: `en:${word}:d1`, ...o };
};

test('읽는 날: 복습 → 읽기 → 끊어 읽기 → 완료. 선택한 뜻은 항목과 읽기 후보가 되고 다음 날 그 문장으로 묻는다', () => {
  const w = steady(readingWorld(1));
  const id = w.s.packs[0]!.id;
  const r1 = runDay(w, DAY, ace, {
    read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 20 } : {
      before: [{ type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'harbour', '항구', { band: 2 }), rank: 0 }, { type: 'pick', line: 2, sense: dictSense(r.pack, 2, 'shed', '헛간'), rank: 1 }],
      e: { type: 'read', activeMs: r.words * 500 }, secs: r.words * 0.6,
    }),
  });
  assert.deepEqual(r1.reads.map((r) => r.kind), ['read', 'chunk']);
  assert.equal(r1.reads[0]!.kind === 'read' && r1.reads[0]!.again, false);
  const chunk = r1.reads[1]!;
  assert.ok(chunk.kind === 'chunk' && chunk.line === 0 && chunk.total === 1 && chunk.cuts.length >= 2);
  const p = w.s.progress.find((x) => x.packId === id)!;
  assert.deepEqual([p.status, p.step, p.endedDay, p.wpm, p.lookups, p.notFirst, p.words], ['done', 'END', DAY, [120], 2, 1, countWords(story(0))]);
  const pack = w.s.packs[0]!;
  // 선택한 뜻은 저장소의 항목이 된다. 글은 항목을 들지 않는다
  assert.deepEqual([pack.items, w.s.items.map((it) => [it.id, it.ko, it.by, it.lang, it.attrs?.level?.v])], [[], [['en:harbour:d1', '항구', 'dict', 'en', '2'], ['en:shed:d1', '헛간', 'dict', 'en', undefined]]]);
  assert.deepEqual(pack.lines[0]!.spans.map((sp) => sp.item), ['en:harbour:d1']);
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.dir, c.status, c.srcRef]), [['en:harbour:d1', 'read', 'candidate', `${id}/L1`], ['en:shed:d1', 'read', 'candidate', `${id}/L3`]]);
  const sum = r1.steps.at(-1)!;
  assert.ok(sum.kind === 'done');
  assert.deepEqual(sum.summary.reading, [{ packId: id, title: '글 0', again: false, words: p.words, wpm: 120, lastWpm: null, per100: Math.round((2 / p.words!) * 1000) / 10 }]);
  assert.deepEqual(sum.summary.stepLabels, ['읽기', '끊어 읽기']);
  // 다음 날: 글이 없으므로 복습과 다시 읽기. 후보는 누른 그 문장으로 묻는다
  const r2 = runDay(w, DAY + 1, ace);
  const asked = r2.steps.flatMap((s) => (s.kind === 'review' ? [[s.screen.dir, s.screen.sentence.ref, s.screen.targets.map((t) => t.item.ko).join()]] : []));
  assert.deepEqual(asked, [['read', `${id}/L1`, '항구'], ['read', `${id}/L3`, '헛간']]);
  assert.deepEqual(r2.reads.map((r) => [r.kind, r.kind === 'read' && r.again, r.kind === 'read' && r.lastWpm]), [['read', true, 120]]);
  assert.deepEqual(w.s.progress[0]!.wpm, [120, 150]);
  assert.equal(w.s.progress[0]!.heardDay, DAY + 1);
  const s2 = r2.steps.at(-1)!;
  assert.ok(s2.kind === 'done' && s2.summary.reading![0]!.again && s2.summary.reading![0]!.lastWpm === 120 && s2.summary.noNewPack);
});

test('읽는 날: 읽기 단계에서는 stepOf 대신 readOf를 쓴다. 뜻 입력은 항목이 되고, 뜻 없는 표시는 후보가 아니다', () => {
  const w = readingWorld(1);
  let d = startDay(w.s, at(DAY));
  assert.throws(() => stepOf(d));
  const r = readOf(d)!;
  assert.ok(r.kind === 'read' && r.para === 1 && r.words === countWords(story(0)) && r.lastWpm === null);
  const text = r.pack.lines[2]!.text;
  const beans: [number, number] = [text.indexOf('beans'), text.indexOf('beans') + 5];
  const roof: [number, number] = [text.indexOf('roof'), text.indexOf('roof') + 4];
  d = dispatch(d, { type: 'gloss', line: 2, r: beans, lemma: 'bean', ko: ' 콩 ', at: d.seq }, at(DAY, 5));
  d = dispatch(d, { type: 'gloss', line: 2, r: roof, lemma: '', ko: '', at: d.seq }, at(DAY, 6));
  const same = dispatch(d, { type: 'gloss', line: 2, r: [1, 3], lemma: 'x', ko: 'y', at: d.seq }, at(DAY, 7));
  assert.equal(same, d, '낱말의 자리가 아니면 아무 일도 없다');
  const p = d.progress[r.pack.id]!;
  assert.deepEqual(p.unknown, [{ line: 'L3', r: roof, word: 'roof' }]);
  const made = Object.values(d.items).find((it) => it.by === 'user')!;
  assert.deepEqual([made.lemma, made.ko, made.kind, made.lang], ['bean', '콩', 'word', 'en']);
  assert.deepEqual(Object.values(d.cards).map((c) => [c.itemId, c.dir, c.status]), [[made.id, 'read', 'candidate']]);
  // 표시한 곳에 뜻을 넣으면 표시가 지워진다
  d = dispatch(d, { type: 'gloss', line: 2, r: roof, lemma: 'roof', ko: '지붕', at: d.seq }, at(DAY, 9));
  assert.deepEqual(d.progress[r.pack.id]!.unknown, []);
  assert.equal(Object.keys(d.cards).length, 2);
  // 같은 낱말을 하루에 두 번 선택해도 한 번만 센다
  const again = dispatch(d, { type: 'pick', line: 2, sense: { from: 'mine', lemma: 'bean', ko: '콩', kind: 'word', r: [beans], itemId: made.id }, at: d.seq }, at(DAY, 10));
  assert.equal(again.progress[r.pack.id]!.lookups, 2);
});

test('뜻을 열기만 하고 닫으면 찾아본 수에만 들고 카드가 되지 않는다. 연 자리에서 뜻을 선택해도 한 번이다', () => {
  const w = readingWorld(1);
  let d = startDay(w.s, at(DAY));
  const { pack } = readOf(d)!;
  const text = pack.lines[2]!.text;
  const place = (word: string): [number, number] => [text.indexOf(word), text.indexOf(word) + word.length];
  const send = (e: object, n: number) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, n)); };
  const lookups = () => d.progress[pack.id]!.lookups;
  const seq = d.seq;
  send({ type: 'open', line: 2, word: place('beans') }, 1);
  assert.deepEqual([lookups(), Object.keys(d.cards).length, d.items['en:beans:d1'], d.seq], [1, 0, undefined, seq]);
  const same = d;
  send({ type: 'open', line: 2, word: place('beans') }, 2);
  assert.equal(d, same, '같은 자리를 다시 열어도 한 번');
  send({ type: 'open', line: 2, word: [1, 3] }, 3);
  assert.equal(d, same, '단어의 자리가 아니면 아무 일도 없다');
  send({ type: 'pick', line: 2, sense: dictSense(pack, 2, 'beans', '콩'), rank: 0 }, 4);
  assert.deepEqual([lookups(), Object.keys(d.cards).length], [1, 1], '연 자리의 선택은 이미 센 것');
  send({ type: 'pick', line: 2, sense: dictSense(pack, 2, 'shed', '헛간'), rank: 0 }, 5);
  assert.equal(lookups(), 2, '열었다는 사건이 없으면 선택을 센다');
});

test('선택한 뜻 거두기: 카드가 되기 전이면 후보와 이 자리에서 생긴 것이 없어지고, 다른 뜻을 선택하면 바뀐다', () => {
  const w = readingWorld(1);
  // 넣을 때 찾은 표현 하나: 거두어도 찾은 표시는 남는다
  w.s.packs[0] = applyFound(w.s.packs[0]!, findInText(w.s.packs[0]!, w.s, [phrase('come back', '돌아오다')]), w.s);
  const text = (n: number) => w.s.packs[0]!.lines[n]!.text;
  const place = (n: number, word: string): [number, number] => [text(n).indexOf(word), text(n).indexOf(word) + word.length];
  let d = startDay(w.s, at(DAY));
  const id = w.s.packs[0]!.id;
  const pack = () => d.packs[id]!;
  let n = 0;
  const send = (e: object) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, ++n)); save(w, d.changes); };
  send({ type: 'pick', line: 2, sense: dictSense(pack(), 2, 'shed', '헛간'), rank: 0 });
  // 다른 뜻을 선택하면 앞의 것이 없어진다
  send({ type: 'pick', line: 2, sense: dictSense(pack(), 2, 'shed', '흘리다', { newId: 'en:shed:d2' }), rank: 1 });
  assert.deepEqual(w.s.cards.map((c) => c.itemId), ['en:shed:d2']);
  assert.deepEqual([pack().lines[2]!.spans.map((sp) => sp.item), w.s.items.map((it) => it.id), pack().items], [['en:shed:d2'], ['en:shed:d2'], []]);
  send({ type: 'unpick', line: 2, word: place(2, 'shed') });
  assert.deepEqual([w.s.cards, d.tally.added, d.looked.includes('en:shed:d2')], [[], 0, false]);
  assert.deepEqual([w.s.packs[0]!.lines[2]!.spans, w.s.items], [[], []]);
  // 넣을 때 찾은 표현
  const found = pack().lines[0]!.spans[0]!;
  // 누르지 않은 밑줄의 뜻은 자료실의 행에서 온다: 선택하면 그 행이 올라오고, 거두면 올라온 것이 없어지며 밑줄은 남는다
  const sense = lookup(pack(), 0, found.r[0]![0], w.s, [phrase('come back', '돌아오다')], []).senses[0]!;
  assert.deepEqual([sense.from, sense.entry?.id, sense.r], ['library', found.item, found.r]);
  send({ type: 'pick', line: 0, sense, rank: 0 });
  assert.deepEqual([w.s.cards.length, w.s.items.map((it) => it.id), w.s.variants.length], [1, [found.item], 1]);
  send({ type: 'unpick', line: 0, word: place(0, 'came') });
  assert.deepEqual([w.s.cards, pack().lines[0]!.spans, w.s.items, w.s.variants], [[], [found], [], []]);
  // 표시만 한 곳도 거둔다
  send({ type: 'gloss', line: 2, r: place(2, 'roof'), lemma: '', ko: '' });
  send({ type: 'unpick', line: 2, word: place(2, 'roof') });
  assert.deepEqual(d.progress[id]!.unknown, []);
  const none = d;
  send({ type: 'unpick', line: 2, word: place(2, 'roof') });
  assert.equal(d, none, '거둘 것이 없으면 아무 일도 없다');
  // 이미 복습한 카드는 여기서 없애지 않는다
  send({ type: 'pick', line: 2, sense: dictSense(pack(), 2, 'beans', '콩'), rank: 0 });
  d.cards['en:beans:d1|read'] = { ...d.cards['en:beans:d1|read']!, status: 'active', s: 3, d: 5, dueDay: DAY + 3, lastDay: DAY - 1, reps: 1 };
  const kept = d.cards['en:beans:d1|read'];
  send({ type: 'unpick', line: 2, word: place(2, 'beans') });
  assert.deepEqual([d.cards['en:beans:d1|read'], d.changes.removedCards], [kept, []], '카드는 그대로이고 오늘 건 표시만 없어진다');
});

test('읽는 날: 문단에서 멈추면 다음 읽는 날 그 문단부터 잇고, 속도는 끝까지 읽은 날에 남는다', () => {
  const w = readingWorld(1);
  const first = runDay(w, DAY, ace, { read: (r) => ({ e: r.kind === 'read' ? { type: 'read', activeMs: 20_000, upTo: 1 } : { type: 'next' }, secs: 20 }) });
  const p = w.s.progress[0]!;
  assert.deepEqual([p.status, p.step, p.para, p.wpm], ['active', 'READ', 2, []]);
  assert.deepEqual(first.reads.map((r) => r.kind), ['read']);
  const second = runDay(w, DAY + 1, ace);
  const r = second.reads[0]!;
  assert.ok(r.kind === 'read' && r.para === 2 && r.words === countWords(story(0).split('\n\n')[1]!));
  void first;
  assert.deepEqual([w.s.progress[0]!.status, w.s.progress[0]!.para, w.s.progress[0]!.wpm], ['done', undefined, [150]]);
  // 너무 빠르거나 재지 못한 것은 속도로 남기지 않는다
  const w2 = readingWorld(1);
  runDay(w2, DAY, ace, { read: (r) => ({ e: r.kind === 'read' ? { type: 'read', activeMs: 1000 } : { type: 'next' }, secs: 1 }) });
  assert.deepEqual(w2.s.progress[0]!.wpm, []);
});

test('다시 읽기: 직전에 읽은 글과 세 번 전의 글. 읽을 글이 없으면 가장 오래전에 읽은 글 하나', () => {
  const w = readingWorld(5, 30);
  const ids = w.s.packs.map((p) => p.id);
  const again = (r: { reads: ReadStep[] }) => r.reads.flatMap((x) => (x.kind === 'read' && x.again ? [ids.indexOf(x.pack.id)] : []));
  const fresh = (r: { reads: ReadStep[] }) => r.reads.flatMap((x) => (x.kind === 'read' && !x.again ? [ids.indexOf(x.pack.id)] : []));
  const runs = [0, 1, 2, 3, 4].map((i) => runDay(w, DAY + i, ace));
  assert.deepEqual(runs.map(fresh), [[0], [1], [2], [3], [4]], '넣은 순서대로 하루 한 편');
  assert.deepEqual(runs.map(again), [[], [0], [1], [2, 0], [3, 1]]);
  const none = [5, 6, 7].map((i) => runDay(w, DAY + i, ace));
  assert.deepEqual(none.map(fresh), [[], [], []]);
  assert.deepEqual(none.map(again), [[0], [2], [1]], '가장 오래전에 읽은(다시 읽은 날도 센다) 글부터');
  assert.ok(runs.every((r) => r.steps.at(-1)!.kind === 'done'));
});

test('대화와 읽기를 함께 켜면 학습일마다 번갈아 한다. 읽는 날은 후보가 쌓여도 새 글을 시작한다', () => {
  const w = world(builtin(), 20);
  w.s.settings.courses = [ZH, EN];
  w.s.packs.push(...planText(story(0), '', w.s, at(DAY - 1)).packs, ...planText(story(1), '', w.s, at(DAY - 1, 1)).packs);
  const days = [0, 1, 2, 3].map((i) => runDay(w, DAY + i, ace).d.course);
  assert.deepEqual(days, [ZH, EN, ZH, EN]);
  // 영어 읽기 후보 25개가 기다려도 보류하지 않고 새 글을 읽는다
  const w2 = readingWorld(2);
  runDay(w2, DAY, ace);
  const first = w2.s.packs[0]!;
  for (let i = 0; i < 25; i++) {
    first.items.push({ id: `en:w${i}:d1`, rev: 1, kind: 'word', lemma: `w${i}`, ko: '뜻', by: 'dict', lang: 'en' });
    first.lines[1]!.spans.push({ item: `en:w${i}:d1`, r: [[0, 2]] });
    w2.s.cards.push({ itemId: `en:w${i}:d1`, dir: 'read', status: 'candidate', evidenceAt: [DAY], srcRef: `${first.id}/L2`, reps: 0, lapses: 0, shown: {} });
  }
  const d = startDay(w2.s, at(DAY + 1));
  assert.equal(d.hold, false);
  const r = runDay(w2, DAY + 1, ace);
  assert.deepEqual(r.reads.filter((x) => x.kind === 'read' && !x.again).map((x) => x.pack.id), [w2.s.packs[1]!.id]);
});

test('다른 글에서 다시 만나면 전에 선택한 뜻이 먼저 나오고, 그 낱말은 새 글에서도 걸려 있다', () => {
  const w = readingWorld(1);
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'neighbours', '이웃', { lemma: 'neighbour', newId: 'en:neighbour:d2' }) }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  const next = planText('The neighbour across the road kept bees, and every summer she left a jar of honey on our step without a word to anyone.', '', w.s, at(DAY + 1)).packs[0]!;
  const found = findInText(next, w.s, []);
  assert.deepEqual(found.map((f) => [f.line, f.itemId]), [['L1', 'en:neighbour:d2']]);
  const placed = applyFound(next, found, w.s);
  const look = lookup(placed, 0, 4, w.s, [], [{ key: 'neighbour', ko: ['옆 사람', '이웃'] }]);
  assert.deepEqual(look.senses.map((x) => [x.from, x.ko, x.itemId ?? x.newId]), [['mine', '이웃', 'en:neighbour:d2'], ['dict', '옆 사람', 'en:neighbour:d1']]);
  // 사전의 순서가 바뀌어 같은 번호가 다른 뜻이 되면 번호를 민다
  const moved = lookup(placed, 0, 4, w.s, [], [{ key: 'neighbour', ko: ['옆 사람', '가까운 나라', '이웃'] }]);
  assert.deepEqual(moved.senses.map((x) => x.newId ?? x.itemId), ['en:neighbour:d2', 'en:neighbour:d1', 'en:neighbour:d102']);
});

test('찾아본 말이 카드가 되지 못하고 빠지면 적어 두고, 표현장에서 찾아 한 번에 되돌린다(되돌린 것은 지워지지 않는다)', () => {
  const w = readingWorld(1);
  const id = w.s.packs[0]!.id;
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'harbour', '항구') }, { type: 'pick', line: 2, sense: dictSense(r.pack, 2, 'shed', '헛간') }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  // 14학습일 동안 복습이 열리지 않은 것으로 한다: 학습한 날만 쌓는다
  for (let i = 1; i <= 14; i++) w.s.days.push({ ...w.s.days[0]!, day: DAY + i, done: true });
  save(w, markItem(w.s, 'en:shed:d1', { star: true }, at(DAY + 14)));
  const d = startDay(w.s, at(DAY + 15));
  save(w, d.changes);
  assert.equal(w.s.cards.length, 0);
  assert.equal(d.fellOut, 2);
  assert.deepEqual(w.s.marks.map((m) => [m.itemId, m.star, m.lost]).sort(), [['en:harbour:d1', undefined, [{ day: DAY + 15, dir: 'read', ref: `${id}/L1` }]], ['en:shed:d1', true, [{ day: DAY + 15, dir: 'read', ref: `${id}/L3` }]]]);
  const nb = notebook(w.s, [], { lost: true }, 'recent', at(DAY + 15));
  assert.deepEqual([nb.rows.map((r) => r.item.id).sort(), nb.counts.lost, nb.rows.every((r) => r.lost)], [['en:harbour:d1', 'en:shed:d1'], 2, true]);
  assert.equal(notebook(w.s, [], { lost: true, packs: ['없는 글'] }, 'recent', at(DAY + 15)).rows.length, 0);
  assert.equal(notebookCounts(w.s, DAY + 15).lost, 2);
  save(w, restoreLost(w.s, at(DAY + 15), ['en:shed:d1']));
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.dir, c.status, c.pinned, c.srcRef]), [['en:shed:d1', 'read', 'candidate', true, `${id}/L3`]]);
  assert.deepEqual(w.s.marks.find((m) => m.itemId === 'en:shed:d1'), { itemId: 'en:shed:d1', star: true, at: w.s.marks.find((m) => m.itemId === 'en:shed:d1')!.at });
  save(w, restoreLost(w.s, at(DAY + 15)));
  assert.equal(w.s.cards.length, 2);
  assert.equal(notebookCounts(w.s, DAY + 15).lost, 0);
  // 되돌린 후보는 다시 14학습일이 지나도 남는다
  for (let i = 16; i <= 40; i++) w.s.days.push({ ...w.s.days[0]!, day: DAY + i, done: true });
  assert.equal(startDay(w.s, at(DAY + 41)).changes.removedCards.length, 0);
});

test('읽기 후보의 순서: 두 날에 찾아본 것, 내 자료의 말, 흔한 말, 직접 넣은 뜻, 드문 말', () => {
  const w = readingWorld(1);
  runDay(w, DAY, ace);
  const pack = w.s.packs[0]!;
  const add = (lemma: string, by: string, o: { band?: number; days?: number[] } = {}) => {
    const id = `en:${lemma}:${by === 'library' ? 'uw1' : 'd1'}`;
    pack.items.push({ id, rev: 1, kind: 'word', lemma, ko: lemma, by, lang: 'en', ...(o.band ? { attrs: { level: { v: String(o.band), by: 'source' as const } } } : {}) });
    pack.lines[1]!.spans.push({ item: id, r: [[0, 2]] });
    const days = o.days ?? [DAY];
    w.s.cards.push({ itemId: id, dir: 'read', status: 'candidate', priority: days.length > 1 ? 2 : 3, evidenceAt: days, srcRef: `${pack.id}/L2`, reps: 0, lapses: 0, shown: {} });
  };
  add('sextant', 'dict');
  add('gunwale', 'dict', { band: 3 });
  add('typed', 'user');
  add('common', 'dict', { band: 1 });
  add('mine', 'library');
  add('twice', 'dict', { days: [DAY - 1, DAY] });
  const d = startDay(w.s, at(DAY + 1));
  const order = [...new Set(d.screens.flatMap((s) => s.targets.map((k) => d.items[k.split('|')[0]!]!.lemma)))];
  assert.deepEqual(order, ['twice', 'mine', 'common', 'typed', 'gunwale', 'sextant']);
});

test('글 지우기: 글은 지워지고 항목, 카드, 처음 만난 문장, 읽은 속도는 남는다', () => {
  const w = readingWorld(2);
  const [a, b] = w.s.packs.map((p) => p.id) as [string, string];
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'harbour', '항구') }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  runDay(w, DAY + 1, ace);
  const before = w.s.cards.find((c) => c.itemId === 'en:harbour:d1')!;
  assert.equal(before.status, 'active');
  assert.deepEqual(removeText(w.s, '없는 글', at(DAY + 1)).removedPacks, undefined);
  save(w, removeText(w.s, a, at(DAY + 1)));
  assert.deepEqual(w.s.packs.map((p) => p.id), [b]);
  assert.deepEqual(w.s.items.map((it) => [it.id, it.lang, it.by]), [['en:harbour:d1', 'en', 'dict']]);
  const card = w.s.cards.find((c) => c.itemId === 'en:harbour:d1')!;
  assert.deepEqual([card.srcRef, card.s, card.dueDay], [`v:${a}/L1:en:harbour:d1`, before.s, before.dueDay]);
  assert.equal(w.s.variants[0]!.text, story(0).split('. ')[0] + '.');
  assert.deepEqual(w.s.progress.find((p) => p.packId === a)!.wpm, [countWords(story(0)), 150]);
  // 지운 후에도 하루가 열리고 그 카드는 남긴 문장으로 묻는다. 표현장에도 보인다
  const due = card.dueDay!;
  const r = runDay(w, due, ace);
  assert.ok(r.steps.some((s) => s.kind === 'review' && s.screen.sentence.ref === card.srcRef));
  assert.ok(notebook(w.s, [], {}, 'recent', at(due)).rows.some((x) => x.item.id === 'en:harbour:d1'));
});

test('자료실의 뜻을 선택하면 그 행이 올라와 만난 항목이 되고 예문은 교체 문장이 된다', () => {
  const w = readingWorld(1);
  const entry: LibEntry = { ...phrase('harbour', '항구'), id: 'en:harbour:uw1', kind: 'word' };
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: { ...dictSense(r.pack, 0, 'harbour', '항구'), from: 'library', entry, newId: undefined } }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  assert.deepEqual(w.s.items.map((it) => [it.id, it.by, it.met, it.lang]), [['en:harbour:uw1', 'library', DAY, 'en']]);
  assert.equal(w.s.variants.length, 1);
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.dir, c.srcRef]), [['en:harbour:uw1', 'read', `${w.s.packs[0]!.id}/L1`]]);
});

test('홈의 요약: 읽는 날은 읽을 글과 그 시간, 다시 읽기의 수가 보인다', () => {
  const w = readingWorld(2);
  const h = homeSummary(w.s, at(DAY));
  assert.deepEqual([h.course, h.pack?.title, h.pack?.stepLabel, h.minutes.text, h.tryouts], [EN, '글 0', '읽기', 2, 0]);
  runDay(w, DAY, ace);
  const h2 = homeSummary(w.s, at(DAY + 1));
  assert.deepEqual([h2.pack?.title, h2.pack?.stepLabel, h2.tryouts, h2.minutes.tryout], ['글 1', '읽기', 1, 0]);
});

// ── 0.4.0의 나머지 규칙 ────────────────────────────────────

const libWord = (lang: 'en' | 'zh-TW', lemma: string, n: number): LibEntry => {
  const zh = lang !== 'en';
  const e: LibEntry = { id: `${zh ? 'zh' : 'en'}:${lemma}:uw1`, rev: 1, lang, kind: 'word', lemma, key: lemma, ko: `뜻${n}`, attrs: {}, upload: 'u', n, tags: [], ex: [{ text: zh ? `這個${lemma}是我的東西。` : `Nobody expected a ${lemma} to appear beside the old bridge.`, ko: '번역' }], ...(zh ? { read: 'x' } : {}) };
  return { ...e, tags: tagsOf(e) };
};
const enWord = (i: number) => libWord('en', `zeb${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, i);
const zhWord = (i: number) => libWord('zh-TW', `${'甲乙丙丁戊己庚辛壬癸'[i % 10]}${'子丑寅卯辰巳午未申酉'[Math.floor(i / 10) % 10]}`, i);

test('낱말 덱은 언어마다 하나: 그날의 글·대화와 같은 언어의 덱만 낱말 확인과 새 낱말을 낸다', () => {
  const w = world(builtin(), 30);
  w.s.settings.courses = [ZH, EN];
  for (let i = 0; i < 6; i++) w.s.packs.push(...planText(story(i), `글 ${i}`, w.s, at(DAY - 1, i)).packs);
  save(w, makeDeck(w.s, { name: '영어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY)));
  save(w, makeDeck(w.s, { name: '중국어', kind: 'words', on: true, query: { lang: 'zh-TW' } }, at(DAY, 1)));
  save(w, makeDeck(w.s, { name: '영어 둘', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY, 2)));
  assert.deepEqual(w.s.decks!.map((d) => [d.name, d.on]), [['영어', false], ['중국어', true], ['영어 둘', true]], '같은 언어의 덱만 꺼진다');
  const [, zhDeck, enDeck] = w.s.decks!;
  assert.equal(deckOfDay(w.s, ZH)!.id, zhDeck!.id);
  assert.equal(deckOfDay(w.s, EN)!.id, enDeck!.id);
  assert.equal(deckOfDay({ ...w.s, decks: [zhDeck!] }, EN)!.id, zhDeck!.id, '그날의 언어에 덱이 없으면 다른 덱');
  w.s.feed = { [enDeck!.id]: Array.from({ length: 40 }, (_, i) => enWord(i)), [zhDeck!.id]: Array.from({ length: 40 }, (_, i) => zhWord(i)) };
  w.s.counts = { [enDeck!.id]: { total: 40, unseen: 40 }, [zhDeck!.id]: { total: 40, unseen: 40 } };
  const seen: [string | null, string | undefined, string[]][] = [];
  for (let i = 0; i < 4; i++) {
    const checked: string[] = [];
    const day = startDay(w.s, at(DAY + i));
    const fresh = day.screens.flatMap((sc) => sc.targets).filter((k) => day.cards[k]?.status === 'candidate' && day.items[k.split('|')[0]!]?.by === 'library').map((k) => day.items[k.split('|')[0]!]!.lang!);
    if (i >= 2) assert.deepEqual([...new Set(fresh)], [i % 2 ? 'en' : 'zh-TW'], `${i + 1}일째: 새 낱말은 그날의 언어만`);
    const r = runDay(w, DAY + i, ace, { check: (k) => { checked.push(k.entry.lang); return false; }, checkSecs: 3 });
    seen.push([r.d.course, r.d.record.words, [...new Set(checked)]]);
    for (const id of Object.keys(w.s.feed!)) w.s.feed![id] = w.s.feed![id]!.filter((e) => !w.s.items.some((it) => it.id === e.id));
  }
  assert.deepEqual(seen, [[ZH, zhDeck!.id, ['zh-TW']], [EN, enDeck!.id, ['en']], [ZH, zhDeck!.id, ['zh-TW']], [EN, enDeck!.id, ['en']]]);
  // 글·대화가 없는 날에는 두 덱을 학습일마다 번갈아 낸다
  w.s.settings.courses = [];
  const alone = [4, 5, 6].map((i) => runDay(w, DAY + i, ace, { check: () => true }).d.record.words);
  assert.deepEqual(alone, [zhDeck!.id, enDeck!.id, zhDeck!.id]);
  save(w, setDeck(w.s, zhDeck!.id, { on: false }, at(DAY + 7)));
  assert.equal(runDay(w, DAY + 7, ace).d.record.words, enDeck!.id);
});

test('듣기와 말하기가 둘 다 기한이면 더 오래전에 물은 방향을 낸다: 말하기가 하루 넘게 밀리지 않는다', () => {
  const pack = builtin()[0]!;
  const index = buildIndex([pack], [], new Set([pack.id]), []);
  const item = pack.items.find((it) => it.kind !== 'word' && pack.lines.some((l) => l.spans.some((sp) => sp.item === it.id && sp.cue)))!;
  const items = Object.fromEntries(pack.items.map((it) => [it.id, it]));
  const card = (dir: 'listen' | 'produce', lastDay: number, dueDay: number): Card => ({ itemId: item.id, dir, status: 'active', evidenceAt: [DAY - 30], s: 3, d: 5, dueDay, lastDay, reps: 2, lapses: 0, shown: {} });
  const dirs = (cards: Card[]) => buildReview({ cards, items, index, today: DAY, cap: 10_000, scale: 1, newLeft: 20, idPrefix: 'r' }).map((s) => s.dir);
  // 듣기를 날마다 틀려 어제도 물었다. 말하기는 닷새 전에 물었다
  assert.deepEqual(dirs([card('listen', DAY - 1, DAY), card('produce', DAY - 5, DAY)]), ['produce']);
  // 다음 날: 말하기를 어제 물었으므로 듣기 차례
  assert.deepEqual(dirs([card('listen', DAY - 2, DAY - 1), card('produce', DAY - 1, DAY)]), ['listen']);
  // 말하기의 기한이 더 일러도 듣기를 더 오래전에 물었으면 듣기
  assert.deepEqual(dirs([card('listen', DAY - 9, DAY), card('produce', DAY - 3, DAY - 2)]), ['listen']);
});

test('느리게 듣기: 듣기 카드의 답을 열기 전에 다시 들으면 겨우(2), 읽기 카드는 등급이 그대로다', () => {
  const grade = (w: ReturnType<typeof world>, replayed: boolean) => {
    let d = startDay(w.s, at(DAY + 1));
    const dir = d.screens[0]!.dir;
    d = dispatch(d, { type: 'review', missed: [], replayed, at: d.seq }, at(DAY + 1, 10));
    return [dir, d.changes.cards[0]!.lastGrade];
  };
  const zh = world(builtin());
  runDay(zh, DAY, ace, {});
  zh.s.cards.push({ itemId: zh.s.packs[0]!.items[0]!.id, dir: 'listen', status: 'candidate', evidenceAt: [DAY], srcRef: `${zh.s.packs[0]!.id}/${zh.s.packs[0]!.lines.find((l) => l.spans.some((sp) => sp.item === zh.s.packs[0]!.items[0]!.id))!.id}`, reps: 0, lapses: 0, shown: {} });
  assert.deepEqual(grade(zh, true), ['listen', 2]);
  assert.deepEqual(grade(zh, false), ['listen', 3]);
  const en = readingWorld(1);
  runDay(en, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'harbour', '항구') }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  assert.deepEqual(grade(en, true), ['read', 3]);
});

test('질문도 새 상황도 상황 문구도 없는 대화 묶음(기계로 바꾼 교재)은 처음 듣기부터 역할 말하기까지 마친다', () => {
  const bare: Pack = structuredClone(builtin()[0]!);
  delete bare.questions;
  delete bare.tryouts;
  for (const l of bare.lines) {
    delete l.cueKo;
    l.spans = l.spans.map(({ cue: _, ...sp }) => sp);
  }
  const w = world([bare]);
  const kinds: string[] = [];
  let last = DAY;
  const opens = beginner(new Set());
  for (let i = 0; i < 4 && w.s.progress[0]?.status !== 'done'; i++) {
    last = DAY + i;
    kinds.push(...runDay(w, last, opens).steps.map((s) => s.kind));
  }
  assert.deepEqual([...new Set(kinds)].filter((k) => k !== 'review'), ['listen', 'lines', 'shadow', 'role', 'done']);
  assert.deepEqual([w.s.progress[0]!.status, w.s.progress[0]!.step, w.s.progress[0]!.firstListen, w.s.progress[0]!.short], ['done', 'END', undefined, undefined]);
  // 뜻을 연 것은 듣기 카드가 되고, 말하기 카드는 생기지 않는다(상황 문구가 없어 물을 수 없다)
  assert.ok(w.s.cards.length > 0 && w.s.cards.every((c) => c.dir !== 'produce'));
  assert.equal(last, DAY + 1, '이틀에 마친다');
  // 뜻을 하나도 열지 않으면 아는 대화로 보고 따라 말하기를 건너뛰어 하루에 마친다
  const w2 = world([structuredClone(bare)]);
  const one = runDay(w2, DAY, ace);
  assert.deepEqual([...new Set(one.steps.map((s) => s.kind))], ['listen', 'lines', 'role', 'done']);
  assert.deepEqual([w2.s.progress[0]!.status, w2.s.progress[0]!.short], ['done', true]);
});

test('하루에 한 묶음을 마치고 다음 묶음을 시작하면 영수증이 묶음마다 제목과 단계를 따로 보인다', () => {
  const short = (n: number): Pack => {
    const p: Pack = structuredClone(builtin()[0]!);
    delete p.questions;
    delete p.tryouts;
    return { ...p, id: `zh.d.test-${n}`, title: `짧은 대화 ${n}`, order: n, lines: p.lines.slice(0, 4) };
  };
  const w = world([short(1), short(2)], 30);
  // 첫날 뜻을 열어 이틀짜리가 된 대화를 둘째 날 마치고, 같은 날 다음 대화를 시작한다
  runDay(w, DAY, beginner(new Set()));
  const home = homeSummary(w.s, at(DAY + 1));
  assert.deepEqual([home.pack?.title, home.then?.title], ['짧은 대화 1', '짧은 대화 2']);
  const r = runDay(w, DAY + 1, ace);
  const sum = r.steps.at(-1)!;
  assert.ok(sum.kind === 'done');
  assert.deepEqual(sum.summary.packs!.map((p) => [p.title, p.stepLabels[0]]), [['짧은 대화 1', '다시 듣기'], ['짧은 대화 2', '처음 듣기']]);
  assert.equal(sum.summary.packTitle, '짧은 대화 1');
});

test('교체 문장에 함께 든 다른 항목(more)은 그 항목들의 문장으로도 센다. 없는 옛 자료는 전과 같다', () => {
  const pack = builtin()[0]!;
  const [a, b] = pack.items.filter((it) => it.kind === 'word');
  const v = { id: 'v:x:01', item: a!.id, text: '這是一個新的句子。', ko: '새 문장', r: [[0, 1]] as [number, number][] };
  const count = (more?: { item: string; r: [number, number][] }[]) => {
    const idx = buildIndex([pack], [{ ...v, ...(more ? { more } : {}) }], new Set(), []);
    return [idx.byItem[a!.id]?.length ?? 0, idx.byItem[b!.id]?.length ?? 0];
  };
  assert.deepEqual(count(), [1, 0]);
  assert.deepEqual(count([{ item: b!.id, r: [[2, 3]] }]), [1, 1]);
});

test('0.3.0의 기록: 새 칸이 없는 진행, 표시, 하루 기록으로도 하루가 열리고 읽기가 돌아간다', () => {
  const w = world(builtin());
  save(w, makeDeck(w.s, { name: '영어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY)));
  w.s.feed = { [w.s.decks![0]!.id]: Array.from({ length: 10 }, (_, i) => enWord(i)) };
  runDay(w, DAY, ace, { check: (k) => k.index % 2 === 0 });
  // 0.3.0이 저장한 모습: 그때 없던 칸을 지운다
  const old: Snapshot = JSON.parse(JSON.stringify(w.s));
  for (const p of old.progress) for (const k of ['unknown', 'notFirst', 'words', 'para', 'chunks'] as const) delete p[k];
  for (const m of old.marks) delete m.lost;
  const running = JSON.parse(JSON.stringify(startDay(old, at(DAY + 1))));
  delete running.read;
  delete running.fellOut;
  let d = running;
  for (let i = 0; i < 400 && d.phase !== 'done'; i++) {
    const k = checkOf(d);
    const s = k ? null : stepOf(d);
    const e = k ? { type: 'check', known: true } : s!.kind === 'review' ? (s!.screen.dir === 'produce' ? { type: 'produce', result: 'known' } : { type: 'review', missed: [], replayed: false }) : s!.kind === 'questions' ? { type: 'answers', picked: [] } : s!.kind === 'role' ? { type: 'role', ok: true } : s!.kind === 'tryout' ? { type: 'tryout', result: 'ok' } : { type: 'next' };
    d = dispatch(d, { ...e, at: d.seq } as never, at(DAY + 1, i * 10));
  }
  assert.equal(d.phase, 'done', '0.3.0에서 시작해 둔 하루가 끝까지 간다');
  // 그 기록에 읽기를 켜고 글을 넣으면 다음 날 읽는다
  const w2 = { s: old, log: [] };
  old.settings.courses = [ZH, EN];
  old.packs.push(...planText(story(0), '', old, at(DAY + 1)).packs);
  const courses = [1, 2].map((i) => runDay(w2, DAY + i, ace, { check: () => true }).d.course);
  assert.deepEqual(courses.sort(), [EN, ZH].sort());
  assert.equal(old.progress.find((p) => p.packId === old.packs.at(-1)!.id)!.status, 'done');
});

test('자료실의 예문: 활용된 표현의 자리를 찾고, 자리를 찾지 못한 예문은 문장으로 쓰지 않는다', () => {
  const e: LibEntry = { ...phrase('run out of', '다 떨어지다'), ex: [{ text: 'We ran out of milk before the weekend was over.' }, { text: 'There was nothing left in the shop by noon.' }, { text: 'They run out of time every single year.' }] };
  const { variants } = promote(e, '');
  assert.deepEqual(variants.map((v) => [v.id, v.text.slice(v.r[0]![0], v.r[0]![1])]), [['v:en:run out of:up1:1', 'ran out of'], ['v:en:run out of:up1:3', 'run out of']]);
});

// ── 거두기와 바꾸기의 가장자리 ──────────────────────────────

test('자료실에서 온 뜻을 거두면 올라온 항목과 그 예문도 없어져 덱이 만난 말로 세지 않는다. 전부터 있던 항목은 남는다', () => {
  const w = readingWorld(1);
  const entry: LibEntry = { ...phrase('harbour', '항구'), id: 'en:harbour:uw1', kind: 'word' };
  const up: LibEntry = { ...phrase('leave again', '다시 떠나다'), id: 'en:leave again:up1' };
  let d = startDay(w.s, at(DAY));
  let n = 0;
  const send = (e: object) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, ++n)); save(w, d.changes); };
  const text = (k: number) => w.s.packs[0]!.lines[k]!.text;
  const place = (k: number, word: string): [number, number] => [text(k).indexOf(word), text(k).indexOf(word) + word.length];
  send({ type: 'pick', line: 0, sense: { from: 'library', lemma: 'harbour', ko: '항구', kind: 'word', r: [place(0, 'harbour')], entry }, rank: 0 });
  send({ type: 'pick', line: 0, sense: { from: 'library', lemma: 'leave again', ko: '다시 떠나다', kind: 'expr', r: [place(0, 'leave again')], entry: up }, rank: 0 });
  assert.deepEqual([w.s.items.map((it) => it.id), w.s.variants.length, w.s.cards.length], [['en:harbour:uw1', 'en:leave again:up1'], 2, 2]);
  send({ type: 'unpick', line: 0, word: place(0, 'harbour') });
  send({ type: 'unpick', line: 0, word: place(0, 'leave') });
  assert.deepEqual([w.s.items, w.s.variants, w.s.cards, w.s.packs[0]!.items, w.s.packs[0]!.lines[0]!.spans], [[], [], [], [], []]);
  assert.equal(d.items['en:harbour:uw1'], undefined);
  // 다시 선택하면 다시 올라온다
  send({ type: 'pick', line: 0, sense: { from: 'library', lemma: 'harbour', ko: '항구', kind: 'word', r: [place(0, 'harbour')], entry }, rank: 0 });
  assert.deepEqual([w.s.items.map((it) => it.id), w.s.variants.length, w.s.cards.length], [['en:harbour:uw1'], 1, 1]);
  // 전부터 만난 항목(덱에서 올라온 것)은 거두어도 남는다
  const w2 = readingWorld(1);
  w2.s.items.push({ ...promote(entry, '', DAY - 3).item });
  let d2 = startDay(w2.s, at(DAY));
  const step = (e: object) => { d2 = dispatch(d2, { ...e, at: d2.seq } as Parameters<typeof dispatch>[1], at(DAY, ++n)); save(w2, d2.changes); };
  step({ type: 'pick', line: 0, sense: { from: 'mine', lemma: 'harbour', ko: '항구', kind: 'word', r: [place(0, 'harbour')], itemId: 'en:harbour:uw1', item: w2.s.items[0]! }, rank: 0 });
  step({ type: 'unpick', line: 0, word: place(0, 'harbour') });
  assert.deepEqual([w2.s.items.map((it) => it.id), w2.s.cards], [['en:harbour:uw1'], []]);
});

test('북마크나 메모를 남긴 말은 뜻을 거두어도 항목이 남는다', () => {
  const entry: LibEntry = { ...phrase('harbour', '항구'), id: 'en:harbour:uw1', kind: 'word' };
  const library = { from: 'library', lemma: 'harbour', ko: '항구', kind: 'word', entry };
  const dict = { from: 'dict', lemma: 'harbour', ko: '항구', kind: 'word', newId: 'en:harbour:d1' };
  for (const [sense, id] of [[library, 'en:harbour:uw1'], [dict, 'en:harbour:d1']] as const) {
    for (const patch of [{ note: '배가 서는 곳' }, { star: true }, { star: true, off: true }]) {
      const w = readingWorld(1);
      let d = startDay(w.s, at(DAY));
      let n = 0;
      const send = (e: object) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, ++n)); save(w, d.changes); };
      const mark = (o: { star?: boolean; note?: string }) => { const ch = markItem(w.s, id, o, at(DAY, ++n)); d = applyToDay(d, ch); save(w, ch); };
      const a = w.s.packs[0]!.lines[0]!.text.indexOf('harbour');
      send({ type: 'pick', line: 0, sense: { ...sense, r: [[a, a + 7]] }, rank: 0 });
      mark({ ...('note' in patch ? { note: patch.note } : { star: true }) });
      if ('off' in patch) mark({ star: false });
      send({ type: 'unpick', line: 0, word: [a, a + 7] });
      assert.deepEqual(w.s.cards, [], '복습에는 나오지 않는다');
      assert.equal(notebook(w.s, [], {}, 'recent', at(DAY, ++n)).rows.some((r) => r.item.id === id), !('off' in patch), `${id} ${JSON.stringify(patch)}`);
    }
  }
  // 전에 남긴 북마크도 같다
  const w = readingWorld(1);
  w.s.marks.push({ itemId: 'en:harbour:uw1', at: 1, star: true });
  assert.deepEqual(startDay(w.s, at(DAY)).noted, ['en:harbour:uw1']);
});

test('같은 말을 한 글의 두 곳에서 선택하고 한 곳을 거두면 카드는 남아 다른 곳의 문장으로 옮겨 간다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  w.s.packs.push(...planText('The old harbour was quiet that morning, and nobody on the long grey quay had anything to say about the weather. By noon the harbour was full of boats again.', '', w.s, at(DAY - 1)).packs);
  const id = w.s.packs[0]!.id;
  let d = startDay(w.s, at(DAY));
  let n = 0;
  const send = (e: object) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, ++n)); save(w, d.changes); };
  const place = (k: number): [number, number] => { const a = w.s.packs[0]!.lines[k]!.text.indexOf('harbour'); return [a, a + 7]; };
  const sense = (k: number) => ({ from: 'dict', lemma: 'harbour', ko: '항구', kind: 'word', r: [place(k)], newId: 'en:harbour:d1' });
  send({ type: 'pick', line: 0, sense: sense(0), rank: 0 });
  send({ type: 'pick', line: 1, sense: { ...sense(1), from: 'mine', itemId: 'en:harbour:d1', newId: undefined }, rank: 0 });
  assert.equal(d.progress[id]!.lookups, 1, '같은 말은 하루에 한 번만 센다');
  send({ type: 'unpick', line: 0, word: place(0) });
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.srcRef]), [['en:harbour:d1', `${id}/L2`]]);
  assert.deepEqual([w.s.packs[0]!.lines.map((l) => l.spans.length), w.s.items.length], [[0, 1], 1]);
  send({ type: 'unpick', line: 1, word: place(1) });
  assert.deepEqual([w.s.cards, w.s.items], [[], []]);
});

test('같은 날 두 글에서 같은 말을 찾아보면 카드는 하나이고, 둘째 글에서 거두면 그 글의 표시만 없어진다', () => {
  const w = readingWorld(2, 30);
  const [a, b] = w.s.packs.map((p) => p.id) as [string, string];
  w.s.progress.push({ packId: a, status: 'done', step: 'END', days: 1, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, startedDay: DAY - 1, endedDay: DAY - 1 });
  let d = startDay(w.s, at(DAY));
  let n = 0;
  const send = (e: object) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, ++n)); save(w, d.changes); };
  const now = () => readOf(d)!;
  assert.ok(now().kind === 'read' && now().pack.id === b && !(now() as { again: boolean }).again);
  const s1 = dictSense(now().pack, 0, 'harbour', '항구');
  send({ type: 'pick', line: 0, sense: s1, rank: 0 });
  send({ type: 'read', activeMs: 60_000 });
  while (readOf(d)?.kind === 'chunk') send({ type: 'next' });
  const r2 = now();
  assert.ok(r2.kind === 'read' && r2.again && r2.pack.id === a);
  const item = w.s.items[0]!;
  const s2 = dictSense(r2.pack, 0, 'harbour', '항구');
  send({ type: 'pick', line: 0, sense: { ...s2, from: 'mine', itemId: item.id, item, newId: undefined }, rank: 0 });
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.srcRef, c.evidenceAt]), [['en:harbour:d1', `${b}/L1`, [DAY]]]);
  assert.equal(w.s.packs.find((p) => p.id === a)!.lines[0]!.spans.length, 1);
  send({ type: 'unpick', line: 0, word: s2.r[0] });
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.srcRef]), [['en:harbour:d1', `${b}/L1`]], '먼저 찾아본 글의 카드는 그대로');
  assert.deepEqual([w.s.packs.find((p) => p.id === a)!.lines[0]!.spans, w.s.items.map((it) => it.id)], [[], ['en:harbour:d1']]);
  assert.equal(w.s.packs.find((p) => p.id === b)!.lines[0]!.spans.length, 1);
});

test('열었다는 사건 없이 뜻을 바꿔 선택해도 찾아본 수는 한 번이고, 지난 화면의 사건은 두 번 반영되지 않는다', () => {
  const w = readingWorld(1);
  let d = startDay(w.s, at(DAY));
  const { pack } = readOf(d)!;
  const first = dictSense(pack, 2, 'shed', '헛간');
  const before = d;
  d = dispatch(d, { type: 'pick', line: 2, sense: first, rank: 0, at: d.seq }, at(DAY, 1));
  assert.equal(dispatch(d, { type: 'pick', line: 2, sense: first, rank: 0, at: before.seq }, at(DAY, 2)), d, '두 번 누름');
  d = dispatch(d, { type: 'pick', line: 2, sense: { ...first, ko: '흘리다', newId: 'en:shed:d2' }, rank: 1, at: d.seq }, at(DAY, 3));
  assert.deepEqual([d.progress[pack.id]!.lookups, d.progress[pack.id]!.notFirst, Object.keys(d.cards), d.tally.added], [1, 1, ['en:shed:d2|read'], 1]);
  const stale = d.seq;
  d = dispatch(d, { type: 'unpick', line: 2, word: first.r[0]!, at: d.seq }, at(DAY, 4));
  assert.equal(dispatch(d, { type: 'unpick', line: 2, word: first.r[0]!, at: stale }, at(DAY, 5)), d);
  assert.deepEqual([Object.keys(d.cards), d.tally.added, d.changes.removedCards], [[], 0, [{ itemId: 'en:shed:d2', dir: 'read' }]]);
  // 저장해 둔 하루를 되살려도 같다
  const back = JSON.parse(JSON.stringify(d));
  const next = dispatch(back, { type: 'pick', line: 2, sense: first, rank: 0, at: back.seq }, at(DAY, 6));
  assert.deepEqual([Object.keys(next.cards), next.progress[pack.id]!.lookups], [['en:shed:d1|read'], 1]);
});

// ── 자료실의 말과 글이 같은 ID를 쓸 때(0.4.0을 내보내기 전에 찾은 것) ──────────

const libRow = (lemma: string, ko: string, n = 1, kind: 'word' | 'expr' = 'word'): LibEntry => ({ ...phrase(lemma, ko), id: `en:${lemma}:u${kind === 'word' ? 'w' : 'p'}${n}`, kind, sense: n });
/** 덱에서 배워 복습 중인 말: 자료실에서 올라온 항목과 기억 상태가 있는 카드 */
function learned(w: ReturnType<typeof world>, e: LibEntry, o: Partial<Card> = {}): Card {
  const up = promote(e, '', DAY - 20);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  const card: Card = { itemId: e.id, dir: 'read', status: 'active', pinned: true, evidenceAt: [DAY - 20], srcRef: up.variants[0]!.id, s: 12, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {}, ...o };
  w.s.cards.push(card);
  return card;
}
/** 앱이 하는 대로 글을 넣는다: 나누고, 자료실의 표현과 만난 말을 찾아 건다 */
function paste(w: ReturnType<typeof world>, text: string, lib: LibEntry[] = [], n = 0): Pack {
  const plain = planText(text, '', w.s, at(DAY - 1, n)).packs[0]!;
  const pack = applyFound(plain, findInText(plain, w.s, lib), w.s);
  w.s.packs.push(pack);
  return pack;
}
const reviewedOf = (w: ReturnType<typeof world>) => w.s.cards.filter((c) => c.s !== undefined).map((c) => `${c.itemId}|${c.dir}|${c.s}`).sort();

test('복습 중인 덱의 말이 붙여 넣은 글에 나오기만 해도 그 카드와 항목은 그대로다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  const card = learned(w, libRow('harbour', '항구'));
  paste(w, story(0));
  const before = reviewedOf(w);
  for (let i = 0; i < 4; i++) {
    runDay(w, DAY + i, ace);
    assert.deepEqual(reviewedOf(w), before, `${i + 1}일째`);
    assert.deepEqual(w.s.items.filter((it) => it.aliasOf).map((it) => it.id), [], '스스로를 가리키는 항목이 없다');
  }
  assert.deepEqual(w.s.cards.find((c) => c.itemId === card.itemId), card);
  assert.equal(notebook(w.s, [], {}, 'recent', at(DAY + 4)).rows.filter((r) => r.item.id === card.itemId).length, 1, '표현장에 한 번');
});

test('글에서 선택한 자료실의 뜻은 다음 날 그 문장으로 묻고, 맞히면 카드가 되어 남는다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  paste(w, story(0));
  const entry = libRow('harbour', '항구');
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: { ...dictSense(r.pack, 0, 'harbour', '항구'), from: 'library', entry, newId: undefined }, rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  const r2 = runDay(w, DAY + 1, ace);
  assert.deepEqual(r2.steps.flatMap((s) => (s.kind === 'review' ? [s.screen.targets.map((t) => t.item.id)] : [])), [['en:harbour:uw1']]);
  for (let i = 2; i < 6; i++) runDay(w, DAY + i, ace);
  const card = w.s.cards.find((c) => c.itemId === 'en:harbour:uw1')!;
  assert.deepEqual([card.status, card.s !== undefined, w.s.items.find((it) => it.id === 'en:harbour:uw1')!.aliasOf], ['active', true, undefined]);
});

test('글이 자료실의 ID와 같은 열쇠의 다른 뜻(사전)을 함께 들고 있어도 합치지 않고 카드는 둘 다 남는다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  const card = learned(w, libRow('harbour', '항구'));
  const other = learned(w, libRow('harbour', '숨겨 주다', 2), { s: 30, dueDay: DAY + 20 });
  paste(w, 'The old harbour was quiet that morning, and nobody on the long grey quay had anything to say about the weather. By noon the harbour was full of boats again.');
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 1, sense: dictSense(r.pack, 1, 'harbour', '피난처', { newId: 'en:harbour:d3' }), rank: 2 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  for (let i = 1; i < 4; i++) runDay(w, DAY + i, ace);
  assert.deepEqual([w.s.cards.find((c) => c.itemId === card.itemId), w.s.cards.find((c) => c.itemId === other.itemId)], [card, other]);
  assert.ok(w.s.cards.some((c) => c.itemId === 'en:harbour:d3'));
  assert.deepEqual(w.s.items.filter((it) => it.aliasOf), []);
});

test('두 글에 같은 덱의 말이 나오고 한 글에서 그 뜻을 다시 찾아봐도 카드는 하나이고 기억은 그 카드의 것이다', () => {
  const w = readingWorld(0, 30);
  const card = learned(w, libRow('harbour', '항구'));
  paste(w, story(0), [], 0);
  paste(w, story(1), [], 1);
  const item = w.s.items[0]!;
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: { ...dictSense(r.pack, 0, 'harbour', '항구'), from: 'mine', itemId: item.id, item, newId: undefined }, rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  // 복습 중인 말의 뜻을 다시 찾아본 것은 '몰랐음'이다(5.4): 카드는 그대로 하나, 내일 묻는다
  const after = w.s.cards.filter((c) => c.itemId === card.itemId);
  assert.deepEqual(after.map((c) => [c.status, c.dueDay, c.reps]), [['active', DAY + 1, 4]]);
  for (let i = 1; i < 5; i++) runDay(w, DAY + i, ace);
  const now = w.s.cards.filter((c) => c.itemId === card.itemId);
  assert.deepEqual([now.length, now[0]!.status, now[0]!.reps >= 5], [1, 'active', true]);
  assert.deepEqual(w.s.items.filter((it) => it.aliasOf), []);
});

test('자료실의 ID를 그대로 쓴 중국어 대화: 덱에서 배운 카드가 그 대화를 시작한 뒤에도 남는다', () => {
  const pack: Pack = structuredClone(builtin()[0]!);
  const word = pack.items.find((it) => it.kind === 'word' && !it.name && pack.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  const id = 'zh:lib-test:uw1';
  for (const l of pack.lines) for (const sp of l.spans) if (sp.item === word.id) sp.item = id;
  for (const t of pack.tryouts ?? []) t.items = t.items.map((x) => (x === word.id ? id : x));
  pack.variants = (pack.variants ?? []).filter((v) => v.item !== word.id);
  word.id = id;
  const w = world([pack]);
  // 저장소에는 ID마다 한 줄이다: 자료실에서 올라온 것이 묶음의 것을 덮은 모습
  w.s.items = [...w.s.items.filter((it) => it.id !== id), { ...word, by: 'library', lang: 'zh-TW', met: DAY - 20, tags: [] }];
  const card: Card = { itemId: id, dir: 'listen', status: 'active', pinned: true, evidenceAt: [DAY - 20], s: 12, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {} };
  w.s.cards.push(card);
  for (let i = 0; i < 4; i++) runDay(w, DAY + i, ace);
  assert.deepEqual(w.s.cards.find((c) => c.itemId === id && c.dir === 'listen'), card);
  assert.deepEqual(w.s.items.filter((it) => it.aliasOf), []);
});

test('스스로를 가리키는 항목이 기록에 있어도 읽는 쪽은 버티고, 하루를 시작하면 바로잡는다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  const card = learned(w, libRow('harbour', '항구'));
  w.s.items[0]!.aliasOf = w.s.items[0]!.id;
  paste(w, story(0));
  assert.equal(notebook(w.s, [], {}, 'recent', at(DAY)).rows.filter((r) => r.item.id === card.itemId).length, 1);
  assert.equal(homeSummary(w.s, at(card.dueDay!)).dueItems, 1);
  runDay(w, DAY, ace);
  assert.deepEqual([w.s.items[0]!.aliasOf, w.s.cards.find((c) => c.itemId === card.itemId)], [undefined, card]);
  const r = runDay(w, card.dueDay!, ace);
  assert.ok(r.steps.some((s) => s.kind === 'review' && s.screen.targets.some((t) => t.item.id === card.itemId)));
});

/**
 * 모의 실행의 지킬 것 둘: ① 복습한 카드(s가 있음)는 어느 날에도 사라지지 않는다 ② 선택한 말은 카드이거나(후보, 복습 중, 보류) 빠진 것으로 적혀 있다.
 * 글의 말이 자료실과 켜진 덱에서 오고, 글은 앱이 하는 대로 applyFound를 거친다. 0.4.0을 내보내기 전의 모의 실행은 글의 말을 모두 사전의 말로 지어 이 길을 지나지 않았다
 */
function libraryRun(seed: number, days: number, minutes: 10 | 20 | 30, parts = false): Record<string, number> {
  const next = rng(seed);
  // 부분을 무작위로 고르는 날(0.9.0): 제 난수를 쓴다(다른 것의 차례를 바꾸지 않게)
  const pr = rng(seed + 1000);
  const w = world(builtin(), minutes);
  w.s.settings.courses = [ZH, EN];
  const words = Array.from({ length: 120 }, (_, i) => { const e = enWord(i); return { ...e, ex: [...e.ex, { text: `A second ${e.lemma} stood near the gate that evening.`, ko: '번역 둘' }] }; });
  const phrases = [libRow('give up', '그만두다', 1, 'expr'), libRow('come back', '돌아오다', 1, 'expr'), libRow('take it for granted', '당연하게 여기다', 1, 'expr')];
  const lib = [...words, ...phrases];
  const dict: DictEntry[] = [{ key: 'harbour', ko: ['항구', '피난처'] }, { key: 'shed', ko: ['헛간'] }, { key: 'roof', ko: ['지붕'] }, { key: 'bean', ko: ['콩'] }, { key: 'neighbour', ko: ['이웃'] }];
  save(w, makeDeck(w.s, { name: '영어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY)));
  const deck = w.s.decks![0]!;
  // 중국어 덱: 대화에 나오는 말과 같은 말(뜻이 같은 것과 다른 것)과 대화에 없는 말
  save(w, makeDeck(w.s, { name: '중국어', kind: 'words', on: true, query: { lang: 'zh-TW' } }, at(DAY, 1)));
  const zhDeck = w.s.decks![1]!;
  const inTalk = builtin().flatMap((p) => p.items).filter((it, i, all) => it.kind === 'word' && !it.name && all.findIndex((x) => x.lemma === it.lemma) === i).slice(0, 24);
  const zhWords: LibEntry[] = [...inTalk.map((it, i): LibEntry => { const e: LibEntry = { id: `zh:${it.lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma: it.lemma, key: it.lemma, read: it.read, ko: i % 2 ? it.ko : `다른 뜻 ${i}`, attrs: {}, ex: [{ text: `我們今天也說${it.lemma}這個詞。`, ko: '번역' }], tags: [], upload: 'u', n: i }; return { ...e, tags: tagsOf(e) }; }), ...Array.from({ length: 30 }, (_, i) => zhWord(i))];
  // 글마다 덱의 말 넷(이미 배운 것과 아직 안 나온 것이 섞인다)과 자료실의 표현 하나
  const textOf = (n: number) => `${story(n)}\n\nNobody expected the ${words[(n * 5) % 120]!.lemma} or the ${words[(n * 5 + 40) % 120]!.lemma} near the ${words[(n * 7 + 3) % 120]!.lemma}, and the ${words[n % 120]!.lemma} was gone. They did not ${['give up', 'come back', 'take it for granted'][n % 3]} that year.`;
  // 고치기와 새 자료(0.6.0). cur은 지금의 자료실(고침을 입히기 전의 행)이고, 저장 층이 하는 일을 흉내 낸다: 앱에 주는 행은 고침을 입힌 것
  const cur = new Map<string, LibEntry>([...lib, ...zhWords].map((e) => [e.id, e]));
  const ownOf = (id: string) => { const mark = w.s.marks.find((m) => m.itemId === id); return { ...(mark ? { mark } : {}), flags: w.s.flags }; };
  const rowsNow = (list: LibEntry[]) => list.flatMap((e) => (cur.has(e.id) ? [fixEntry(cur.get(e.id)!, ownOf(e.id))] : []));
  const excluded = new Map<string, Set<string>>();
  const seen = { absorbed: 0, changed: 0, gone: 0, moved: 0, kept: 0, drills: 0 };
  let partRuns = 0;
  /** 새 자료를 받음: 행마다 그대로, 고친 값이 됨, 다른 값으로 바뀜, 첫 예문이 빠짐, 행이 없어짐 */
  const newFile = (n: number) => {
    for (const [id, e] of [...cur]) {
      const roll = next();
      const mark = w.s.marks.find((m) => m.itemId === id);
      let row: LibEntry | undefined = e;
      if (roll < 0.03 && e.lang === 'en' && e.kind === 'word') row = undefined;
      else if (roll < 0.3 && mark?.fix?.ko) row = { ...e, ko: mark.fix.ko.v };
      else if (roll < 0.45) row = { ...e, ko: `${e.ko.split(' (')[0]} (새 판 ${n})` };
      else if (roll < 0.6 && e.ex.length > 1) row = { ...e, ex: e.ex.slice(1) };
      if (row) cur.set(id, row);
      else cur.delete(id);
      const stored = w.s.items.find((it) => it.id === id && it.by === 'library');
      const r = refix(id, row, ownOf(id), stored ? w.s.variants.filter((v) => v.item === id) : [], stored ? w.s.cards.filter((c) => c.itemId === id) : []);
      if (mark?.fix && r.marks.some((m) => !m.fix)) seen.absorbed++;
      if (r.marks.some((m) => m.fix?.ko?.changed)) seen.changed++;
      if (r.marks.some((m) => m.fix?.ko?.gone)) seen.gone++;
      seen.moved += r.cards.length + r.dropFlags.length;
      seen.kept += r.put.filter((v) => /kept-\d+$/.test(v.id)).length;
      w.s.flags = w.s.flags.filter((f) => !r.dropFlags.includes(f.sentenceRef));
      save(w, { ...emptyChanges(), marks: r.marks, flags: r.flags, cards: r.cards, ...(stored && r.entry ? { items: [{ ...stored, ko: r.entry.ko }], variants: r.put, removedVariants: r.remove } : {}) });
    }
  };
  /** 하루를 마친 뒤: 뜻과 예문의 번역을 고치고, 더러 고침을 버린다. 제외한 예문에는 자료가 말하는 문장(of)을 채운다 */
  const correct = (i: number, day: number) => {
    const mine = w.s.items.filter((it) => it.by && it.lang);
    if (mine.length && next() < 0.6) { const it = mine[Math.floor(next() * mine.length)]!; save(w, fixItem(w.s, it.id, { ko: `${it.ko.split(' (')[0]} (고침 ${i})` }, at(day, 9100))); }
    const examples = w.s.variants.filter((v) => sentenceId(v.id).kind === 'example');
    if (examples.length && next() < 0.5) save(w, fixLine(w.s, examples[Math.floor(next() * examples.length)]!.id, { ko: `고친 번역 ${i}` }, at(day, 9101)));
    const rows = fixRows(w.s).filter((r) => r.field === 'ko' || r.field === 'ex.ko');
    if (rows.length && next() < 0.15) { const r = rows[Math.floor(next() * rows.length)]!; save(w, unfix(w.s, r.field === 'ko' ? { itemId: r.id, field: 'ko' } : { sentenceRef: r.ref!, field: 'ko' }, at(day, 9102))); }
    w.s.flags = w.s.flags.map((f) => (f.of === undefined && sentenceId(f.sentenceRef).kind === 'example' && w.s.variants.some((v) => v.id === f.sentenceRef) ? { ...f, of: w.s.variants.find((v) => v.id === f.sentenceRef)!.text } : f));
    assert.equal(fixCsv(fixRows(w.s), 540).split('\n').length >= fixRows(w.s).filter((r) => !r.gone).length + 1, true);
  };
  /** 하루를 마친 뒤의 채점하는 연습(0.8.0): 답 사이에 밖의 변경(보류, 북마크, 뜻 고치기, 다시 복습)이 끼어든다. 연습이 든 사본이 밖의 변경을 덮지 않는다 */
  const touchedByDrill = new Set<string>();
  const drill = (i: number, day: number) => {
    touchedByDrill.clear();
    const kind = (['tone', 'order', 'cloze'] as const)[i % 3]!;
    const p0 = startDrill(w.s, w.log, {}, kind, at(day, 9200));
    if (!p0) return;
    let p: DrillState = p0;
    seen.drills++;
    const heldNow = new Set<string>();
    for (let n = 0; n < 30 && drillOf(p); n++) {
      const d: Drill = drillOf(p)!;
      const right = next() < 0.6;
      const a = d.kind === 'tone' ? { kind: 'tone' as const, tones: right ? d.tones : d.tones.map(() => 5) } : d.kind === 'order' ? { kind: 'order' as const, order: right ? d.right.map((x) => d.pieces.indexOf(x)) : [0] } : { kind: 'cloze' as const, text: right ? d.right[0]! : 'x' };
      p = answerDrill(p, a, at(day, 9210 + n * 3));
      save(w, p.changes);
      if (next() < 0.2) { p = backDrill(p, at(day, 9211 + n * 3)); save(w, p.changes); }
      // 밖의 변경
      const id: string | undefined = d.itemId || p.drills.find((x: Drill) => x.itemId)?.itemId;
      const roll = next();
      const ch: Changes | null = !id || roll > 0.5 ? null : roll < 0.15 ? holdItem(w.s, id, at(day, 9212 + n * 3)) : roll < 0.3 ? markItem(w.s, id, { star: true }, at(day, 9212 + n * 3)) : roll < 0.4 ? resumeItem(w.s, id, at(day, 9212 + n * 3)) : fixItem(w.s, id, { ko: `${(w.s.items.find((it) => it.id === id) ?? w.s.packs.flatMap((pk) => pk.items).find((it) => it.id === id))!.ko.split(' (')[0]} (고침 ${i}-${n})` }, at(day, 9212 + n * 3));
      if (!ch || !id) continue;
      save(w, ch);
      p = applyToPractice(p, ch);
      // 카드가 없는 단어의 '빼기'는 아무 일도 없다(뺄 카드가 없다)
      if (roll < 0.15) { if (ch.cards.length) heldNow.add(id); touchedByDrill.add(id); } else if (roll >= 0.3 && roll < 0.4) { heldNow.delete(id); touchedByDrill.add(id); }
    }
    // 연습 도중에 뺀 단어는 연습이 끝난 뒤에도 빠져 있다
    for (const id of heldNow) assert.ok(w.s.cards.filter((c) => c.itemId === id).every((c) => c.status === 'suspended'), `${i + 1}일째: 연습이 보류를 되돌림 ${id} ${JSON.stringify(w.s.cards.filter((c) => c.itemId === id).map((c) => [c.dir, c.status, c.heldBy, c.evidenceAt, c.srcRef]))} ${kind}`);
  };
  // 자리마다 지금 선택되어 있는 뜻: 같은 자리에 다른 뜻을 선택하면 바뀌고, 거두면 없어진다
  const placed: { pack: string; line: number; r: [number, number][]; id: string }[] = [];
  let reviewed = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const day = DAY + i;
    // 글은 이틀에 한 편. 넷째 날마다는 하루를 연 뒤에 넣는다(앱에서 오늘 넣은 글)
    // 20~29일째에는 글을 넣지 않는다: 읽는 날에 다시 읽기만 남는다(있던 글이 변경에 실려 와도 새 글이 되지 않는지 본다)
    const dry = i >= 20 && i < 30;
    const late = i % 4 === 2 && !dry;
    if (i % 6 === 5) newFile(i);
    if (i % 2 === 0 && !late && !dry) paste(w, textOf(i / 2), rowsNow(lib), i);
    // ⑦ 다 읽은 글의 진행은 다시 읽은 것(속도가 하나 더해짐) 말고는 바뀌지 않는다
    const doneTexts = new Map(w.s.progress.filter((pr) => pr.status === 'done' && w.s.packs.some((pk) => pk.id === pr.packId && pk.source.type === 'pasted')).map((pr) => [pr.packId, structuredClone(pr)]));
    const hadMemory = new Set(w.s.cards.filter((c) => c.s !== undefined && c.dir === 'read').map((c) => c.itemId));
    const placedBefore = new Set(placed);
    w.s.feed = { [deck.id]: rowsNow(words).filter((e) => !w.s.items.some((it) => it.id === e.id)).slice(0, 60), [zhDeck.id]: rowsNow(zhWords).filter((e) => !w.s.items.some((it) => it.id === e.id)) };
    w.s.counts = { [deck.id]: { total: 120, unseen: w.s.feed[deck.id]!.length }, [zhDeck.id]: { total: zhWords.length, unseen: w.s.feed[zhDeck.id]!.length } };
    const go = (more: Parameters<typeof runDay>[3]) => runDay(w, day, (step) => {
      if (step.kind === 'review') {
        // 제외한 예문은 다시 나오지 않는다(새 자료가 자리를 옮겨도). 더러 예문을 제외한다
        const k = sentenceId(step.screen.sentence.ref);
        if (k.kind === 'example') {
          const of = w.s.flags.find((f) => f.sentenceRef === step.screen.sentence.ref)?.of ?? step.screen.sentence.text;
          assert.ok(!excluded.get(k.item)?.has(of), `${i + 1}일째: 제외한 예문이 다시 나옴 ${step.screen.sentence.ref}`);
          if (next() < 0.06) {
            excluded.set(k.item, new Set([...(excluded.get(k.item) ?? []), of]));
            return { e: { type: 'flag' }, secs: 3 };
          }
        }
      }
      if (step.kind === 'review') return step.screen.dir === 'produce' ? { e: { type: 'produce', result: next() < 0.3 ? 'missed' : 'known' }, secs: 15 } : { e: { type: 'review', missed: step.screen.targets.filter(() => next() < 0.3).map((t) => t.item.id), replayed: false }, secs: 9 };
      if (step.kind === 'lines') {
        // 대화의 줄에서 뜻을 열고, 더러 되돌리고, 되돌린 것을 다시 열기도 한다
        const line = step.pack.lines[step.line]!;
        const lookups = line.spans.filter(() => next() < 0.3).map((sp) => ({ itemId: sp.item, pos: sp.r[0]![0] }));
        const after: Parameters<typeof dispatch>[1][] = [];
        for (const l of lookups) {
          if (next() > 0.3) continue;
          after.push({ type: 'undo', itemId: l.itemId, dir: 'listen' } as never);
          if (next() < 0.5) after.push({ type: 'lookup', itemId: l.itemId, line: step.line, pos: l.pos } as never);
        }
        return { e: { type: 'next' }, secs: 12, lookups, after: after as never };
      }
      return ace(step, undefined as never);
    }, {
      afterStart: () => {
        // 이미 있던, 다 읽은 글이 밖의 변경에 실려 온다(단어 넣기, 앱을 열 때의 손질): 새 글이 되지 않는다
        const old = w.s.packs.filter((pk) => pk.source.type === 'pasted' && doneTexts.has(pk.id));
        if (!(i % 2 === 0 && late)) return old.length && (dry || next() < 0.5) ? { ...emptyChanges(), packs: [structuredClone(old[Math.floor(next() * old.length)]!)] } : undefined;
        const plain = planText(textOf(i / 2), '', w.s, at(DAY - 1, i)).packs[0]!;
        return { ...emptyChanges(), packs: [applyFound(plain, findInText(plain, w.s, rowsNow(lib)))] };
      },
      check: () => next() < 0.4,
      read: (r, d) => {
        if (r.kind === 'chunk') return { e: { type: 'next' }, secs: 10 };
        const before: Parameters<typeof dispatch>[1][] = [];
        r.pack.lines.forEach((line, li) => {
          for (const m of line.text.matchAll(/[A-Za-z]+/g)) {
            if (m[0].length < 4 || next() > 0.12) continue;
            const look = lookup({ ...r.pack, lines: d.packs[r.pack.id]!.lines }, li, m.index, w.s, rowsNow(lib).filter((e) => lookupKeys(r.pack, li, m.index)!.keys.includes(e.key)), dict);
            const all = [...look.senses, ...look.more];
            if (!all.length) continue;
            const rank = Math.floor(next() * all.length);
            before.push({ type: 'pick', line: li, sense: all[rank]!, rank } as never);
            const id = all[rank]!.itemId ?? all[rank]!.entry?.id ?? all[rank]!.newId!;
            const over = (a: [number, number][], q: [number, number][]) => a.some(([x, y]) => q.some(([u, v]) => x < v && u < y));
            const drop = (q: [number, number][]) => { for (let k = placed.length - 1; k >= 0; k--) if (placed[k]!.pack === r.pack.id && placed[k]!.line === li && over(placed[k]!.r, q)) placed.splice(k, 1); };
            drop(all[rank]!.r);
            placed.push({ pack: r.pack.id, line: li, r: all[rank]!.r, id });
            if (next() < 0.25) {
              const word: [number, number] = [m.index, m.index + m[0].length];
              before.push({ type: 'unpick', line: li, word } as never);
              drop([word]);
              // 거둔 것을 다시 선택하기도 한다
              if (next() < 0.5) {
                before.push({ type: 'pick', line: li, sense: all[rank]!, rank } as never);
                drop(all[rank]!.r);
                placed.push({ pack: r.pack.id, line: li, r: all[rank]!.r, id });
              }
            }
          }
        });
        return { before: before as never, e: { type: 'read', activeMs: r.words * 450 }, secs: r.words * 0.5 };
      },
      ...more,
    });
    if (!parts || pr() < 0.25) go({});
    else {
      // 부분 몇을 아무 순서로, 더러 그 뒤에 [오늘 시작]. 같은 부분을 두 번 열기도 한다
      const all: PartId[] = ['review', 'words:en', 'words:zh-TW', `text:${ZH}`, `text:${EN}`, 'review'];
      const order = all.map((x) => [pr(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, 1 + Math.floor(pr() * all.length));
      let running: DayState | null = null;
      let t = 0;
      for (const part of order) {
        const before = structuredClone(w.s.days.find((r) => r.day === day));
        const d0 = startPart(w.s, running, part, at(day, t));
        if (!d0) continue;
        running = go({ start: () => d0, from: t, ...(t ? { afterStart: undefined } : {}) }).d;
        partRuns++;
        t += 4000;
        const now = w.s.days.find((r) => r.day === day)!;
        if (before) assert.ok(now.reviewed >= before.reviewed && now.newCards >= before.newCards && now.secs.review >= before.secs.review && now.secs.text >= before.secs.text && (now.checked ?? 0) >= (before.checked ?? 0) && (before.parts ?? []).every((x) => now.parts?.includes(x)), `${i + 1}일째: ${part}가 하루 기록을 줄임`);
      }
      if (pr() < 0.5) go({ from: t, afterStart: undefined });
    }
    for (const [id, was] of doneTexts) {
      const now = w.s.progress.find((pr) => pr.packId === id);
      if (!now) continue;
      assert.deepEqual([now.status, now.startedDay, now.endedDay, now.wpm.slice(0, was.wpm.length)], [was.status, was.startedDay, was.endedDay, was.wpm], `${i + 1}일째: 다 읽은 글의 진행이 바뀜 ${id}`);
    }
    correct(i, day);
    drill(i, day);
    // ⑤ 글은 항목을 들지 않는다 ⑥ 고친 값이 저장된 항목과 예문에 보인다
    assert.deepEqual(w.s.packs.filter((p) => p.source.type === 'pasted' && (p.items.length || p.variants?.length)).map((p) => p.id), [], `${i + 1}일째: 글이 항목을 들고 있다`);
    for (const m of w.s.marks) {
      const it = w.s.items.find((x) => x.id === m.itemId && x.by);
      if (m.fix?.ko && it) assert.equal(it.ko, m.fix.ko.v, `${i + 1}일째: 고친 뜻이 항목에 없다 ${m.itemId}`);
    }
    for (const f of w.s.flags) {
      const v = w.s.variants.find((x) => x.id === f.sentenceRef);
      if (f.fix?.ko && v) assert.equal(v.ko, f.fix.ko.v, `${i + 1}일째: 고친 번역이 예문에 없다 ${f.sentenceRef}`);
      if (f.fix?.ko && !v) assert.ok(/gone-\d+$/.test(f.sentenceRef) || !w.s.items.some((x) => { const k = sentenceId(f.sentenceRef); return k.kind === 'example' && x.id === k.item; }), `${i + 1}일째: 고침이 가리키는 예문이 없다 ${f.sentenceRef}`);
    }
    // ① 복습한 카드는 남아 있고 횟수가 줄지 않는다
    const now = new Map(w.s.cards.filter((c) => c.s !== undefined).map((c) => [cardKey(c), c.reps]));
    for (const [key, reps] of reviewed) {
      // 합쳐졌으면 그 기억은 같은 뜻의 항목 아래에 있다
      const [id, dir] = key.split('|') as [string, string];
      const it = w.s.items.find((x) => x.id === id);
      const to = it?.aliasOf && it.aliasOf !== id ? `${it.aliasOf}|${dir}` : key;
      assert.ok((now.get(to) ?? -1) >= reps, `${i + 1}일째: 복습한 카드가 사라짐 ${key} ${reps} → ${JSON.stringify(w.s.cards.find((c) => cardKey(c) === to))}`);
      if (to !== key) assert.ok(sameMeaning(it!.ko, w.s.packs.flatMap((p) => p.items).find((x) => x.id === it!.aliasOf)!.ko), `${i + 1}일째: 뜻이 다른 항목으로 합쳐짐 ${key}`);
    }
    reviewed = now;
    assert.deepEqual(w.s.items.filter((it) => it.aliasOf === it.id), [], `${i + 1}일째: 스스로를 가리키는 항목`);
    // ④ 남아 있는 카드에는 항목이 있고 표현장에서 찾을 수 있다(합쳐진 것은 가리키는 항목으로)
    const shown = new Set(notebook(w.s, [], {}, 'recent', at(day, 9000)).rows.map((r) => r.item.id));
    for (const c of w.s.cards) {
      const it = w.s.items.find((x) => x.id === c.itemId);
      const id = it?.aliasOf && it.aliasOf !== it.id ? it.aliasOf : c.itemId;
      assert.ok(shown.has(id), `${i + 1}일째: 카드의 항목이 표현장에 없다 ${cardKey(c)} ${c.status}`);
    }
    // ③ 복습 중이던 말에 오늘 한 선택이 서 있으면 그 판정도 서 있다(쉬어 가던 것은 풀려 있다)
    for (const x of placed) {
      // 연습 도중에 밖에서 빼거나 다시 넣은 단어는 그 뒤의 일이다
      if (placedBefore.has(x) || !hadMemory.has(x.id) || touchedByDrill.has(x.id)) continue;
      const c = w.s.cards.find((k) => k.itemId === x.id && k.dir === 'read')!;
      assert.ok(c.s !== undefined && c.status === 'active' && (c.lastDay === day || c.dueDay === day + 1), `${i + 1}일째: 선 선택의 판정이 없다 ${x.id} ${JSON.stringify(c)}`);
    }
    // ② 지금 선택되어 있는 말은 카드이거나(후보, 복습 중, 보류) 빠진 것으로 적혀 있다
    const carded = new Set(w.s.cards.map((c) => c.itemId));
    const lost = new Set(w.s.marks.filter((m) => m.lost?.length).map((m) => m.itemId));
    const gone = [...new Set(placed.map((x) => x.id))].filter((id) => !carded.has(id) && !lost.has(id));
    assert.deepEqual(gone, [], `${i + 1}일째: 선택한 말이 흔적 없이 사라짐`);
  }
  assert.ok(reviewed.size > 20, `복습한 카드 ${reviewed.size}`);
  if (parts) assert.ok(partRuns > days, `부분으로 연 수 ${partRuns}`);
  if (process.env.SIM_SHOW) console.log(seed, seen, 'excluded', excluded.size, 'fixes', fixRows(w.s).length);
  return { ...seen, excluded: excluded.size };
}

test('모의 실행: 부분을 무작위로 골라 60일. 같은 불변식이 선다(복습한 카드, 선택한 말, 하루 기록이 줄지 않음)', () => {
  libraryRun(7, 60, 20, true);
  libraryRun(8, 30, 10, true);
});

test('모의 실행: 자료실과 덱의 말이 든 글을 40일, 고치기와 새 자료 받기를 끼워서. 복습한 카드는 사라지지 않고, 선택한 말은 카드이거나 빠진 것으로 남고, 고친 값이 보이고, 제외한 예문은 다시 나오지 않고, 글은 항목을 들지 않는다', () => {
  const runs = [libraryRun(1, 40, 20), libraryRun(2, 40, 10), libraryRun(3, 30, 30)];
  // 더 많은 씨앗으로 돌릴 때: SIM_SEEDS=4,5,6 (씨앗마다 60일)
  for (const s of (process.env.SIM_SEEDS ?? '').split(',').filter(Boolean).map(Number)) libraryRun(s, 60, ([10, 20, 30] as const)[s % 3]!);
  // 고침의 네 가지 삶과 자리 옮김이 실제로 일어났는지
  for (const k of ['absorbed', 'changed', 'moved', 'kept', 'excluded', 'drills']) assert.ok(runs.reduce((n, r) => n + r[k]!, 0) > 0, k);
});

test('글을 넣은 뒤에 덱에서 배운 말을 그 글에서 찾아보면 그 카드에 몰랐음이 적히고 기억은 남는다. 빈 카드로 덮지 않는다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  paste(w, story(0));
  // 글을 넣은 뒤에 배웠으므로 글에는 걸려 있지 않다
  const card = learned(w, libRow('harbour', '항구'));
  const d0 = startDay(w.s, at(DAY));
  assert.equal(d0.cards[cardKey(card)], undefined, '하루가 싣지 않은 카드');
  const r = readOf(d0)!;
  const at0 = r.pack.lines[0]!.text.indexOf('harbour');
  const look = lookup(r.pack, 0, at0, w.s, [libRow('harbour', '항구')], []);
  assert.deepEqual(look.senses.map((x) => [x.from, x.itemId, x.card?.reps]), [['mine', 'en:harbour:uw1', 3]]);
  const d = dispatch(d0, { type: 'pick', line: 0, sense: look.senses[0]!, rank: 0, at: d0.seq }, at(DAY, 5));
  save(w, d.changes);
  const now = w.s.cards.find((c) => c.itemId === card.itemId)!;
  assert.deepEqual([now.status, now.reps, now.lastGrade, now.dueDay, now.s !== undefined], ['active', 4, 1, DAY + 1, true]);
  assert.equal(d.raised, undefined, '올라와 있던 항목은 오늘 올라온 것이 아니다');
  // 거두어도 카드와 항목은 남는다
  const back = dispatch(d, { type: 'unpick', line: 0, word: [at0, at0 + 7], at: d.seq }, at(DAY, 6));
  save(w, back.changes);
  assert.deepEqual([w.s.cards.length, w.s.items.length, w.s.variants.length], [1, 1, 1]);
});

// ── 카드의 상태 × 하루가 아는지 × 하는 일: 기억이 있는 카드는 어떤 길로도 잃지 않는다 ──────────

type CardState = 'none' | 'candidate' | 'active' | 'judgedToday' | 'checked' | 'heldByMisses' | 'heldByUser';
const STATES: CardState[] = ['none', 'candidate', 'active', 'judgedToday', 'checked', 'heldByMisses', 'heldByUser'];
function stateCard(itemId: string, dir: 'read' | 'listen' | 'produce', st: CardState, srcRef: string | undefined): Card | undefined {
  const base: Card = { itemId, dir, status: 'active', evidenceAt: [DAY - 20], srcRef, s: 12.5, d: 5.5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {} };
  switch (st) {
    case 'none': return undefined;
    case 'candidate': return { itemId, dir, status: 'candidate', pinned: true, priority: 2, evidenceAt: [DAY - 2], srcRef, reps: 0, lapses: 0, shown: {} };
    case 'active': return base;
    case 'judgedToday': return { ...base, lastDay: DAY, dueDay: DAY + 12 };
    case 'checked': return { ...base, checkDay: DAY };
    case 'heldByMisses': return { ...base, status: 'suspended', heldBy: 'misses', heldDay: DAY - 2, lapses: 4 };
    case 'heldByUser': return { ...base, status: 'suspended', heldBy: 'user' };
  }
}
/** 기억이 있던 카드는 남고, 횟수가 줄지 않고, 기억이 바뀌었으면 그 판정이 기록에 하나 있다 */
function keptMemory(w: ReturnType<typeof world>, before: Card | undefined, label: string): Card | undefined {
  const now = before && w.s.cards.find((c) => cardKey(c) === cardKey(before));
  if (before?.s === undefined) return now;
  assert.ok(now && now.s !== undefined, `${label}: 복습한 카드가 사라지거나 비었다`);
  const logs = w.log.filter((e) => e.itemId === before.itemId && e.dir === before.dir && e.changed);
  assert.ok(now.reps === before.reps || now.reps === before.reps + 1, `${label}: 횟수 ${before.reps} → ${now.reps}`);
  // 되돌린 판정은 판정 한 줄과 되돌림 한 줄로 남는다
  const undone = new Set(logs.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : [])));
  const live = logs.filter((e) => e.src !== 'undo' && !undone.has(e.id));
  if (now.reps === before.reps) assert.deepEqual([now.s, now.d, live.length], [before.s, before.d, 0], `${label}: 판정 없이 기억이 바뀜`);
  else assert.deepEqual([live.length, live[0]!.sBefore, live[0]!.sAfter], [1, before.s, now.s], `${label}: 판정과 기록이 맞지 않음`);
  return now;
}

test('읽는 글: 카드의 상태마다, 하루가 그 말을 알든 모르든, 뜻을 고쳤든 새 자료가 왔든, 선택·바꾸기·거두기·뜻 입력 뒤에 기억이 남고 고친 뜻이 보인다', () => {
  // file: 고치지 않음 / 뜻을 고친 뒤 새 자료가 그 값이 됨, 전의 값 그대로, 다른 값으로 바뀜, 그 행이 없어짐. 글은 그 말을 들고 있다
  for (const file of ['plain', 'same', 'old', 'third', 'gone'] as const) for (const st of STATES) for (const known of [true, false]) for (const op of ['pick', 'pick-take', 'replace-by-it', 'replace-it', 'gloss-over', 'pick-without-card'] as const) {
    const label = `${file}, ${st}, ${known ? '아는 말' : '모르는 말'}, ${op}`;
    const w = world([]);
    w.s.settings.courses = [EN];
    const entry = libRow('harbour', '항구');
    const put = () => {
      const up = promote(entry, '', DAY - 20);
      w.s.items.push(up.item);
      w.s.variants.push(...up.variants);
      const card = stateCard(entry.id, 'read', st, up.variants[0]!.id);
      if (card) w.s.cards.push(card);
      return card;
    };
    // 아는 말: 배운 뒤에 글을 넣어 글에 걸려 있다. 모르는 말: 글을 넣은 뒤에 배웠다
    let before: Card | undefined;
    if (known) before = put();
    paste(w, story(0));
    if (!known) before = put();
    let rows = [entry];
    if (file !== 'plain') {
      save(w, fixItem(w.s, entry.id, { ko: '항구, 포구' }, at(DAY - 1)));
      const row = { same: { ...entry, ko: '항구, 포구' }, old: entry, third: { ...entry, ko: '항만' }, gone: undefined }[file];
      const own = () => ({ mark: w.s.marks.find((m) => m.itemId === entry.id)!, flags: w.s.flags });
      const r = refix(entry.id, row, own(), w.s.variants.filter((v) => v.item === entry.id), w.s.cards.filter((c) => c.itemId === entry.id));
      save(w, { ...emptyChanges(), marks: r.marks, flags: r.flags, cards: r.cards, ...(r.entry ? { items: [{ ...w.s.items.find((it) => it.id === entry.id)!, ko: r.entry.ko }], variants: r.put, removedVariants: r.remove } : {}) });
      rows = row ? [fixEntry(row, own())] : [];
      assert.deepEqual(r.cards, [], label);
    }
    let d = startDay(w.s, at(DAY));
    save(w, d.changes);
    const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, d.seq + 1)); const moved = next !== d; d = next; if (moved) save(w, d.changes); return moved; };
    const outside = d.elsewhere?.includes(`${entry.id}|read`) === true;
    if (before && !known && st !== 'candidate' && st !== 'checked') assert.ok(outside, `${label}: 하루가 싣지 않은 카드의 열쇠를 안다`);
    // 복습 화면이 이 카드를 물으면 그날의 판정이 둘이 된다: 그 화면은 신고로 넘긴다(기억에 반영하지 않는다)
    while (d.phase === 'review') send({ type: 'flag' });
    const r = readOf(d)!;
    const a = r.pack.lines[0]!.text.indexOf('harbour');
    const word: [number, number] = [a, a + 7];
    const mine = () => lookup(d.packs[r.pack.id]!, 0, a, w.s, rows, [{ key: 'harbour', ko: ['피난처'] }]).senses.find((x) => x.itemId === entry.id)!;
    const dict = () => lookup(d.packs[r.pack.id]!, 0, a, w.s, rows, [{ key: 'harbour', ko: ['피난처'] }]).senses.find((x) => x.from === 'dict')!;
    if (op === 'pick' || op === 'pick-take') assert.ok(send({ type: 'pick', line: 0, sense: mine(), rank: 0 }), label);
    if (op === 'pick-take') send({ type: 'unpick', line: 0, word });
    if (op === 'replace-by-it') { send({ type: 'pick', line: 0, sense: dict(), rank: 1 }); send({ type: 'pick', line: 0, sense: mine(), rank: 0 }); }
    if (op === 'replace-it') { send({ type: 'pick', line: 0, sense: mine(), rank: 0 }); send({ type: 'pick', line: 0, sense: dict(), rank: 1 }); }
    if (op === 'gloss-over') { send({ type: 'pick', line: 0, sense: mine(), rank: 0 }); send({ type: 'gloss', line: 0, r: word, lemma: 'harbour', ko: '부두' }); }
    if (op === 'pick-without-card') {
      // 화면이 카드를 싣지 않고 보낸 선택: 저장된 카드가 있는데 하루가 모르면 없던 일이 된다. 빈 후보로 덮지 않는다
      const { card: _, ...bare } = mine();
      const moved = send({ type: 'pick', line: 0, sense: bare, rank: 0 });
      if (outside) assert.equal(moved, false, label);
    }
    const now = keptMemory(w, before, label);
    assert.equal(d.struck, undefined, label);
    assert.equal(w.s.items.filter((it) => it.id === entry.id).length, 1, `${label}: 항목`);
    assert.equal(w.s.variants.length, 1, `${label}: 예문`);
    if (file !== 'plain') {
      // 고친 뜻이 저장된 항목과 뜻 찾기에 보이고, 고침의 상태는 표대로다
      const fix = w.s.marks.find((m) => m.itemId === entry.id)!.fix?.ko;
      assert.deepEqual([w.s.items.find((it) => it.id === entry.id)!.ko, mine().ko], ['항구, 포구', '항구, 포구'], label);
      assert.deepEqual(fix && [fix.old, fix.changed, fix.gone], { same: undefined, old: ['항구', undefined, undefined], third: ['항만', true, undefined], gone: ['항구', undefined, true] }[file], label);
    }
    if (op === 'pick' && (known || st === 'none')) {
      // 5.4: 카드가 없으면 후보, 후보면 증거가 더해지고, 복습 중이면 몰랐음, 쉬어 가던 것은 풀려 내일
      const got = w.s.cards.find((c) => c.itemId === entry.id)!;
      const want = { none: ['candidate', 0], candidate: ['candidate', 0], active: ['active', 4], judgedToday: ['active', 3], checked: ['active', 4], heldByMisses: ['active', 3], heldByUser: ['active', 3] }[st];
      assert.deepEqual([got.status, got.reps], want, label);
      if (st === 'candidate') assert.deepEqual([got.evidenceAt, got.pinned], [[DAY - 2, DAY], true], label);
      if (st === 'heldByMisses' || st === 'heldByUser') assert.deepEqual([got.dueDay, got.lapses, got.heldBy], [DAY + 1, 0, undefined], label);
    }
    if (op === 'pick' && !known && before) assert.deepEqual(now?.status === 'suspended', false, `${label}: 가져온 카드 위에 적는다`);
    // 덱에서 온 후보(직접 넣은 것)는 거두어도 남는다
    if (st === 'candidate') assert.ok(w.s.cards.some((c) => c.itemId === entry.id), `${label}: 직접 넣은 후보`);
  }
});

test('대화: 카드의 상태마다 줄 보기에서 뜻을 열거나 새 상황에서 막히고 되어도 기억이 남는다. 묶음에 없는 말은 사건이 되지 않는다', () => {
  for (const st of STATES) for (const op of ['lookup', 'stuck', 'ok'] as const) {
    const label = `${st}, ${op}`;
    const w = world(builtin().slice(0, 1));
    const pack = w.s.packs[0]!;
    const tryout = pack.tryouts!.find((t) => t.when === 'now')!;
    const dir = op === 'lookup' ? 'listen' : 'produce';
    const item = op === 'lookup' ? pack.items.find((it) => it.kind === 'word' && !it.name)! : pack.items.find((it) => tryout.items.includes(it.id) && it.kind !== 'word')!;
    const line = pack.lines.find((l) => l.spans.some((sp) => sp.item === item.id && (dir === 'listen' || sp.cue)))!;
    // 어제 시작한 묶음: 오늘은 다시 듣는 날이라 새 상황까지 간다
    runDay(w, DAY - 1, ace);
    const before = stateCard(item.id, dir, st, `${pack.id}/${line.id}`);
    w.s.cards = w.s.cards.filter((c) => !(c.itemId === item.id && c.dir === dir));
    if (before) w.s.cards.push(before);
    w.log = [];
    if (op === 'lookup') {
      // 다시 듣는 날에는 줄 보기가 없다: 복습 화면에서 대상이 아닌 조각을 여는 길과 같은 evidence를 직접 부른다
      w.s.progress[0] = { ...w.s.progress[0]!, status: 'active', step: 'D2' };
      delete w.s.progress[0]!.endedDay;
    }
    let d = startDay(w.s, at(DAY));
    save(w, d.changes);
    let guard = 0;
    for (; guard < 300 && d.phase !== 'done'; guard++) {
      const step = d.phase === 'check' ? null : stepOf(d);
      if (!step) break;
      let e: object = { type: 'next' };
      if (step.kind === 'review') e = step.screen.dir === 'produce' ? { type: 'produce', result: 'known' } : { type: 'review', missed: [], replayed: false };
      else if (step.kind === 'questions') e = { type: 'answers', picked: [] };
      else if (step.kind === 'role') e = { type: 'role', ok: true };
      else if (step.kind === 'tryout') e = { type: 'tryout', result: op === 'stuck' && step.tryout.id === tryout.id ? 'stuck' : 'ok' };
      else if (step.kind === 'lines' && op === 'lookup' && step.line === pack.lines.indexOf(line)) {
        const none = dispatch(d, { type: 'lookup', itemId: 'zh:없는말:o1', line: step.line, at: d.seq }, at(DAY, guard));
        assert.equal(none, d, `${label}: 묶음에 없는 말`);
        const next = dispatch(d, { type: 'lookup', itemId: item.id, line: step.line, pos: line.spans.find((sp) => sp.item === item.id)!.r[0]![0], at: d.seq }, at(DAY, guard));
        save(w, next.changes);
        d = next;
      }
      // 복습 화면이 이 카드를 먼저 물으면 그날의 판정이 둘이 된다: 그 화면은 넘긴다
      if (step.kind === 'review' && step.screen.targets.some((t) => t.item.id === item.id)) e = { type: 'flag' };
      d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, guard + 1));
      save(w, d.changes);
    }
    assert.ok(guard < 300, label);
    keptMemory(w, before, label);
    assert.equal(d.struck, undefined, label);
  }
});

// ── 합치기: 뜻이 다른 말은 합치지 않고, 기억은 많이 복습한 쪽을 남긴다 ──────────

test('글에서 사전의 다른 뜻을 선택해도 덱에서 배운 뜻은 그 카드와 예문 그대로 남는다(붙여 넣은 글의 항목으로는 합치지 않는다)', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  paste(w, 'The mayor will address the crowd in the old square tonight, and nobody in the town expects the speech to be short or kind.');
  const card = learned(w, libRow('address', '주소'), { reps: 2, s: 13.8 });
  const run1 = runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'address', '연설하다'), rank: 1 }], e: { type: 'read', activeMs: 30_000 }, secs: 30 }) });
  assert.equal(run1.steps.at(-1)!.kind, 'done');
  for (let i = 1; i < 4; i++) runDay(w, DAY + i, ace);
  assert.deepEqual(w.s.cards.find((c) => c.itemId === 'en:address:uw1'), card);
  assert.equal(w.s.items.find((it) => it.id === 'en:address:uw1')!.aliasOf, undefined);
  const speech = w.s.cards.find((c) => c.itemId === 'en:address:d1')!;
  assert.ok(speech.srcRef!.startsWith(w.s.packs[0]!.id) && speech.reps <= 3 && speech.s !== 13.8, '연설하다는 제 문장과 제 기억');
  assert.deepEqual(notebook(w.s, [], { q: 'address' }, 'recent', at(DAY + 4)).rows.map((r) => r.item.ko).sort(), ['연설하다', '주소']);
});

test('대화의 말과 덱의 말: 뜻이 겹칠 때만 합치고, 둘 다 복습했으면 더 많이 복습한 쪽의 기억을 남긴다', () => {
  const setup = (ko: (packKo: string) => string, libCard: Partial<Card>, packCard?: Partial<Card>) => {
    const packs = builtin();
    const item = packs[0]!.items.find((it) => it.kind === 'word' && packs[0]!.items.filter((x) => x.lemma === it.lemma).length === 1)!;
    const w = world(packs);
    const e: LibEntry = { id: `zh:${item.lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma: item.lemma, key: item.lemma, read: item.read, ko: ko(item.ko), attrs: {}, ex: [{ text: `我們今天也說${item.lemma}這個詞。`, ko: '번역' }], tags: [], upload: 'u', n: 0 };
    save(w, adopt(w.s, { ...e, tags: tagsOf(e) }, at(DAY - 30)));
    w.s.cards = w.s.cards.map((c) => ({ ...c, status: 'active', s: 5, d: 3, dueDay: DAY + 40, lastDay: DAY - 1, reps: 2, ...libCard }));
    runDay(w, DAY, ace);
    if (packCard) w.s.cards = [...w.s.cards.filter((c) => c.itemId !== item.id), { itemId: item.id, dir: 'listen', status: 'active', evidenceAt: [DAY], s: 9, d: 4, dueDay: DAY + 50, lastDay: DAY, reps: 1, lapses: 0, shown: {}, ...packCard }];
    const before = structuredClone(w.s.cards);
    save(w, startDay(w.s, at(DAY + 1)).changes);
    return { w, item, e, before };
  };
  // 뜻이 다르다(要: 원하다와 ~해야 한다 같은 경우): 합치지 않고 둘 다 남는다
  const a = setup(() => '전혀 다른 뜻', {});
  assert.deepEqual([a.w.s.items.find((it) => it.id === a.e.id)!.aliasOf, a.w.s.cards.filter((c) => c.s !== undefined).length], [undefined, a.before.filter((c) => c.s !== undefined).length]);
  assert.deepEqual(a.w.s.cards.find((c) => c.itemId === a.e.id), a.before.find((c) => c.itemId === a.e.id));
  // 뜻이 겹친다: 합치고 기억이 따라간다
  const b = setup((k) => `${k}, 다른 말로`, {});
  assert.equal(b.w.s.items.find((it) => it.id === b.e.id)!.aliasOf, b.item.id);
  assert.deepEqual(b.w.s.cards.filter((c) => c.itemId === b.item.id && c.dir === 'listen').map((c) => [c.s, c.reps]), [[5, 2]]);
  // 둘 다 복습했다: 더 많이 복습한 쪽(자료실 7회, 묶음 1회)
  const c = setup((k) => k, { reps: 7, s: 60 }, { reps: 1, s: 9 });
  assert.deepEqual(c.w.s.cards.filter((x) => x.itemId === c.item.id && x.dir === 'listen').map((x) => [x.s, x.reps]), [[60, 7]]);
  // 묶음 쪽이 더 많거나 같으면 묶음 쪽
  const d = setup((k) => k, { reps: 2, s: 5 }, { reps: 2, s: 9 });
  assert.deepEqual(d.w.s.cards.filter((x) => x.itemId === d.item.id && x.dir === 'listen').map((x) => [x.s, x.reps]), [[9, 2]]);
  assert.equal(d.w.s.cards.some((x) => x.itemId === d.e.id), false);
});

test('뜻이 겹치는지: 조각 하나가 같거나 한쪽이 다른 쪽을 품으면 같은 뜻으로 본다', () => {
  const same = (x: string, y: string) => sameMeaning(x, y);
  assert.deepEqual([same('돈', '돈; 금전'), same('마시다', '(음료를) 마시다'), same('원하다, 바라다', '바라다'), same('주소', '주소지')], [true, true, true, true]);
  assert.deepEqual([same('주소', '연설하다'), same('원하다', '~해야 한다'), same('', '돈'), same('가', '가다')], [false, false, false, false]);
});

test('같은 줄의 두 자리에서 같은 말을 선택하고 한 자리를 거두면 카드는 남는다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  w.s.packs.push(...planText('The harbour was grey at dawn and the harbour was gold by noon, and nobody on the quay could say which of the two they liked better.', '', w.s, at(DAY - 1)).packs);
  let d = startDay(w.s, at(DAY));
  const text = w.s.packs[0]!.lines[0]!.text;
  const [a, b] = [text.indexOf('harbour'), text.lastIndexOf('harbour')];
  const send = (e: object) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, d.seq + 1)); save(w, d.changes); };
  send({ type: 'pick', line: 0, sense: { from: 'dict', lemma: 'harbour', ko: '항구', kind: 'word', r: [[a, a + 7]], newId: 'en:harbour:d1' }, rank: 0 });
  send({ type: 'pick', line: 0, sense: { from: 'mine', lemma: 'harbour', ko: '항구', kind: 'word', r: [[b, b + 7]], itemId: 'en:harbour:d1' }, rank: 0 });
  send({ type: 'unpick', line: 0, word: [b, b + 7] });
  assert.deepEqual([w.s.cards.map((c) => c.itemId), w.s.packs[0]!.lines[0]!.spans.length], [['en:harbour:d1'], 1]);
  send({ type: 'unpick', line: 0, word: [a, a + 7] });
  assert.deepEqual([w.s.cards, w.s.packs[0]!.lines[0]!.spans], [[], []]);
});

// ── 검토에서 나온 것 4~9 ────────────────────────────────────

test('하루가 열려 있는 동안 아직 시작하지 않은 글을 지우면 그 하루는 그 글을 내지 않고, 읽던 글을 지우면 다음 단계로 간다', () => {
  const w = readingWorld(2);
  const [a, b] = w.s.packs.map((p) => p.id) as [string, string];
  w.s.packs[1]!.lines[0]!.spans.push({ item: 'x', r: [[0, 3]] });
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  assert.equal(d.nextPack ?? readOf(d)?.pack.id, a);
  // 오늘 읽을 글(아직 시작 전이거나 막 시작한 것)을 지운다
  const gone = removeText(w.s, a, at(DAY, 1));
  save(w, gone);
  d = applyToDay(d, gone);
  assert.deepEqual([d.packs[a], d.progress[a], d.nextPack === a, d.stages.some((st, i) => st.pack === a && !d.doneStages.includes(i) && readOf(d)?.pack.id === a)], [undefined, undefined, false, false]);
  assert.equal(d.phase, 'done', '오늘 낼 글이 없다');
  assert.ok(stepOf(d).kind === 'done');
  assert.deepEqual(w.s.packs.map((p) => p.id), [b]);
  // 다음 날은 남은 글을 읽는다
  const r = runDay(w, DAY + 1, ace);
  assert.deepEqual(r.reads.filter((x) => x.kind === 'read').map((x) => x.pack.id), [b]);
  // 다시 읽기로 나올 글을 복습 화면에 있는 동안 지워도 같다
  const w2 = readingWorld(1);
  runDay(w2, DAY, ace, { read: (x) => (x.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(x.pack, 0, 'harbour', '항구'), rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  let d2 = startDay(w2.s, at(DAY + 1));
  save(w2, d2.changes);
  assert.equal(d2.phase, 'review');
  const gone2 = removeText(w2.s, w2.s.packs[0]!.id, at(DAY + 1, 1));
  save(w2, gone2);
  d2 = applyToDay(d2, gone2);
  d2 = dispatch(d2, { type: 'review', missed: [], replayed: false, at: d2.seq }, at(DAY + 1, 9));
  save(w2, d2.changes);
  assert.equal(d2.phase, 'done');
  assert.deepEqual([w2.s.packs, w2.s.cards.map((c) => [c.status, c.srcRef!.startsWith('v:')])], [[], [['active', true]]]);
  assert.ok(stepOf(d2).kind === 'done');
});

test('글을 지운 뒤: 그 말이 아직 시작하지 않은 다른 글에도 있어도 카드는 표현장에 보인다', () => {
  const w = readingWorld(2);
  const [a] = w.s.packs.map((p) => p.id) as [string];
  runDay(w, DAY, ace, { read: (x) => (x.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(x.pack, 0, 'harbour', '항구'), rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  // 둘째 글(아직 시작 전)에도 그 말이 걸려 있다: 넣을 때 찾은 것과 같다
  const second = w.s.packs[1]!;
  w.s.packs[1] = applyFound(second, findInText(second, w.s, []), w.s);
  assert.ok(w.s.packs[1]!.lines.some((l) => l.spans.some((sp) => sp.item === 'en:harbour:d1')));
  save(w, removeText(w.s, a, at(DAY, 500)));
  const rows = notebook(w.s, [], {}, 'recent', at(DAY + 1)).rows.map((r) => r.item.id);
  assert.deepEqual([rows, homeSummary(w.s, at(DAY + 1)).notebook.all], [['en:harbour:d1'], 1]);
  assert.equal(dueOn(w.s, at(DAY + 1)) + dueOn(w.s, at(DAY + 1), 1) >= 0, true);
});

test('빠진 것의 수와 [모두 되돌리기]: 쓸 문장이 없는 것(문장 제외)은 세지 않는다', () => {
  const w = readingWorld(1);
  const id = w.s.packs[0]!.id;
  runDay(w, DAY, ace, { read: (x) => (x.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(x.pack, 0, 'harbour', '항구') }, { type: 'pick', line: 2, sense: dictSense(x.pack, 2, 'shed', '헛간') }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  for (let i = 1; i <= 14; i++) w.s.days.push({ ...w.s.days[0]!, day: DAY + i, done: true });
  save(w, startDay(w.s, at(DAY + 15)).changes);
  w.s.flags.push({ sentenceRef: `${id}/L3`, at: 1, kind: 'odd', resolved: false });
  const nb = notebook(w.s, [], { lost: true }, 'recent', at(DAY + 15));
  assert.deepEqual([nb.counts.lost, nb.rows.map((r) => r.item.id), notebookCounts(w.s, DAY + 15).lost], [1, ['en:harbour:d1'], 1]);
  save(w, restoreLost(w.s, at(DAY + 15)));
  assert.deepEqual([w.s.cards.map((c) => c.itemId), notebookCounts(w.s, DAY + 15).lost], [['en:harbour:d1'], 0]);
});

test('전에 만난 사전의 말이 같은 글의 다른 곳에 걸려 있어도, 오늘 선택한 자리를 거두면 그 후보는 없어진다', () => {
  const w = readingWorld(0);
  w.s.items.push({ id: 'en:harbour:d1', rev: 1, kind: 'word', lemma: 'harbour', ko: '항구', by: 'dict', lang: 'en', met: DAY - 9 });
  paste(w, 'The old harbour was quiet that morning, and nobody on the long grey quay had anything to say about the weather. By noon the harbour was full of boats again.');
  assert.deepEqual(w.s.packs[0]!.lines.map((l) => l.spans.length), [1, 1]);
  let d = startDay(w.s, at(DAY));
  const a = w.s.packs[0]!.lines[0]!.text.indexOf('harbour');
  const send = (e: object) => { const n = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, d.seq + 1)); const moved = n !== d; d = n; save(w, d.changes); return moved; };
  send({ type: 'pick', line: 0, sense: lookup(d.packs[w.s.packs[0]!.id]!, 0, a, w.s, [], []).senses[0]!, rank: 0 });
  assert.equal(w.s.cards.length, 1);
  assert.ok(send({ type: 'unpick', line: 0, word: [a, a + 7] }));
  assert.deepEqual([w.s.cards, w.s.items.length, w.s.packs[0]!.lines.map((l) => l.spans.length)], [[], 1, [1, 1]], '후보만 없어지고 넣을 때 걸린 표시와 항목은 남는다');
});

test('줄마다 꺾인 글(PDF, 메일): 이어 붙여 문장으로 나누고, 붙임표로 꺾인 낱말을 잇고, 첫 줄을 제목으로 떼지 않는다. 낱말은 하나도 잃지 않는다', () => {
  const s = empty();
  const wrapped = 'The ferry had been out of service since\nMarch, and most people in the village\ngave up waiting for it. They bought a\nsecond boat instead, a small grey one\nthat smelled of diesel and oranges.\nNobody asked where the money came\nfrom, and nobody wanted to know.';
  assert.deepEqual(titleOf(wrapped), { title: '', body: wrapped });
  const plan = planText(wrapped, '', s, at(DAY));
  assert.deepEqual(plan.packs[0]!.lines.map((l) => [l.para, l.text]), [
    [1, 'The ferry had been out of service since March, and most people in the village gave up waiting for it.'],
    [1, 'They bought a second boat instead, a small grey one that smelled of diesel and oranges.'],
    [1, 'Nobody asked where the money came from, and nobody wanted to know.'],
  ]);
  assert.equal(plan.words, countWords(wrapped));
  // 붙임표로 꺾인 낱말
  const hyph = planText('The commit-\ntee will scru-\ntinize every proposal before the vote on Friday and the members\nwill then travel home by train or by boat to the small grey town.', '', s, at(DAY)).packs[0]!;
  assert.equal(hyph.lines[0]!.text, 'The committee will scrutinize every proposal before the vote on Friday and the members will then travel home by train or by boat to the small grey town.');
  // 빈 줄로 나뉜 꺾인 글: 문단은 빈 줄, 제목은 빈 줄 앞의 짧은 첫 줄
  const mixed = 'Title Here\n\nThe ferry had been out of service since\nMarch, and most people gave up waiting.\n\nThey bought a second boat instead, a small grey one\nthat smelled of diesel and of oranges every single day.';
  const t = titleOf(mixed);
  assert.equal(t.title, 'Title Here');
  assert.deepEqual(planText(t.body, t.title, s, at(DAY)).packs[0]!.lines.map((l) => [l.para, l.text]), [[1, 'The ferry had been out of service since March, and most people gave up waiting.'], [2, 'They bought a second boat instead, a small grey one that smelled of diesel and of oranges every single day.']]);
  // 꺾이지 않은 글: 짧은 첫 줄은 제목, 줄마다 문단(전과 같다)
  const plain = 'A Day at the Harbour\nThe ferry had been out of service since March, and most people in the village gave up waiting for it.\nThey bought a second boat instead.';
  assert.deepEqual([titleOf(plain).title, planText(titleOf(plain).body, '', s, at(DAY)).packs[0]!.lines.map((l) => l.para)], ['A Day at the Harbour', [1, 2]]);
  // 어느 경우에도 제목과 줄을 합치면 붙여 넣은 낱말이 모두 있다
  for (const text of [wrapped, mixed, plain, SAMPLE]) {
    const x = titleOf(text);
    const lines = planText(x.body, x.title, s, at(DAY)).packs.flatMap((p) => p.lines.map((l) => l.text)).join(' ');
    assert.equal(countWords(`${x.title} ${lines}`), countWords(text), text.slice(0, 20));
  }
});

test('문장 나누기: 달의 약어 뒤의 날짜와 번호 매긴 목록의 번호에서 끊지 않는다', () => {
  assert.deepEqual(sentencesOf('He arrived on Jan. 3 and left on Oct. 12. The report came in Dec. The team read it.'), ['He arrived on Jan. 3 and left on Oct. 12.', 'The report came in Dec.', 'The team read it.']);
  assert.deepEqual(sentencesOf('1. Pack early.'), ['1. Pack early.']);
  const list = planText('Things to bring on the long walk north\n\n1. Pack early and check the weather twice.\n2. Sleep well.\n3. Leave before sunrise and carry enough water for two days.', '', empty(), at(DAY)).packs[0]!;
  assert.deepEqual(list.lines.map((l) => [l.para, l.text]), [[1, 'Things to bring on the long walk north'], [2, '1. Pack early and check the weather twice.'], [3, '2. Sleep well.'], [4, '3. Leave before sunrise and carry enough water for two days.']]);
});

test('문장 색인: 시작하지 않은 묶음의 교체 문장은 쓰지 않는다. 내장 대화에서는 어떤 순서로 시작해도 문장을 모두 잃는 항목이 없다', () => {
  const packs = builtin();
  const [a, b] = packs as [Pack, Pack];
  // 둘째 묶음의 교체 문장이 첫째 묶음의 항목도 싣고 있다(more): 둘째 묶음을 시작하기 전에는 나오지 않는다
  const shared = a.items.find((it) => it.kind === 'word')!;
  b.variants![0] = { ...b.variants![0]!, more: [{ item: shared.id, r: [[0, 1]] }] };
  const refs = (started: string[]) => (buildIndex(packs, [], new Set(started), []).byItem[shared.id] ?? []).map((s) => s.ref);
  assert.equal(refs([a.id]).includes(b.variants![0]!.id), false);
  assert.equal(refs([a.id, b.id]).includes(b.variants![0]!.id), true);
  assert.deepEqual(buildIndex(packs, [], new Set(), []).byRef, {});
  // 내장 대화 4편의 모든 조합: 시작한 묶음의 항목은 문장이 하나는 있고, 상황 문구가 있던 항목은 그것도 남는다
  const fresh = builtin();
  for (let mask = 1; mask < 16; mask++) {
    const started = fresh.filter((_, i) => mask & (1 << i));
    const idx = buildIndex(fresh, [], new Set(started.map((p) => p.id)), []);
    for (const p of started) for (const it of p.items) {
      assert.ok((idx.byItem[it.id] ?? []).length > 0, `${mask} ${it.id}`);
      const cue = p.lines.some((l) => l.spans.some((sp) => sp.item === it.id && sp.cue));
      if (cue) assert.ok(idx.byItem[it.id]!.some((s) => s.spans.some((sp) => sp.item === it.id && sp.cue)), `${mask} ${it.id} 상황 문구`);
    }
  }
});

test('가져오는 묶음은 자료실의 ID로 항목을 정의하지 못한다: 저장소가 그 줄을 덮어 자료실에서 올라온 표시를 잃는다', () => {
  const pack: Pack = structuredClone(builtin()[0]!);
  const word = pack.items.find((it) => it.kind === 'word' && !it.name)!;
  const id = `zh:${word.lemma}:uw1`;
  for (const l of pack.lines) for (const sp of l.spans) if (sp.item === word.id) sp.item = id;
  for (const v of pack.variants ?? []) if (v.item === word.id) v.item = id;
  for (const t of pack.tryouts ?? []) t.items = t.items.map((x) => (x === word.id ? id : x));
  word.id = id;
  const res = checkPack({ ...pack, id: 'zh.d.test-9', rev: 1 }, []);
  assert.ok(!res.ok && res.errors.some((e) => e.where === `items.${id}` && e.message.includes('자료실')), JSON.stringify(res));
  assert.equal(checkPack(builtin()[0]!, []).ok, true);
});

test('뜻 찾기: 바탕말로 닿은 사전의 뜻이 이미 내 항목이면 내 것으로 나오고 카드를 싣는다(선택이 조용히 버려지지 않게)', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  paste(w, 'It was the fourth reason listed in the long report, and nobody in the office had read that far down the page before lunch.');
  // 글을 넣은 뒤에 다른 글에서 선택해 복습 중인 사전의 뜻
  w.s.items.push({ id: 'en:four:d1', rev: 1, kind: 'word', lemma: 'four', ko: '넷', by: 'dict', lang: 'en', met: DAY - 9 });
  w.s.variants.push({ id: 'v:old/L1:en:four:d1', item: 'en:four:d1', text: 'She has four old boats.', ko: '', r: [[8, 12]] });
  const card: Card = { itemId: 'en:four:d1', dir: 'read', status: 'active', evidenceAt: [DAY - 9], srcRef: 'v:old/L1:en:four:d1', s: 13.8, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 2, lapses: 0, shown: {} };
  w.s.cards.push(card);
  const d0 = startDay(w.s, at(DAY));
  const pack = readOf(d0)!.pack;
  const a = pack.lines[0]!.text.indexOf('fourth');
  const look = lookup(pack, 0, a, w.s, [], [{ key: 'fourth', ko: [], base: 'four' }, { key: 'four', ko: ['넷', '4'] }]);
  assert.deepEqual(look.senses.map((x) => [x.from, x.ko, x.itemId, x.newId, x.card?.reps]), [['mine', '넷', 'en:four:d1', undefined, 2], ['dict-base', '4', undefined, 'en:four:d2', undefined]]);
  const d = dispatch(d0, { type: 'pick', line: 0, sense: look.senses[0]!, rank: 0, at: d0.seq }, at(DAY, 3));
  assert.notEqual(d, d0, '선택이 반영된다');
  save(w, d.changes);
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.reps, c.lastGrade, c.s !== undefined]), [['en:four:d1', 3, 1, true]]);
});

test('글 넣기: 로마자로 쓴 다른 말(프랑스어)은 영어가 아닌 글이다', () => {
  const s = empty();
  assert.equal(planText('Bonjour tout le monde, je m’appelle Marie et j’habite à Paris depuis vingt ans avec ma famille et mon chien dans un petit appartement.', '', s, at(DAY)).problem, 'not-english');
  assert.equal(planText(SAMPLE, '', s, at(DAY)).problem, undefined);
  assert.equal(planText('Things to bring: a warm coat, two pairs of socks, food for three days, a map, matches, a torch, spare batteries, rope, a small tent.', '', s, at(DAY)).problem, undefined);
});

// ── 0.3.0이 뜻을 보지 않고 합친 기록 ────────────────────────

test('0.3.0이 합친 기록: 뜻이 겹치지 않는 합치기는 풀고, 덱의 뜻은 직접 넣은 후보로 다시 묻는다. 기억은 대화의 항목에 그대로다', () => {
  const rec = JSON.parse(readFileSync(new URL('./fixtures/merged-0.3.0.json', import.meta.url), 'utf8')) as { day: number; ids: { diff: string; same: string; known: string; starred: string; twin: string; targets: string[] }; snapshot: Omit<Snapshot, 'packs'> };
  const s: Snapshot = { ...rec.snapshot, packs: builtin() };
  const w = { s, log: [] };
  const { ids } = rec;
  const alias = (id: string) => w.s.items.find((it) => it.id === id)!.aliasOf;
  assert.deepEqual([ids.diff, ids.same, ids.known, ids.starred, ids.twin].map(alias), [ids.targets[0], ids.targets[1], ids.targets[2], ids.targets[3], ids.targets[3]], '0.3.0이 남긴 모습');
  const reviewed = structuredClone(w.s.cards.filter((c) => c.s !== undefined));
  const day = rec.day + 1;
  const d = startDay(w.s, at(day));
  assert.equal(d.struck, undefined);
  save(w, d.changes);
  // 뜻이 다른 셋은 풀리고, 뜻이 같은 하나는 그대로. 쌍둥이 행은 풀린 행을 가리킨다
  assert.deepEqual([ids.diff, ids.same, ids.known, ids.starred, ids.twin].map(alias), [undefined, ids.targets[1], undefined, undefined, ids.starred]);
  // 복습한 카드는 하나도 바뀌지 않았다
  for (const c of reviewed) assert.deepEqual(w.s.cards.find((x) => cardKey(x) === cardKey(c)), c, cardKey(c));
  // 풀린 덱의 뜻은 지워지지 않는 후보가 되어 그 예문으로 묻는다
  const fresh = w.s.cards.filter((c) => [ids.diff, ids.known, ids.starred].includes(c.itemId));
  assert.deepEqual(fresh.map((c) => [c.itemId, c.dir, c.status, c.pinned, c.srcRef]).sort(), [ids.diff, ids.known, ids.starred].map((id) => [id, 'listen', 'candidate', true, `v:${id}:1`]).sort());
  assert.equal(w.s.cards.some((c) => c.itemId === ids.twin || c.itemId === ids.same), false);
  // 표현장에 두 뜻이 따로 보인다
  const rows = notebook(w.s, [], {}, 'recent', at(day)).rows.map((r) => r.item.id);
  for (const id of [ids.diff, ids.known, ids.starred, ...ids.targets]) assert.ok(rows.includes(id), id);
  assert.equal(rows.includes(ids.same), false);
  // 다시 시작해도 더 바뀌지 않고(같은 날, 다음 날), 다시 합쳐지지 않는다
  const again = startDay(w.s, at(day, 50));
  assert.deepEqual([again.changes.items, again.changes.removedCards, again.changes.cards.filter((c) => c.status === 'candidate' && c.reps === 0 && !w.s.cards.some((x) => cardKey(x) === cardKey(c)))], [undefined, [], []]);
  for (let i = 0; i < 3; i++) runDay(w, day + i, ace);
  assert.deepEqual([ids.diff, ids.known, ids.starred].map(alias), [undefined, undefined, undefined]);
  for (const c of reviewed) assert.ok((w.s.cards.find((x) => cardKey(x) === cardKey(c))?.reps ?? -1) >= c.reps, cardKey(c));
  // 이런 기록이 없던 사람의 하루는 한 글자도 다르지 않다
  const plain = world(builtin());
  assert.deepEqual([startDay(plain.s, at(DAY)).changes.items, startDay(plain.s, at(DAY)).changes.cards], [undefined, []]);
});

// ── 잘못 선택한 뜻의 '몰랐음' 되돌리기(0.5.0) ──────────────────

test('복습 중인 말의 뜻을 잘못 선택했다가 그날 거두면 판정도 되돌아간다. 기록은 지우지 않고 되돌림 한 줄을 더한다', () => {
  const w = world([]);
  w.s.settings.courses = [EN];
  const card = learned(w, libRow('harbour', '항구'));
  paste(w, story(0));
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const send = (e: object, n = d.seq + 1) => { const next = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, n)); const moved = next !== d; d = next; if (moved) save(w, d.changes); return moved; };
  const pack = readOf(d)!.pack;
  const a = pack.lines[0]!.text.indexOf('harbour');
  const sense = () => lookup(d.packs[pack.id]!, 0, a, w.s, [], []).senses[0]!;
  send({ type: 'pick', line: 0, sense: sense(), rank: 0 });
  const missed = w.s.cards[0]!;
  assert.deepEqual([missed.reps, missed.lastGrade, missed.dueDay], [4, 1, DAY + 1]);
  // 저장해 둔 하루를 닫았다 열어도 되돌릴 수 있다
  d = JSON.parse(JSON.stringify(d));
  assert.ok(send({ type: 'unpick', line: 0, word: [a, a + 7] }));
  const back = w.s.cards[0]!;
  assert.deepEqual({ ...back, shown: card.shown }, card, '판정 전의 카드');
  assert.equal(d.struck, undefined);
  const logs = w.log.filter((e) => e.itemId === card.itemId);
  assert.deepEqual(logs.map((e) => [e.src, e.grade, e.changed, e.sBefore, e.sAfter, e.undoes]), [['lookup', 1, true, card.s, missed.s, undefined], ['undo', undefined, true, missed.s, card.s, logs[0]!.id]]);
  // 기억 곡선과 '최근에 틀린 것'은 되돌린 판정을 세지 않는다
  assert.equal(memoryOf(back.itemId, w.s, w.log, at(DAY, 99))!.reviews.length, 0);
  assert.equal(notebook(w.s, w.log, { recent: 'missed' }, 'recent', at(DAY, 99)).rows.length, 0);
  // 한 번 되돌린 것을 또 되돌리지 않는다
  assert.equal(send({ type: 'undo', itemId: card.itemId, dir: 'read' }), false);
  // 다시 선택하면 다시 적힌다
  send({ type: 'pick', line: 0, sense: sense(), rank: 0 });
  assert.equal(w.s.cards[0]!.reps, 4);
});

test('되돌리지 않는 때: 다음 날, 그 뒤에 다른 판정이 있을 때. 쉬어 가던 말은 다시 쉬어 가는 모습으로 돌아간다', () => {
  // 다음 날
  const w = world([]);
  w.s.settings.courses = [EN];
  const card = learned(w, libRow('harbour', '항구'));
  paste(w, story(0));
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: lookup(r.pack, 0, r.pack.lines[0]!.text.indexOf('harbour'), w.s, [], []).senses[0]!, rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  const d1 = startDay(w.s, at(DAY + 1));
  assert.equal(d1.undo, undefined);
  assert.equal(dispatch(d1, { type: 'undo', itemId: card.itemId, dir: 'read', at: d1.seq }, at(DAY + 1, 5)), d1);
  assert.equal(w.s.cards[0]!.reps, 4);
  // 그 뒤에 다른 판정(연습)이 끼었다
  const w2 = world([]);
  w2.s.settings.courses = [EN];
  learned(w2, libRow('harbour', '항구'));
  paste(w2, story(0));
  let d = startDay(w2.s, at(DAY));
  const a = readOf(d)!.pack.lines[0]!.text.indexOf('harbour');
  d = dispatch(d, { type: 'pick', line: 0, sense: lookup(readOf(d)!.pack, 0, a, w2.s, [], []).senses[0]!, rank: 0, at: d.seq }, at(DAY, 3));
  const other: Card = { ...d.cards['en:harbour:uw1|read']!, reps: 5, s: 1.5, lastMs: 123 };
  d = { ...d, cards: { ...d.cards, 'en:harbour:uw1|read': other } };
  const tried = dispatch(d, { type: 'unpick', line: 0, word: [a, a + 7], at: d.seq }, at(DAY, 9));
  assert.deepEqual([tried.cards['en:harbour:uw1|read'], tried.changes.log, tried.changes.cards], [other, [], []], '선택은 거두어지지만 그 뒤의 판정이 있어 카드는 그대로다');
  // 쉬어 가던 말
  const w3 = world([]);
  w3.s.settings.courses = [EN];
  const held = learned(w3, libRow('harbour', '항구'), { status: 'suspended', heldBy: 'user', lapses: 2 });
  paste(w3, story(0));
  let d3 = startDay(w3.s, at(DAY));
  d3 = dispatch(d3, { type: 'pick', line: 0, sense: lookup(readOf(d3)!.pack, 0, a, w3.s, [], []).senses[0]!, rank: 0, at: d3.seq }, at(DAY, 3));
  assert.equal(d3.cards['en:harbour:uw1|read']!.status, 'active');
  d3 = dispatch(d3, { type: 'unpick', line: 0, word: [a, a + 7], at: d3.seq }, at(DAY, 4));
  assert.deepEqual(d3.cards['en:harbour:uw1|read'], held);
  assert.equal(d3.changes.log.length, 0, '기억이 바뀌지 않은 되돌림은 기록에 적지 않는다');
});

test('대화의 줄 보기에서 잘못 연 뜻도 그날 되돌린다: 복습 중인 말은 판정이, 새로 생긴 후보는 후보가 없어진다', () => {
  const w = world(builtin().slice(0, 1));
  const pack = w.s.packs[0]!;
  const [known, fresh] = pack.lines[0]!.spans.map((sp) => pack.items.find((it) => it.id === sp.item)!).filter((it) => it.kind === 'word' && !it.name);
  const card: Card = { itemId: known!.id, dir: 'listen', status: 'active', evidenceAt: [DAY - 9], srcRef: `${pack.id}/${pack.lines[0]!.id}`, s: 12.5, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {} };
  w.s.cards.push(card);
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, d.seq + 1)); const moved = next !== d; d = next; if (moved) save(w, d.changes); return moved; };
  while (stepOf(d).kind !== 'lines') send(stepOf(d).kind === 'questions' ? { type: 'answers', picked: [] } : { type: 'next' });
  const pos = (id: string) => pack.lines[0]!.spans.find((sp) => sp.item === id)!.r[0]![0];
  send({ type: 'lookup', itemId: known!.id, line: 0, pos: pos(known!.id) });
  send({ type: 'lookup', itemId: fresh!.id, line: 0, pos: pos(fresh!.id) });
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.status, c.reps]).sort(), [[fresh!.id, 'candidate', 0], [known!.id, 'active', 4]].sort());
  assert.ok(send({ type: 'undo', itemId: known!.id, dir: 'listen' }));
  assert.ok(send({ type: 'undo', itemId: fresh!.id, dir: 'listen' }));
  assert.deepEqual(w.s.cards, [card]);
  assert.deepEqual(w.log.map((e) => e.src), ['lookup', 'undo']);
  assert.equal(d.tally.added, 0);
  assert.equal(d.struck, undefined);
  // 하루는 끝까지 간다
  for (let i = 0; i < 300 && d.phase !== 'done'; i++) { const s = stepOf(d); send(s.kind === 'role' ? { type: 'role', ok: true } : s.kind === 'tryout' ? { type: 'tryout', result: 'ok' } : s.kind === 'review' ? { type: 'review', missed: [], replayed: false } : { type: 'next' }); }
  assert.equal(d.phase, 'done');
});

test('읽은 것이 없는 읽는 날에 넣은 글은 오늘의 글이 된다: 잘못 넣은 글을 지우고 다시 넣었을 때, 글 없이 시작한 날', () => {
  // 잘못 넣은 글을 읽기 시작했다가 지우고 맞는 글을 넣는다
  const w = readingWorld(1);
  const wrong = w.s.packs[0]!.id;
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  assert.equal(readOf(d)!.pack.id, wrong);
  const gone = removeText(w.s, wrong, at(DAY, 1));
  save(w, gone);
  d = applyToDay(d, gone);
  assert.equal(d.phase, 'done');
  const right = planText(story(3), '맞는 글', w.s, at(DAY, 2)).packs;
  const added = { ...NO_CHANGES, packs: right };
  save(w, added);
  d = applyToDay(d, added);
  const r = readOf(d)!;
  assert.ok(r.kind === 'read' && r.pack.id === right[0]!.id && !r.again);
  assert.equal(d.record.done, false);
  save(w, d.changes);
  d = dispatch(d, { type: 'read', activeMs: 60_000, at: d.seq }, at(DAY, 90));
  save(w, d.changes);
  while (readOf(d)?.kind === 'chunk') { d = dispatch(d, { type: 'next', at: d.seq }, at(DAY, 100 + d.seq)); save(w, d.changes); }
  assert.deepEqual([d.phase, d.record.done, w.s.progress.find((p) => p.packId === right[0]!.id)!.status], ['done', true, 'done']);
  const sum = stepOf(d);
  assert.ok(sum.kind === 'done' && sum.summary.reading!.length === 1 && sum.summary.packTitle === '맞는 글');
  // 글 없이 시작한 읽는 날에 처음 넣은 글
  const w2 = readingWorld(0);
  w2.s.settings.courses = [EN];
  w2.s.packs.push(...planText(story(0), '어제 글', w2.s, at(DAY - 1)).packs);
  runDay(w2, DAY - 1, ace);
  let d2 = startDay(w2.s, at(DAY));
  // 오늘은 다시 읽기뿐이다. 그것을 하기 전에 새 글을 넣으면 새 글부터 읽는다
  const fresh = planText(story(1), '새 글', w2.s, at(DAY, 1)).packs;
  d2 = applyToDay(d2, { ...NO_CHANGES, packs: fresh });
  assert.equal(readOf(d2)!.pack.id, fresh[0]!.id);
  // 이미 오늘 글을 읽었으면 넣은 글은 다음 날의 것이다
  const w3 = readingWorld(1);
  const done = runDay(w3, DAY, ace).d;
  const late = applyToDay(done, { ...NO_CHANGES, packs: planText(story(2), '늦은 글', w3.s, at(DAY, 500)).packs });
  assert.deepEqual([late.phase, late.nextPack, late.record.done, late.packLeft], ['done', null, true, 1], '오늘은 그대로이고 읽을 글의 수만 는다');
  // 대화를 하는 날에는 넣은 글이 끼어들지 않는다
  const w4 = world(builtin());
  const talk = startDay(w4.s, at(DAY));
  assert.equal(applyToDay(talk, { ...NO_CHANGES, packs: planText(story(2), '', w4.s, at(DAY, 5)).packs }), talk);
});

test('줄마다 꺾인 글의 제목: 빈 줄이 없어도 짧은 첫 줄이 문장으로 끝나지 않고 다음 줄이 대문자로 시작하면 제목이다', () => {
  const s = empty();
  const text = 'The Ferry\nThe ferry had been out of service since\nMarch, and most people in the village\ngave up waiting for it. They bought a\nsecond boat instead, a small grey one\nthat smelled of diesel and oranges.';
  const t = titleOf(text);
  assert.equal(t.title, 'The Ferry');
  assert.equal(planText(t.body, t.title, s, at(DAY)).packs[0]!.lines[0]!.text, 'The ferry had been out of service since March, and most people in the village gave up waiting for it.');
  // 제목을 떼지 않고 넣어도 제목이 첫 문장에 붙지 않는다
  assert.deepEqual(planText(text, '', s, at(DAY)).packs[0]!.lines.slice(0, 2).map((l) => [l.para, l.text]), [[1, 'The Ferry'], [2, 'The ferry had been out of service since March, and most people in the village gave up waiting for it.']]);
  // 첫 줄이 다른 줄만큼 길면(문장의 앞 토막) 제목이 아니다
  const body = 'The ferry had been out of service since\nMarch, and most people in the village\ngave up waiting for it. They bought a\nsecond boat instead, a small grey one\nthat smelled of diesel and oranges.';
  assert.equal(titleOf(body).title, '');
  // 짧아도 다음 줄이 소문자로 이어지면 제목이 아니다
  assert.equal(titleOf('The ferry had\nbeen out of service since March, and most people in the\nvillage gave up waiting for it and bought a second boat\ninstead, a small grey one.').title, '');
});

test('글 넣기: 관사도 접속사도 없는 짧은 영어(조리법, 제목의 목록)는 받는다. 다른 말의 흔한 말이 많을 때만 영어가 아니다', () => {
  const s = empty();
  assert.equal(planText('Two cups flour. One spoon salt. Three eggs. Mix well. Bake forty minutes. Cool ten minutes. Slice thin. Serve warm. Keeps three days. Freezes well. Makes twelve.', '', s, at(DAY)).problem, undefined);
  assert.equal(planText('Markets fall again\nMayor opens new bridge\nStorm closes northern roads\nSchools reopen Monday\nFarmers expect record harvest\nCouncil delays vote\nTeam wins third title', '', s, at(DAY)).problem, undefined);
  assert.equal(planText('Bonjour tout le monde, je m’appelle Marie et j’habite à Paris depuis vingt ans avec ma famille et mon chien dans un petit appartement.', '', s, at(DAY)).problem, 'not-english');
  assert.equal(planText('Der Hund ist nicht im Garten und die Katze schläft auf dem Sofa, aber das Kind spielt mit dem Ball und der Vater liest die Zeitung.', '', s, at(DAY)).problem, 'not-english');
});

test('복습 화면의 문장이 오늘 지운 글의 것일 때 거기서 연 뜻: 그 문장과 항목을 남겨 다음에 물을 수 있다', () => {
  const w = readingWorld(1, 30);
  const id = w.s.packs[0]!.id;
  runDay(w, DAY, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'harbour', '항구'), rank: 0 }, { type: 'pick', line: 0, sense: dictSense(r.pack, 0, 'neighbours', '이웃', { lemma: 'neighbour', newId: 'en:neighbour:d1' }), rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  // 이웃은 벌써 익힌 말로 둔다: 내일 화면의 대상은 항구뿐이고 이웃은 그 문장에서 눌러 볼 수 있는 말이다
  w.s.cards = w.s.cards.filter((c) => c.itemId !== 'en:neighbour:d1');
  let d = startDay(w.s, at(DAY + 1));
  save(w, d.changes);
  const first = stepOf(d);
  assert.ok(first.kind === 'review' && first.screen.sentence.ref === `${id}/L1`);
  const gone = removeText(w.s, id, at(DAY + 1, 1));
  save(w, gone);
  d = applyToDay(d, gone);
  const pos = first.kind === 'review' ? first.screen.sentence.spans.find((sp) => sp.item === 'en:neighbour:d1')!.r[0]![0] : 0;
  d = dispatch(d, { type: 'lookup', itemId: 'en:neighbour:d1', line: 0, pos, at: d.seq }, at(DAY + 1, 5));
  save(w, d.changes);
  const card = w.s.cards.find((c) => c.itemId === 'en:neighbour:d1')!;
  assert.ok(card.srcRef!.startsWith('v:'), card.srcRef);
  assert.ok(w.s.variants.some((v) => v.id === card.srcRef && v.item === 'en:neighbour:d1' && v.text.includes('neighbours')));
  assert.ok(w.s.items.some((it) => it.id === 'en:neighbour:d1' && it.lang === 'en'));
  d = dispatch(d, { type: 'review', missed: [], replayed: false, at: d.seq }, at(DAY + 1, 9));
  save(w, d.changes);
  // 다음 날 그 문장으로 묻는다
  const r = runDay(w, DAY + 2, ace);
  assert.ok(r.steps.some((s) => s.kind === 'review' && s.screen.targets.some((t) => t.item.id === 'en:neighbour:d1') && s.screen.sentence.ref === card.srcRef));
});
