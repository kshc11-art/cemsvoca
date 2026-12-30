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
