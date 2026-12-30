// 0.14.0 자료를 문장으로: 같은 말이 다른 문맥으로(복습의 문장과 연어), 교재 문장을 단어에 맞추기, 예문 보관함, 한국어를 보고 쓰기. 지어낸 낱말로 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Item, Variant } from '../../src/engine/index.ts';
import { buildIndex, rankSentences } from '../../src/engine/sentences.ts';

const ID = 'en:lantern:uw1';
const item = (o: Partial<Item> = {}): Item => ({ id: ID, rev: 1, kind: 'word', lemma: 'lantern', ko: '등불', by: 'library', lang: 'en', extra: { colloc: 'light the lantern, lantern oil, bright' }, ...o });
const v = (n: number, text: string, dull = false): Variant => ({ id: `v:${ID}:${n}`, item: ID, text, ko: `번역 ${n}`, r: [[text.indexOf('lantern'), text.indexOf('lantern') + 7]], origin: 'user', ...(dull ? { dull: true as const } : {}) });
const VS = [v(1, 'The lantern is here.', true), v(2, 'She lit the lantern before the storm came.'), v(3, 'They hung a lantern over the door.'), v(4, 'A lantern is a lamp.', true)];
const card = (o: Partial<Card> = {}): Card => ({ itemId: ID, dir: 'read', status: 'active', evidenceAt: [1], srcRef: VS[1]!.id, s: 12, d: 5, dueDay: 110, lastDay: 100, lastGrade: 3, reps: 4, lapses: 0, shown: { [VS[1]!.id]: { day: 100, n: 4 } }, lastRef: VS[1]!.id, ...o });
const index = (flags: { sentenceRef: string; resolved: boolean }[] = [], it = item()) => buildIndex([], VS, new Set(), flags.map((f) => ({ ...f, at: 1, kind: 'odd' })), [it]);

test('복습의 문장: 새 카드와 방금 틀린 카드는 처음 문장이다. 그 뒤로는 다른 예문을 돌려 내되 좋은 예문이 밋밋한 것보다 먼저다', () => {
  const idx = index();
  assert.equal(rankSentences(card({ reps: 1 }), idx, 7)[0]!.ref, VS[1]!.id);
  assert.equal(rankSentences(card({ lastGrade: 1 }), idx, 7)[0]!.ref, VS[1]!.id);
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const order = rankSentences(card(), idx, seed).map((s) => s.ref.split(':').pop());
    // 바로 전의 문장(2)은 맨 뒤, 좋은 것(3)이 밋밋한 것(1, 4)보다 앞
    assert.deepEqual([order[0], order.at(-1), order.slice(1, 3).sort()], ['3', '2', ['1', '4']], `씨앗 ${seed}`);
  }
  // 순서를 고정한 설정(무작위 끔)은 0.13.0과 같다: 가장 오래전 문장부터
  assert.deepEqual(rankSentences(card(), idx).map((s) => s.ref.split(':').pop()), ['1', '3', '4', '2']);
});

test('연어가 문맥이 된다: 간격이 7일을 넘은 읽기·듣기 카드는 세 번에 한 번 그 말이 든 연어를 낸다. 낱말 하나뿐인 조각, 사용자가 제외한 연어, 말하기 카드, 간격이 짧은 카드에는 내지 않는다', () => {
  const idx = index();
  assert.deepEqual(idx.colloc[ID]!.map((s) => [s.ref, s.text, s.colloc, s.spans[0]!.r]), [[`c:${ID}:1`, 'light the lantern', true, [[10, 17]]], [`c:${ID}:2`, 'lantern oil', true, [[0, 7]]]]);
  // 그 말의 문장(빈칸, 플래시카드, 처음 문장이 쓰는 것)에는 들지 않는다
  assert.equal(idx.byItem[ID]!.some((s) => s.colloc), false);
  const first = (o: Partial<Card>, i = idx) => rankSentences(card(o), i, 7)[0]!;
  assert.deepEqual([first({ reps: 3 }).colloc, first({ reps: 6 }).colloc, first({ reps: 4 }).colloc, first({ reps: 5 }).colloc], [true, true, undefined, undefined]);
  assert.deepEqual([first({ reps: 3, dueDay: 104 }).colloc, first({ reps: 3, lastGrade: 1 }).colloc, rankSentences(card({ reps: 3 }), idx)[0]!.colloc], [undefined, undefined, undefined]);
  // 돌려 낸다: 전에 본 연어보다 안 본 연어가 먼저
  assert.equal(first({ reps: 3, shown: { [`c:${ID}:1`]: { day: 90, n: 1 } } }).ref, `c:${ID}:2`);
  // 제외한 연어는 나오지 않는다. 다 제외하면 문장으로 돌아간다
  assert.equal(first({ reps: 3 }, index([{ sentenceRef: `c:${ID}:1`, resolved: false }])).ref, `c:${ID}:2`);
  assert.equal(first({ reps: 3 }, index([{ sentenceRef: `c:${ID}:1`, resolved: false }, { sentenceRef: `c:${ID}:2`, resolved: false }])).colloc, undefined);
  // 중국어 듣기 카드도 같다. 말하기 카드에는 내지 않는다
  const zh = item({ id: 'zh:甲乙:uw1', lemma: '甲乙', lang: 'zh-TW', read: 'jiǎyǐ', extra: { colloc: '大甲乙、甲乙很好' } });
  const zi = buildIndex([], [{ id: 'v:zh:甲乙:uw1:1', item: zh.id, text: '這個甲乙很好。', ko: '번역', r: [[2, 4]], origin: 'user' }], new Set(), [], [zh]);
  assert.deepEqual(zi.colloc[zh.id]!.map((s) => [s.text, s.spans[0]!.r]), [['大甲乙', [[1, 3]]], ['甲乙很好', [[0, 2]]]]);
  assert.equal(rankSentences(card({ itemId: zh.id, dir: 'listen', reps: 3 }), zi, 7)[0]!.colloc, true);
  assert.equal(rankSentences(card({ itemId: zh.id, dir: 'produce', reps: 3 }), zi, 7)[0]?.colloc, undefined);
});

// ── 교재 문장을 단어에 맞추기(도구가 부른다) ──
import type { LibEntry, Snapshot } from '../../src/engine/index.ts';
import { MATCH, matchSentences, promote, sentenceBank, starSentence, fixRows } from '../../src/engine/index.ts';
import { at, save, world } from './helpers.ts';

const zrow = (lemma: string, read: string, ex: LibEntry['ex'] = []): LibEntry => ({ id: `zh:${lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma, key: lemma, read, ko: `뜻 ${lemma}`, attrs: {}, tags: ['sheet:word'], upload: 'u1', n: 1, ex });
const book = (id: string, vol: number, seg: string[], read: string[], ko = '번역') => ({ id, vol, text: seg.join(''), seg, read, ko });

test('교재 문장을 단어에 맞춘다: 글자가 아니라 조각으로. 단어마다 셋까지, 낮은 권 먼저, 짧은 것 먼저. 번역이 없거나 25자를 넘는 문장, 읽기가 다른 같은 글자, 이미 있는 예문은 붙이지 않는다', () => {
  const rows = [zrow('甲乙', 'jiǎyǐ', [{ text: '甲乙很好。', ko: '있던 것' }]), zrow('乙', 'yǐ'), zrow('丙', 'bǐng'), zrow('丁', 'dīng')];
  const sentences = [
    book('B3-1', 3, ['我', '有', '甲乙', '。'], ['wǒ', 'yǒu', 'jiǎyǐ', '']),
    book('B1-2', 1, ['甲乙', '很', '大', '，', '也', '很', '好', '。'], ['jiǎyǐ', 'hěn', 'dà', '', 'yě', 'hěn', 'hǎo', '']),
    book('B1-1', 1, ['這', '是', '甲乙', '。'], ['zhè', 'shì', 'jiǎyǐ', '']),
    book('B2-1', 2, ['甲乙', '來', '了', '。'], ['jiǎyǐ', 'lái', 'le', '']),
    book('B1-3', 1, ['甲乙', '很', '好', '。'], ['jiǎyǐ', 'hěn', 'hǎo', '']),
    book('B1-4', 1, ['丙', '來', '了', '。'], ['bǐng', 'lái', 'le', ''], ''),
    book('B1-5', 1, ['丁', '丁丙', '。'], ['dìng', 'dīngbǐng', '']),
    book('B1-6', 1, ['丙', ...Array.from({ length: 26 }, () => '好'), '。'], ['bǐng', ...Array.from({ length: 26 }, () => 'hǎo'), '']),
  ];
  const got = matchSentences(rows, sentences);
  // 甲乙: 세 개, 1권의 짧은 것부터. 이미 있는 예문(B1-3)은 빼고, 4번째(3권)는 넘친다. 乙은 '甲乙' 안의 글자일 뿐이라 붙지 않는다
  assert.deepEqual(got['zh:甲乙:uw1']!.map((x) => [x.ref, x.tb, x.at, x.ko]), [['B1-1', true, [2, 4], '번역'], ['B1-2', true, [0, 2], '번역'], ['B2-1', true, [0, 2], '번역']]);
  assert.deepEqual([got['zh:乙:uw1'], got['zh:丙:uw1'], got['zh:丁:uw1'], MATCH.perWord], [undefined, undefined, undefined, 3]);
  // 붙인 예문은 그 말의 문장이 된다(교재라는 표시와 함께)
  const up = promote({ ...rows[0]!, ex: [...rows[0]!.ex, ...got['zh:甲乙:uw1']!] }, '', 1);
  assert.deepEqual(up.variants.map((v) => [v.id.split(':').pop(), v.tb ?? false, v.read?.length ?? 0]), [['1', false, 0], ['2', true, 4], ['3', true, 8], ['4', true, 4]]);
});

function bankWorld(): { s: Snapshot; save: (ch: ReturnType<typeof starSentence>) => void } {
  const w = world([]);
  const en: LibEntry = { id: ID, rev: 1, lang: 'en', kind: 'word', lemma: 'lantern', key: 'lantern', ko: '등불', attrs: {}, tags: ['sheet:word'], upload: 'u1', n: 1, ex: [{ text: 'She lit the lantern before the storm came.', ko: '폭풍이 오기 전에 등불을 켰다.' }, { text: 'The lantern is here.', ko: '등불이 여기 있다.', ai: true }] };
  const zh: LibEntry = { ...zrow('甲乙', 'jiǎyǐ', [{ text: '這是甲乙。', ko: '이것은 갑을이다.', seg: ['這', '是', '甲乙', '。'], read: ['zhè', 'shì', 'jiǎyǐ', ''], tb: true, ref: 'B1-1' }]) };
  for (const e of [en, zh]) { const up = promote(e, 'u', 100); save(w, { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null, items: [up.item], variants: up.variants }); }
  return { s: w.s, save: (ch) => save(w, ch) };
}

test('예문 보관함: 만난 말의 예문을 글, 번역, 성조 없는 병음으로 찾는다. 별표를 붙이고 뗀다. 제외한 문장은 나오지 않는다. 저장 층이 준 낱말 파일의 행도 함께 찾는다', () => {
  const x = bankWorld();
  const find = (o: Parameters<typeof sentenceBank>[1], extra: LibEntry[] = []) => sentenceBank(x.s, o, extra).hits.map((h) => [h.ref.split(':').pop(), h.from, h.star]);
  assert.deepEqual(find({ lang: 'en' }), [['2', 'example', false], ['1', 'example', false]]);
  assert.deepEqual([find({ lang: 'en', q: 'STORM' }), find({ lang: 'en', q: '여기' }), find({ lang: 'en', q: 'zzz' })], [[['1', 'example', false]], [['2', 'example', false]], []]);
  assert.deepEqual([find({ lang: 'zh-TW', q: 'zhe shi' }), find({ lang: 'zh-TW', q: '甲乙' }), find({ lang: 'zh-TW', q: '갑을' })].map((r) => r.map((h) => h[1])), [['textbook'], ['textbook'], ['textbook']]);
  const hit = sentenceBank(x.s, { lang: 'en', q: 'storm' }).hits[0]!;
  assert.deepEqual([hit.itemId, hit.word, hit.ko, hit.ai], [ID, 'lantern', '폭풍이 오기 전에 등불을 켰다.', undefined]);
  // 별표
  const rowsBefore = JSON.stringify(fixRows(x.s));
  x.save(starSentence(x.s, hit.ref, hit.text, true, at(100, 5)));
  assert.deepEqual([find({ lang: 'en', star: true }), find({ lang: 'en' })[0], JSON.stringify(fixRows(x.s)) === rowsBefore], [[['1', 'example', true]], ['1', 'example', true], true]);
  x.save(starSentence(x.s, hit.ref, hit.text, false, at(100, 6)));
  assert.deepEqual(find({ lang: 'en', star: true }), []);
  // 제외한 문장은 없다. 별표를 붙여도 제외는 그대로다
  x.save({ cards: [], removedCards: [], progress: [], day: null, log: [], marks: [], settings: null, flags: [{ sentenceRef: `v:${ID}:2`, at: 1, kind: 'odd', resolved: false }] });
  x.save(starSentence(x.s, `v:${ID}:2`, 'The lantern is here.', true, at(100, 7)));
  assert.deepEqual([find({ lang: 'en' }).map((h) => h[0]), x.s.flags.find((f) => f.sentenceRef === `v:${ID}:2`)!.resolved], [['1'], false]);
  // 아직 만나지 않은 행(저장 층이 찾아 준 것)
  const row: LibEntry = { id: 'en:harbour:uw1', rev: 1, lang: 'en', kind: 'word', lemma: 'harbour', key: 'harbour', ko: '항구', attrs: {}, tags: [], upload: 'u1', n: 2, ex: [{ text: 'The harbour was quiet before the storm.', ko: '번역' }, { text: 'Harbour a grudge.', bad: true, other: true }] };
  assert.deepEqual(sentenceBank(x.s, { lang: 'en', q: 'storm' }, [row]).hits.map((h) => [h.ref, h.from, h.word]), [[`v:${ID}:1`, 'example', 'lantern'], ['v:en:harbour:uw1:1', 'file', 'harbour']]);
});

// ── 화자가 셋 이상인 대화의 역할 말하기 ──
import type { Pack } from '../../src/engine/index.ts';
import { ownLines } from '../../src/engine/index.ts';

test('역할 말하기: 화자가 셋이나 넷인 대화에서 첫날은 첫째 화자가 아닌 모든 줄을 말한다. 둘째 날은 첫째 화자의 줄. 이틀이면 모든 줄을 말해 본다. 화자가 둘인 대화는 전과 같다', () => {
  const pack = (who: string[], lines: string[]) => ({ speakers: who.map((id) => ({ id, name: id })), lines: lines.map((sp, i) => ({ id: `L${i + 1}`, sp, text: 'x', ko: 'x', spans: [] })) }) as unknown as Pack;
  const three = pack(['가', '나', '다'], ['가', '나', '가', '다', '나', '가', '다']);
  assert.deepEqual([ownLines(three, '나'), ownLines(three, '가')], [[1, 3, 4, 6], [0, 2, 5]]);
  const four = pack(['가', '나', '다', '라'], ['가', '라', '나', '가', '다', '라']);
  assert.deepEqual([ownLines(four, '나'), ownLines(four, '가'), [...ownLines(four, '나'), ...ownLines(four, '가')].sort()], [[1, 2, 4, 5], [0, 3], [0, 1, 2, 3, 4, 5]]);
  const two = pack(['가', '나'], ['가', '나', '가', '나']);
  assert.deepEqual([ownLines(two, '나'), ownLines(two, '가')], [[1, 3], [0, 2]]);
  // 말하는 사람이 없는 줄(해설)은 누구의 줄도 아니다
  const told = { ...three, lines: [...three.lines, { id: 'L9', text: 'x', ko: 'x', spans: [] }] } as unknown as Pack;
  assert.deepEqual(ownLines(told, '나'), [1, 3, 4, 6]);
});
