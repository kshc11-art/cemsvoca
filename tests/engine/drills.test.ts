// 채점하는 연습(0.8.0): 성조, 배열, 빈칸, 대화를 한 날의 성조 셋, 다시 열 수 있는 것. 단어와 문장은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Drill, DrillEngine, LibEntry } from '../../src/engine/index.ts';
import { answerDrill, applyToPractice, backDrill, dispatch, fixItem, fixLine, holdItem, markItem, removeText, drillCount, drillOf, finished, markDrill, planText, promote, startDay, startDrill, stepOf, tagsOf, toneOf, tonesOf } from '../../src/engine/index.ts';
import { ace, at, builtin, runDay, save, world, steady } from './helpers.ts';
import { setTones } from '../../src/engine/drills.ts';

const DAY = 24_000;
const zh = (lemma: string, read: string, ko: string, ex: { seg: string[]; ko: string }): LibEntry => { const e: LibEntry = { id: `zh:${lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma, key: lemma, read, ko, attrs: {}, ex: [{ text: ex.seg.join(''), ko: ex.ko, seg: ex.seg, read: ex.seg.map(() => 'x') }], tags: [], upload: 'u', n: 0 }; return { ...e, tags: tagsOf(e) }; };
const ROWS = [
  zh('垃圾', 'lèsè', '쓰레기', { seg: ['請', '把', '垃圾', '拿', '出去', '。'], ko: '쓰레기를 내다 놓아 주세요.' }),
  zh('你好', 'nǐhǎo', '안녕하세요', { seg: ['你好', '，', '我', '是', '學生', '。'], ko: '안녕하세요, 저는 학생입니다.' }),
  zh('不要', 'búyào', '필요 없다', { seg: ['我', '不要', '這個', '。'], ko: '저는 이것이 필요 없어요.' }),
  zh('這兒', 'zhèr', '여기', { seg: ['這兒', '很', '好', '。'], ko: '여기는 좋다.' }),
];
function deckWorld() {
  const w = world([]);
  w.s.settings.courses = [];
  for (const e of ROWS) {
    const up = promote(e, '', DAY - 30);
    w.s.items.push(up.item);
    w.s.variants.push(...up.variants);
    if (e.lemma === '垃圾' || e.lemma === '這兒') w.s.cards.push({ itemId: e.id, dir: 'listen', status: 'active', pinned: true, evidenceAt: [DAY - 30], srcRef: `v:${e.id}:1`, s: 20, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, lastGrade: 3, reps: 2, lapses: 0, shown: {} });
  }
  return w;
}

test('성조: 읽기의 음절마다 성조를 채점한다. 3성이 이어질 때와 一·不의 바뀐 성조도 맞다. 처음 어긋난 자리를 알려 준다', () => {
  assert.deepEqual([tonesOf('垃圾', 'lèsè'), tonesOf('你好', 'nǐhǎo'), tonesOf('媽媽', 'māma'), tonesOf('這兒', 'zhèr')], [[4, 4], [3, 3], [1, 5], null]);
  const tone = (word: string, read: string): Drill => ({ kind: 'tone', itemId: 'x', mode: 'see', word, read, syllables: [], tones: tonesOf(word, read)!, ko: '' });
  const mark = (d: Drill, tones: number[]) => markDrill(d, { kind: 'tone', tones });
  assert.deepEqual(mark(tone('垃圾', 'lèsè'), [4, 4]), { ok: true, right: 'lèsè' });
  assert.deepEqual(mark(tone('你好', 'nǐhǎo'), [3, 3]), { ok: true, right: 'nǐhǎo', spoken: 'ní hǎo' });
  assert.deepEqual(mark(tone('垃圾', 'lèsè'), [4, 1]), { ok: false, wrongAt: 1, right: 'lèsè' });
  assert.deepEqual(mark(tone('垃圾', 'lèsè'), [4]), { ok: false, wrongAt: 1, right: 'lèsè' });
  // 3성 + 3성: 앞을 2성으로 들리는 대로 눌러도 맞다. 不要: 적힌 대로(2성)도 본래 성조(4성)도 맞다. 一: 1, 2, 4성
  assert.deepEqual([mark(tone('你好', 'nǐhǎo'), [3, 3]).ok, mark(tone('你好', 'nǐhǎo'), [2, 3]).ok, mark(tone('你好', 'nǐhǎo'), [3, 2]).ok], [true, true, false]);
  assert.deepEqual([mark(tone('不要', 'búyào'), [2, 4]).ok, mark(tone('不要', 'búyào'), [4, 4]).ok, mark(tone('不要', 'búyào'), [1, 4]).ok], [true, true, false]);
  assert.deepEqual([mark(tone('一百', 'yìbǎi'), [1, 3]).ok, mark(tone('一百', 'yìbǎi'), [4, 3]).ok, mark(tone('一百', 'yìbǎi'), [3, 3]).ok], [true, true, false]);
});

test('성조 연습: 맞힌 것은 어떤 카드도 움직이지 않고 기록만 남는다. 틀리면 그 단어의 말하기 쪽에 적힌다(카드가 없으면 후보, 있으면 몰랐음)', () => {
  const w = deckWorld();
  const produce: Card = { itemId: ROWS[1]!.id, dir: 'produce', status: 'active', pinned: true, evidenceAt: [DAY - 20], srcRef: `v:${ROWS[1]!.id}:1`, s: 9, d: 5, dueDay: DAY + 5, lastDay: DAY - 2, lastGrade: 3, reps: 2, lapses: 0, shown: {} };
  w.s.cards.push(produce);
  // 읽기를 음절로 나눌 수 없는 단어(這兒)는 문제가 되지 않는다
  assert.equal(drillCount(w.s, [], {}, 'tone', at(DAY)), 3);
  let p = startDrill(w.s, [], {}, 'tone', at(DAY))!;
  assert.deepEqual([p.kind, p.drills.length, p.drills.map((d) => (d.kind === 'tone' ? [d.word, d.syllables.join(' '), d.tones.join('')].join() : '')).sort()], ['tone', 3, ['不要,bu yao,24', '你好,ni hao,33', '垃圾,le se,44']]);
  const before = structuredClone(w.s.cards);
  const answers: Record<string, number[]> = { 垃圾: [4, 4], 你好: [1, 1], 不要: [1, 1] };
  for (let i = 0; i < 3; i++) {
    const d = drillOf(p)!;
    assert.ok(d.kind === 'tone');
    p = answerDrill(p, { kind: 'tone', tones: answers[d.word]! }, at(DAY, 10 + i));
    save(w, p.changes);
    assert.equal(p.results.at(-1)!.ok, d.word === '垃圾');
  }
  assert.equal(drillOf(p), null);
  const card = (id: string, dir: string) => w.s.cards.find((c) => c.itemId === id && c.dir === dir);
  // 듣기 카드는 어느 것도 움직이지 않는다. 맞힌 단어에는 말하기 카드가 생기지 않는다
  assert.deepEqual(w.s.cards.filter((c) => c.dir === 'listen'), before.filter((c) => c.dir === 'listen'));
  assert.equal(card(ROWS[0]!.id, 'produce'), undefined);
  // 틀린 단어: 말하기 카드가 있으면 몰랐음, 없으면 후보
  assert.deepEqual([card(ROWS[1]!.id, 'produce')!.lastGrade, card(ROWS[1]!.id, 'produce')!.lastDay, card(ROWS[2]!.id, 'produce')!.status], [1, DAY, 'candidate']);
  // 기록: 연습의 줄에는 grade가 없다
  const drills = w.log.filter((e) => e.src === 'drill');
  assert.deepEqual(drills.map((e) => [e.drill!.kind, e.grade, e.changed, e.dir]), [['tone', undefined, false, 'produce'], ['tone', undefined, false, 'produce'], ['tone', undefined, false, 'produce']]);
  assert.deepEqual(drills.map((e) => e.drill!.ok).sort(), [false, false, true]);
  assert.equal(w.log.filter((e) => e.src !== 'drill' && e.grade === 1).length, 1, '말하기 카드의 몰랐음은 따로 한 줄');
  // 0.9.0부터 하루가 열려 있어도 연습을 시작한다. 한 판의 양은 10, 20, 30
  w.s.cards[0] = { ...w.s.cards[0]!, dueDay: DAY };
  save(w, startDay(w.s, at(DAY, 100)).changes);
  assert.ok(startDrill(w.s, [], {}, 'tone', at(DAY, 101), { size: 20 })!.drills.length <= 20);
});

test('문장 배열(중국어): 번역을 보고 조각을 차례로 놓는다. 문장부호는 앞 조각에 붙고, 같은 조각끼리는 바꿔 놓아도 맞다. 틀려도 카드는 그대로다', () => {
  const w = deckWorld();
  // 4조각 이상인 예문만: 垃圾(5), 你好(4). 不要와 這兒은 3조각이라 빠진다
  assert.equal(drillCount(w.s, [], {}, 'order', at(DAY)), 2);
  let p = startDrill(w.s, [], {}, 'order', at(DAY))!;
  const first = drillOf(p)!;
  assert.ok(first.kind === 'order');
  assert.deepEqual(p.drills.map((d) => (d.kind === 'order' ? d.right.join('|') : '')).sort(), ['你好，|我|是|學生。', '請|把|垃圾|拿|出去。']);
  assert.deepEqual([...first.pieces].sort(), [...first.right].sort());
  assert.notDeepEqual(first.pieces, first.right, '섞여 있다');
  const before = structuredClone(w.s.cards);
  const good = first.right.map((x) => first.pieces.indexOf(x));
  assert.deepEqual(markDrill(first, { kind: 'order', order: good }), { ok: true, right: first.right.join('') });
  const bad = [good[1]!, good[0]!, ...good.slice(2)];
  assert.deepEqual(markDrill(first, { kind: 'order', order: bad }), { ok: false, wrongAt: 0, right: first.right.join('') });
  // 같은 조각이 둘이면 어느 것을 먼저 놓아도 맞다
  // 있을 수 없는 순서: 끝의 부호가 가운데에 있거나 쉼표로 끝난다. 그 밖의 다른 순서는 맞는지 기계가 모른다
  const odd = (right: string[], order: number[], lang: 'zh-TW' | 'en' = 'zh-TW') => markDrill({ kind: 'order', ref: 'r', itemId: 'x', lang, pieces: right, right, ko: '' }, { kind: 'order', order });
  assert.deepEqual([odd(['你好，', '請問', '要', '喝', '什麼？'], [1, 2, 3, 4, 0]).broken, odd(['下雨天', '我', '也', '去', '散步。'], [1, 0, 2, 3, 4]).broken, odd(['下雨天', '我', '也', '去', '散步。'], [0, 1, 4, 2, 3]).broken], [true, undefined, true]);
  assert.equal(odd(['你好。', '我', '姓', '林。'], [0, 2, 1, 3]).broken, undefined, '원래 문장의 가운데에 있던 마침표는 까닭이 아니다');
  assert.deepEqual([odd(['She left early,', 'because it rained,', 'and went home.'], [1, 0, 2], 'en').broken, odd(['She left early,', 'because it rained,', 'and went home.'], [0, 2, 1], 'en').broken], [undefined, true]);
  const twin: Drill = { kind: 'order', ref: 'r', itemId: 'x', lang: 'zh-TW', pieces: ['好', '很', '好', '我'], right: ['我', '很', '好', '好'], ko: '' };
  assert.deepEqual([markDrill(twin, { kind: 'order', order: [3, 1, 0, 2] }).ok, markDrill(twin, { kind: 'order', order: [3, 1, 2, 0] }).ok], [true, true]);
  p = answerDrill(p, { kind: 'order', order: bad }, at(DAY, 5));
  save(w, p.changes);
  assert.deepEqual([w.s.cards, w.log.map((e) => [e.src, e.drill?.ok, e.grade, e.sentenceRef === first.ref])], [before, [['drill', false, undefined, true]]]);
});

const TEXT = 'When the old sailor came back to the harbour last spring, most of the neighbours believed that he would give up within a month, because nobody had stayed for long. He did not give up.';
function textWorld() {
  const w = world([]);
  w.s.settings.courses = ['en.reading'];
  w.s.packs.push(...planText(TEXT, '', w.s, at(DAY - 3)).packs);
  const pick = (line: number, phrase: string, ko: string, id: string) => { const a = w.s.packs[0]!.lines[line]!.text.indexOf(phrase); return { type: 'pick', line, rank: 0, sense: { from: 'dict', lemma: phrase, ko, kind: /\s/.test(phrase) ? 'expr' : 'word', r: [[a, a + phrase.length]], newId: id } }; };
  runDay(w, DAY - 2, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [pick(0, 'give up', '그만두다', 'en:give up:d1') as never, pick(0, 'harbour', '항구', 'en:harbour:d1') as never], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  runDay(w, DAY - 1, ace);
  return w;
}

test('빈칸(영어): 내 글의 문장에서 찾아본 표현을 지우고 쳐 넣는다. 글에 쓰인 꼴과 기본형을 모두 받고 대소문자와 문장부호는 보지 않는다. 틀려도 카드는 그대로다', () => {
  const w = textWorld();
  // 표현만 낸다(단어는 복습이 이미 문장 속에서 묻는다)
  assert.equal(drillCount(w.s, [], {}, 'cloze', at(DAY)), 1);
  let p = startDrill(w.s, [], {}, 'cloze', at(DAY))!;
  const d = drillOf(p)!;
  assert.ok(d.kind === 'cloze');
  assert.deepEqual([d.before.endsWith('he would '), d.after.startsWith(' within a month'), d.ko, d.right], [true, true, '그만두다', ['give up']]);
  // 한 글자 다른 꼴(gave up)은 0.10.0부터 맞힌 것으로 받되 '어려움'이다(near)
  assert.deepEqual([' Give  up. ', 'give up', 'gave up', 'quit'].map((text) => [markDrill(d, { kind: 'cloze', text }).ok, markDrill(d, { kind: 'cloze', text }).near ?? false]), [[true, false], [true, false], [true, true], [false, false]]);
  const before = structuredClone(w.s.cards);
  p = answerDrill(p, { kind: 'cloze', text: 'quit' }, at(DAY, 5));
  save(w, p.changes);
  assert.deepEqual([w.s.cards, p.results, w.log.at(-1)!.drill, w.log.at(-1)!.itemId], [before, [{ ok: false, right: 'give up' }], { kind: 'cloze', ok: false, said: 'quit' }, 'en:give up:d1']);
});

test('덩어리 배열(영어): 내 글의 긴 문장을 끊어 읽기의 덩어리로 섞어 차례로 놓는다. 단어가 없는 문제라 기록은 문장을 가리킨다', () => {
  const w = textWorld();
  assert.equal(drillCount(w.s, [], {}, 'order', at(DAY)), 1);
  let p = startDrill(w.s, [], {}, 'order', at(DAY))!;
  const d = drillOf(p)!;
  assert.ok(d.kind === 'order' && d.lang === 'en' && d.right.length >= 3);
  assert.equal(d.right.join(' '), w.s.packs[0]!.lines[0]!.text);
  p = answerDrill(p, { kind: 'order', order: d.right.map((x) => d.pieces.indexOf(x)) }, at(DAY, 5));
  save(w, p.changes);
  assert.deepEqual([p.results.at(-1)!.ok, w.log.at(-1)!.itemId, w.log.at(-1)!.sentenceRef, w.log.at(-1)!.drill], [true, '', `${w.s.packs[0]!.id}/L1`, { kind: 'order', ok: true }]);
});

test('대화를 한 날의 끝: 그 대화의 단어 셋까지 성조를 누른다. 완료 화면 앞에 나오고, 누르지 않아도 하루는 마친 것이다. 영어의 날에는 없다', () => {
  const w = world(builtin().slice(0, 1));
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  let n = 0;
  const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as never, at(DAY, ++n * 5)); const ok = next !== d; if (ok) save(w, next.changes); d = next; return ok; };
  assert.equal(toneOf(d), null, '대화를 하는 동안에는 없다');
  for (let guard = 0; guard < 300 && stepOf(d).kind !== 'done'; guard++) send(ace(stepOf(d), d).e);
  assert.ok(stepOf(d).kind === 'done' && d.record.done);
  const first = toneOf(d)!;
  assert.ok(first.kind === 'tone' && d.tones!.drills.length === 3 && d.tones!.pack === w.s.packs[0]!.id);
  assert.ok(d.tones!.drills.every((x) => x.kind === 'tone' && w.s.packs[0]!.items.some((it) => it.id === x.itemId && !it.name)));
  const secs = d.record.secs.tryout;
  // 하나는 틀리고 둘은 맞힌다
  assert.ok(send({ type: 'tones', tones: first.tones.map((t) => (t === 1 ? 2 : 1)) }));
  assert.deepEqual([d.tones!.results.map((r) => r.ok), w.s.days.at(-1)!.secs.tryout > secs, stepOf(d).kind], [[false], true, 'done']);
  while (toneOf(d)) { const x = toneOf(d)!; assert.ok(x.kind === 'tone' && send({ type: 'tones', tones: x.tones })); }
  assert.deepEqual([d.tones!.results.map((r) => r.ok), send({ type: 'tones', tones: [1] })], [[false, true, true], false]);
  assert.deepEqual(w.log.filter((e) => e.src === 'drill').map((e) => [e.drill!.ok, e.grade]), [[false, undefined], [true, undefined], [true, undefined]]);
  // 다음 날에는 새로 정한다
  assert.equal(startDay(w.s, at(DAY + 1)).tones, undefined);
  // 영어의 날
  const en = world([]);
  en.s.settings.courses = ['en.reading'];
  en.s.packs.push(...planText(TEXT, '', en.s, at(DAY - 3)).packs);
  assert.equal(toneOf(runDay(en, DAY, ace).d), null);
});

test('다시 열 수 있는 것: 마친 대화와 다 읽은 글, 최근에 마친 것부터', () => {
  const w = textWorld();
  w.s.packs.push(...builtin().slice(0, 2));
  w.s.progress.push({ packId: w.s.packs[1]!.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 });
  assert.deepEqual(finished(w.s).map((x) => [x.pack.id, x.endedDay]), [[w.s.packs[0]!.id, DAY - 2], [w.s.packs[1]!.id, DAY - 8]]);
});

test('창구의 형(DrillEngine)과 내보낸 함수가 맞는다', () => {
  const api: DrillEngine = { drillCount, startDrill, drillOf, answerDrill, backDrill, markDrill, toneOf, tonesOf, finished };
  assert.equal(Object.keys(api).length, 9);
});

test('성조의 바뀜은 뒤의 음절에 달려 있다: 不은 4성 앞에서만 2성, 一은 4성 앞에서 2성, 1·2·3성 앞에서 4성, 끝과 第一, 수와 날짜에서는 1성', () => {
  const ok = (word: string, read: string, tones: number[]) => markDrill({ kind: 'tone', itemId: 'x', mode: 'see', word, read, syllables: [], tones: tonesOf(word, read)!, ko: '' }, { kind: 'tone', tones }).ok;
  // [단어, 읽기, 맞는 답들, 틀린 답들]
  const cases: [string, string, number[][], number[][]][] = [
    ['不好', 'bùhǎo', [[4, 3]], [[2, 3], [1, 3]]],
    ['不對', 'búduì', [[2, 4], [4, 4]], [[1, 4], [3, 4]]],
    ['不對', 'bùduì', [[2, 4], [4, 4]], [[1, 4]]],
    ['第一', 'dìyī', [[4, 1]], [[4, 2], [4, 4]]],
    ['一起', 'yìqǐ', [[4, 3], [1, 3]], [[2, 3]]],
    ['一樣', 'yíyàng', [[2, 4], [1, 4]], [[4, 4]]],
    ['一個', 'yíge', [[2, 5], [1, 5]], [[4, 5]]],
    ['一月', 'yīyuè', [[1, 4]], [[2, 4], [4, 4]]],
    ['十一', 'shíyī', [[2, 1]], [[2, 4], [2, 2]]],
    ['一百', 'yìbǎi', [[4, 3], [1, 3]], [[2, 3]]],
  ];
  for (const [word, read, right, wrong] of cases) {
    for (const x of right) assert.ok(ok(word, read, x), `${word} ${read} ${x} 맞다`);
    for (const x of wrong) assert.ok(!ok(word, read, x), `${word} ${read} ${x} 틀리다`);
  }
  // 보여 줄 답: 적힌 것과 소리 나는 것이 다르면 둘 다
  const shown = (word: string, read: string) => markDrill({ kind: 'tone', itemId: 'x', mode: 'see', word, read, syllables: ['a', 'b'], tones: tonesOf(word, read)!, ko: '' }, { kind: 'tone', tones: [] }).spoken;
  assert.deepEqual([shown('不對', 'bùduì'), shown('不好', 'bùhǎo'), shown('一起', 'yīqǐ')], ['bú duì', undefined, 'yì qǐ']);
  // 경성으로 적힌 不은 이미 소리 나는 대로다: 다른 소리를 덧붙이지 않는다. 그래도 2성과 4성은 맞다
  assert.deepEqual([shown('對不起', 'duìbuqǐ'), shown('忘不掉', 'wàngbudiào')], [undefined, undefined]);
  assert.ok(ok('忘不掉', 'wàngbudiào', [4, 5, 4]) && ok('忘不掉', 'wàngbudiào', [4, 2, 4]) && ok('忘不掉', 'wàngbudiào', [4, 4, 4]));
});

test('연습의 차례: 가장 오래전에 물은 것부터. 틀린 것은 다음 판에 다시 나오고, 같은 열 개만 되풀이하지 않는다', () => {
  const w = steady(world([]));
  w.s.settings.courses = [];
  const HAN = '甲乙丙丁戊己庚辛壬癸子丑';
  for (const ch of HAN) { const up = promote(zh(`${ch}天`, 'jiǎtiān', `뜻${ch}`, { seg: ['我', `${ch}天`, '。'], ko: '' }), '', DAY - 30); w.s.items.push(up.item); w.s.variants.push(...up.variants); }
  let p = startDrill(w.s, w.log, {}, 'tone', at(DAY))!;
  const first = p.drills.map((d) => (d.kind === 'tone' ? d.word : ''));
  assert.equal(first.length, 10);
  // 처음 둘은 틀리고 나머지는 맞힌다
  for (let i = 0; i < 10; i++) { const d = drillOf(p)!; p = answerDrill(p, { kind: 'tone', tones: i < 2 && d.kind === 'tone' ? [4, 4] : [3, 1] }, at(DAY, 10 + i)); save(w, p.changes); }
  const p2 = startDrill(w.s, w.log, {}, 'tone', at(DAY, 100))!;
  const second = p2.drills.map((d) => (d.kind === 'tone' ? d.word : ''));
  const never = [...HAN].map((ch) => `${ch}天`).filter((x) => !first.includes(x));
  assert.deepEqual(second.slice(0, 4), [first[0], first[1], ...never], '틀린 둘, 그다음 아직 묻지 않은 둘');
  assert.deepEqual(second.slice(4), first.slice(2, 8), '그다음은 오래전에 물은 것부터');
});

test('듣고 누른 성조가 틀린 것은 기록만 한다: 잘못 들은 것은 잘못 말한 것이 아니다', () => {
  const w = deckWorld();
  let p = startDrill(w.s, [], {}, 'tone', at(DAY))!;
  while (drillOf(p)) {
    const d = drillOf(p)!;
    assert.ok(d.kind === 'tone' && (d.mode === 'hear') === (d.word === '垃圾'));
    p = answerDrill(p, { kind: 'tone', tones: [1, 1] }, at(DAY, 5 + p.at));
    save(w, p.changes);
  }
  assert.deepEqual(w.s.cards.filter((c) => c.dir === 'produce').map((c) => c.itemId).sort(), [ROWS[1]!.id, ROWS[2]!.id].sort(), '보고 누른 둘만 말하기 쪽에 적힌다');
  assert.equal(w.log.filter((e) => e.src === 'drill' && !e.drill!.ok).length, 3);
});

test('잘못 누른 답은 다음 답 전까지 거둘 수 있다: 카드가 전의 모습으로 돌아가고 그 문제를 다시 낸다(연습과 하루의 끝)', () => {
  const w = deckWorld();
  const produce: Card = { itemId: ROWS[1]!.id, dir: 'produce', status: 'active', pinned: true, evidenceAt: [DAY - 20], srcRef: `v:${ROWS[1]!.id}:1`, s: 30, d: 5, dueDay: DAY + 25, lastDay: DAY - 5, lastGrade: 3, reps: 4, lapses: 0, shown: {} };
  w.s.cards.push(produce);
  let p = startDrill(w.s, [], { q: '你好' }, 'tone', at(DAY))!;
  assert.equal(backDrill(p, at(DAY, 1)), p, '거둘 답이 없으면 그대로다');
  p = answerDrill(p, { kind: 'tone', tones: [1, 1] }, at(DAY, 5));
  save(w, p.changes);
  assert.equal(w.s.cards.find((c) => c.dir === 'produce')!.lastGrade, 1);
  p = backDrill(p, at(DAY, 6));
  save(w, p.changes);
  assert.deepEqual([w.s.cards.find((c) => c.dir === 'produce'), p.at, p.results, drillOf(p)!.itemId], [produce, 0, [], ROWS[1]!.id]);
  // 기록은 지우지 않고 되돌림 줄을 더한다: 최근 틀림과 다음 판의 차례가 그 답을 세지 않는다
  assert.deepEqual(w.log.map((e) => e.src).sort(), ['drill', 'lookup', 'undo', 'undo']);
  p = answerDrill(p, { kind: 'tone', tones: [3, 3] }, at(DAY, 7));
  save(w, p.changes);
  assert.deepEqual([w.s.cards.find((c) => c.dir === 'produce'), p.results.map((r) => r.ok)], [produce, [true]]);
  // 한 번 거둔 뒤에는 더 거둘 것이 없다(마지막 답 하나만)
  const once = backDrill(p, at(DAY, 8));
  assert.deepEqual([once.at, backDrill(once, at(DAY, 9)) === once], [0, true]);
  // 하루의 끝
  const d0 = world(builtin().slice(0, 1));
  let d = startDay(d0.s, at(DAY));
  let n = 0;
  const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as never, at(DAY, ++n * 5)); const moved = next !== d; if (moved) save(d0, next.changes); d = next; return moved; };
  for (let guard = 0; guard < 300 && stepOf(d).kind !== 'done'; guard++) send(ace(stepOf(d), d).e);
  const q = toneOf(d)!;
  assert.equal(send({ type: 'tones', tones: [], back: true }), false);
  assert.ok(q.kind === 'tone' && send({ type: 'tones', tones: q.tones.map((x) => (x === 1 ? 2 : 1)) }));
  const cardsAfter = structuredClone(d0.s.cards);
  assert.ok(send({ type: 'tones', tones: [], back: true }));
  assert.deepEqual([d.tones!.at, d.tones!.results, toneOf(d)!.itemId, d0.s.cards.length <= cardsAfter.length], [0, [], q.itemId, true]);
  assert.ok(send({ type: 'tones', tones: q.tones }));
  assert.deepEqual(d.tones!.results.map((r) => r.ok), [true]);
});

test('문장 배열(중국어)은 마친 대화의 줄이 먼저다: 듣고 말해 본 문장. 없으면 낱말 파일의 예문', () => {
  const w = steady(deckWorld());
  const talk = builtin()[0]!;
  w.s.packs.push(talk);
  w.s.progress.push({ packId: talk.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 });
  const p = startDrill(w.s, [], {}, 'order', at(DAY))!;
  const refs = p.drills.map((d) => (d.kind === 'order' ? d.ref : ''));
  const lines = refs.filter((r) => r.startsWith(`${talk.id}/`));
  assert.ok(lines.length > 0 && new Set(lines).size === lines.length, '대화의 줄이 문제가 되고 같은 줄은 한 번만');
  for (const d of p.drills) if (d.kind === 'order' && d.ref.startsWith(`${talk.id}/`)) {
    const line = talk.lines.find((l) => `${talk.id}/${l.id}` === d.ref)!;
    assert.deepEqual([d.right.join(''), d.ko, d.right.length >= 4], [line.text, line.ko, true]);
  }
  assert.ok(refs.indexOf(lines[0]!) < refs.findIndex((r) => r.startsWith('v:')) || !refs.some((r) => r.startsWith('v:')), '대화의 줄이 예문보다 앞이다');
});

test('빈칸과 덩어리는 읽은 줄에서만 나온다: 읽는 중인 글의 뒤쪽 줄은 보이지 않는다', () => {
  const w = world([]);
  w.s.settings.courses = ['en.reading'];
  const long = 'When the old sailor came back to the harbour last spring, most of the neighbours believed that he would give up within a month, because nobody had stayed for long.';
  w.s.packs.push(...planText(`${long}\n\n${long.replace('sailor', 'baker')}`, '', w.s, at(DAY - 3)).packs);
  const id = w.s.packs[0]!.id;
  assert.equal(drillCount(w.s, [], {}, 'order', at(DAY)), 0, '시작하지 않은 글');
  // 첫 문단까지만 읽었다
  runDay(w, DAY - 2, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { e: { type: 'read', activeMs: 60_000, upTo: 1 }, secs: 60 }) });
  assert.equal(w.s.progress[0]!.para, 2);
  assert.deepEqual(startDrill(w.s, [], {}, 'order', at(DAY))!.drills.map((d) => d.kind === 'order' && d.ref), [`${id}/L1`]);
  w.s.packs[0]!.lines[1]!.spans.push({ item: 'en:give up:d1', r: [[long.indexOf('give up'), long.indexOf('give up') + 7]] });
  w.s.items.push({ id: 'en:give up:d1', rev: 1, kind: 'expr', lemma: 'give up', ko: '그만두다', by: 'dict', lang: 'en' });
  assert.equal(drillCount(w.s, [], {}, 'cloze', at(DAY)), 0, '읽지 않은 줄의 표현');
});

test('연습 도중에 밖에서 생긴 변경을 연습이 받는다: 뺀 단어의 남은 문제는 빠지고, 고친 읽기는 열린 문제의 성조가 되며, 연습이 든 카드의 사본이 밖의 변경을 덮지 않는다', () => {
  const w = deckWorld();
  const produce: Card = { itemId: ROWS[1]!.id, dir: 'produce', status: 'active', pinned: true, evidenceAt: [DAY - 20], srcRef: `v:${ROWS[1]!.id}:1`, s: 30, d: 5, dueDay: DAY + 25, lastDay: DAY - 5, lastGrade: 3, reps: 4, lapses: 0, shown: {} };
  w.s.cards.push(produce);
  let p = startDrill(w.s, [], {}, 'tone', at(DAY))!;
  const outside = (ch: ReturnType<typeof holdItem>) => { save(w, ch); const next = applyToPractice(p, ch) as typeof p; p = next; };
  // 북마크: 연습과 상관없는 변경은 연습을 그대로 둔다
  const same = p;
  outside(markItem(w.s, ROWS[0]!.id, { star: true }, at(DAY, 1)));
  assert.equal(p, same);
  // 읽기를 고침: 아직 열린 그 단어의 문제는 고친 읽기로 채점한다
  outside(fixItem(w.s, ROWS[2]!.id, { read: 'bùyào' }, at(DAY, 2)));
  const fixed = p.drills.find((d) => d.kind === 'tone' && d.word === '不要')!;
  assert.deepEqual(fixed.kind === 'tone' && [fixed.read, fixed.tones], ['bùyào', [4, 4]]);
  // 그 단어를 뺌(보류): 남은 문제에서 빠지고, 연습이 든 카드의 사본이 보류를 되돌리지 않는다
  outside(holdItem(w.s, ROWS[1]!.id, at(DAY, 3)));
  assert.deepEqual(p.drills.map((d) => (d.kind === 'tone' ? d.word : '')).sort(), ['不要', '垃圾']);
  while (drillOf(p)) { p = answerDrill(p, { kind: 'tone', tones: [1, 1] }, at(DAY, 10 + p.at)); save(w, p.changes); }
  const held = w.s.cards.find((c) => c.itemId === ROWS[1]!.id && c.dir === 'produce')!;
  assert.deepEqual([held.status, held.heldBy, held.s, held.lastGrade], ['suspended', 'user', 30, 3]);
  // 답한 뒤에 밖에서 그 카드가 바뀌면, 그 답을 거두어도 밖의 변경은 남는다
  const made = w.s.cards.find((c) => c.itemId === ROWS[2]!.id && c.dir === 'produce')!;
  assert.equal(made.status, 'candidate');
  outside({ ...holdItem(w.s, ROWS[2]!.id, at(DAY, 20)) });
  p = backDrill(p, at(DAY, 21));
  save(w, p.changes);
  assert.equal(w.s.cards.find((c) => c.itemId === ROWS[2]!.id && c.dir === 'produce')!.status, 'suspended');
});

test('배열과 빈칸 도중: 그 문장을 제외하거나 고치거나 글을 지우면 열린 문제가 빠지거나 고친 문장이 된다', () => {
  const w = deckWorld();
  let p = startDrill(w.s, [], {}, 'order', at(DAY))!;
  const [a, b] = p.drills as [Extract<Drill, { kind: 'order' }>, Extract<Drill, { kind: 'order' }>];
  // 둘째 문제의 번역을 고침: 열린 문제에 보인다
  let ch = fixLine(w.s, b.ref, { ko: '고친 번역' }, at(DAY, 1));
  save(w, ch);
  p = applyToPractice(p, ch) as typeof p;
  assert.equal(p.drills[1]!.ko, '고친 번역');
  // 둘째 문제의 문장을 제외: 빠진다. 지금 보이는 첫 문제는 그대로다
  ch = { ...ch, flags: [{ sentenceRef: b.ref, at: 1, kind: 'odd', resolved: false }], variants: [] };
  p = applyToPractice(p, ch) as typeof p;
  assert.deepEqual(p.drills.map((d) => d.kind === 'order' && d.ref), [a.ref]);
  // 영어: 글을 지우면 그 글의 열린 문제가 빠진다
  const t = textWorld();
  let q = startDrill(t.s, [], {}, 'cloze', at(DAY))!;
  const gone = removeText(t.s, t.s.packs[0]!.id, at(DAY, 1));
  save(t, gone);
  q = applyToPractice(q, gone) as typeof q;
  assert.deepEqual([q.drills, drillOf(q)], [[], null]);
});

test('하루의 끝의 성조: 오늘 한 중국어 대화 모두에서, 오늘 뜻을 연 단어가 먼저이고, 같은 글자의 단어는 한 번만 묻는다', () => {
  const [a, b] = builtin().slice(0, 2) as [ReturnType<typeof builtin>[number], ReturnType<typeof builtin>[number]];
  const w = world([a, b]);
  let d = startDay(w.s, at(DAY));
  // 오늘 두 대화를 했고, 둘째 대화에서 한 단어의 뜻을 열었다. 첫 대화에는 같은 글자의 단어가 두 뜻으로 있다
  const twin = a.items.find((it) => it.kind === 'word' && !it.name && it.read)!;
  const opened = b.items.find((it) => it.kind === 'word' && !it.name && it.read && !a.items.some((x) => x.lemma === it.lemma))!;
  d = { ...d, packs: { [a.id]: { ...a, items: [{ ...twin, id: `${twin.id}-2`, ko: '다른 뜻' }, ...a.items] }, [b.id]: b }, touched: [a.id, b.id], looked: [opened.id], phase: 'lesson' };
  setTones(d);
  const words = d.tones!.drills.map((x) => (x.kind === 'tone' ? x.word : ''));
  assert.deepEqual([words[0], new Set(words).size, words.length, words.filter((x) => x === twin.lemma).length <= 1], [opened.lemma, 3, 3, true]);
});

test('복습에서 뺀 단어와 대만에서 쓰지 않는 말로 적은 단어는 어느 연습에도 나오지 않는다', () => {
  const w = deckWorld();
  assert.deepEqual([drillCount(w.s, [], {}, 'tone', at(DAY)), drillCount(w.s, [], {}, 'order', at(DAY))], [3, 2]);
  save(w, holdItem(w.s, ROWS[0]!.id, at(DAY, 1)));
  save(w, fixItem(w.s, ROWS[1]!.id, { tw: true }, at(DAY, 2)));
  assert.deepEqual([drillCount(w.s, [], {}, 'tone', at(DAY)), drillCount(w.s, [], {}, 'order', at(DAY)), startDrill(w.s, [], {}, 'tone', at(DAY))!.drills.map((d) => d.kind === 'tone' && d.word)], [1, 0, ['不要']]);
});

test('한 판에 같은 글자의 단어는 한 번만 묻는다. 연습에 쓴 시간은 하루와 같이 센다(오래 쉰 사이는 한도까지만)', () => {
  const w = deckWorld();
  const twin = promote(zh('垃圾', 'lèsè', '쓰레기 같은 것', { seg: ['這', '是', '垃圾', '。'], ko: '' }), '', DAY - 30);
  w.s.items.push({ ...twin.item, id: 'zh:垃圾:uw2' });
  let p = startDrill(w.s, [], {}, 'tone', at(DAY))!;
  assert.deepEqual(p.drills.map((d) => (d.kind === 'tone' ? d.word : '')).sort(), ['不要', '你好', '垃圾']);
  assert.equal(p.secs, 0);
  p = answerDrill(p, { kind: 'tone', tones: [1, 1] }, at(DAY, 8));
  p = answerDrill(p, { kind: 'tone', tones: [1, 1] }, at(DAY, 8 + 3 * 3600));
  assert.equal(p.secs, 8 + 60);
});
