// 채점하는 연습(0.8.0): 성조, 배열, 빈칸, 대화를 한 날의 성조 셋, 다시 열 수 있는 것. 단어와 문장은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Drill, DrillEngine, LibEntry } from '../../src/engine/index.ts';
import { answerDrill, dispatch, drillCount, drillOf, finished, markDrill, planText, promote, startDay, startDrill, stepOf, tagsOf, toneOf, tonesOf } from '../../src/engine/index.ts';
import { ace, at, builtin, runDay, save, world } from './helpers.ts';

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
    w.s.cards.push({ itemId: e.id, dir: 'listen', status: 'active', pinned: true, evidenceAt: [DAY - 30], srcRef: `v:${e.id}:1`, s: 20, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, lastGrade: 3, reps: 2, lapses: 0, shown: {} });
  }
  return w;
}

test('성조: 읽기의 음절마다 성조를 채점한다. 3성이 이어질 때와 一·不의 바뀐 성조도 맞다. 처음 어긋난 자리를 알려 준다', () => {
  assert.deepEqual([tonesOf('垃圾', 'lèsè'), tonesOf('你好', 'nǐhǎo'), tonesOf('媽媽', 'māma'), tonesOf('這兒', 'zhèr')], [[4, 4], [3, 3], [1, 5], null]);
  const tone = (word: string, read: string): Drill => ({ kind: 'tone', itemId: 'x', mode: 'see', word, read, syllables: [], tones: tonesOf(word, read)!, ko: '' });
  const mark = (d: Drill, tones: number[]) => markDrill(d, { kind: 'tone', tones });
  assert.deepEqual(mark(tone('垃圾', 'lèsè'), [4, 4]), { ok: true, right: 'lèsè' });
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
  // 하루가 진행 중이면 연습을 시작하지 않는다(지금의 연습과 같다)
  w.s.cards[0] = { ...w.s.cards[0]!, dueDay: DAY };
  save(w, startDay(w.s, at(DAY, 100)).changes);
  assert.equal(startDrill(w.s, [], {}, 'tone', at(DAY, 101)), null);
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
  assert.deepEqual([' Give  up. ', 'give up', 'gave up', 'quit'].map((text) => markDrill(d, { kind: 'cloze', text }).ok), [true, true, false, false]);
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
  const api: DrillEngine = { drillCount, startDrill, drillOf, answerDrill, markDrill, toneOf, tonesOf, finished };
  assert.equal(Object.keys(api).length, 8);
});
