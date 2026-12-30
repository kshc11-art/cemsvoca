// 고치기(0.6.0): 자료 + 고침. 자료실의 행과 글은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Card, DayState, Deck, DictEntry, FixEngine, Flag, LibEntry, Mark, Own, Pack, Variant } from '../../src/engine/index.ts';
import { applyToDay, checkOf, deckStatus, dispatch, lookup, makeDeck, unflag, nextUnseen, notebook, readOf, startDay, stepOf, tidy, tidyTexts, fixCsv, fixEntry, fixItem, fixLine, fixPack, fixRows, packItems, promote, readJoin, readSplit, refix, refixPack, sentenceId, tagsOf, unfix } from '../../src/engine/index.ts';
import { ace, at, builtin, runDay, save, world, type World, steady } from './helpers.ts';
import { emptyChanges } from '../../src/engine/plan.ts';
import { planText } from '../../src/engine/reading.ts';

const DAY = 24_000;
const en = (o: Partial<LibEntry> = {}): LibEntry => { const e: LibEntry = { id: 'en:harbour:uw1', rev: 1, lang: 'en', kind: 'word', lemma: 'harbour', key: 'harbour', ko: '항구', attrs: {}, ex: [{ text: 'They saw the harbour again before winter.' }, { text: 'The harbour was full of small boats.' }], tags: [], upload: 'u', n: 0, ...o }; return { ...e, tags: tagsOf(e) }; };
const zh = (o: Partial<LibEntry> = {}): LibEntry => { const e: LibEntry = { id: 'zh:垃圾:uw1', rev: 1, lang: 'zh-TW', kind: 'word', lemma: '垃圾', key: '垃圾', read: 'lājī', ko: '쓰레기', attrs: {}, ex: [{ text: '請把垃圾放門口。', ko: '쓰레기를 내다 놓아 주세요.', seg: ['請', '把', '垃圾', '放', '門口', '。'], read: ['qǐng', 'bǎ', 'lājī', 'fàng', 'ménkǒu', ''] }], tags: [], upload: 'u', n: 0, ...o }; return { ...e, tags: tagsOf(e) }; };
const fixed = (v: string, old: string) => ({ v, old, at: 1 });
const mark = (id: string, fix: Mark['fix']): Mark => ({ itemId: id, at: 1, fix });
const flag = (ref: string, fix: Flag['fix'], resolved = true): Flag => ({ sentenceRef: ref, at: 1, kind: 'fix', resolved, fix });
const own = (m?: Mark, flags: Flag[] = []): Own => ({ ...(m ? { mark: m } : {}), flags });

test('자료 + 고침: 뜻, 읽기, 예문의 글·번역·읽기를 입힌다. 고침이 없으면 넘겨받은 행 그대로다', () => {
  const e = en();
  assert.equal(fixEntry(e, own()), e);
  const got = fixEntry(e, own(mark(e.id, { ko: fixed('항구, 포구', '항구') }), [flag('v:en:harbour:uw1:2', { text: fixed('The harbour was full of fishing boats.', 'The harbour was full of small boats.') })]));
  assert.deepEqual([got.ko, got.ex.map((x) => x.text)], ['항구, 포구', ['They saw the harbour again before winter.', 'The harbour was full of fishing boats.']]);
  assert.deepEqual(e.ko, '항구', '넘겨받은 행은 그대로');
  // 중국어: 읽기와 예문의 병음, 번역
  const z = zh();
  const zf = fixEntry(z, own(mark(z.id, { read: fixed('lèsè', 'lājī') }), [flag('v:zh:垃圾:uw1:1', { read: fixed('qǐng bǎ lèsè fàng ménkǒu ', 'qǐng bǎ lājī fàng ménkǒu '), ko: fixed('쓰레기 좀 내다 놓아 주세요.', '쓰레기를 내다 놓아 주세요.') })]));
  assert.deepEqual([zf.read, zf.ex[0]!.read, zf.ex[0]!.ko], ['lèsè', ['qǐng', 'bǎ', 'lèsè', 'fàng', 'ménkǒu', ''], '쓰레기 좀 내다 놓아 주세요.']);
  // 올라온 항목과 예문도 고친 값이다(한 길: fixEntry 다음 promote)
  const up = promote(zf, '', DAY);
  assert.deepEqual([up.item.read, up.variants[0]!.read?.[2], up.variants[0]!.ko], ['lèsè', 'lèsè', '쓰레기 좀 내다 놓아 주세요.']);
  // 글을 고친 예문에서 그 말을 찾지 못하면 그 고침은 입히지 않는다(자리 없는 문장은 쓸 수 없다)
  const lost = fixEntry(e, own(undefined, [flag('v:en:harbour:uw1:1', { text: fixed('They saw the port again.', 'They saw the harbour again before winter.') })]));
  assert.equal(lost.ex[0]!.text, 'They saw the harbour again before winter.');
  // 조각의 수가 맞지 않는 읽기도 입히지 않는다
  assert.deepEqual(fixEntry(z, own(undefined, [flag('v:zh:垃圾:uw1:1', { read: fixed('qǐng bǎ', 'x') })])).ex[0]!.read, z.ex[0]!.read);
});

/** 저장 층이 하는 대로: refix가 정한 것을 받아 적는다 */
function apply(o: Own, stored: Variant[], cards: Card[], r: ReturnType<typeof refix>): { own: Own; stored: Variant[]; cards: Card[] } {
  const flags = new Map(o.flags.map((f) => [f.sentenceRef, f]));
  for (const k of r.dropFlags) flags.delete(k);
  for (const f of r.flags) flags.set(f.sentenceRef, f);
  const mark = r.marks[0] ?? o.mark;
  const vs = new Map(stored.map((v) => [v.id, v]));
  for (const k of r.remove) vs.delete(k);
  for (const v of r.put) vs.set(v.id, v);
  return { own: { ...(mark ? { mark } : {}), flags: [...flags.values()] }, stored: [...vs.values()], cards: cards.map((c) => r.cards.find((x) => x.itemId === c.itemId && x.dir === c.dir) ?? c) };
}
const ID = 'en:harbour:uw1';
const untouched = { marks: [], flags: [], dropFlags: [], remove: [], cards: [] };

test('새 자료가 왔을 때 고침의 상태: 같아졌으면 지우고, 전의 값이면 그대로, 다르게 바뀌었으면 사용자의 값이 이기고 표시, 없어졌으면 적어 둔 채', () => {
  const m = mark(ID, { ko: fixed('항구, 포구', '항구') });
  const second = 'The harbour was full of small boats.';
  const f: Flag = { ...flag(`v:${ID}:2`, { ko: fixed('항구는 작은 배로 가득했다.', '') }), of: second };
  const input = own(m, [f]);
  // 전의 값 그대로: 바뀐 것이 없다. 돌려준 행은 고침을 입힌 것
  const r0 = refix(ID, en(), input, [], []);
  assert.deepEqual([{ ...r0, put: 0, entry: 0 }, r0.entry!.ko, r0.entry!.ex[1]!.ko], [{ ...untouched, put: 0, entry: 0 }, '항구, 포구', '항구는 작은 배로 가득했다.']);
  // 원본이 고친 값이 됨: 고침이 지워진다
  const absorbed = refix(ID, en({ ko: '항구, 포구', ex: [{ text: 'They saw the harbour again before winter.' }, { text: second, ko: '항구는 작은 배로 가득했다.' }] }), input, [], []);
  assert.deepEqual([absorbed.marks[0]!.fix, absorbed.flags[0]!.fix, absorbed.dropFlags], [undefined, undefined, []]);
  // 원본이 다르게 바뀜: 사용자의 값이 이긴다
  const third = en({ ko: '항만', ex: [{ text: 'They saw the harbour again before winter.' }, { text: second, ko: '다른 번역' }] });
  const changed = refix(ID, third, input, [], []);
  assert.deepEqual([changed.marks[0]!.fix!.ko, changed.flags[0]!.fix!.ko], [{ v: '항구, 포구', old: '항만', at: 1, changed: true }, { v: '항구는 작은 배로 가득했다.', old: '다른 번역', at: 1, changed: true }]);
  assert.deepEqual([changed.entry!.ko, changed.entry!.ex[1]!.ko], ['항구, 포구', '항구는 작은 배로 가득했다.']);
  // 두 번 해도 같다
  const after = apply(input, [], [], changed).own;
  assert.deepEqual({ ...refix(ID, third, after, [], []), put: 0, entry: 0 }, { ...untouched, put: 0, entry: 0 });
  // 행이 없어짐: 고침에 적어 두고 열쇠는 그대로다(저장된 문장이 그 열쇠에 남아 있을 수 있다)
  const gone = refix(ID, undefined, input, [], []);
  assert.deepEqual([gone.marks[0]!.fix!.ko!.gone, gone.flags[0]!.fix!.ko!.gone, gone.flags[0]!.sentenceRef, gone.dropFlags, gone.put], [true, true, `v:${ID}:2`, [], []]);
  // 다시 생기면 표시가 걷힌다
  const back = apply(apply(input, [], [], gone).own, [], [], refix(ID, en(), apply(input, [], [], gone).own, [], [])).own;
  assert.deepEqual(back, input);
  // 예문만 없어짐(글이 달라진 예문은 다른 문장이다): 저장된 문장이 없으면 어떤 예문도 갖지 못하는 열쇠로 간다
  const shorter = refix(ID, en({ ex: [{ text: 'They saw the harbour again before winter.' }, { text: 'The harbour is busy.' }] }), input, [], []);
  assert.deepEqual([shorter.marks, shorter.flags.map((x) => [x.sentenceRef, x.fix!.ko!.gone, x.of]), shorter.dropFlags], [[], [[`v:${ID}:gone-1`, true, second]], [`v:${ID}:2`]]);
  // of가 없는 옛 줄은 자리로 찾고, 찾으면 of를 채운다
  const old = flag(`v:${ID}:2`, { ko: fixed('번역', '') });
  assert.deepEqual(refix(ID, en(), own(undefined, [old]), [], []).flags, [{ ...old, of: second }]);
  // 자료가 스스로 대만에서 쓰지 않는 말이라고 하면 사용자의 표시는 지운다
  const tw: Mark = { itemId: 'zh:垃圾:uw1', at: 1, attrs: { tw: { v: 'other', by: 'user' } } };
  assert.deepEqual(refix(tw.itemId, zh({ attrs: { tw: 'other' } }), own(tw), [], []).marks, [{ itemId: tw.itemId, at: 1 }]);
});

test('고치기: 올라온 자료실의 항목은 고침을 적고 같은 값을 항목과 예문에 쓴다. 버리면 자료의 값으로 돌아간다', () => {
  const w = world([]);
  const up = promote(zh(), '', DAY - 3);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  w.s.cards.push({ itemId: up.item.id, dir: 'listen', status: 'active', evidenceAt: [DAY - 3], srcRef: up.variants[0]!.id, s: 5, d: 5, dueDay: DAY + 3, lastDay: DAY - 1, reps: 2, lapses: 0, shown: {} });
  const cards = structuredClone(w.s.cards);
  save(w, fixItem(w.s, up.item.id, { read: 'lèsè' }, at(DAY)));
  assert.deepEqual([w.s.items[0]!.read, w.s.marks[0]!.fix], ['lèsè', { read: { v: 'lèsè', old: 'lājī', at: at(DAY).ms } }]);
  // 다시 고치면 전의 값(old)은 처음의 자료 값 그대로다
  save(w, fixItem(w.s, up.item.id, { read: 'lè sè', ko: '쓰레기(대만)' }, at(DAY, 5)));
  assert.deepEqual([w.s.marks[0]!.fix!.read!.old, w.s.marks[0]!.fix!.ko, w.s.items[0]!.ko], ['lājī', { v: '쓰레기(대만)', old: '쓰레기', at: at(DAY, 5).ms }, '쓰레기(대만)']);
  // 자료의 값으로 고치면 고침이 없어진다
  save(w, fixItem(w.s, up.item.id, { read: 'lājī' }, at(DAY, 6)));
  assert.deepEqual([w.s.items[0]!.read, w.s.marks[0]!.fix!.read], ['lājī', undefined]);
  // 예문의 병음과 번역
  const ref = up.variants[0]!.id;
  save(w, fixLine(w.s, ref, { read: ['qǐng', 'bǎ', 'lèsè', 'fàng', 'ménkǒu', ''], ko: '쓰레기 좀 내다 놓아 주세요.' }, at(DAY, 7)));
  assert.deepEqual([w.s.variants[0]!.read![2], w.s.variants[0]!.ko, w.s.flags[0]!.fix!.read!.old, w.s.flags[0]!.resolved], ['lèsè', '쓰레기 좀 내다 놓아 주세요.', 'qǐng bǎ lājī fàng ménkǒu ', true]);
  assert.deepEqual(fixLine(w.s, ref, { read: ['qǐng'] }, at(DAY, 8)).variants, undefined, '조각의 수가 다르면 고치지 않는다');
  // 버리기
  save(w, unfix(w.s, { itemId: up.item.id, field: 'ko' }, at(DAY, 9)));
  save(w, unfix(w.s, { sentenceRef: ref, field: 'read' }, at(DAY, 9)));
  assert.deepEqual([w.s.items[0]!.ko, w.s.marks[0]!.fix, w.s.variants[0]!.read![2], w.s.flags[0]!.fix], ['쓰레기', undefined, 'lājī', { ko: { v: '쓰레기 좀 내다 놓아 주세요.', old: '쓰레기를 내다 놓아 주세요.', at: at(DAY, 7).ms } }]);
  assert.deepEqual(w.s.cards, cards, '카드는 건드리지 않는다');
  // 영어 예문의 글: 그 말의 자리를 다시 찾는다. 찾지 못하면 고치지 않는다
  const w2 = world([]);
  const e2 = promote(en(), '', DAY);
  w2.s.items.push(e2.item);
  w2.s.variants.push(...e2.variants);
  save(w2, fixLine(w2.s, e2.variants[0]!.id, { text: 'Again they saw the harbour before winter.' }, at(DAY)));
  const v = w2.s.variants[0]!;
  assert.deepEqual([v.text, v.text.slice(v.r[0]![0], v.r[0]![1])], ['Again they saw the harbour before winter.', 'harbour']);
  assert.deepEqual(fixLine(w2.s, v.id, { text: 'They saw the port.' }, at(DAY)).variants, undefined);
});

test('아직 올라오지 않은 자료실의 행: 고침만 적힌다. 대만에서 쓰지 않는 말: 속성을 적고 카드를 쉬게 한다', () => {
  const w = world([]);
  const e = zh();
  save(w, fixItem(w.s, e.id, { ko: '쓰레기(대만 독음 lèsè)' }, at(DAY), e));
  assert.deepEqual([w.s.items, w.s.marks[0]!.fix!.ko!.old], [[], '쓰레기']);
  assert.equal(fixEntry(e, { mark: w.s.marks[0]!, flags: [] }).ko, '쓰레기(대만 독음 lèsè)');
  const up = promote(e, '', DAY);
  w.s.items.push(up.item);
  w.s.cards.push({ itemId: e.id, dir: 'listen', status: 'active', evidenceAt: [DAY], s: 5, d: 5, dueDay: DAY + 3, lastDay: DAY - 1, reps: 2, lapses: 0, shown: {} });
  save(w, fixItem(w.s, e.id, { tw: true }, at(DAY, 3)));
  assert.deepEqual([w.s.marks[0]!.attrs!.tw, w.s.cards[0]!.status, w.s.cards[0]!.heldBy, w.s.cards[0]!.s], [{ v: 'other', by: 'user' }, 'suspended', 'user', 5]);
  save(w, fixItem(w.s, e.id, { tw: false }, at(DAY, 4)));
  assert.equal(w.s.marks[0]!.attrs?.tw, undefined);
});

test('대화: 항목의 뜻·읽기와 줄의 번역·병음을 고치면 묶음에 쓰이고, 묶음의 새 판이 와도 남는다', () => {
  const w = world(builtin().slice(0, 1));
  const pack = w.s.packs[0]!;
  const item = pack.items.find((it) => it.kind === 'word' && !it.name)!;
  const line = pack.lines[0]!;
  const ref = `${pack.id}/${line.id}`;
  const before = structuredClone(pack);
  save(w, fixItem(w.s, item.id, { read: `${item.read}!` }, at(DAY)));
  save(w, fixLine(w.s, ref, { ko: '고친 번역', read: line.read!.map((x, i) => (i === 0 && x ? `${x}!` : x)) }, at(DAY)));
  const now = w.s.packs[0]!;
  assert.deepEqual([now.items.find((it) => it.id === item.id)!.read, now.lines[0]!.ko, now.lines[0]!.read![0]], [`${item.read}!`, '고친 번역', `${line.read![0]}!`]);
  assert.deepEqual(fixLine(w.s, ref, { text: '다른 글' }, at(DAY)).packs, undefined, '대화의 줄은 글을 고치지 않는다(자리가 어긋난다)');
  // 새 판(원본 그대로)이 와도 고침을 입힌다. 두 번 해도 같다
  const next = fixPack({ ...before, rev: before.rev + 1 }, w.s.marks, w.s.flags);
  assert.deepEqual([next.items.find((it) => it.id === item.id)!.read, next.lines[0]!.ko], [`${item.read}!`, '고친 번역']);
  assert.deepEqual(fixPack(next, w.s.marks, w.s.flags), next);
  assert.deepEqual(refixPack(before, w.s.marks, w.s.flags), { marks: [], flags: [] }, '원본이 그대로면 바뀔 것이 없다');
  // 원본이 고친 값이 되면 고침이 지워진다
  const fixedSource: Pack = { ...before, items: before.items.map((it) => (it.id === item.id ? { ...it, read: `${item.read}!` } : it)) };
  const r = refixPack(fixedSource, w.s.marks, w.s.flags);
  assert.deepEqual([r.marks.map((m) => [m.itemId, m.fix]), r.flags], [[[item.id, undefined]], []]);
});

test('고친 것의 줄과 내보내는 표: 뜻, 읽기, 대만에서 안 씀, 예문, 제외한 문장', () => {
  const w = world([]);
  const up = promote(zh(), '', DAY);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  save(w, fixItem(w.s, up.item.id, { read: 'lèsè', tw: true }, at(DAY)));
  save(w, fixLine(w.s, up.variants[0]!.id, { ko: '고친 "번역", 쉼표' }, at(DAY)));
  w.s.flags = w.s.flags.map((f) => ({ ...f, resolved: false }));
  const rows = fixRows(w.s);
  assert.deepEqual(rows.map((r) => [r.id, r.field, r.ref, r.old, r.now, r.of]), [
    ['zh:垃圾:uw1', 'read', undefined, 'lājī', 'lèsè', undefined],
    ['zh:垃圾:uw1', 'tw', undefined, '', 'other', undefined],
    ['zh:垃圾:uw1', 'ex.ko', 'v:zh:垃圾:uw1:1', '쓰레기를 내다 놓아 주세요.', '고친 "번역", 쉼표', '請把垃圾放門口。'],
    ['zh:垃圾:uw1', 'ex.removed', 'v:zh:垃圾:uw1:1', '請把垃圾放門口。', '', '請把垃圾放門口。'],
  ]);
  const csv = fixCsv(rows, 540).split('\n');
  assert.equal(csv[0], 'id,lang,lemma,field,ref,old,now,date,of');
  // 저장된 문장이 없는 줄(아직 만나지 않은 말의 예문): id는 그 말의 ID다
  assert.deepEqual(fixRows({ ...w.s, variants: [] }).map((r) => r.id), ['zh:垃圾:uw1', 'zh:垃圾:uw1', 'zh:垃圾:uw1', 'zh:垃圾:uw1']);
  assert.ok(csv[3]!.includes('"고친 ""번역"", 쉼표"'));
  assert.equal(csv.length, 5);
});

test('새 자료에서 예문이 바뀔 때: 문장, 제외와 고침, 카드의 처음 문장이 함께 옮겨 간다. 제외한 문장은 다시 나오지 않는다', () => {
  const A = '첫째 the harbour 문장.', B = '둘째 the harbour 문장.', C = '셋째 the harbour 문장.';
  const start = () => {
    const e = en({ ex: [{ text: A }, { text: B }, { text: C }] });
    const up = promote(e, '', DAY);
    const card: Card = { itemId: ID, dir: 'read', status: 'active', evidenceAt: [1], srcRef: `v:${ID}:3`, s: 3, d: 5, dueDay: 9, lastDay: 1, reps: 1, lapses: 0, shown: {} };
    return { e, stored: up.variants, cards: [card] };
  };
  const out = (n: number, of: string): Flag => ({ sentenceRef: `v:${ID}:${n}`, at: 1, kind: 'odd', resolved: false, of });
  const state = (x: { own: Own; stored: Variant[]; cards: Card[] }) => ({ stored: x.stored.map((v) => [v.id, v.text]), flags: x.own.flags.map((f) => [f.sentenceRef, f.of, f.resolved]), src: x.cards.map((c) => c.srcRef) });
  // 첫 예문이 빠진 새 자료: 둘째가 1번, 셋째가 2번이 된다. 둘째의 제외와 셋째를 가리키던 카드가 따라간다
  {
    const { stored, cards } = start();
    const o = own(undefined, [out(2, B)]);
    const next = en({ ex: [{ text: B }, { text: C }] });
    const x = apply(o, stored, cards, refix(ID, next, o, stored, cards));
    assert.deepEqual(state(x), { stored: [[`v:${ID}:1`, B], [`v:${ID}:2`, C]], flags: [[`v:${ID}:1`, B, false]], src: [`v:${ID}:2`] });
    // 두 번 해도 같다
    assert.deepEqual(state(apply(x.own, x.stored, x.cards, refix(ID, next, x.own, x.stored, x.cards))), state(x));
  }
  // 카드가 처음 만난 문장이 자료에서 없어지고 그 자리를 전에 없던 문장이 차지했다(0.13.0에 바꿈: 전에는 옛 문장을 kept로 남겼다): 옛 문장은 남지 않고 카드는 그 자리의 새 문장을 보인다. 제외는 그 글에 붙어 기다린다
  {
    const { stored, cards } = start();
    const o = own(undefined, [out(3, C)]);
    const next = en({ ex: [{ text: A }, { text: B }, { text: '넷째 the harbour 문장.' }] });
    const x = apply(o, stored, cards, refix(ID, next, o, stored, cards));
    assert.deepEqual(state(x), { stored: [[`v:${ID}:1`, A], [`v:${ID}:2`, B], [`v:${ID}:3`, '넷째 the harbour 문장.']], flags: [[`v:${ID}:gone-1`, C, false]], src: [`v:${ID}:3`] });
    assert.deepEqual(state(apply(x.own, x.stored, x.cards, refix(ID, next, x.own, x.stored, x.cards))), state(x));
    // 그 문장이 자료에 돌아오면 제외가 제자리로 간다. 카드는 그사이 보이던 문장을 그대로 갖는다(그 문장이 자료에서 빠져도 남긴다)
    const back = en({ ex: [{ text: C }, { text: A }] });
    assert.deepEqual(state(apply(x.own, x.stored, x.cards, refix(ID, back, x.own, x.stored, x.cards))), { stored: [[`v:${ID}:1`, C], [`v:${ID}:2`, A], [`v:${ID}:3`, '넷째 the harbour 문장.']], flags: [[`v:${ID}:1`, C, false]], src: [`v:${ID}:3`] });
  }
  // 낱말 파일을 지움(행이 없음): 저장된 문장과 제외는 그 열쇠 그대로다. 제외한 문장이 다시 나오지 않는다
  {
    const { stored, cards } = start();
    const o = own(undefined, [out(1, A)]);
    const x = apply(o, stored, cards, refix(ID, undefined, o, stored, cards));
    assert.deepEqual(state(x), { stored: [[`v:${ID}:1`, A], [`v:${ID}:2`, B], [`v:${ID}:3`, C]], flags: [[`v:${ID}:1`, A, false]], src: [`v:${ID}:3`] });
  }
  // 쓸 문장이 하나도 남지 않으면(새 예문이 제외한 문장뿐) 전의 문장을 남긴다. 전에 제외한 문장은 쓸 문장이 아니어서 남기지 않는다
  {
    const { stored } = start();
    const o = own(undefined, [out(1, A), out(2, B)]);
    const next = en({ ex: [{ text: A }] });
    const x = apply(o, stored, [], refix(ID, next, o, stored, []));
    assert.deepEqual(state(x), { stored: [[`v:${ID}:1`, A], [`v:${ID}:3`, C]], flags: [[`v:${ID}:1`, A, false], [`v:${ID}:gone-1`, B, false]], src: [] });
    // 지운 글에서 남긴 쓸 문장이 있으면 '하나 남았다'로 센다: 전의 예문을 남기지 않는다
    const copy: Variant = { id: `v:en.r.pasted-1/L1:${ID}`, item: ID, text: '글의 the harbour 문장', ko: '', r: [[8, 15]] };
    const y = apply(o, [...stored, copy], [], refix(ID, next, o, [...stored, copy], []));
    assert.deepEqual(y.stored.map((v) => v.id), [`v:${ID}:1`, copy.id]);
  }
  // 글을 고친 예문: 원본이 그 글이 되면 그 글로 찾아 고침이 지워지고, 저장된 문장도 그 자리로 간다
  {
    const w = world([]);
    const { e, stored } = start();
    w.s.items.push(promote(e, '', DAY).item);
    w.s.variants.push(...stored);
    save(w, fixLine(w.s, `v:${ID}:1`, { text: '첫째 the harbour 고친 문장.' }, at(DAY)));
    assert.equal(w.s.flags[0]!.of, A);
    const o = own(undefined, w.s.flags);
    const x = apply(o, w.s.variants, [], refix(ID, en({ ex: [{ text: '새 the harbour 문장.' }, { text: '첫째 the harbour 고친 문장.' }] }), o, w.s.variants, []));
    assert.deepEqual([x.stored.map((v) => [v.id, v.text]), x.own.flags.map((f) => [f.sentenceRef, f.of, f.fix])], [[[`v:${ID}:1`, '새 the harbour 문장.'], [`v:${ID}:2`, '첫째 the harbour 고친 문장.']], [[`v:${ID}:2`, '첫째 the harbour 고친 문장.', undefined]]]);
  }
  // 빗금이 든 행의 ID(24/7)도 예문이다
  assert.deepEqual([sentenceId('v:en:24/7:uw1:2'), sentenceId('v:en.r.pasted-1/L3:en:24/7:uw1'), sentenceId('zh.d.x-1/L2')], [{ kind: 'example', item: 'en:24/7:uw1', n: '2' }, { kind: 'kept', line: 'en.r.pasted-1/L3', item: 'en:24/7:uw1' }, { kind: 'other' }]);
  assert.deepEqual([readJoin(['yìbǎi wǔshí', 'kuài', '']), readSplit('yìbǎi_wǔshí kuài ')], ['yìbǎi_wǔshí kuài ', ['yìbǎi wǔshí', 'kuài', '']]);
});

test('두 대화가 같은 항목을 정의하면 판이 높은 쪽, 같으면 앞의 묶음의 것이다', () => {
  const [p] = builtin();
  const it = p!.items[0]!;
  const later: Pack = { ...p!, id: `${p!.id}-b`, items: [{ ...it, rev: it.rev + 1, ko: '높은 판의 뜻' }] };
  const same: Pack = { ...p!, id: `${p!.id}-c`, items: [{ ...it, ko: '같은 판의 다른 뜻' }] };
  assert.equal(packItems([p!, same, later]).get(it.id)!.ko, '높은 판의 뜻');
  assert.equal(packItems([p!, same]).get(it.id)!.ko, it.ko);
});

test('진행 중인 하루: 밖에서 옮긴 카드의 처음 문장과 고친 뜻·문장을 하루가 이어받아, 다음 판정이 옛 것을 되쓰지 않는다', () => {
  const pack = builtin()[0]!;
  const w = world([pack]);
  const item = pack.items.find((it) => it.kind === 'word' && !it.name && pack.lines.some((l) => l.spans.some((sp) => sp.item === it.id)))!;
  const line = pack.lines.find((l) => l.spans.some((sp) => sp.item === item.id))!;
  const ref = `${pack.id}/${line.id}`;
  w.s.progress = [{ packId: pack.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, wpm: [], lookups: 0, relookups: 0, replays: 0 } as never];
  w.s.cards = [{ itemId: item.id, dir: 'listen', status: 'active', evidenceAt: [DAY - 9], srcRef: 'v:old', s: 2, d: 5, dueDay: DAY, lastDay: DAY - 3, reps: 1, lapses: 0, shown: {} }];
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  assert.equal(d.screens[0]!.sentence.ref, ref);
  // 밖에서: 카드의 처음 문장이 옮겨 가고, 그 줄의 번역과 그 말의 뜻을 고쳤다
  const outside = { ...fixLine(w.s, ref, { ko: '고친 번역' }, at(DAY, 1)), cards: [{ ...w.s.cards[0]!, srcRef: 'v:new' }] };
  for (const make of [() => outside, () => fixItem(w.s, item.id, { ko: '고친 뜻' }, at(DAY, 1))]) {
    const ch = make();
    save(w, ch);
    d = applyToDay(d, ch);
  }
  assert.deepEqual([d.screens[0]!.sentence.ko, d.items[item.id]!.ko, d.cards[`${item.id}|listen`]!.srcRef], ['고친 번역', '고친 뜻', 'v:new']);
  d = dispatch(d, { type: 'review', missed: [], replayed: false, at: d.seq }, at(DAY, 9));
  save(w, d.changes);
  assert.deepEqual([w.s.cards[0]!.srcRef, w.s.cards[0]!.reps], ['v:new', 2]);
});

// ── 쓰던 글의 옮김: 실제 0.4.0과 0.5.0의 엔진으로 만든 기록(fixtures/maketexts.ts). 글과 자료실의 행은 지어낸 것이다 ──

type TextsFixture = {
  day0: number; texts: string[]; removed: string; s: World['s']; day: DayState; lib: LibEntry[]; dict: DictEntry[];
  views: { meanings: Record<string, string>; notebook: [string, string, string, number, string][]; next: { screens: [string, string, string][]; stages: string[]; nextPack: string | null } };
};
const textsOf = (v: string): TextsFixture => JSON.parse(readFileSync(new URL(`./fixtures/texts-${v}.json`, import.meta.url), 'utf8')) as TextsFixture;
const worldOf = (fx: TextsFixture): World => ({ s: structuredClone(fx.s), log: [] });
/** 누르지 않고 밑줄만 그어져 있던 표현: 이제 항목이 아니다(표현장에 나오지 않고 덱이 나중에 묻는다). 옮김에서 달라지는 것은 이것 하나다 */
const UNTAPPED = 'en:stay for long:up1';
const meaningsOf = (w: World, fx: TextsFixture): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const p of w.s.packs) p.lines.forEach((l, i) => {
    for (const m of l.text.matchAll(/[A-Za-z]+/g)) {
      const k = lookup(p, i, m.index, w.s, fx.lib, fx.dict);
      const all = [...k.senses, ...k.more];
      if (all.length) out[`${p.id}/${i}:${m.index}`] = all.map((x) => `${x.lemma}=${x.ko}`).join('|');
    }
  });
  return out;
};
const rowsOf = (w: World, day: number) => notebook(w.s, [], {}, 'recent', at(day)).rows.map((r) => [r.item.id, r.item.ko, r.status, r.metDay, r.cards.map((c) => `${c.dir}:${c.status}`).join()]);
const nextOf = (w: World, day: number) => {
  const d = startDay(w.s, at(day));
  return { screens: d.screens.map((sc) => [sc.dir, sc.sentence.ref, sc.targets.join()]), stages: d.stages.map((st) => `${st.kind}:${st.pack}`), nextPack: d.nextPack };
};
const noCopies = (w: World) => w.s.packs.filter((p) => p.source.type === 'pasted').every((p) => p.items.length === 0 && !p.variants?.length);
const cardsHaveItems = (w: World, day: number) => { const ids = new Set(notebook(w.s, [], {}, 'recent', at(day)).rows.map((r) => r.item.id)); return w.s.cards.filter((c) => !ids.has(c.itemId)).map((c) => c.itemId); };

for (const v of ['0.4.0', '0.5.0']) {
  test(`${v}의 글을 옮긴다: 카드, 자리마다 보이는 뜻, 글에 걸린 자리, 표현장, 다음 날 묻는 문장이 전과 같다. 두 번 해도 같다`, () => {
    const fx = textsOf(v);
    const w = steady(worldOf(fx));
    assert.ok(!noCopies(w), '기록의 글은 사본을 들고 있다');
    const ch = tidyTexts(w.s);
    save(w, ch);
    assert.ok(noCopies(w));
    // 옮긴 것: 사전에서 선택한 뜻과 직접 넣은 뜻, 눌러서 카드가 된 자료실의 표현과 그 예문. 누르지 않은 표현은 옮기지 않는다
    assert.deepEqual(ch.items!.map((it) => `${it.id}:${it.by}`).sort(), ['en:bean:d1:dict', 'en:child:d1:dict', 'en:come back:up1:library', 'en:harbour:d1:dict', 'en:shed:mqgljwg00:user', 'en:spring:d1:dict', 'en:within a month:up1:library']);
    assert.deepEqual(ch.variants!.map((x) => x.id).sort(), ['v:en:come back:up1:1', 'v:en:come back:up1:2', 'v:en:within a month:up1:1']);
    assert.deepEqual([ch.cards, ch.removedCards, ch.removedItems, ch.removedPacks], [[], [], undefined, undefined]);
    assert.deepEqual(w.s.cards, fx.s.cards, '카드');
    assert.deepEqual(w.s.packs.map((p) => p.lines), fx.s.packs.map((p) => p.lines), '글에 걸린 자리');
    assert.deepEqual(meaningsOf(w, fx), fx.views.meanings, '자리마다 보이는 뜻');
    // 0.4.0은 글을 지울 때 제외한 줄에서 남긴 문장을 다시 냈다(0.5.0이 고친 결함). 이제 그 줄의 제외를 따르므로 그 말은 '문장 없음'이다
    const excluded = `v:${fx.removed}/L3:en:street:d1`;
    const was = (r: TextsFixture['views']['notebook'][number]) => (v === '0.4.0' && r[0] === 'en:street:d1' ? [r[0], r[1], 'empty', r[3], 'read:empty'] : r);
    assert.deepEqual(rowsOf(w, fx.day0 + 6), fx.views.notebook.filter((r) => r[0] !== UNTAPPED).map(was), '표현장');
    assert.deepEqual(fx.views.notebook.filter((r) => r[0] === UNTAPPED).map((r) => r[2]), ['none'], '누르지 않은 표현은 카드 없이 표현장에만 있었다');
    assert.deepEqual(nextOf(w, fx.day0 + 6), { ...fx.views.next, screens: fx.views.next.screens.filter((sc) => sc[1] !== excluded) }, '다음 날 묻는 문장과 읽는 글');
    // 두 번 해도 같다
    assert.deepEqual(tidyTexts(w.s), emptyChanges());
    // 옮긴 말은 덱이 만난 말로 세고(다시 묻지 않는다), 누르지 않은 표현은 덱이 나중에 묻는다
    const ids = fx.lib.map((e) => e.id);
    const deck: Deck = { id: 'k', name: '', kind: 'words', on: true, order: 1, createdDay: 1, query: { lang: 'en' } };
    assert.deepEqual(nextUnseen(w.s, deck, { ids, keys: fx.lib.map((e) => e.key) }, 9), [UNTAPPED]);
  });

  test(`${v}의 글: 옮기지 않아도 하루를 시작하면 스스로 옮기고, 옛 백업을 나중에 되살려도 다시 옮긴다`, () => {
    const fx = textsOf(v);
    const w = worldOf(fx);
    const d = startDay(w.s, at(fx.day0 + 6));
    save(w, d.changes);
    assert.ok(noCopies(w));
    assert.deepEqual([w.s.cards.length, cardsHaveItems(w, fx.day0 + 6)], [fx.s.cards.length, []]);
    runDay(w, fx.day0 + 7, ace);
    // 옛 백업을 되살림: 저장소가 통째로 옛 모양이 된다
    w.s = structuredClone(fx.s);
    assert.ok(!noCopies(w));
    runDay(w, fx.day0 + 8, ace);
    assert.ok(noCopies(w));
    assert.deepEqual(cardsHaveItems(w, fx.day0 + 9), []);
    assert.deepEqual(fx.s.cards.filter((c) => c.s !== undefined && !w.s.cards.some((x) => x.itemId === c.itemId && x.dir === c.dir && x.s !== undefined)), [], '복습한 카드는 사라지지 않는다');
  });

  for (const tidyFirst of [true, false]) {
    test(`${v}에서 읽다가 멈춘 하루를 이어 한다(${tidyFirst ? '앱을 열 때 옮김' : '옮기지 않고'}): 선택을 거두고, 새로 선택하고, 끝까지 읽는다`, () => {
      const fx = textsOf(v);
      const w = worldOf(fx);
      let d: DayState = structuredClone(fx.day);
      if (tidyFirst) {
        const ch = tidyTexts(w.s);
        save(w, ch);
        d = applyToDay(d, ch);
        assert.ok(Object.values(d.packs).every((p) => p.items.length === 0));
      }
      const reading = readOf(d);
      assert.ok(reading?.kind === 'read');
      const pack = () => d.packs[reading.pack.id]!;
      let n = 100;
      const send = (e: object): boolean => {
        const next = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(fx.day0 + 5, ++n));
        const done = next !== d;
        if (done) save(w, next.changes);
        d = next;
        return done;
      };
      const place = (line: number, word: string): [number, number] => { const a = pack().lines[line]!.text.indexOf(word); return [a, a + word.length]; };
      // 오늘 사전에서 선택한 child를 거둔다: 후보와 그 뜻이 없어진다
      assert.ok(send({ type: 'unpick', line: 2, word: place(2, 'child') }));
      assert.deepEqual([w.s.cards.some((c) => c.itemId === 'en:child:d1'), pack().lines[2]!.spans.some((sp) => sp.item === 'en:child:d1')], [false, false]);
      // 오늘 자료실에서 올린 doubt를 거둔다: 후보와 올라온 항목, 예문이 없어진다
      assert.ok(send({ type: 'unpick', line: 3, word: place(3, 'doubted') }));
      assert.deepEqual([w.s.cards.some((c) => c.itemId === 'en:doubt:uw1'), w.s.items.some((it) => it.id === 'en:doubt:uw1'), w.s.variants.some((x) => x.item === 'en:doubt:uw1')], [false, false, false]);
      // 복습 중인 come back의 오늘 선택을 거둔다: 카드는 남는다
      // (0.5.0의 하루는 오늘의 '몰랐음'을 되돌리고, 0.4.0의 하루는 되돌릴 기록이 없어 그대로 둔다)
      send({ type: 'unpick', line: 0, word: place(0, 'came') });
      assert.ok(w.s.cards.find((c) => c.itemId === 'en:come back:up1')!.s !== undefined);
      // 새로 선택: 사전의 뜻과, 누르지 않았던 밑줄(자료실의 행에서 온다)
      const a = pack().lines[2]!.text.indexOf('street');
      const street = lookup(pack(), 2, a, { ...w.s, packs: w.s.packs.map((p) => (p.id === pack().id ? pack() : p)) }, fx.lib, fx.dict).senses[0]!;
      assert.ok(send({ type: 'pick', line: 2, sense: street, rank: 0 }));
      const b = pack().lines[0]!.text.indexOf('stayed');
      const stay = lookup(pack(), 0, b, w.s, fx.lib, fx.dict).senses.find((x) => x.lemma === 'stay for long')!;
      assert.ok(send({ type: 'pick', line: 0, sense: stay, rank: 0 }));
      assert.ok(w.s.items.some((it) => it.id === UNTAPPED && it.by === 'library') && w.s.cards.some((c) => c.itemId === UNTAPPED));
      // 끝까지 읽고 하루를 마친다
      for (let guard = 0; guard < 200; guard++) {
        const r = readOf(d);
        if (r) { assert.ok(send(r.kind === 'chunk' ? { type: 'next' } : { type: 'read', activeMs: r.words * 500 })); continue; }
        if (stepOf(d).kind === 'done') break;
        assert.ok(send(ace(stepOf(d), d).e));
      }
      assert.equal(stepOf(d).kind, 'done');
      assert.deepEqual(d.struck ?? [], []);
      // 다음 날: 글은 항목을 들지 않고, 남은 카드의 항목은 모두 표현장에 있다
      runDay(w, fx.day0 + 6, ace);
      assert.ok(noCopies(w));
      assert.deepEqual(cardsHaveItems(w, fx.day0 + 7), []);
      const lost = fx.s.cards.filter((c) => c.s !== undefined && !w.s.cards.some((x) => x.itemId === c.itemId && x.dir === c.dir && x.s !== undefined));
      assert.deepEqual(lost, [], '복습한 카드는 사라지지 않는다');
    });
  }
}

// ── 함께 넣은 것 ──────────────────────────────────────────

test("만나기 전에 '대만에서 쓰지 않는 말'로 적은 행은 덱이 묻지 않고 아는 말로 센다", () => {
  const w = world([]);
  const rows = [zh(), zh({ id: 'zh:包裹:uw1', lemma: '包裹', key: '包裹' })];
  const deck: Deck = { id: 'k', name: '', kind: 'words', on: true, order: 1, createdDay: 1, query: { lang: 'zh-TW' } };
  const m = { ids: rows.map((e) => e.id), keys: rows.map((e) => e.key), noExample: 0 };
  assert.deepEqual(nextUnseen(w.s, deck, m, 5), m.ids);
  save(w, fixItem(w.s, rows[0]!.id, { tw: true }, at(DAY), rows[0]));
  assert.deepEqual(nextUnseen(w.s, deck, m, 5), ['zh:包裹:uw1']);
  const st = deckStatus(w.s, deck, m, at(DAY));
  assert.deepEqual([st.unseen, st.known], [1, 1]);
});

test("대화에서 잘못 연 뜻을 되돌리면 '뜻을 연 수'도 줄고, 다시 열면 다시 센다", () => {
  const w = world(builtin().slice(0, 1));
  const pack = w.s.packs[0]!;
  const item = pack.lines[0]!.spans.map((sp) => pack.items.find((it) => it.id === sp.item)!).find((it) => it.kind === 'word' && !it.name)!;
  let d = startDay(w.s, at(DAY));
  let n = 0;
  const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, ++n)); const ok = next !== d; if (ok) save(w, next.changes); d = next; return ok; };
  while (stepOf(d).kind !== 'lines') send(stepOf(d).kind === 'questions' ? { type: 'answers', picked: [] } : { type: 'next' });
  const look = { type: 'lookup', itemId: item.id, line: 0, pos: pack.lines[0]!.spans.find((sp) => sp.item === item.id)!.r[0]![0] };
  const count = () => w.s.progress.find((p) => p.packId === pack.id)!.lookups;
  assert.ok(send(look));
  assert.equal(count(), 1);
  assert.ok(send({ type: 'undo', itemId: item.id, dir: 'listen' }));
  assert.equal(count(), 0);
  assert.ok(send(look));
  assert.equal(count(), 1);
});

test("영수증의 '보류한 표현': 보류했다가 같은 날 풀린 말은 나오지 않는다. 최근 틀림: 대화의 말로 합쳐진 덱의 말이 틀린 것도 나온다", () => {
  const w = world(builtin().slice(0, 1));
  const pack = w.s.packs[0]!;
  const item = pack.items.find((it) => it.kind === 'word' && !it.name)!;
  w.s.progress = [{ packId: pack.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 }];
  const card: Card = { itemId: item.id, dir: 'listen', status: 'suspended', heldBy: 'misses', heldDay: DAY, evidenceAt: [DAY - 9], s: 2, d: 5, dueDay: DAY + 20, lastDay: DAY, reps: 5, lapses: 4, shown: {} };
  w.s.cards = [card];
  const d0 = dispatch(startDay(w.s, at(DAY)), { type: 'stop', at: 0 }, at(DAY, 5));
  const held = (c: Card) => { const d = { ...d0, heldToday: [item.id], items: { ...d0.items, [item.id]: item }, cards: { [`${item.id}|listen`]: c } }; const s = stepOf(d); return s.kind === 'done' ? s.summary.held.map((it) => it.id) : null; };
  assert.deepEqual([held(card), held({ ...card, status: 'active' })], [[item.id], []]);
  // 덱의 말이 이 대화의 말로 합쳐져 있다: 덱의 ID로 적힌 틀림이 대화의 말의 줄에 보인다
  w.s.items.push({ id: 'zh:지어낸:uw1', rev: 1, kind: 'word', lemma: item.lemma, ko: item.ko, by: 'library', lang: 'zh-TW', aliasOf: item.id });
  const miss = { id: 'x', itemId: 'zh:지어낸:uw1', day: DAY - 1, grade: 1 } as never;
  assert.deepEqual(notebook(w.s, [miss], { recent: 'missed' }, 'recent', at(DAY)).rows.map((r) => [r.item.id, r.missedDay]), [[item.id, DAY - 1]]);
});

test('옛 앱(0.5.0)이 다녀간 기록: 고침은 적혀 있는데 저장된 값이 자료의 값으로 돌아가 있으면, 열 때 고침대로 다시 맞춘다', () => {
  const pack = builtin()[0]!;
  const w = world([pack]);
  const up = promote(zh(), '', DAY - 3);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  const talk = pack.items.find((it) => it.kind === 'word' && !it.name)!;
  const line = `${pack.id}/${pack.lines[0]!.id}`;
  save(w, fixItem(w.s, up.item.id, { read: 'lèsè' }, at(DAY)));
  save(w, fixLine(w.s, up.variants[0]!.id, { ko: '고친 번역' }, at(DAY)));
  save(w, fixItem(w.s, talk.id, { ko: '고친 대화의 뜻' }, at(DAY)));
  save(w, fixLine(w.s, line, { ko: '고친 줄의 번역' }, at(DAY)));
  const good = structuredClone(w.s);
  assert.deepEqual(tidy(w.s), emptyChanges(), '어긋난 것이 없으면 아무 일도 없다');
  // 0.5.0이 한 일: 새 자료를 받아 항목과 예문을 자료의 값으로 다시 쓰고, 내장 대화를 원본으로 다시 넣었다. 표시와 Flag의 fix는 모르는 칸이라 그대로 남았다
  w.s.items = w.s.items.map((it) => (it.id === up.item.id ? up.item : it));
  w.s.variants = up.variants;
  w.s.packs = [pack];
  const ch = tidy(w.s);
  save(w, ch);
  assert.deepEqual([w.s.items.find((it) => it.id === up.item.id), w.s.variants, w.s.packs], [good.items.find((it) => it.id === up.item.id), good.variants, good.packs]);
  assert.deepEqual([ch.cards, ch.marks, ch.flags], [[], [], []]);
  assert.deepEqual(tidy(w.s), emptyChanges());
  // 그 열쇠에 다른 문장이 와 있으면(옛 앱이 예문의 자리를 옮김) 그 문장에는 입히지 않는다. 새 자료를 받을 때 refix가 제자리를 찾는다
  w.s.variants = [{ ...up.variants[0]!, text: '這是別的垃圾句子。', ko: '다른 문장' }];
  assert.equal(tidy(w.s).variants, undefined);
  // 하루를 시작할 때도 스스로 맞춘다
  w.s.variants = up.variants;
  save(w, startDay(w.s, at(DAY + 1)).changes);
  assert.deepEqual(w.s.variants, good.variants);
});

test('덱의 말이 대화의 말로 합쳐질 때 대화의 말에 적어 둔 고침은 남는다', () => {
  const pack = builtin()[0]!;
  const w = world([pack]);
  const talk = pack.items.find((it) => it.kind === 'word' && !it.name && pack.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  w.s.progress = [{ packId: pack.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 }];
  save(w, fixItem(w.s, talk.id, { ko: `${talk.ko}, 고침` }, at(DAY)));
  const lib = promote(zh({ id: `zh:${talk.lemma}:uw1`, lemma: talk.lemma, key: talk.lemma, ko: talk.ko, read: talk.read ?? '' }), '', DAY - 1).item;
  w.s.items.push(lib);
  w.s.marks.push({ itemId: lib.id, at: 5, star: true });
  save(w, startDay(w.s, at(DAY + 1)).changes);
  const m = w.s.marks.find((x) => x.itemId === talk.id)!;
  assert.deepEqual([w.s.items.find((it) => it.id === lib.id)!.aliasOf, m.star, m.fix?.ko?.v], [talk.id, true, `${talk.ko}, 고침`]);
});

test('창구의 형(FixEngine)과 내보낸 함수가 맞는다', () => {
  const api: FixEngine = { fixEntry, fixPack, refix, refixPack, fixItem, fixLine, unfix, fixRows, fixCsv, readJoin, readSplit, tidyTexts, tidy };
  assert.equal(Object.keys(api).length, 13);
});

test("원본이 다르게 바뀐 고침: 같은 값을 다시 넣으면('내 것 그대로') 바뀜 표시만 걷히고, 새 자료의 값을 받으면 고침이 없어지고 저장된 값이 자료의 값이 된다. 없어짐 표시는 사실이라 남는다", () => {
  const pack = builtin()[0]!;
  const w = world([pack]);
  const up = promote(zh(), '', DAY - 3);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  const ex = up.variants[0]!.id;
  const line = pack.lines[0]!;
  const ref = `${pack.id}/${line.id}`;
  const talk = pack.items.find((it) => it.kind === 'word' && !it.name)!;
  const mine = { v: '내 것', old: '새 자료', at: 1, changed: true as const };
  const read = { v: readJoin(line.read!.map((x, i) => (i === 0 ? `${x}!` : x))), old: readJoin(line.read), at: 1, changed: true as const };
  const setup = () => {
    w.s.variants = [{ ...up.variants[0]!, ko: '내 것' }];
    w.s.packs = [{ ...pack, lines: pack.lines.map((l) => (l === line ? { ...l, ko: '내 것', read: readSplit(read.v) } : l)), items: pack.items.map((it) => (it.id === talk.id ? { ...it, ko: '내 것' } : it)) }];
    w.s.items = w.s.items.map((it) => (it.id === up.item.id ? { ...it, ko: '내 것' } : it));
    w.s.flags = [{ sentenceRef: ex, at: 1, kind: 'fix', resolved: true, of: up.variants[0]!.text, fix: { ko: mine } }, { sentenceRef: ref, at: 1, kind: 'fix', resolved: true, fix: { ko: mine, read } }];
    w.s.marks = [{ itemId: up.item.id, at: 1, fix: { ko: mine } }, { itemId: talk.id, at: 1, fix: { ko: mine } }];
  };
  const kept = { v: '내 것', old: '새 자료', at: 1 };
  // 내 것 그대로: 예문, 대화의 줄(번역과 읽기), 항목. 저장된 문장과 묶음은 건드리지 않는다
  setup();
  const a = fixLine(w.s, ex, { ko: '내 것' }, at(DAY));
  const b = fixLine(w.s, ref, { ko: '내 것', read: readSplit(read.v) }, at(DAY));
  assert.deepEqual([a.flags.map((f) => f.fix), a.variants, b.flags.map((f) => f.fix), b.packs], [[{ ko: kept }], undefined, [{ ko: kept, read: { v: read.v, old: read.old, at: 1 } }], undefined]);
  for (const id of [up.item.id, talk.id]) { const c = fixItem(w.s, id, { ko: '내 것' }, at(DAY)); assert.deepEqual([c.marks.map((m) => m.fix), c.items, c.packs], [[{ ko: kept }], undefined, undefined], id); }
  save(w, a);
  assert.deepEqual(fixLine(w.s, ex, { ko: '내 것' }, at(DAY)), emptyChanges(), '걷을 표시가 없으면 아무 일도 없다');
  // 진행 중인 하루: 그 문장을 든 화면
  w.s.progress = [{ packId: pack.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 }];
  const sp = line.spans.find((x) => pack.items.some((it) => it.id === x.item && !it.name))!;
  w.s.cards = [{ itemId: sp.item, dir: 'listen', status: 'active', evidenceAt: [DAY - 9], srcRef: ref, s: 2, d: 5, dueDay: DAY, lastDay: DAY - 3, reps: 1, lapses: 0, shown: {} }];
  setup();
  let d = startDay(w.s, at(DAY));
  const at0 = d.screens.findIndex((sc) => sc.sentence.ref === ref);
  assert.equal(d.screens[at0]!.sentence.ko, '내 것');
  d = applyToDay(d, b);
  assert.equal(d.screens[at0]!.sentence.ko, '내 것');
  // 새 자료로: 고침이 없어지고 자료의 값이 저장된 문장, 묶음, 항목, 하루에 온다
  const u1 = unfix(w.s, { sentenceRef: ex, field: 'ko' }, at(DAY));
  const u2 = unfix(w.s, { sentenceRef: ref, field: 'ko' }, at(DAY));
  const u3 = unfix(w.s, { itemId: up.item.id, field: 'ko' }, at(DAY));
  const u4 = unfix(w.s, { itemId: talk.id, field: 'ko' }, at(DAY));
  assert.deepEqual([u1.flags[0]!.fix, u1.variants![0]!.ko, u2.flags[0]!.fix, u2.packs![0]!.lines[0]!.ko, u3.marks[0]!.fix, u3.items![0]!.ko, u4.marks[0]!.fix, u4.packs![0]!.items.find((it) => it.id === talk.id)!.ko], [undefined, '새 자료', { read }, '새 자료', undefined, '새 자료', undefined, '새 자료']);
  d = applyToDay(d, u2);
  assert.deepEqual([d.screens[at0]!.sentence.ko, d.screens[at0]!.sentence.read], ['새 자료', readSplit(read.v)]);
  save(w, u4);
  d = applyToDay(d, u4);
  assert.equal(d.items[talk.id]?.ko ?? '새 자료', '새 자료');
  // 자료에서 없어진 것(gone): 같은 값을 다시 넣어도 표시는 남고, 다른 값으로 고쳐도 남는다
  const goneFix = { v: '내 것', old: '전의 자료', at: 1, gone: true as const };
  w.s.flags = [{ sentenceRef: ex, at: 1, kind: 'fix', resolved: true, of: up.variants[0]!.text, fix: { ko: goneFix } }];
  w.s.marks = [{ itemId: up.item.id, at: 1, fix: { ko: goneFix } }];
  w.s.variants = [{ ...up.variants[0]!, ko: '내 것' }];
  w.s.items = w.s.items.map((it) => (it.id === up.item.id ? { ...it, ko: '내 것' } : it));
  assert.deepEqual([fixLine(w.s, ex, { ko: '내 것' }, at(DAY)), fixItem(w.s, up.item.id, { ko: '내 것' }, at(DAY))], [emptyChanges(), emptyChanges()]);
  assert.deepEqual([fixLine(w.s, ex, { ko: '또 고침' }, at(DAY)).flags[0]!.fix!.ko!.gone, fixItem(w.s, up.item.id, { ko: '또 고침' }, at(DAY)).marks[0]!.fix!.ko!.gone], [true, true]);
});

test('아직 올라오지 않은 행의 예문을 고친다(낱말 확인, 검색 결과): 표시만 적히고 항목과 예문은 생기지 않는다', () => {
  const w = world([]);
  const e = en();
  const ref = `v:${e.id}:2`;
  const fixedText = 'The harbour was full of fishing boats.';
  const ch = fixLine(w.s, ref, { text: fixedText, ko: '항구는 고깃배로 가득했다.' }, at(DAY), e);
  assert.deepEqual([ch.items, ch.variants, ch.cards, ch.flags.map((f) => [f.sentenceRef, f.of, f.fix?.text?.v, f.fix?.text?.old, f.fix?.ko?.old, f.resolved])], [undefined, undefined, [], [[ref, e.ex[1]!.text, fixedText, e.ex[1]!.text, '', true]]]);
  save(w, ch);
  const shown = () => fixEntry(e, { flags: w.s.flags });
  assert.deepEqual([shown().ex[1]!.text, shown().ex[1]!.ko], [fixedText, '항구는 고깃배로 가득했다.']);
  // 화면이 든 행은 고침을 입힌 것이다: 그 행으로 다시 고쳐도 전의 값(old)은 자료의 값 그대로다
  save(w, fixLine(w.s, ref, { ko: '다시 고친 번역' }, at(DAY, 1), shown()));
  assert.deepEqual([w.s.flags[0]!.fix!.ko, w.s.flags[0]!.fix!.text!.old, w.s.flags[0]!.of], [{ v: '다시 고친 번역', old: '', at: at(DAY, 1).ms }, e.ex[1]!.text, e.ex[1]!.text]);
  // 고친 것의 줄: id는 그 말의 ID, of는 자료가 말하는 문장
  assert.deepEqual(fixRows(w.s).map((r) => [r.id, r.field, r.ref, r.of, r.now]), [[e.id, 'ex.text', ref, e.ex[1]!.text, fixedText], [e.id, 'ex.ko', ref, e.ex[1]!.text, '다시 고친 번역']]);
  // 그 말이 없는 글, 조각의 수가 다른 읽기, 그 행의 것이 아닌 예문: 빈 변경
  assert.deepEqual([fixLine(w.s, ref, { text: 'The port was full.' }, at(DAY), e), fixLine(w.s, `v:${e.id}:9`, { ko: 'x' }, at(DAY), e), fixLine(w.s, 'v:en:other:uw1:1', { ko: 'x' }, at(DAY), e), fixLine(w.s, ref, { ko: 'x' }, at(DAY))], [emptyChanges(), emptyChanges(), emptyChanges(), emptyChanges()]);
  // 자료의 값으로 고치면 그 고침이 없어진다. 버려도 같다
  save(w, fixLine(w.s, ref, { text: e.ex[1]!.text }, at(DAY, 2), shown()));
  assert.deepEqual(Object.keys(w.s.flags[0]!.fix!), ['ko']);
  save(w, unfix(w.s, { sentenceRef: ref, field: 'ko' }, at(DAY, 3)));
  assert.deepEqual([w.s.flags[0]!.fix, shown().ex[1], w.s.items, w.s.variants, fixRows(w.s)], [undefined, e.ex[1], [], [], []]);
  // 원본이 다르게 바뀐 고침: 내 것 그대로
  w.s.flags = [{ sentenceRef: ref, at: 1, kind: 'fix', resolved: true, of: e.ex[1]!.text, fix: { ko: { v: '내 것', old: '새 자료', at: 1, changed: true } } }];
  const mine = fixEntry({ ...e, ex: [e.ex[0]!, { ...e.ex[1]!, ko: '새 자료' }] }, { flags: w.s.flags });
  assert.deepEqual(fixLine(w.s, ref, { ko: '내 것' }, at(DAY, 4), mine).flags.map((f) => f.fix), [{ ko: { v: '내 것', old: '새 자료', at: 1 } }]);
  // 중국어: 예문의 병음
  const z = zh();
  const zr = fixLine(w.s, `v:${z.id}:1`, { read: ['qǐng', 'bǎ', 'lèsè', 'fàng', 'ménkǒu', ''] }, at(DAY), z);
  assert.deepEqual([zr.flags[0]!.fix!.read!.old, zr.variants, fixLine(w.s, `v:${z.id}:1`, { read: ['qǐng'] }, at(DAY), z)], ['qǐng bǎ lājī fàng ménkǒu ', undefined, emptyChanges()]);
});

test('낱말 확인 도중에 그 예문과 뜻을 고치면 보이는 화면이 바로 고친 것이 되고, 누른 뒤에 올라오는 항목과 예문도 고친 것이다. 버리면 자료의 값으로 돌아온다', () => {
  const w = world([]);
  w.s.settings.courses = [];
  save(w, makeDeck(w.s, { name: '영어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY - 1)));
  const deck = w.s.decks![0]!;
  const rows = [en(), en({ id: 'en:quay:uw1', lemma: 'quay', key: 'quay', ko: '부두', ex: [{ text: 'The quay was wet after the rain.', ko: '비 온 뒤 부두가 젖어 있었다.' }] })];
  w.s.feed = { [deck.id]: rows };
  w.s.counts = { [deck.id]: { total: 2, unseen: 2 } };
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const outside = (ch: ReturnType<typeof fixLine>) => { save(w, ch); d = applyToDay(d, ch); };
  const k = () => checkOf(d)!;
  assert.deepEqual([k().entry.id, k().sentence.text], [rows[0]!.id, rows[0]!.ex[0]!.text]);
  // 보이는 예문의 글과 번역, 그 말의 뜻을 고친다(화면이 든 행을 함께 넘긴다)
  outside(fixLine(w.s, k().sentence.ref, { text: 'They saw the harbour once more before winter.', ko: '고친 번역' }, at(DAY, 1), k().entry));
  outside(fixItem(w.s, k().entry.id, { ko: '항구, 포구' }, at(DAY, 2), k().entry));
  assert.deepEqual([k().sentence.text, k().sentence.ko, k().item.ko, k().sentence.spans[0]!.r.map(([a, b]) => k().sentence.text.slice(a, b))], ['They saw the harbour once more before winter.', '고친 번역', '항구, 포구', ['harbour']]);
  assert.deepEqual([w.s.items, w.s.variants], [[], []], '누르기 전에는 만난 말이 아니다');
  // 번역의 고침을 버리면 화면도 자료의 값으로 돌아온다
  outside(unfix(w.s, { sentenceRef: k().sentence.ref, field: 'ko' }, at(DAY, 3)));
  assert.equal(k().sentence.ko, '');
  d = dispatch(d, { type: 'check', known: false, at: d.seq }, at(DAY, 9));
  save(w, d.changes);
  const v = w.s.variants.find((x) => x.id === `v:${rows[0]!.id}:1`)!;
  assert.deepEqual([w.s.items.map((it) => [it.id, it.ko]), v.text, v.ko, w.s.cards.map((c) => [c.itemId, c.srcRef])], [[[rows[0]!.id, '항구, 포구']], 'They saw the harbour once more before winter.', '', [[rows[0]!.id, v.id]]]);
  assert.deepEqual(tidy(w.s), emptyChanges(), '저장된 것은 자료 + 고침이다');
  // 다음 낱말: 뜻의 고침을 버린다
  outside(fixItem(w.s, k().entry.id, { ko: '선창' }, at(DAY, 10), k().entry));
  assert.equal(k().item.ko, '선창');
  outside(unfix(w.s, { itemId: k().entry.id, field: 'ko' }, at(DAY, 11)));
  assert.equal(k().item.ko, '부두');
});

test('고친 것의 줄: 자료에서 없어진 문장의 제외는 내지 않는다. 자료에 없는 고침은 목록에는 나오고 내보내는 표에는 넣지 않는다', () => {
  const w = world([]);
  const id = 'en:harbour:uw1';
  w.s.flags = [
    { sentenceRef: `v:${id}:gone-1`, at: 1, kind: 'odd', resolved: false, of: '원본에서 지운 문장' },
    { sentenceRef: `v:${id}:gone-2`, at: 1, kind: 'fix', resolved: true, of: '없어진 문장', fix: { ko: { v: '내 번역', old: '', at: 1, gone: true } } },
    { sentenceRef: `v:${id}:1`, at: 1, kind: 'odd', resolved: false, of: '아직 있는 문장' },
  ];
  w.s.marks = [{ itemId: id, at: 1, fix: { ko: { v: '내 뜻', old: '항구', at: 1, gone: true } } }, { itemId: 'en:quay:uw1', at: 1, fix: { ko: { v: '선창', old: '부두', at: 1 } } }];
  const rows = fixRows(w.s);
  assert.deepEqual(rows.map((r) => [r.id, r.field, r.ref, r.gone]), [[id, 'ko', undefined, true], ['en:quay:uw1', 'ko', undefined, undefined], [id, 'ex.ko', `v:${id}:gone-2`, true], [id, 'ex.removed', `v:${id}:1`, undefined]]);
  assert.deepEqual(fixCsv(rows, 540).split('\n').slice(1).map((l) => l.split(',').slice(0, 4).join()), ['en:quay:uw1,en,,ko', `${id},en,,ex.removed`]);
});

test('대화의 단어의 뜻을 고쳐도, 그 단어로 합쳐져 있던 덱의 단어가 갈라지지 않는다(고침은 두 단어가 다르다는 근거가 아니다)', () => {
  const pack = builtin()[0]!;
  const w = world([pack]);
  const talk = pack.items.find((it) => it.kind === 'word' && !it.name && pack.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  w.s.progress = [{ packId: pack.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 }];
  const lib = promote(zh({ id: `zh:${talk.lemma}:uw1`, lemma: talk.lemma, key: talk.lemma, ko: talk.ko, read: talk.read ?? '' }), '', DAY - 1).item;
  w.s.items.push({ ...lib, aliasOf: talk.id });
  w.s.cards.push({ itemId: talk.id, dir: 'produce', status: 'active', evidenceAt: [DAY - 9], s: 9, d: 5, dueDay: DAY + 5, lastDay: DAY - 2, reps: 3, lapses: 0, shown: {} });
  save(w, fixItem(w.s, talk.id, { ko: '전혀 다른 말로 고친 뜻' }, at(DAY)));
  const d = startDay(w.s, at(DAY + 1));
  save(w, d.changes);
  assert.deepEqual([w.s.items.find((it) => it.id === lib.id)!.aliasOf, w.s.cards.map((c) => `${c.itemId}|${c.dir}`), d.struck ?? []], [talk.id, [`${talk.id}|produce`], []]);
  // 합칠 때도 같다: 고친 뜻이 아니라 자료의 뜻으로 견준다
  w.s.items = w.s.items.map((it) => (it.id === lib.id ? lib : it));
  save(w, startDay(w.s, at(DAY + 2)).changes);
  assert.equal(w.s.items.find((it) => it.id === lib.id)!.aliasOf, talk.id);
});

test('지운 글에서 남긴 문장의 제외: 그 문장의 표시가 있으면 그것이 정하고(되돌렸으면 쓴다), 없을 때만 그 줄의 표시를 따른다', () => {
  const w = world([]);
  const kept: Variant = { id: 'v:en.r.pasted-1/L1:en:harbour:d1', item: 'en:harbour:d1', text: 'The harbour was quiet.', ko: '', r: [[4, 11]] };
  w.s.items.push({ id: 'en:harbour:d1', rev: 1, kind: 'word', lemma: 'harbour', ko: '항구', by: 'dict', lang: 'en' });
  w.s.variants.push(kept);
  w.s.cards.push({ itemId: 'en:harbour:d1', dir: 'read', status: 'active', evidenceAt: [1], srcRef: kept.id, s: 3, d: 5, dueDay: DAY, lastDay: DAY - 3, reps: 2, lapses: 0, shown: {} });
  const line = { sentenceRef: 'en.r.pasted-1/L1', at: 1, kind: 'odd', resolved: false };
  const asked = () => startDay(w.s, at(DAY)).screens.map((sc) => sc.sentence.ref);
  w.s.flags = [line];
  assert.deepEqual(asked(), []);
  // 0.5.1에서 되돌린 기록: 남긴 문장의 표시가 풀려 있다
  w.s.flags = [line, { sentenceRef: kept.id, at: 2, kind: 'odd', resolved: true }];
  assert.deepEqual(asked(), [kept.id]);
  // 0.8.0에서 되돌리기: 그 문장의 표시가 없어도 풀린 줄을 적는다
  w.s.flags = [line];
  save(w, unflag(w.s, kept.id));
  assert.deepEqual([w.s.flags.map((f) => [f.sentenceRef, f.resolved]), asked()], [[['en.r.pasted-1/L1', false], [kept.id, true]], [kept.id]]);
});

test('덱의 단어를 고친 것은 그 단어가 대화의 단어로 합쳐진 뒤에도 보인다(고침이 대화의 단어로 따라간다)', () => {
  const pack = builtin()[0]!;
  const w = world([pack]);
  const talk = pack.items.find((it) => it.kind === 'word' && !it.name && pack.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  w.s.progress = [{ packId: pack.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 }];
  const lib = promote(zh({ id: `zh:${talk.lemma}:uw1`, lemma: talk.lemma, key: talk.lemma, ko: talk.ko, read: talk.read ?? '' }), '', DAY - 1).item;
  w.s.items.push(lib);
  save(w, fixItem(w.s, lib.id, { ko: `${talk.ko}, 덱에서 고친 뜻` }, at(DAY)));
  const d = startDay(w.s, at(DAY + 1));
  save(w, d.changes);
  assert.equal(w.s.items.find((it) => it.id === lib.id)!.aliasOf, talk.id);
  assert.deepEqual([w.s.marks.find((m) => m.itemId === talk.id)?.fix?.ko?.v, w.s.packs[0]!.items.find((it) => it.id === talk.id)!.ko, d.items[talk.id]?.ko ?? `${talk.ko}, 덱에서 고친 뜻`], [`${talk.ko}, 덱에서 고친 뜻`, `${talk.ko}, 덱에서 고친 뜻`, `${talk.ko}, 덱에서 고친 뜻`]);
});

test('복습 도중: 지운 문장은 남은 화면에서 빠지고, 합쳐진 단어의 예문을 고쳐도 그 화면의 묻는 단어 표시가 남는다', () => {
  const pack = builtin()[0]!;
  const w = world([pack]);
  const talk = pack.items.find((it) => it.kind === 'word' && !it.name && pack.items.filter((x) => x.lemma === it.lemma).length === 1)!;
  w.s.progress = [{ packId: pack.id, status: 'done', step: 'END', startedDay: DAY - 9, endedDay: DAY - 8, days: 2, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 }];
  const up = promote(zh({ id: `zh:${talk.lemma}:uw1`, lemma: talk.lemma, key: talk.lemma, ko: talk.ko, read: talk.read ?? '', ex: [{ text: `這個${talk.lemma}很好。`, ko: '번역', seg: ['這個', talk.lemma, '很', '好', '。'], read: ['zhège', 'x', 'hěn', 'hǎo', ''] }] }), '', DAY - 5);
  w.s.items.push({ ...up.item, aliasOf: talk.id });
  w.s.variants.push(...up.variants);
  const ref = up.variants[0]!.id;
  w.s.cards.push({ itemId: talk.id, dir: 'listen', status: 'active', evidenceAt: [DAY - 9], srcRef: ref, s: 2, d: 5, dueDay: DAY, lastDay: DAY - 3, reps: 1, lapses: 0, shown: {} });
  let d = startDay(w.s, at(DAY));
  const at0 = d.screens.findIndex((sc) => sc.sentence.ref === ref);
  assert.ok(at0 >= 0 && d.screens[at0]!.sentence.spans.some((sp) => sp.item === talk.id));
  // 그 예문의 번역을 고침: 화면의 문장이 바뀌어도 묻는 단어의 자리는 대화의 단어를 가리킨다
  const fix = fixLine(w.s, ref, { ko: '고친 번역' }, at(DAY, 1));
  save(w, fix);
  d = applyToDay(d, fix);
  assert.deepEqual([d.screens[at0]!.sentence.ko, d.screens[at0]!.sentence.spans.map((sp) => sp.item)], ['고친 번역', [talk.id]]);
  // 그 문장을 지움(더한 문장을 지우는 길과 같은 변경): 아직 나오지 않은 화면에서 빠진다
  const later = { ...d, screenAt: -1 };
  assert.equal(applyToDay(later, { ...emptyChanges(), removedVariants: [ref] }).screens.some((sc) => sc.sentence.ref === ref), false);
});

test('옛 글의 옮김: 시작하지 않은 글에 남아 있던, 카드도 표시도 없는 사전의 뜻의 사본은 옮기지 않는다(거둔 뜻이 표현장에 올라오지 않게)', () => {
  const w = world([]);
  w.s.settings.courses = ['en.reading'];
  const mk = (n: number) => { const p = planText(`The old harbour number ${n} was quiet that morning, and nobody on the long grey quay had anything to say about it at all.`, '', w.s, at(DAY - 9, n)).packs[0]!; return { ...p, items: [{ id: 'en:harbour:d1', rev: 1, kind: 'word' as const, lemma: 'harbour', ko: '항구', by: 'dict' as const }] }; };
  w.s.packs.push(mk(1), mk(2));
  w.s.progress.push({ packId: w.s.packs[0]!.id, status: 'done', step: 'END', startedDay: DAY - 5, endedDay: DAY - 5, days: 1, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 });
  // 읽은 글의 사본은 옮긴다. 시작하지 않은 글뿐이면 옮기지 않는다
  assert.deepEqual(tidy(w.s).items?.map((it) => it.id), ['en:harbour:d1']);
  w.s.progress = [];
  assert.equal(tidy(w.s).items, undefined);
  w.s.marks.push({ itemId: 'en:harbour:d1', at: 1, star: true });
  assert.deepEqual(tidy(w.s).items?.map((it) => it.id), ['en:harbour:d1']);
});

test('0.13.0 카드가 처음 만난 문장이 새 자료에서 쓸 수 없게 된 때: 그 자리에 새 문장이 왔으면 그 문장을 보이고, 같은 글이 쓰지 않는 문장이 되었으면 좋은 문장으로 옮긴다. 자리만 밀린 것, 쓸 문장이 없는 행, 사용자가 고친 문장, 밋밋함은 전과 같다', () => {
  const [a, b, c] = ['They saw the harbour agian befor.', 'The harbour was full of small boats.', 'Fishing boats crowded the harbour at dawn.'];
  const stored = promote(en({ ex: [{ text: a }, { text: b }] }), '', DAY).variants;
  const card: Card = { itemId: ID, dir: 'read', status: 'active', evidenceAt: [DAY], srcRef: `v:${ID}:1`, s: 5, d: 5, dueDay: DAY + 5, lastDay: DAY, reps: 2, lapses: 0, shown: { [`v:${ID}:1`]: { day: DAY, n: 2 } } };
  const run = (e: LibEntry, o = own(undefined, []), st = stored) => apply(o, st, [card], refix(ID, e, o, st, [card]));
  const texts = (r: ReturnType<typeof run>) => r.stored.map((v) => [v.id.split(':').pop(), v.text]);
  // 1. 깨진 문장의 자리에 전에 없던 새 문장: 옛 문장을 남기지 않는다. 카드는 그 자리 그대로다
  const one = run(en({ ex: [{ text: c, ko: '새 번역' }, { text: b }] }));
  assert.deepEqual([one.cards[0], texts(one)], [card, [['1', c], ['2', b]]]);
  // 2. 자리만 밀렸다(그 자리의 글이 전부터 있던 문장): 전처럼 남긴다
  const two = run(en({ ex: [{ text: b }] }));
  assert.deepEqual([two.cards[0]!.srcRef, texts(two)], [`v:${ID}:kept-1`, [['1', b], ['kept-1', a]]]);
  // 3. 같은 글이 쓰지 않는 문장이 되었다(틀림, 다른 뜻): 좋은 문장으로(밋밋한 것보다 먼저). 기억은 그대로다
  const three = run(en({ ex: [{ text: a, bad: true, other: true, otherKo: '다른 뜻' }, { text: b, dull: true }, { text: c }] }));
  assert.deepEqual([three.cards[0], texts(three)], [{ ...card, srcRef: `v:${ID}:3` }, [['2', b], ['3', c]]]);
  assert.equal(run(en({ ex: [{ text: a, bad: true }, { text: b, dull: true }] })).cards[0]!.srcRef, `v:${ID}:2`);
  // 쓸 문장이 없는 행: 전처럼 남긴다
  const none = run(en({ ex: [{ text: a, bad: true }] }), own(undefined, []), stored.slice(0, 1));
  assert.deepEqual([none.cards[0]!.srcRef, texts(none)], [`v:${ID}:1`, [['1', a]]]);
  // 4. 사용자가 글을 고친 문장: 언제나 전처럼
  const mine = own(undefined, [{ ...flag(`v:${ID}:1`, { text: fixed('They saw the harbour again before winter.', a) }), of: a }]);
  const st4 = stored.map((v, i) => (i ? v : { ...v, text: 'They saw the harbour again before winter.' }));
  const four = run(en({ ex: [{ text: c }, { text: b }] }), mine, st4);
  assert.deepEqual([four.cards[0]!.srcRef, four.stored.find((v) => v.id === four.cards[0]!.srcRef)?.text], [`v:${ID}:kept-1`, 'They saw the harbour again before winter.']);
  // 5. 별표를 붙인 문장(0.14.0): 카드는 위와 똑같이 가고, 문장은 따로 남는다. 자료에 있되 틀림이 된 것은 문장으로 두지 않고 그 줄에 번역과 병음만 적는다(두면 그 말을 묻는다)
  const star = own(undefined, [{ sentenceRef: `v:${ID}:1`, at: 1, kind: 'star', resolved: true, of: a, star: true }]);
  const five = run(en({ ex: [{ text: c, ko: '새 번역' }, { text: b }] }), star);
  assert.deepEqual([five.cards[0], texts(five), five.own.flags.map((f) => [f.sentenceRef, f.star, f.was])], [card, [['1', c], ['2', b], ['kept-1', a]], [[`v:${ID}:kept-1`, true, undefined]]]);
  const six = run(en({ ex: [{ text: a, ko: '옛 번역', bad: true }, { text: b }] }), star);
  assert.deepEqual([six.cards[0]!.srcRef, texts(six), six.own.flags.map((f) => [f.sentenceRef, f.star, f.was])], [`v:${ID}:2`, [['2', b]], [[`v:${ID}:1`, true, { ko: '옛 번역' }]]]);
  // 이미 남긴 것은 다음 자료에도 그 이름 그대로이고, 문장이 돌아오면 제자리로 가며 적어 둔 것(was)은 없어진다
  const again = apply(five.own, five.stored, five.cards, refix(ID, en({ ex: [{ text: c, ko: '새 번역' }, { text: b }] }), five.own, five.stored, five.cards));
  assert.deepEqual(again, five);
  const back = apply(six.own, six.stored, six.cards, refix(ID, en({ ex: [{ text: b }, { text: a, ko: '번역' }] }), six.own, six.stored, six.cards));
  assert.deepEqual([texts(back).sort(), back.own.flags.map((f) => [f.sentenceRef, f.star, f.was])], [[['1', b], ['2', a]], [[`v:${ID}:2`, true, undefined]]]);
  // 밋밋하다는 판정만으로는 옮기지 않는다
  const dull = run(en({ ex: [{ text: a, dull: true }, { text: b }] }));
  assert.deepEqual([dull.cards[0], dull.stored.find((v) => v.id === `v:${ID}:1`)?.dull], [card, true]);
});

test('0.13.0을 처음 열 때: 0.12.0이 새 자료를 옛 규칙으로 받아 남긴 깨진 문장(kept)에 선 카드를 좋은 문장으로 옮긴다. 사용자가 고친 문장, 쓸 문장이 없는 행은 그대로다. 한 번 더 돌려도 같다', () => {
  // 0.12.0의 refix가 낸 모습 그대로: 자리 1의 깨진 문장이 kept-1로 밀리고 카드가 따라갔다
  const [bad, b, c] = ['They saw the harbour agian befor.', 'The harbour was full of small boats.', 'Fishing boats crowded the harbour at dawn.'];
  const file = en({ ex: [{ text: c, ko: '새 번역', dull: true }, { text: b, ko: '번역' }] });
  const stored: Variant[] = [...promote(file, '', DAY).variants, { ...promote(en({ ex: [{ text: bad }] }), '', DAY).variants[0]!, id: `v:${ID}:kept-1` }];
  const card: Card = { itemId: ID, dir: 'read', status: 'active', evidenceAt: [DAY], srcRef: `v:${ID}:kept-1`, s: 5, d: 5, dueDay: DAY + 5, lastDay: DAY, reps: 2, lapses: 0, shown: { [`v:${ID}:1`]: { day: DAY, n: 2 } } };
  const run = (o: Own, st = stored, e = file, opt = { rekept: true }) => apply(o, st, [card], refix(ID, e, o, st, [card], opt));
  const x = run(own(undefined, []));
  assert.deepEqual([x.cards[0], x.stored.map((v) => v.id.split(':').pop())], [{ ...card, srcRef: `v:${ID}:2` }, ['1', '2']]);
  assert.deepEqual(apply(x.own, x.stored, x.cards, refix(ID, file, x.own, x.stored, x.cards, { rekept: true })), x);
  // 평소의 받기(rekept 없음)는 남긴 문장을 건드리지 않는다
  assert.equal(run(own(undefined, []), stored, file, {} as never).cards[0]!.srcRef, `v:${ID}:kept-1`);
  // 사용자가 그 문장의 번역을 고쳤다: 그대로
  assert.equal(run(own(undefined, [{ ...flag(`v:${ID}:kept-1`, { ko: fixed('내 번역', '') }), of: bad }])).cards[0]!.srcRef, `v:${ID}:kept-1`);
  // 쓸 문장이 없는 행: 그대로
  const none = en({ ex: [{ text: c, bad: true }] });
  assert.equal(run(own(undefined, []), stored.slice(2), none).cards[0]!.srcRef, `v:${ID}:kept-1`);
});
