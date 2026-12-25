// 그날 한 선택과 되돌리기(0.5.0의 검토에서 나온 것). 글과 자료실의 행은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, DayState, LibEntry, Pack } from '../../src/engine/index.ts';
import { applyFound, applyToDay, cardKey, canTakeBack, dispatch, findInText, holdItem, homeSummary, lookup, notebook, planText, promote, readOf, removeText, startDay, stepOf, tagsOf } from '../../src/engine/index.ts';
import { emptyChanges } from '../../src/engine/plan.ts';
import { ace, at, builtin, runDay, save, world, type World } from './helpers.ts';

const DAY = 24_000;
const EN = 'en.reading';
const TEXT1 = 'The old harbour was quiet that morning, and nobody on the long grey quay had anything to say about the weather. By noon the harbour was full of boats again, and the shed behind the quay was open.';
const TEXT2 = 'A second harbour lay further north, behind a low hill that hid it from the road, and few visitors ever found the narrow path that led down to the water.';
const row = (lemma: string, ko: string): LibEntry => { const e: LibEntry = { id: `en:${lemma}:uw1`, rev: 1, lang: 'en', kind: 'word', lemma, key: lemma, ko, attrs: {}, ex: [{ text: `They saw the ${lemma} again before the long winter came.` }], tags: [], upload: 'u', n: 0 }; return { ...e, tags: tagsOf(e) }; };
function learned(w: World, e: LibEntry, o: Partial<Card> = {}): Card {
  const up = promote(e, '', DAY - 20);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  const card: Card = { itemId: e.id, dir: 'read', status: 'active', pinned: true, evidenceAt: [DAY - 20], srcRef: up.variants[0]!.id, s: 12, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {}, ...o };
  w.s.cards.push(card);
  return card;
}
function paste(w: World, text: string, n = 0, when = DAY - 1): Pack {
  const plain = planText(text, '', w.s, at(when, n)).packs[0]!;
  const pack = applyFound(plain, findInText(plain, w.s, []), w.s);
  w.s.packs.push(pack);
  return pack;
}
/** 하루를 열고 사건을 보내는 손: 반영되었는지를 돌려준다 */
function hand(w: World, day = DAY) {
  let d = startDay(w.s, at(day));
  save(w, d.changes);
  let n = 0;
  const api = {
    get d() { return d; },
    set(next: DayState) { d = next; },
    send(e: object): boolean { const next = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(day, ++n)); const moved = next !== d; d = next; if (moved) save(w, d.changes); return moved; },
    /** 그 줄의 그 낱말(k번째)을 눌러 첫 뜻을 선택한다 */
    pick(line: number, word: string, k = 0, dict = [{ key: word, ko: [`${word}의 뜻`] }]) {
      const pack = d.packs[readOf(d)!.pack.id]!;
      const a = nth(pack.lines[line]!.text, word, k);
      const sense = lookup(pack, line, a, w.s, [], dict).senses[0]!;
      return api.send({ type: 'pick', line, sense, rank: 0 });
    },
    unpick(line: number, word: string, k = 0) { const a = nth(d.packs[readOf(d)!.pack.id]!.lines[line]!.text, word, k); return api.send({ type: 'unpick', line, word: [a, a + word.length] }); },
    can(line: number, word: string, k = 0) { const pack = d.packs[readOf(d)!.pack.id]!; const a = nth(pack.lines[line]!.text, word, k); return canTakeBack(d, pack, line, [a, a + word.length]); },
    skipReview() { while (d.phase === 'review') api.send({ type: 'flag' }); },
  };
  return api;
}
const nth = (text: string, word: string, k: number): number => { let a = -1; for (let i = 0; i <= k; i++) a = text.indexOf(word, a + 1); return a; };
const reading = (): World => { const w = world([]); w.s.settings.courses = [EN]; return w; };
const cardOf = (w: World, id: string) => w.s.cards.find((c) => c.itemId === id);

test('1. 하루 도중에 넣어 오늘의 글이 된 글에서 카드가 있는 말의 뜻을 선택하면 다른 글과 같이 적힌다', () => {
  const w = reading();
  const card = learned(w, row('harbour', '항구'));
  const h = hand(w);
  const pack = applyFound(planText(TEXT1, '', w.s, at(DAY, 1)).packs[0]!, findInText(planText(TEXT1, '', w.s, at(DAY, 1)).packs[0]!, w.s, []), w.s);
  const added = { ...emptyChanges(), packs: [pack] };
  save(w, added);
  h.set(applyToDay(h.d, added));
  assert.equal(readOf(h.d)!.pack.id, pack.id);
  assert.ok(h.pick(0, 'harbour'), '선택이 반영된다');
  assert.deepEqual([cardOf(w, card.itemId)!.reps, cardOf(w, card.itemId)!.lastGrade, cardOf(w, card.itemId)!.dueDay], [4, 1, DAY + 1]);
  // 카드를 싣지 않고 보낸 선택은 반영되지 않고, 화면은 돌려받은 것이 같은 하루임으로 안다
  const w2 = reading();
  learned(w2, row('harbour', '항구'));
  const h2 = hand(w2);
  const p2 = planText(TEXT1, '', w2.s, at(DAY, 1)).packs[0]!;
  h2.set(applyToDay(h2.d, { ...emptyChanges(), packs: [p2] }));
  const a = p2.lines[0]!.text.indexOf('harbour');
  const { card: _, ...bare } = lookup(p2, 0, a, w2.s, [], []).senses[0]!;
  assert.equal(h2.send({ type: 'pick', line: 0, sense: bare, rank: 0 }), false);
});

test('2. 같은 말을 두 곳에서 선택하고 한 곳을 거두어도 다른 곳의 몰랐음은 남는다. 선택하지 않은 곳에서는 거둘 것이 없다', () => {
  const w = reading();
  const card = learned(w, row('harbour', '항구'));
  paste(w, TEXT1);
  const h = hand(w);
  assert.equal(h.can(0, 'harbour'), false, '아직 선택한 적 없는 곳');
  assert.equal(h.unpick(0, 'harbour'), false);
  h.pick(0, 'harbour');
  h.pick(1, 'harbour');
  assert.deepEqual([h.can(0, 'harbour'), h.can(1, 'harbour')], [true, true]);
  const missed = structuredClone(cardOf(w, card.itemId)!);
  assert.equal(missed.reps, 4);
  assert.ok(h.unpick(1, 'harbour'));
  assert.deepEqual(cardOf(w, card.itemId), missed, '첫 곳의 선택이 서 있다');
  assert.equal(h.d.looked.includes(card.itemId), true);
  assert.equal(h.unpick(1, 'harbour'), false, '이미 거둔 곳');
  assert.ok(h.unpick(0, 'harbour'));
  assert.deepEqual({ ...cardOf(w, card.itemId)!, shown: card.shown }, card, '마지막 선택을 거두면 전과 같다');
  assert.deepEqual(w.log.map((e) => e.src), ['lookup', 'undo']);
  // 뜻을 바꿔도 같다: 다른 곳의 선택이 서 있으면 판정은 남는다
  h.pick(0, 'harbour');
  h.pick(1, 'harbour');
  const a = nth(h.d.packs[readOf(h.d)!.pack.id]!.lines[1]!.text, 'harbour', 0);
  h.send({ type: 'pick', line: 1, sense: { from: 'dict', lemma: 'harbour', ko: '피난처', kind: 'word', r: [[a, a + 7]], newId: 'en:harbour:d9' }, rank: 1 });
  assert.equal(cardOf(w, card.itemId)!.reps, 4);
  assert.ok(cardOf(w, 'en:harbour:d9'));
});

test('3. 거둔 뒤에는 선택한 표시가 없고 다시 선택하면 다시 적힌다', () => {
  const w = reading();
  const card = learned(w, row('harbour', '항구'));
  paste(w, TEXT1);
  const h = hand(w);
  h.pick(0, 'harbour');
  h.unpick(0, 'harbour');
  assert.deepEqual([h.d.looked.includes(card.itemId), h.can(0, 'harbour'), cardOf(w, card.itemId)!.reps], [false, false, 3]);
  assert.ok(h.pick(0, 'harbour'));
  assert.deepEqual([cardOf(w, card.itemId)!.reps, h.d.looked.includes(card.itemId), w.log.map((e) => e.src)], [4, true, ['lookup', 'undo', 'lookup']]);
});

test('4. 대화의 줄 보기와 복습 화면: 되돌린 뒤에 다시 열면 다시 적힌다', () => {
  for (const st of ['none', 'active'] as const) {
    const w = world(builtin().slice(0, 1));
    const pack = w.s.packs[0]!;
    const item = pack.lines[0]!.spans.map((sp) => pack.items.find((it) => it.id === sp.item)!).find((it) => it.kind === 'word' && !it.name)!;
    const card: Card = { itemId: item.id, dir: 'listen', status: 'active', evidenceAt: [DAY - 9], srcRef: `${pack.id}/${pack.lines[0]!.id}`, s: 12.5, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {} };
    if (st === 'active') w.s.cards.push(card);
    const h = hand(w);
    while (stepOf(h.d).kind !== 'lines') h.send(stepOf(h.d).kind === 'questions' ? { type: 'answers', picked: [] } : { type: 'next' });
    const look = { type: 'lookup', itemId: item.id, line: 0, pos: pack.lines[0]!.spans.find((sp) => sp.item === item.id)!.r[0]![0] };
    assert.ok(h.send(look), st);
    assert.ok(h.send({ type: 'undo', itemId: item.id, dir: 'listen' }), st);
    assert.deepEqual(cardOf(w, item.id), st === 'active' ? card : undefined, st);
    assert.ok(h.send(look), `${st}: 다시 열면 다시 적힌다`);
    assert.deepEqual([cardOf(w, item.id)!.status, cardOf(w, item.id)!.reps], st === 'active' ? ['active', 4] : ['candidate', 0], st);
    assert.equal(h.send({ type: 'undo', itemId: item.id, dir: 'listen' }), true);
    assert.equal(h.send({ type: 'undo', itemId: item.id, dir: 'listen' }), false, '되돌릴 것이 없다');
  }
});

test('5. 기억이 없는 채 쉬어 가던 말, 다른 데서 기다리던 말도 거두면 전의 모습이다', () => {
  for (const before of [
    { status: 'suspended', heldBy: 'user', s: undefined, d: undefined, dueDay: undefined, lastDay: undefined, reps: 0 },
    { status: 'candidate', priority: 3, pinned: undefined, evidenceAt: [DAY - 2], s: undefined, d: undefined, dueDay: undefined, lastDay: undefined, reps: 0 },
  ] as Partial<Card>[]) {
    const w = reading();
    const raw = learned(w, row('harbour', '항구'), before);
    const card = JSON.parse(JSON.stringify(raw)) as Card;
    w.s.cards = [card];
    paste(w, TEXT1);
    const h = hand(w);
    h.skipReview();
    h.pick(0, 'harbour');
    assert.equal(cardOf(w, card.itemId)!.status, 'candidate');
    assert.equal(h.can(0, 'harbour'), true);
    assert.ok(h.unpick(0, 'harbour'));
    assert.deepEqual(cardOf(w, card.itemId), card, String(before.status));
  }
});

test('6, 8. 오늘 이미 복습한 말: 되돌리면 최근에 틀린 것에서 빠진다. 그 사이에 다른 판정이 있었으면 되돌리지 않는다', () => {
  const w = reading();
  const card = learned(w, row('harbour', '항구'), { lastDay: DAY, lastGrade: 3, dueDay: DAY + 12 });
  paste(w, TEXT1);
  const h = hand(w);
  h.pick(0, 'harbour');
  assert.equal(notebook(w.s, w.log, { recent: 'missed' }, 'recent', at(DAY, 90)).rows.length, 1);
  h.unpick(0, 'harbour');
  assert.deepEqual(cardOf(w, card.itemId), card);
  assert.equal(notebook(w.s, w.log, { recent: 'missed' }, 'recent', at(DAY, 91)).rows.length, 0);
  // 그 사이의 다른 판정(연습의 몰랐음: 확인일과 이어진 몰랐음의 수만 바뀐다)
  h.pick(0, 'harbour');
  const cur = h.d.cards[cardKey(card)]!;
  const other: Card = { ...cur, lapses: cur.lapses + 1, checkDay: DAY + 1 };
  h.set({ ...h.d, cards: { ...h.d.cards, [cardKey(card)]: other } });
  h.unpick(0, 'harbour');
  assert.deepEqual(h.d.cards[cardKey(card)], other, '다른 판정이 남는다');
});

test('7, 9, 12. 복습 도중에 멈춘 날에 넣은 글은 복습을 건너뛰지 않는다. 글이 하나도 없던 날에 넣은 글은 오늘의 글이다. 영수증은 남은 글을 센다', () => {
  // 복습을 하다 멈춤
  const w = reading();
  for (const lemma of ['harbour', 'quay', 'shed']) learned(w, row(lemma, `${lemma}의 뜻`), { dueDay: DAY });
  paste(w, TEXT1, 0, DAY - 3);
  w.s.progress.push({ packId: w.s.packs[0]!.id, status: 'done', step: 'END', days: 1, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, startedDay: DAY - 3, endedDay: DAY - 3 });
  const h = hand(w);
  assert.equal(h.d.phase, 'review');
  h.send({ type: 'stop' });
  assert.deepEqual([h.d.phase, h.d.record.done], ['done', false]);
  const p = planText(TEXT2, '', w.s, at(DAY, 9)).packs;
  const after = applyToDay(h.d, { ...emptyChanges(), packs: p });
  assert.deepEqual([after.phase, after.record.done], ['done', false], '멈춘 자리 그대로');
  // 글이 하나도 없이 시작한 날(과정도 없다)
  const w2 = reading();
  const d0 = startDay(w2.s, at(DAY));
  assert.equal(d0.course, null);
  const first = planText(TEXT1, '', w2.s, at(DAY, 1)).packs;
  const d1 = applyToDay(d0, { ...emptyChanges(), packs: first });
  assert.deepEqual([d1.course, readOf(d1)?.pack.id, d1.record.course], [EN, first[0]!.id, EN]);
  // 영수증의 '다음 학습': 남은 글이 있으면 새 글, 없으면 없음
  const w3 = reading();
  paste(w3, TEXT1, 0);
  paste(w3, TEXT2, 1);
  const h3 = hand(w3);
  const gone = removeText(w3.s, w3.s.packs[1]!.id, at(DAY, 1));
  save(w3, gone);
  h3.set(applyToDay(h3.d, gone));
  h3.send({ type: 'read', activeMs: 60_000 });
  while (readOf(h3.d)?.kind === 'chunk') h3.send({ type: 'next' });
  const sum = stepOf(h3.d);
  assert.ok(sum.kind === 'done' && sum.summary.noNewPack && sum.summary.tomorrowStep === null, JSON.stringify(sum.kind === 'done' && [sum.summary.noNewPack, sum.summary.tomorrowStep]));
});

test('10, 11. 되돌릴 때: 그 사이에 옮겨진 처음 문장은 그대로 둔다. 지운 글의 문장에서 연 뜻을 되돌리면 그때 남긴 항목과 문장도 없어진다', () => {
  const w = reading();
  paste(w, TEXT1, 0, DAY - 2);
  runDay(w, DAY - 1, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: { from: 'dict', lemma: 'harbour', ko: '항구', kind: 'word', r: [[r.pack.lines[0]!.text.indexOf('harbour'), r.pack.lines[0]!.text.indexOf('harbour') + 7]], newId: 'en:harbour:d1' }, rank: 0 }, { type: 'pick', line: 0, sense: { from: 'dict', lemma: 'quay', ko: '부두', kind: 'word', r: [[r.pack.lines[0]!.text.indexOf('quay'), r.pack.lines[0]!.text.indexOf('quay') + 4]], newId: 'en:quay:d1' }, rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  const id = w.s.packs[0]!.id;
  // 부두는 이미 익힌 말로 둔다: 오늘 화면에서 눌러 볼 수 있는 말
  w.s.cards = w.s.cards.filter((c) => c.itemId !== 'en:quay:d1');
  const h = hand(w);
  const first = stepOf(h.d);
  assert.ok(first.kind === 'review' && first.screen.sentence.ref === `${id}/L1`);
  const gone = removeText(w.s, id, at(DAY, 1));
  save(w, gone);
  h.set(applyToDay(h.d, gone));
  const pos = first.kind === 'review' ? first.screen.sentence.spans.find((sp) => sp.item === 'en:quay:d1')!.r[0]![0] : 0;
  const itemsBefore = w.s.items.map((it) => it.id).sort();
  const variantsBefore = w.s.variants.map((v) => v.id).sort();
  assert.ok(h.send({ type: 'lookup', itemId: 'en:quay:d1', line: 0, pos }));
  assert.ok(cardOf(w, 'en:quay:d1'));
  assert.ok(h.send({ type: 'undo', itemId: 'en:quay:d1', dir: 'read' }));
  assert.deepEqual([cardOf(w, 'en:quay:d1'), w.s.items.map((it) => it.id).sort(), w.s.variants.map((v) => v.id).sort()], [undefined, itemsBefore, variantsBefore]);
  // 항구의 카드는 지운 글의 문장을 남긴 것으로 옮겨져 있다
  assert.ok(cardOf(w, 'en:harbour:d1')!.srcRef!.startsWith('v:'));
});

test('홈의 요약: 기다리는 말만 있는 날에도 복습 시간은 0분이 아니다', () => {
  const w = reading();
  paste(w, TEXT1, 0, DAY - 2);
  runDay(w, DAY - 1, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [{ type: 'pick', line: 0, sense: { from: 'dict', lemma: 'harbour', ko: '항구', kind: 'word', r: [[r.pack.lines[0]!.text.indexOf('harbour'), r.pack.lines[0]!.text.indexOf('harbour') + 7]], newId: 'en:harbour:d1' }, rank: 0 }], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  const home = homeSummary(w.s, at(DAY));
  assert.deepEqual([home.dueItems, home.newItems, home.minutes.review >= 1], [0, 1, true]);
  assert.equal(homeSummary(reading().s, at(DAY)).minutes.review, 0);
});

// ── 조합: 카드의 상태 × 하루가 아는지 × 자리 × 하는 일. 거두면 그 일 전과 같고, 그날의 다른 일은 그대로 선다 ──────────

type St = 'none' | 'candidate' | 'active' | 'judgedToday' | 'checked' | 'heldByMisses' | 'heldByUser' | 'heldFresh';
const STATES: St[] = ['none', 'candidate', 'active', 'judgedToday', 'checked', 'heldByMisses', 'heldByUser', 'heldFresh'];
function stateOf(itemId: string, dir: 'read' | 'listen', st: St, srcRef: string): Card | undefined {
  const base: Card = { itemId, dir, status: 'active', evidenceAt: [DAY - 20], srcRef, s: 12.5, d: 5.5, dueDay: DAY + 9, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {} };
  switch (st) {
    case 'none': return undefined;
    case 'candidate': return { itemId, dir, status: 'candidate', pinned: true, priority: 2, evidenceAt: [DAY - 2], srcRef, reps: 0, lapses: 0, shown: {} };
    case 'active': return base;
    case 'judgedToday': return { ...base, lastDay: DAY, lastGrade: 3, dueDay: DAY + 12 };
    case 'checked': return { ...base, checkDay: DAY + 3 };
    case 'heldByMisses': return { ...base, status: 'suspended', heldBy: 'misses', heldDay: DAY - 2, lapses: 4 };
    case 'heldByUser': return { ...base, status: 'suspended', heldBy: 'user' };
    case 'heldFresh': return { itemId, dir, status: 'suspended', heldBy: 'user', evidenceAt: [DAY - 5], srcRef, reps: 0, lapses: 0, shown: {} };
  }
}
/** 견줄 때 보는 것: 그 사이에 낸 문장의 기록(shown, lastRef)은 남아도 된다 */
const core = (c: Card | undefined) => (c ? (({ shown: _s, lastRef: _l, lastMs: _m, ...rest }) => rest)(c) : undefined);
/** 저장된 것 가운데 선택이 바꿀 수 있는 것 */
const stored = (w: World, id: string) => ({
  card: core(cardOf(w, id)), items: w.s.items.map((it) => it.id).sort(), variants: w.s.variants.map((v) => v.id).sort(),
  spans: w.s.packs.filter((p) => p.source.type === 'pasted').map((p) => p.lines.map((l) => l.spans.map((sp) => `${sp.item}@${sp.r.join(';')}`).sort().join(',')).join('|')),
  others: w.s.cards.filter((c) => c.itemId !== id).map(cardKey).sort(),
});
/** 그날의 기록 가운데 되돌려지지 않은 판정 */
const liveLog = (w: World, id: string) => { const undone = new Set(w.log.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : []))); return w.log.filter((e) => e.itemId === id && e.src !== 'undo' && !undone.has(e.id)).length; };

test('조합(읽는 글): 선택, 거두기, 다시 선택, 바꾸기. 한 곳, 한 글의 두 곳, 두 글에서', () => {
  const entry = row('harbour', '항구');
  for (const st of STATES) for (const where of ['known', 'elsewhere', 'added'] as const) for (const place of ['one', 'two', 'texts'] as const) {
    const label = `${st}, ${where}, ${place}`;
    const w = reading();
    const put = () => {
      const up = promote(entry, '', DAY - 20);
      w.s.items.push(up.item);
      w.s.variants.push(...up.variants);
      const card = stateOf(entry.id, 'read', st, up.variants[0]!.id);
      if (card) w.s.cards.push(card);
    };
    // 어제 읽은 글(오늘 다시 읽는다)과 오늘의 글. 아는 말: 배운 뒤에 글을 넣음. 모르는 말: 글을 넣은 뒤에 배움. 넣은 글: 하루를 연 뒤에 넣음
    const old = planText(TEXT2, '', w.s, at(DAY - 3)).packs[0]!;
    w.s.packs.push(old);
    w.s.progress.push({ packId: old.id, status: 'done', step: 'END', days: 1, lookups: 0, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, startedDay: DAY - 3, endedDay: DAY - 3 });
    if (where === 'known') put();
    if (where !== 'added') paste(w, TEXT1);
    if (where !== 'known') put();
    const h = hand(w);
    if (where === 'added') {
      const plain = planText(TEXT1, '', w.s, at(DAY, 1)).packs[0]!;
      const added = { ...emptyChanges(), packs: [applyFound(plain, findInText(plain, w.s, []), w.s)] };
      save(w, added);
      h.set(applyToDay(h.d, added));
    }
    h.skipReview();
    assert.equal(readOf(h.d)?.kind, 'read', label);
    const before = stored(w, entry.id);
    const logs0 = liveLog(w, entry.id);
    // 선택
    assert.ok(h.pick(0, 'harbour'), `${label}: 선택`);
    const afterA = stored(w, entry.id);
    if (st !== 'none') assert.notDeepEqual(afterA.card, before.card, `${label}: 카드에 적힌다`);
    assert.ok(afterA.card, label);
    assert.equal(h.can(0, 'harbour'), true, label);
    if (place === 'two') {
      // 같은 글의 다른 줄에서도 선택하고 그것만 거둔다: 첫 선택이 한 일은 그대로다
      assert.ok(h.pick(1, 'harbour'), label);
      assert.deepEqual(stored(w, entry.id).card, afterA.card, `${label}: 둘째 선택은 카드를 다시 바꾸지 않는다`);
      assert.ok(h.unpick(1, 'harbour'), label);
      assert.deepEqual(stored(w, entry.id), afterA, `${label}: 둘째만 거둠`);
      // 첫 곳을 거두고 둘째 곳에 선택을 남긴다: 판정은 선다
      assert.ok(h.pick(1, 'harbour'), label);
      assert.ok(h.unpick(0, 'harbour'), label);
      assert.deepEqual({ ...stored(w, entry.id).card, srcRef: 0 }, { ...afterA.card, srcRef: 0 }, `${label}: 다른 곳의 선택이 서 있다`);
      assert.ok(h.unpick(1, 'harbour'), label);
      assert.deepEqual(stored(w, entry.id), before, `${label}: 모두 거두면 전과 같다`);
      assert.ok(h.pick(0, 'harbour'), label);
    }
    // 거두기: 전과 같다
    assert.ok(h.unpick(0, 'harbour'), `${label}: 거두기`);
    assert.deepEqual(stored(w, entry.id), before, `${label}: 거두면 전과 같다`);
    assert.equal(liveLog(w, entry.id), logs0, `${label}: 선 판정이 없다`);
    assert.deepEqual([h.can(0, 'harbour'), h.d.looked.includes(entry.id), h.unpick(0, 'harbour')], [false, false, false], label);
    // 다시 선택: 처음과 같이 적힌다
    assert.ok(h.pick(0, 'harbour'), `${label}: 다시 선택`);
    assert.deepEqual(stored(w, entry.id), afterA, `${label}: 다시 선택하면 처음과 같다`);
    // 다른 뜻으로 바꾸기: 앞의 선택은 거둔 것과 같고 새 뜻이 기다린다. 그것을 거두면 처음과 같다
    const pack = h.d.packs[readOf(h.d)!.pack.id]!;
    const a = pack.lines[0]!.text.indexOf('harbour');
    assert.ok(h.send({ type: 'pick', line: 0, sense: { from: 'dict', lemma: 'harbour', ko: '피난처', kind: 'word', r: [[a, a + 7]], newId: 'en:harbour:d9' }, rank: 1 }), label);
    assert.deepEqual([stored(w, entry.id).card, cardOf(w, 'en:harbour:d9')?.status], [before.card, 'candidate'], `${label}: 바꾸기`);
    assert.ok(h.unpick(0, 'harbour'), label);
    assert.deepEqual(stored(w, entry.id), before, `${label}: 바꾼 것을 거두면 처음과 같다`);
    if (place === 'texts') {
      // 오늘의 글에서 선택하고 다 읽은 뒤, 다시 읽는 글에서도 선택하고 그것만 거둔다
      assert.ok(h.pick(0, 'harbour'), label);
      h.send({ type: 'read', activeMs: 60_000 });
      while (readOf(h.d)?.kind === 'chunk') h.send({ type: 'next' });
      const r = readOf(h.d);
      assert.ok(r?.kind === 'read' && r.again && r.pack.id === old.id, label);
      const one = stored(w, entry.id);
      assert.ok(h.pick(0, 'harbour'), `${label}: 둘째 글`);
      assert.deepEqual(stored(w, entry.id).card, one.card, label);
      assert.ok(h.unpick(0, 'harbour'), label);
      assert.deepEqual(stored(w, entry.id), one, `${label}: 둘째 글에서 거두어도 첫 글의 선택은 선다`);
      assert.equal(h.unpick(0, 'harbour'), false, label);
    }
    assert.equal(h.d.struck, undefined, label);
  }
});

test('조합(대화의 줄 보기와 복습 화면의 답): 뜻 열기, 되돌리기, 다시 열기', () => {
  const skipped: string[] = [];
  for (const st of STATES) for (const place of ['line', 'review'] as const) {
    const label = `${st}, ${place}`;
    const w = world(builtin().slice(0, 1));
    const pack = w.s.packs[0]!;
    const line = pack.lines[0]!;
    const words = line.spans.map((sp) => pack.items.find((it) => it.id === sp.item)!).filter((it) => it.kind === 'word' && !it.name);
    const [target, item] = words as [typeof words[number], typeof words[number]];
    const ref = `${pack.id}/${line.id}`;
    if (place === 'review') {
      // 어제 시작한 대화: 오늘 복습 화면이 그 줄을 내고(대상은 다른 말), 답에서 이 말을 연다
      runDay(w, DAY - 1, ace);
      w.s.cards = [{ itemId: target.id, dir: 'listen', status: 'active', evidenceAt: [DAY - 9], srcRef: ref, s: 2, d: 5, dueDay: DAY, lastDay: DAY - 2, reps: 1, lapses: 0, shown: {} }];
    }
    const card = stateOf(item.id, 'listen', st, ref);
    if (card) w.s.cards.push(card);
    w.log = [];
    const h = hand(w);
    if (place === 'line') while (stepOf(h.d).kind !== 'lines') h.send(stepOf(h.d).kind === 'questions' ? { type: 'answers', picked: [] } : stepOf(h.d).kind === 'review' ? { type: 'flag' } : { type: 'next' });
    else {
      // 그 줄을 내는 화면까지. 이 말이 대상인 화면은 넘긴다
      for (let i = 0; i < 20; i++) { const s = stepOf(h.d); if (s.kind !== 'review') break; if (s.screen.sentence.ref === ref && !s.screen.targets.some((t) => t.item.id === item.id)) break; h.send({ type: 'flag' }); }
      const s = stepOf(h.d);
      if (s.kind !== 'review' || s.screen.sentence.ref !== ref) { skipped.push(label); continue; } // 이 상태에서는 그 줄이 이 말의 화면으로만 나온다
    }
    const before = core(cardOf(w, item.id));
    const look = { type: 'lookup', itemId: item.id, line: 0, pos: line.spans.find((sp) => sp.item === item.id)!.r[0]![0] };
    assert.ok(h.send(look), `${label}: 열기`);
    const after = core(cardOf(w, item.id));
    assert.ok(after, label);
    assert.ok(h.send({ type: 'undo', itemId: item.id, dir: 'listen' }), `${label}: 되돌리기`);
    assert.deepEqual(core(cardOf(w, item.id)), before, `${label}: 되돌리면 전과 같다`);
    assert.equal(liveLog(w, item.id), 0, label);
    assert.ok(h.send(look), `${label}: 다시 열기`);
    assert.deepEqual(core(cardOf(w, item.id)), after, `${label}: 다시 열면 처음과 같다`);
    assert.equal(h.d.struck, undefined, label);
  }
  // 복습 화면의 답에서 열 수 없는 상태(그 말이 그 화면의 대상이 되는 때)만 빠진다
  assert.deepEqual(skipped, ['candidate, review', 'checked, review'].filter((x) => skipped.includes(x)), String(skipped));
  assert.ok(skipped.length <= 2, String(skipped));
});

// ── 마지막 검토(0.5.0)에서 나온 것 ──────────────────────────

const dictPick = (pack: Pack, line: number, word: string, ko: string, id = `en:${word}:d1`) => { const a = pack.lines[line]!.text.indexOf(word); return { type: 'pick', line, sense: { from: 'dict', lemma: word, ko, kind: 'word', r: [[a, a + word.length]], newId: id }, rank: 0 }; };
const inNotebook = (w: World, id: string, day = DAY) => notebook(w.s, [], {}, 'recent', at(day, 900)).rows.some((r) => r.item.id === id);

test('카드가 남으면 항목도 남는다: 그 말을 처음 만난 글을 지운 뒤에 다른 글의 선택을 거두거나 바꿔도, 쉬게 한 뒤에 거두어도', () => {
  // 어제 글 A에서 선택해 카드가 된 사전의 뜻. 오늘 글 B에서 다시 선택하고, A를 지우고, B의 선택을 거둔다
  const w = reading();
  paste(w, TEXT1, 0, DAY - 3);
  runDay(w, DAY - 1, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [dictPick(r.pack, 0, 'harbour', '항구') as never], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  const a = w.s.packs[0]!.id;
  paste(w, TEXT2, 1, DAY - 2);
  const h = hand(w);
  h.skipReview();
  assert.equal(readOf(h.d)!.pack.id, w.s.packs[1]!.id);
  assert.ok(h.pick(0, 'harbour', 0, []));
  const gone = removeText(w.s, a, at(DAY, 50));
  save(w, gone);
  h.set(applyToDay(h.d, gone));
  assert.ok(h.unpick(0, 'harbour'));
  assert.ok(cardOf(w, 'en:harbour:d1'), '카드는 남는다');
  assert.ok(w.s.items.some((it) => it.id === 'en:harbour:d1') || w.s.packs.some((p) => p.items.some((it) => it.id === 'en:harbour:d1')), '항목이 남는다');
  assert.ok(inNotebook(w, 'en:harbour:d1'), '표현장에 보인다');
  // 오늘 선택한 뜻을 쉬게 한 뒤에 거둔다: 카드가 달라져 되돌리지 않으므로 카드가 남고, 항목도 남는다
  const w2 = reading();
  paste(w2, TEXT1);
  const h2 = hand(w2);
  h2.send(dictPick(readOf(h2.d)!.pack, 0, 'quiet', '조용한'));
  const hold = holdItem(w2.s, 'en:quiet:d1', at(DAY, 5));
  save(w2, hold);
  h2.set(applyToDay(h2.d, hold));
  h2.unpick(0, 'quiet');
  assert.equal(cardOf(w2, 'en:quiet:d1')?.status, 'suspended');
  assert.ok(inNotebook(w2, 'en:quiet:d1'), '쉬어 가는 카드의 항목이 표현장에 있다');
});

test('첫 선택 뒤에 쉬게 한 말을 다른 자리에서 다시 선택하면 풀린다', () => {
  for (const st of ['active', 'none'] as const) {
    const w = reading();
    if (st === 'active') learned(w, row('harbour', '항구'));
    paste(w, TEXT1);
    const h = hand(w);
    const id = st === 'active' ? 'en:harbour:uw1' : 'en:harbour:d1';
    if (st === 'active') h.pick(0, 'harbour');
    else h.send(dictPick(readOf(h.d)!.pack, 0, 'harbour', '항구'));
    const hold = holdItem(w.s, id, at(DAY, 5));
    save(w, hold);
    h.set(applyToDay(h.d, hold));
    assert.equal(cardOf(w, id)!.status, 'suspended');
    assert.ok(h.pick(1, 'harbour', 0, [{ key: 'harbour', ko: ['항구'] }]), st);
    const now = cardOf(w, id)!;
    assert.notEqual(now.status, 'suspended', `${st}: 풀린다`);
    if (st === 'active') assert.equal(now.dueDay, DAY + 1);
  }
});

test('하루 도중에 넣은 글에서 아는 말을 선택해도 영수증의 날짜별 수는 카드 수와 같다', () => {
  const w = reading();
  learned(w, row('harbour', '항구'));
  const h = hand(w);
  const plain = planText(TEXT1, '', w.s, at(DAY, 1)).packs[0]!;
  const added = { ...emptyChanges(), packs: [applyFound(plain, findInText(plain, w.s, []), w.s)] };
  save(w, added);
  h.set(applyToDay(h.d, added));
  const total = () => { const sum = h.d.others.reduce((n, x) => n + x, 0) + Object.values(h.d.cards).filter((c) => c.status === 'active').length; return sum; };
  assert.equal(total(), 1);
  h.pick(0, 'harbour');
  assert.equal(total(), 1, '선택한 뒤');
  h.unpick(0, 'harbour');
  assert.equal(total(), 1, '거둔 뒤');
});

test('복습 화면에서 연 뜻: 그 뒤에 그 말의 화면에 답했으면 되돌릴 것이 없다(알았음도 몰랐음도 남는다)', () => {
  for (const answer of ['known', 'missed'] as const) {
    const w = world(builtin().slice(0, 1));
    const pack = w.s.packs[0]!;
    runDay(w, DAY - 1, ace);
    const line = pack.lines.find((l) => l.spans.filter((sp) => { const it = pack.items.find((x) => x.id === sp.item); return it?.kind === 'word' && !it.name; }).length >= 2)!;
    const [x, y] = line.spans.map((sp) => pack.items.find((it) => it.id === sp.item)!).filter((it) => it.kind === 'word' && !it.name) as [typeof pack.items[number], typeof pack.items[number]];
    const ref = `${pack.id}/${line.id}`;
    const base: Card = { itemId: x.id, dir: 'listen', status: 'active', evidenceAt: [DAY - 9], srcRef: ref, s: 0.5, d: 5, dueDay: DAY, lastDay: DAY - 2, reps: 2, lapses: 0, shown: {} };
    // x는 오늘 기한(그 줄이 화면에 나온다), y는 아직 기한이 아니다(답에서 눌러 볼 수 있는 말)
    w.s.cards = [base, { ...base, itemId: y.id, s: 20, dueDay: DAY + 9 }];
    w.log = [];
    const h = hand(w);
    const first = stepOf(h.d);
    assert.ok(first.kind === 'review' && first.screen.sentence.ref === ref && !first.screen.targets.some((t) => t.item.id === y.id), answer);
    assert.ok(h.send({ type: 'lookup', itemId: y.id, line: 0, pos: line.spans.find((sp) => sp.item === y.id)!.r[0]![0] }));
    assert.equal(cardOf(w, y.id)!.dueDay, DAY + 1);
    // 그 뒤에 그 말의 화면에 답했다(같은 날의 연습): 알았음은 낸 문장의 기록만, 몰랐음은 확인일과 이어진 몰랐음의 수가 바뀐다
    const cur = cardOf(w, y.id)!;
    const judged: Card = answer === 'known' ? { ...cur, shown: { ...cur.shown, [ref]: { day: DAY, n: 1 } }, lastRef: ref } : { ...cur, shown: { ...cur.shown, [ref]: { day: DAY, n: 1 } }, lastRef: ref, checkDay: DAY + 1, lapses: cur.lapses + 1 };
    const practice = { ...emptyChanges(), cards: [judged] };
    save(w, practice);
    h.set(applyToDay(h.d, practice));
    assert.equal(h.send({ type: 'undo', itemId: y.id, dir: 'listen' }), false, `${answer}: 되돌릴 것이 없다`);
    assert.deepEqual(cardOf(w, y.id), judged, answer);
    // 그 말은 여전히 오늘 연 것이다: 다시 열어도 기록이 늘지 않는다
    const logs = w.log.length;
    h.send({ type: 'lookup', itemId: y.id, line: 0, pos: line.spans.find((sp) => sp.item === y.id)!.r[0]![0] });
    assert.equal(w.log.length, logs, answer);
  }
});

test('0.4.0에서 시작한 하루를 이어 할 때: 두 곳에서 선택한 말의 한 곳을 거두어도 기다리는 카드는 남는다', () => {
  const w = reading();
  const pack = paste(w, TEXT1);
  const h = hand(w);
  const ref = (n: number) => `${pack.id}/${pack.lines[n]!.id}`;
  const at0 = pack.lines[0]!.text.indexOf('harbour');
  const at1 = pack.lines[1]!.text.indexOf('harbour');
  const item = { id: 'en:harbour:d1', rev: 1, kind: 'word' as const, lemma: 'harbour', ko: '항구', by: 'dict', lang: 'en' as const, met: DAY };
  // 0.4.0이 남긴 모습: 선택은 looked의 열쇠로만 적혀 있고 acts가 없다
  const d = structuredClone(h.d);
  const p = d.packs[pack.id]!;
  p.items.push(item);
  p.lines[0]!.spans.push({ item: item.id, r: [[at0, at0 + 7]] });
  p.lines[1]!.spans.push({ item: item.id, r: [[at1, at1 + 7]] });
  d.items[item.id] = item;
  d.cards[`${item.id}|read`] = { itemId: item.id, dir: 'read', status: 'candidate', priority: 3, evidenceAt: [DAY], srcRef: ref(0), reps: 0, lapses: 0, shown: {} };
  d.looked = [item.id, `hung:${ref(0)}:${item.id}:${at0},${at0 + 7}`, `picked:${ref(0)}:${item.id}:${at0},${at0 + 7}`, `hung:${ref(1)}:${item.id}:${at1},${at1 + 7}`, `picked:${ref(1)}:${item.id}:${at1},${at1 + 7}`];
  delete d.acts;
  delete d.unread;
  w.s.cards.push(d.cards[`${item.id}|read`]!);
  h.set(d);
  assert.ok(h.unpick(0, 'harbour'));
  assert.deepEqual([cardOf(w, item.id)?.srcRef, h.d.packs[pack.id]!.lines.map((l) => l.spans.length)], [ref(1), [0, 1]]);
  assert.ok(h.unpick(1, 'harbour'));
  assert.equal(cardOf(w, item.id), undefined);
});

test('제외한 문장은 그 글을 지운 뒤에도 제외되어 있다', () => {
  const w = reading();
  paste(w, TEXT1, 0, DAY - 3);
  runDay(w, DAY - 1, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [dictPick(r.pack, 0, 'harbour', '항구') as never], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  const id = w.s.packs[0]!.id;
  w.s.flags.push({ sentenceRef: `${id}/L1`, at: 1, kind: 'odd', resolved: false });
  save(w, removeText(w.s, id, at(DAY, 1)));
  const kept = w.s.variants.find((v) => v.item === 'en:harbour:d1')!;
  // 표시는 옮겨 적지 않는다: 남긴 문장은 그 줄의 제외를 따른다(buildIndex 한 곳이 본다)
  assert.deepEqual(w.s.flags.map((f) => f.sentenceRef), [`${id}/L1`]);
  const r = runDay(w, DAY, ace);
  assert.equal(r.steps.some((s) => s.kind === 'review' && s.screen.sentence.ref === kept.id), false);
});

test('제외한 문장이 있는 말의 글을 지우면 제외하지 않은 문장이나 자료실의 예문이 남아 복습이 이어진다', () => {
  const pickAt = (w: World, line: number) => {
    const id = w.s.packs[0]!.id;
    const pack = w.s.packs[0]!;
    if (!pack.items.some((it) => it.id === 'en:harbour:d1')) pack.items.push({ id: 'en:harbour:d1', rev: 1, kind: 'word', lemma: 'harbour', ko: '항구', by: 'dict', lang: 'en', met: DAY - 3 });
    const a = pack.lines[line]!.text.indexOf('harbour');
    pack.lines[line]!.spans.push({ item: 'en:harbour:d1', r: [[a, a + 7]] });
    return `${id}/${pack.lines[line]!.id}`;
  };
  const started = (w: World) => w.s.progress.push({ packId: w.s.packs[0]!.id, status: 'done', step: 'END', days: 1, lookups: 1, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, startedDay: DAY - 3, endedDay: DAY - 3 });
  const card = (itemId: string, srcRef: string): Card => ({ itemId, dir: 'read', status: 'active', evidenceAt: [DAY - 3], srcRef, s: 5, d: 5, dueDay: DAY, lastDay: DAY - 2, reps: 2, lapses: 0, shown: {} });
  const asked = (w: World, id: string) => runDay(w, DAY, ace).steps.some((s) => s.kind === 'review' && s.screen.targets.some((t) => t.item.id === id));
  // 두 줄에 있는 말, 첫 줄을 제외
  const two = reading();
  paste(two, TEXT1, 0, DAY - 3);
  const one = pickAt(two, 0);
  pickAt(two, 1);
  started(two);
  two.s.cards.push(card('en:harbour:d1', one));
  two.s.flags.push({ sentenceRef: one, at: 1, kind: 'odd', resolved: false });
  save(two, removeText(two.s, two.s.packs[0]!.id, at(DAY, 1)));
  assert.ok(two.s.variants.some((v) => v.item === 'en:harbour:d1' && !two.s.flags.some((f) => f.sentenceRef === v.id && !f.resolved)));
  assert.ok(asked(two, 'en:harbour:d1'), '남은 문장으로 묻는다');
  // 글의 한 줄에만 있고 자료실의 예문이 글 안에 있는 표현
  const phrase = reading();
  paste(phrase, TEXT1, 0, DAY - 3);
  const pack = phrase.s.packs[0]!;
  const up = promote({ ...row('long grey quay', '긴 회색 부두'), id: 'en:long grey quay:ue1', kind: 'expr', ex: [{ text: 'They walked along the long grey quay after dinner.' }] }, '', DAY - 3);
  const line = pack.lines.find((l) => l.text.includes('long grey quay'))!;
  const a = line.text.indexOf('long grey quay');
  pack.items.push(up.item);
  (pack.variants ??= []).push(...up.variants);
  line.spans.push({ item: up.item.id, r: [[a, a + 14]] });
  started(phrase);
  phrase.s.cards.push(card(up.item.id, `${pack.id}/${line.id}`));
  phrase.s.flags.push({ sentenceRef: `${pack.id}/${line.id}`, at: 1, kind: 'odd', resolved: false });
  save(phrase, removeText(phrase.s, pack.id, at(DAY, 1)));
  assert.ok(asked(phrase, up.item.id), '자료실의 예문으로 묻는다');
});

test('뜻을 거두어도 새 자료에서 고쳐진 뜻이 글에 남은 옛 뜻으로 돌아가지 않는다', () => {
  const w = reading();
  // 두 글 모두 그 말을 배우기 전에 넣었다. 첫 글에서 선택해 배웠고, 그 뒤 새 자료가 뜻을 고쳤다(글이 든 것은 옛 뜻이다)
  const a = paste(w, TEXT1, 0, DAY - 5);
  // 그 사이에 다른 글 넷을 읽어, 오늘의 하루는 첫 글과 그 말을 싣지 않는다
  const between = ['first', 'second', 'third', 'fourth'].map((n, i) => paste(w, `The street was quiet on the ${n} morning and nobody came to the shop before noon. We sat outside and watched the clouds for a long time.`, i + 1, DAY - 5));
  paste(w, TEXT2, 0, DAY - 4);
  const card = learned(w, row('harbour', '항만'));
  const stored = w.s.items.find((it) => it.id === card.itemId)!;
  a.items.push({ ...stored });
  const at0 = a.lines[0]!.text.indexOf('harbour');
  a.lines[0]!.spans.push({ item: stored.id, r: [[at0, at0 + 7]] });
  [a, ...between].forEach((p, i) => w.s.progress.push({ packId: p.id, status: 'done', step: 'END', days: 1, lookups: 1, relookups: 0, metTokens: 0, tokens: 0, wpm: [], marked: [], tryouts: {}, roles: {}, startedDay: DAY - 9 + i, endedDay: DAY - 9 + i }));
  Object.assign(stored, { ko: '항구', rev: stored.rev + 1 });
  const h = hand(w);
  assert.equal(h.d.items[stored.id], undefined);
  assert.ok(h.pick(0, 'harbour'));
  assert.ok(h.unpick(0, 'harbour'));
  assert.equal(w.s.items.find((it) => it.id === stored.id)!.ko, '항구');
});
