// 내 글 읽기의 규칙(0.4.0). 글은 이 시험을 위해 새로 지은 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, DictEntry, LibEntry, Pack, ReadStep, Sense, Snapshot } from '../../src/engine/index.ts';
import { applyToDay, checkOf, deckOfDay, dispatch, homeSummary, makeDeck, markItem, promote, notebook, notebookCounts, readOf, removeText, restoreLost, setDeck, startDay, stepOf, tagsOf } from '../../src/engine/index.ts';
import { TEXT, applyFound, chunkLines, cutsOf, findInText, lookup, lookupKeys, planText, sentencesOf } from '../../src/engine/reading.ts';
import { countWords, lemmaKeys, phraseKeys, phraseKeysOf } from '../../src/engine/forms.ts';
import { ZH, ace, at, beginner, builtin, runDay, save, world } from './helpers.ts';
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

test('뜻의 순서: 앞 단어와 꼴로 품사를 어림해 맞는 뜻을 앞에 둔다. 자료실의 뜻은 어긋날 때만 뒤로 간다', () => {
  const s = empty();
  const row = (lemma: string, ko: string, pos: string): LibEntry => ({ ...phrase(lemma, ko), id: `en:${lemma}:uw1`, kind: 'word', pos });
  const lib = [row('filter', '필터', '명사'), row('freeze', '얼다', '동사'), row('decline', '감소하다', '동사'), row('curve', '곡선; 구부리다', '명사'), row('large', '큰', '형용사')];
  const dict: DictEntry[] = [
    { key: 'filter', ko: ['여과기', '거르다'], pos: 'nv' }, { key: 'freeze', ko: ['얼다', '동결'], pos: 'vn' }, { key: 'freezer', ko: ['냉동고'], pos: 'n' }, { key: 'decline', ko: ['쇠퇴'], pos: 'n' },
    { key: 'curve', ko: ['굽다'], pos: 'v' }, { key: 'pet', ko: ['쓰다듬다', '애완동물'], pos: 'vn' }, { key: 'complicated', ko: ['복잡하다'], pos: 'a' }, { key: 'complicate', ko: ['복잡하게 하다'], pos: 'v' }, { key: 'large', ko: ['크다'], pos: 'a' },
  ];
  const text = 'We had to filter the water, and the filter was old. The pet hid behind the freezer near the old freezer\'s door while larger lakes froze. It is a complicated story of decline, but the decline was slow, and the river began to curve. She sold the frozen peas. From Farm to Filter.';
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
  assert.equal(tap('curve')[0], '곡선; 구부리다');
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
  const w = readingWorld(1);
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
  assert.deepEqual(pack.items.map((it) => [it.id, it.ko, it.by, it.lang, it.attrs?.level?.v]), [['en:harbour:d1', '항구', 'dict', 'en', '2'], ['en:shed:d1', '헛간', 'dict', 'en', undefined]]);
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
  assert.deepEqual([pack().lines[2]!.spans.map((sp) => sp.item), pack().items.filter((it) => it.by === 'dict').map((it) => it.id)], [['en:shed:d2'], ['en:shed:d2']]);
  send({ type: 'unpick', line: 2, word: place(2, 'shed') });
  assert.deepEqual([w.s.cards, d.tally.added, d.looked.includes('en:shed:d2')], [[], 0, false]);
  assert.deepEqual([w.s.packs[0]!.lines[2]!.spans, w.s.packs[0]!.items.filter((it) => it.by === 'dict')], [[], []]);
  // 넣을 때 찾은 표현
  const found = pack().lines[0]!.spans[0]!;
  send({ type: 'pick', line: 0, sense: { from: 'mine', lemma: 'come back', ko: '돌아오다', kind: 'expr', r: found.r, itemId: found.item }, rank: 0 });
  assert.equal(w.s.cards.length, 1);
  send({ type: 'unpick', line: 0, word: place(0, 'came') });
  assert.deepEqual([w.s.cards, pack().lines[0]!.spans], [[], [found]]);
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
  const kept = d;
  send({ type: 'unpick', line: 2, word: place(2, 'beans') });
  assert.equal(d, kept);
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
  assert.deepEqual([w.s.packs[0]!.lines.map((l) => l.spans.length), w.s.packs[0]!.items.length], [[0, 1], 1]);
  send({ type: 'unpick', line: 1, word: place(1) });
  assert.deepEqual([w.s.cards, w.s.packs[0]!.items], [[], []]);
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
  const item = w.s.packs.find((p) => p.id === b)!.items[0]!;
  const s2 = dictSense(r2.pack, 0, 'harbour', '항구');
  send({ type: 'pick', line: 0, sense: { ...s2, from: 'mine', itemId: item.id, item, newId: undefined }, rank: 0 });
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.srcRef, c.evidenceAt]), [['en:harbour:d1', `${b}/L1`, [DAY]]]);
  assert.equal(w.s.packs.find((p) => p.id === a)!.lines[0]!.spans.length, 1);
  send({ type: 'unpick', line: 0, word: s2.r[0] });
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.srcRef]), [['en:harbour:d1', `${b}/L1`]], '먼저 찾아본 글의 카드는 그대로');
  assert.deepEqual([w.s.packs.find((p) => p.id === a)!.lines[0]!.spans, w.s.packs.find((p) => p.id === a)!.items], [[], []]);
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
