// 고치기(0.6.0): 자료 + 고침. 자료실의 행과 글은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Flag, LibEntry, Mark, Own, Pack } from '../../src/engine/index.ts';
import { fixCsv, fixEntry, fixItem, fixLine, fixPack, fixRows, keepSentences, promote, readJoin, readSplit, refix, refixPack, tagsOf, unfix } from '../../src/engine/index.ts';
import { at, builtin, save, world } from './helpers.ts';

const DAY = 24_000;
const en = (o: Partial<LibEntry> = {}): LibEntry => { const e: LibEntry = { id: 'en:harbour:uw1', rev: 1, lang: 'en', kind: 'word', lemma: 'harbour', key: 'harbour', ko: '항구', attrs: {}, ex: [{ text: 'They saw the harbour again before winter.' }, { text: 'The harbour was full of small boats.' }], tags: [], upload: 'u', n: 0, ...o }; return { ...e, tags: tagsOf(e) }; };
const zh = (o: Partial<LibEntry> = {}): LibEntry => { const e: LibEntry = { id: 'zh:垃圾:uw1', rev: 1, lang: 'zh-TW', kind: 'word', lemma: '垃圾', key: '垃圾', read: 'lājī', ko: '쓰레기', attrs: {}, ex: [{ text: '請把垃圾拿出去。', ko: '쓰레기를 내다 놓아 주세요.', seg: ['請', '把', '垃圾', '拿', '出去', '。'], read: ['qǐng', 'bǎ', 'lājī', 'ná', 'chūqù', ''] }], tags: [], upload: 'u', n: 0, ...o }; return { ...e, tags: tagsOf(e) }; };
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
  const zf = fixEntry(z, own(mark(z.id, { read: fixed('lèsè', 'lājī') }), [flag('v:zh:垃圾:uw1:1', { read: fixed('qǐng bǎ lèsè ná chūqù ', 'qǐng bǎ lājī ná chūqù '), ko: fixed('쓰레기 좀 내다 놓아 주세요.', '쓰레기를 내다 놓아 주세요.') })]));
  assert.deepEqual([zf.read, zf.ex[0]!.read, zf.ex[0]!.ko], ['lèsè', ['qǐng', 'bǎ', 'lèsè', 'ná', 'chūqù', ''], '쓰레기 좀 내다 놓아 주세요.']);
  // 올라온 항목과 예문도 고친 값이다(한 길: fixEntry 다음 promote)
  const up = promote(zf, '', DAY);
  assert.deepEqual([up.item.read, up.variants[0]!.read?.[2], up.variants[0]!.ko], ['lèsè', 'lèsè', '쓰레기 좀 내다 놓아 주세요.']);
  // 글을 고친 예문에서 그 말을 찾지 못하면 그 고침은 입히지 않는다(자리 없는 문장은 쓸 수 없다)
  const lost = fixEntry(e, own(undefined, [flag('v:en:harbour:uw1:1', { text: fixed('They saw the port again.', 'They saw the harbour again before winter.') })]));
  assert.equal(lost.ex[0]!.text, 'They saw the harbour again before winter.');
  // 조각의 수가 맞지 않는 읽기도 입히지 않는다
  assert.deepEqual(fixEntry(z, own(undefined, [flag('v:zh:垃圾:uw1:1', { read: fixed('qǐng bǎ', 'x') })])).ex[0]!.read, z.ex[0]!.read);
});

test('새 자료가 왔을 때 고침의 상태: 같아졌으면 지우고, 전의 값이면 그대로, 다르게 바뀌었으면 사용자의 값이 이기고 표시, 없어졌으면 적어 둔 채', () => {
  const m = mark('en:harbour:uw1', { ko: fixed('항구, 포구', '항구') });
  const second = 'The harbour was full of small boats.';
  const f: Flag = { ...flag('v:en:harbour:uw1:2', { ko: fixed('항구는 작은 배로 가득했다.', '') }), of: second };
  // 전의 값 그대로: 넘겨받은 것 그대로다
  const input = own(m, [f]);
  assert.equal(refix(en(), input), input);
  // 원본이 고친 값이 됨: 고침이 지워진다
  const absorbed = refix(en({ ko: '항구, 포구', ex: [{ text: 'They saw the harbour again before winter.' }, { text: second, ko: '항구는 작은 배로 가득했다.' }] }), input);
  assert.deepEqual([absorbed.mark!.fix, absorbed.flags[0]!.fix], [undefined, undefined]);
  // 원본이 다르게 바뀜: 사용자의 값이 이긴다
  const third = en({ ko: '항만', ex: [{ text: 'They saw the harbour again before winter.' }, { text: second, ko: '다른 번역' }] });
  const changed = refix(third, input);
  assert.deepEqual([changed.mark!.fix!.ko, changed.flags[0]!.fix!.ko], [{ v: '항구, 포구', old: '항만', at: 1, changed: true }, { v: '항구는 작은 배로 가득했다.', old: '다른 번역', at: 1, changed: true }]);
  assert.deepEqual([fixEntry(third, changed).ko, fixEntry(third, changed).ex[1]!.ko], ['항구, 포구', '항구는 작은 배로 가득했다.']);
  // 두 번 해도 같다
  assert.equal(refix(third, changed), changed);
  // 행이 없어짐, 예문이 없어짐(글이 달라진 예문은 다른 문장이다)
  const gone = refix(undefined, input);
  assert.deepEqual([gone.mark!.fix!.ko!.gone, gone.flags[0]!.fix!.ko!.gone, gone.flags[0]!.sentenceRef], [true, true, 'v:en:harbour:uw1:gone-1']);
  const shorter = refix(en({ ex: [{ text: 'They saw the harbour again before winter.' }, { text: 'The harbour is busy.' }] }), input);
  assert.deepEqual([shorter.mark!.fix!.ko!.gone, shorter.flags[0]!.fix!.ko!.gone], [undefined, true]);
  // 다시 생기면 표시가 걷히고 제자리로 돌아온다
  assert.deepEqual(refix(en(), gone), input);
  // of가 없는 옛 줄은 자리로 찾고, 찾으면 of를 채운다
  const old = flag('v:en:harbour:uw1:2', { ko: fixed('번역', '') });
  assert.deepEqual(refix(en(), own(undefined, [old])).flags, [{ ...old, of: second }]);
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
  save(w, fixLine(w.s, ref, { read: ['qǐng', 'bǎ', 'lèsè', 'ná', 'chūqù', ''], ko: '쓰레기 좀 내다 놓아 주세요.' }, at(DAY, 7)));
  assert.deepEqual([w.s.variants[0]!.read![2], w.s.variants[0]!.ko, w.s.flags[0]!.fix!.read!.old, w.s.flags[0]!.resolved], ['lèsè', '쓰레기 좀 내다 놓아 주세요.', 'qǐng bǎ lājī ná chūqù ', true]);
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
  assert.deepEqual(rows.map((r) => [r.id, r.field, r.ref, r.old, r.now]), [
    ['zh:垃圾:uw1', 'read', undefined, 'lājī', 'lèsè'],
    ['zh:垃圾:uw1', 'tw', undefined, '', 'other'],
    ['zh:垃圾:uw1', 'ex.ko', 'v:zh:垃圾:uw1:1', '쓰레기를 내다 놓아 주세요.', '고친 "번역", 쉼표'],
    ['zh:垃圾:uw1', 'ex.removed', 'v:zh:垃圾:uw1:1', '請把垃圾拿出去。', ''],
  ]);
  const csv = fixCsv(rows, 540).split('\n');
  assert.equal(csv[0], 'id,lang,lemma,field,ref,old,now,date');
  assert.ok(csv[3]!.includes('"고친 ""번역"", 쉼표"'));
  assert.equal(csv.length, 5);
});

test('새 자료에서 예문이 바뀔 때: 같은 글은 같은 문장(자리가 옮겨 가면 카드가 따라간다). 남는 것이 없으면 전의 문장을, 카드가 처음 만난 문장도 남긴다', () => {
  const v = (n: number | string, text = `문장 ${n}`) => ({ id: `v:x:${n}`, item: 'x', text, ko: '', r: [[0, 1]] as [number, number][] });
  const card = (ref: string): Card => ({ itemId: 'x', dir: 'read', status: 'active', evidenceAt: [1], srcRef: ref, s: 3, d: 5, dueDay: 9, lastDay: 1, reps: 1, lapses: 0, shown: {} });
  // 예문 2가 빠진 새 자료: 3이 2의 자리로 온다
  const shifted = keepSentences([v(1), v(2), v(3)], [v(1), v(2, '문장 3')], [], [card('v:x:3')]);
  assert.deepEqual([shifted.put.map((x) => [x.id, x.text]), shifted.remove, shifted.cards.map((c) => c.srcRef)], [[['v:x:1', '문장 1'], ['v:x:2', '문장 3']], ['v:x:3'], ['v:x:2']]);
  // 카드가 처음 만난 문장이 자료에서 없어졌고 그 자리를 다른 문장이 차지했다: 어떤 예문도 갖지 못하는 ID로 남는다
  const taken = keepSentences([v(1), v(2)], [v(1, '새 문장')], [], [card('v:x:1')]);
  assert.deepEqual([taken.put.map((x) => [x.id, x.text]), taken.remove, taken.cards.map((c) => c.srcRef)], [[['v:x:1', '새 문장'], ['v:x:kept-1', '문장 1']], ['v:x:2'], ['v:x:kept-1']]);
  // 남는 것이 제외한 문장뿐이면 전의 문장을 남긴다
  const excluded: Flag = { sentenceRef: 'v:x:1', at: 1, kind: 'odd', resolved: false };
  const none = keepSentences([v(1, '가'), v(2, '나'), v(3, '다')], [v(1, '가')], [excluded], []);
  assert.deepEqual([none.put.map((x) => x.id), none.remove], [['v:x:1', 'v:x:2', 'v:x:3'], []]);
  // 지운 글에서 남긴 문장은 건드리지 않는다. 두 번 해도 같다
  const copy = { id: 'v:en.r.pasted-1/L1:x', item: 'x', text: '글의 문장', ko: '', r: [[0, 1]] as [number, number][] };
  const again = keepSentences([copy, ...taken.put], taken.put, [], [card('v:x:kept-1')]);
  assert.deepEqual([again.remove, again.cards, again.put.map((x) => x.id)], [[], [], ['v:x:1', 'v:x:kept-1']]);
});

test('예문에는 변하지 않는 이름이 없다: 고침과 제외는 자료가 말하는 그 문장(of)으로 새 자료에서 다시 찾는다', () => {
  const e = en({ ex: [{ text: '첫째 the harbour 문장.' }, { text: '둘째 the harbour 문장.' }, { text: '셋째 the harbour 문장.' }] });
  const w = world([]);
  const up = promote(e, '', DAY);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  save(w, fixLine(w.s, 'v:en:harbour:uw1:2', { ko: '둘째의 고친 번역' }, at(DAY)));
  assert.equal(w.s.flags[0]!.of, '둘째 the harbour 문장.');
  const out: Flag = { sentenceRef: 'v:en:harbour:uw1:3', at: 1, kind: 'odd', resolved: false, of: '셋째 the harbour 문장.' };
  const flags = [w.s.flags[0]!, out];
  // 새 자료: 첫 예문이 빠져 둘째가 1번, 셋째가 2번이 됐다
  const next = en({ ex: [{ text: '둘째 the harbour 문장.' }, { text: '셋째 the harbour 문장.' }] });
  const r = refix(next, { flags });
  assert.deepEqual(r.flags.map((f) => [f.sentenceRef, f.of, f.fix?.ko?.v, f.resolved]), [['v:en:harbour:uw1:1', '둘째 the harbour 문장.', '둘째의 고친 번역', true], ['v:en:harbour:uw1:2', '셋째 the harbour 문장.', undefined, false]]);
  assert.deepEqual(fixEntry(next, r).ex.map((x) => x.ko), ['둘째의 고친 번역', undefined]);
  // 그 문장이 없어지면 어떤 예문도 갖지 못하는 열쇠로 옮긴다. 다시 생기면 돌아온다
  const gone = refix(en({ ex: [{ text: '셋째 the harbour 문장.' }] }), r);
  assert.deepEqual(gone.flags.map((f) => [f.sentenceRef, f.fix?.ko?.gone]), [['v:en:harbour:uw1:gone-1', true], ['v:en:harbour:uw1:1', undefined]]);
  assert.deepEqual(refix(next, gone).flags.map((f) => [f.sentenceRef, f.fix?.ko?.gone]), [['v:en:harbour:uw1:1', undefined], ['v:en:harbour:uw1:2', undefined]]);
  // 글을 고친 예문: 원본이 그 글이 되면 그 글로 찾아 고침이 지워진다
  save(w, fixLine(w.s, 'v:en:harbour:uw1:1', { text: '첫째 the harbour 고친 문장.' }, at(DAY)));
  const mine = w.s.flags.find((f) => f.sentenceRef === 'v:en:harbour:uw1:1')!;
  assert.equal(mine.of, '첫째 the harbour 문장.');
  const adopted = refix(en({ ex: [{ text: '새 the harbour 문장.' }, { text: '첫째 the harbour 고친 문장.' }] }), { flags: [mine] });
  assert.deepEqual(adopted.flags.map((f) => [f.sentenceRef, f.of, f.fix]), [['v:en:harbour:uw1:2', '첫째 the harbour 고친 문장.', undefined]]);
  // 읽기를 한 줄로: 조각 안의 빈칸은 _
  assert.deepEqual([readJoin(['yìbǎi wǔshí', 'kuài', '']), readSplit('yìbǎi_wǔshí kuài ')], ['yìbǎi_wǔshí kuài ', ['yìbǎi wǔshí', 'kuài', '']]);
});
