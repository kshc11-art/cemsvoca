// 내 글 읽기의 규칙(0.4.0). 글은 이 시험을 위해 새로 지은 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { DictEntry, LibEntry, ReadStep, Sense, Snapshot } from '../../src/engine/index.ts';
import { dispatch, markItem, notebook, notebookCounts, readOf, removeText, restoreLost, startDay, stepOf, tagsOf } from '../../src/engine/index.ts';
import { TEXT, applyFound, chunkLines, cutsOf, findInText, lookup, lookupKeys, planText, sentencesOf } from '../../src/engine/reading.ts';
import { countWords, lemmaKeys, phraseKeys, phraseKeysOf } from '../../src/engine/forms.ts';
import { ZH, ace, at, builtin, runDay, save, world } from './helpers.ts';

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
