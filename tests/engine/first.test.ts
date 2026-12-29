// 0.13.0 새 단어: 낱말 확인의 단추 넷, 아는 말 확인, 한 낱말 뒤로, 목록과 넘긴 말, 첫 문장. 지어낸 낱말로 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { DayState, LibEntry } from '../../src/engine/index.ts';
import { FIRST, adopt, checkEnd, checkLibFile, checkOf, startFlash, startQuiz, sortBack, sortPage, sortWords, dispatch, libTally, notebook, probeWords, promote, reviewQueue, startPart, statsOf } from '../../src/engine/index.ts';
import { ace, at, bothWorld, enRow, keptRecord, runDay, save, steady, type World } from './helpers.ts';

const DAY = 24_500;
const cardOf = (w: World, id: string) => w.s.cards.find((k) => k.itemId === id);
/** 영어 낱말 확인을 연 하루 */
function checking(w: World, day = DAY): DayState {
  let d = startPart(w.s, null, 'words:en', at(day))!;
  save(w, d.changes);
  assert.equal(d.phase, 'check');
  return d;
}
const answer = (w: World, d: DayState, g: 1 | 2 | 3 | 4, t: number, day = DAY): DayState => { const n = dispatch(d, { type: 'check', known: g >= 3, g, at: d.seq }, at(day, t)); save(w, n.changes); return n; };
const recOf = (w: World, day = DAY) => w.s.days.find((r) => r.day === day)!;

test('단추 넷: 몰랐음은 내일의 후보, 어려움은 3일 뒤의 카드, 알았음은 3~5주 뒤 한 번 묻는 카드, 쉬움은 카드 없음. 단추의 날짜가 그 날이다', () => {
  const w = bothWorld(DAY);
  let d = checking(w);
  const seen: [string, { 1: number; 2: number; 3: number; 4: null }][] = [];
  for (const g of [4, 3, 2, 1] as const) { const k = checkOf(d)!; seen.push([k.item.id, k.next]); assert.ok(Array.isArray(k.uses) && k.sentence.ko !== undefined); d = answer(w, d, g, 900 + g); }
  const [easy, known, hard, miss] = seen.map(([id]) => cardOf(w, id));
  assert.deepEqual([miss!.status, miss!.pinned, miss!.s], ['candidate', true, undefined]);
  assert.deepEqual([hard!.status, hard!.s, hard!.dueDay, hard!.lastDay, hard!.lastGrade, hard!.probe, seen[2]![1][2]], ['active', FIRST.hardDays, DAY + 3, DAY, 2, undefined, DAY + 3]);
  const gap = known!.dueDay! - DAY;
  assert.deepEqual([known!.status, known!.probe, known!.s, gap >= FIRST.known && gap < FIRST.known + FIRST.spread, seen[1]![1][3], known!.lapses], ['active', DAY, gap, true, known!.dueDay, 0]);
  assert.deepEqual([easy, seen[0]![1][4], w.s.items.some((it) => it.id === seen[0]![0])], [undefined, null, true]);
  assert.deepEqual(recOf(w).checkBy, [1, 1, 1, 1]);
  assert.ok(hard!.d !== undefined && known!.d !== undefined && hard!.d > known!.d, '어려움의 난도가 알았음보다 높다');
});

test('옛 사건(g 없음)은 옛 뜻 그대로다: 알았음은 카드 없음, 몰랐음은 후보', () => {
  const w = bothWorld(DAY);
  let d = checking(w);
  const ids = [checkOf(d)!.item.id];
  d = dispatch(d, { type: 'check', known: true, at: d.seq }, at(DAY, 900)); save(w, d.changes);
  ids.push(checkOf(d)!.item.id);
  d = dispatch(d, { type: 'check', known: false, at: d.seq }, at(DAY, 906)); save(w, d.changes);
  assert.deepEqual([cardOf(w, ids[0]!), cardOf(w, ids[1]!)!.status, recOf(w).checkBy], [undefined, 'candidate', undefined]);
});

test('아는 말 확인: 맞히면 카드가 없어지고 기록의 줄은 남는다. 틀리면 내일 기한의 새 카드이고 잊음으로 세지 않는다. 실제 기억률에는 넣지 않는다', () => {
  for (const right of [true, false]) {
    const w = bothWorld(DAY);
    const d = answer(w, checking(w), 3, 900);
    const id = d.check!.feed[d.check!.at - 1]!.id;
    const due = cardOf(w, id)!.dueDay!;
    const mine = (targets: { item: { id: string }; card: { dir: string } }[]) => targets.filter((t) => t.item.id === id).map((t) => t.item.id);
    const run = runDay(w, due, (step, day) => (step.kind === 'review' && mine(step.screen.targets).length && !right ? { e: { type: 'review', missed: mine(step.screen.targets), replayed: false }, secs: 10 } : ace(step, day)), { start: (s, c) => startPart(s, null, 'review', c)! });
    assert.ok(run.steps.some((st) => st.kind === 'review' && mine(st.screen.targets).length), '그날 복습에 선다');
    const line = w.log.find((e) => e.itemId === id && e.probe)!;
    const after = cardOf(w, id);
    if (right) assert.deepEqual([after, line.grade, w.s.items.some((it) => it.id === id)], [undefined, 3, true]);
    else assert.deepEqual([after!.status, after!.probe, after!.dueDay, after!.lapses, after!.s! < 1, line.grade], ['active', undefined, due + 1, 0, true, 1]);
    const count = (log: typeof w.log) => statsOf(w.s, log, 0, at(due, 3000)).kept.reduce((n, k) => n + k.n, 0);
    assert.equal(count(w.log), count(w.log.filter((e) => !e.probe)));
  }
});

test('짐: 아는 말 확인은 하루에 셋까지만 복습에 서고 기한인 카드 뒤, 새 후보 앞이다. 덱의 수에서는 아는 말이다. 새 카드 수가 줄지 않는다', () => {
  const w = bothWorld(DAY);
  const before = libTally(w.s, 'en');
  const rows = Array.from({ length: 300 }, (_, i) => enRow(1000 + i));
  for (const e of rows) { const up = promote(e, 'u', DAY - 60); w.s.items.push(up.item); w.s.variants.push(...up.variants); }
  save(w, probeWords(w.s, rows.map((e) => e.id), at(DAY)));
  // 40일 전에 넣은 것으로
  w.s.cards = w.s.cards.map((k) => (k.probe === undefined ? k : { ...k, probe: k.probe - 40, lastDay: k.lastDay! - 40, dueDay: k.dueDay! - 40, evidenceAt: [k.probe - 40] }));
  const probes = w.s.cards.filter((k) => k.probe !== undefined);
  assert.deepEqual([probes.length, probes.every((k) => k.dueDay! <= DAY), new Set(probes.map((k) => k.dueDay)).size > 5], [300, true, true]);
  const queue = reviewQueue(w.s.cards, Object.fromEntries(w.s.items.map((it) => [it.id, it])), DAY);
  const where = queue.map((k, i) => (k.probe !== undefined ? i : -1)).filter((i) => i >= 0);
  const lastDue = queue.map((k) => k.status === 'active' && k.probe === undefined).lastIndexOf(true);
  const firstNew = queue.findIndex((k) => k.status === 'candidate');
  assert.deepEqual([where.length, where.every((i) => i > lastDue), firstNew < 0 || where.every((i) => i < firstNew)], [FIRST.perDay, true, true]);
  const after = libTally(w.s, 'en');
  assert.deepEqual([after.known - before.known, after.cards, after.waiting], [300, before.cards, before.waiting]);
  const plain = bothWorld(DAY);
  const [a, b] = [runDay(plain, DAY, ace, { check: () => 1 }), runDay(w, DAY, ace, { check: () => 1 })];
  assert.ok(a.d.phase === 'done' && b.d.phase === 'done' && recOf(w).newCards >= recOf(plain).newCards, `${recOf(w).newCards} / ${recOf(plain).newCards}`);
  assert.equal(w.log.filter((e) => e.day === DAY && e.probe).length, FIRST.perDay);
});

test('한 낱말 뒤로: 방금 답한 하나를 거두면 저장이 답하기 전과 같다. 다음 답 전까지 한 번이다', () => {
  for (const g of [1, 2, 3, 4] as const) {
    const w = bothWorld(DAY);
    let d = answer(w, checking(w), 4, 900);
    const shape = () => JSON.stringify(steady({ s: { ...w.s, days: [] } }).s);
    const [before, word, rec] = [shape(), checkOf(d)!.item.id, JSON.stringify(recOf(w).checkBy)];
    assert.equal(checkOf(d)!.canBack, true);
    d = answer(w, d, g, 906);
    d = dispatch(d, { type: 'checkBack', at: d.seq }, at(DAY, 910)); save(w, d.changes);
    assert.deepEqual([checkOf(d)!.item.id, checkOf(d)!.canBack, JSON.stringify(recOf(w).checkBy), shape() === before], [word, false, rec, true], `g${g}`);
    assert.equal(checkOf(dispatch(d, { type: 'checkBack', at: d.seq }, at(DAY, 912)))!.item.id, word);
  }
});

test('아는 단어 먼저 빼기(목록): 하루 없이 연다. 넘긴 것은 카드 없이 넘김으로 적히고, 누른 것은 새 단어로 남아 새 단어가 가장 먼저 가져온다. 후보도 카드도 생기지 않고 하루의 수에 들지 않는다. 한 쪽 뒤로', () => {
  const w = bothWorld(DAY);
  const deck = w.s.decks!.find((x) => x.query?.lang === 'en')!;
  const before = JSON.stringify(steady({ s: w.s }).s);
  const page = sortPage(w.s, deck.id).map((e) => e.id);
  assert.equal(page.length, 20);
  const unknown = [page[3]!, page[11]!];
  const cardsBefore = w.s.cards.length;
  save(w, sortWords(w.s, deck.id, page, unknown, at(DAY, 100), 40));
  const passed = page.filter((id) => w.s.items.find((it) => it.id === id)?.passed === DAY);
  assert.deepEqual([passed.length, unknown.some((id) => w.s.items.some((it) => it.id === id)), w.s.cards.length, w.s.decks!.find((x) => x.id === deck.id)!.first, recOf(w)?.checkBy, recOf(w)?.checked ?? 0, recOf(w)?.extra?.secs], [18, false, cardsBefore, unknown, undefined, 0, 40]);
  assert.deepEqual(notebook(w.s, [], { passed: true }, 'due', at(DAY, 960)).rows.map((r) => r.item.id).sort(), [...passed].sort());
  // 다음 쪽은 본 것을 다시 보이지 않는다(누른 것도)
  const next = sortPage(w.s, deck.id).map((e) => e.id);
  assert.equal(next.some((id) => page.includes(id)), false);
  // 새 단어는 누른 말부터 가져온다(누른 차례로)
  save(w, sortWords(w.s, deck.id, next, [next[5]!], at(DAY, 160)));
  const d = checking(w);
  assert.deepEqual(d.check!.feed.slice(0, 3).map((e) => e.id), [...unknown, next[5]!]);
  // 한 쪽 뒤로: 그 쪽에서 한 것만 거둔다
  save(w, sortBack(w.s, deck.id, next, [next[5]!], at(DAY, 170)));
  assert.deepEqual([w.s.decks!.find((x) => x.id === deck.id)!.first, next.some((id) => w.s.items.some((it) => it.id === id)), sortPage(w.s, deck.id).map((e) => e.id)], [unknown, false, next]);
  save(w, sortBack(w.s, deck.id, page, unknown, at(DAY, 180)));
  assert.equal(JSON.stringify(steady({ s: { ...w.s, days: [], decks: w.s.decks!.map(({ first: _f, ...x }) => x) } }).s), JSON.stringify(steady({ s: { ...JSON.parse(before), days: [] } }).s));
});

test('넘긴 말은 세 주 뒤부터 하루 둘까지 아는 말 확인으로 나온다(확인이 셋이 안 되는 날만). 같은 날 다시 시작해도 같은 말이고 더 뽑지 않는다', () => {
  const w = bothWorld(DAY);
  const deck = w.s.decks!.find((x) => x.query?.lang === 'en')!;
  const page = sortPage(w.s, deck.id).map((e) => e.id);
  save(w, sortWords(w.s, deck.id, page, [], at(DAY, 100)));
  const soon = startPart(w.s, null, 'review', at(DAY + 7));
  assert.equal((soon?.changes.cards ?? []).some((k) => k.probe !== undefined), false);
  const later = startPart(w.s, null, 'review', at(DAY + FIRST.known))!;
  const drawn = later.changes.cards.filter((k) => k.probe !== undefined);
  assert.deepEqual([drawn.length, drawn.every((k) => page.includes(k.itemId) && k.dueDay === DAY + FIRST.known && k.probe === DAY), drawn.every((k) => (later.changes.items ?? []).some((it) => it.id === k.itemId && it.passed === undefined && it.probed === DAY + FIRST.known))], [2, true, true]);
  assert.deepEqual(startPart(w.s, null, 'review', at(DAY + FIRST.known, 5))!.changes.cards.filter((k) => k.probe !== undefined).map((k) => k.itemId), drawn.map((k) => k.itemId));
  save(w, later.changes);
  assert.equal(startPart(w.s, null, 'words:en', at(DAY + FIRST.known, 9))!.changes.cards.some((k) => k.probe !== undefined && !drawn.some((x) => x.itemId === k.itemId)), false);
});

test('첫 문장: 좋은 예문이 먼저, 없으면 밋밋한 것. 다른 뜻으로 쓰인 예문(other)은 그 말의 문장이 되지 않고 다른 예문 아래에만 보인다. 문장의 ID는 파일의 순서 그대로다', () => {
  const row: LibEntry = { ...enRow(7), ex: [{ text: 'The lantern7 is here.', ko: '가', dull: true }, { text: 'A lantern7 of hope.', ko: '나', bad: true, other: true, otherKo: '희망의 등불' }, { text: 'A lantern7.', ko: '다', bad: true }, { text: 'She lit the lantern7 before the storm came.', ko: '라' }] };
  const up = promote(row, 'u', DAY);
  // 다른 뜻의 예문은 파일에서 bad와 함께 온다: 문장이 되지 않고 번호는 자리 그대로다
  assert.deepEqual(up.variants.map((v) => [v.id.split(':').pop(), v.dull ?? false]), [['1', true], ['4', false]]);
  const w = bothWorld(DAY);
  let d = checking(w);
  d = { ...d, check: { ...d.check!, feed: [row, ...d.check!.feed.slice(d.check!.at)], at: 0 } };
  const k = checkOf(d)!;
  assert.deepEqual([k.sentence.ref.split(':').pop(), k.more], ['4', [{ text: 'The lantern7 is here.', ko: '가' }, { text: 'A lantern7 of hope.', ko: '나', other: true, otherKo: '희망의 등불' }]]);
  d = answer(w, d, 1, 960);
  assert.equal(cardOf(w, row.id)!.srcRef, k.sentence.ref);
  // 좋은 예문이 없으면 밋밋한 것
  assert.equal(checkOf({ ...d, check: { ...d.check!, feed: [{ ...row, id: 'en:word8:uw1', ex: row.ex.slice(0, 3) }], at: 0 } })!.sentence.ref.split(':').pop(), '1');
});

test('파일 검사: 다른 뜻으로 쓰인 예문은 bad와 함께 와야 한다', () => {
  const file = (ex: LibEntry['ex']) => ({ v: 1, id: 'f', name: 'f', lang: 'en', rev: 1, made: 0, entries: [{ ...enRow(3), tags: ['sheet:word', 'use:deck'], ex: [...enRow(3).ex, ...ex] }] });
  const errors = (x: unknown) => { const r = checkLibFile(x); return r.ok ? [] : r.errors; };
  const base = errors(file([]));
  assert.deepEqual([errors(file([{ text: 'A lantern3 of hope.', bad: true, other: true, otherKo: '희망' }])).length, errors(file([{ text: 'A lantern3 of hope.', other: true }])).length], [base.length, base.length + 1]);
});

test('0.12.0에서 하다 만 낱말 확인(영어, 중국어)을 옛 단추로 이어 마치면 0.12.0이 마친 것과 카드, 항목, 기록이 같다. 전에 알았음으로 넘긴 말은 건드리지 않는다', () => {
  const kept = keptRecord('0.12.0');
  for (const lang of ['en', 'zh-TW'] as const) {
    const from = kept.words![lang];
    const w: World = { s: structuredClone(from.s), log: structuredClone(from.log) };
    let day = structuredClone(from.day);
    for (const [, event, ms] of from.events) { day = dispatch(day, { ...event, at: day.seq } as never, { ms, tz: 540 }); save(w, day.changes); }
    const cards = (x: typeof w.s) => JSON.parse(JSON.stringify([...x.cards].sort((a, b) => (`${a.itemId}|${a.dir}` < `${b.itemId}|${b.dir}` ? -1 : 1))));
    const items = (x: typeof w.s) => JSON.parse(JSON.stringify([...x.items].sort((a, b) => (a.id < b.id ? -1 : 1))));
    const rec = (x: typeof w.s) => JSON.parse(JSON.stringify(x.days));
    assert.deepEqual([cards(w.s), items(w.s), rec(w.s), w.log.length], [cards(from.end.s), items(from.end.s), rec(from.end.s), from.end.log.length], lang);
    assert.equal(w.s.cards.some((k) => k.probe !== undefined) || w.s.items.some((it) => it.passed !== undefined || it.probed !== undefined), false);
  }
});

test('낱말 확인의 문장 제외: 보이던 예문이 이유와 함께 제외되고 같은 말이 다음 쓸 예문으로 남는다(좋은 것 먼저). 쓸 예문이 없으면 그 말은 카드 없이, 세지 않고 지나간다. 한 걸음 뒤로 가면 제외도 거둔다', () => {
  const row: LibEntry = { ...enRow(7), ex: [{ text: 'The lantern7 is here.', ko: '가', dull: true }, { text: 'She lit the lantern7 before the storm came.', ko: '나' }, { text: 'They hung a lantern7 over the door.', ko: '다' }] };
  const w = bothWorld(DAY);
  let d = checking(w);
  d = { ...d, check: { ...d.check!, feed: [row, ...d.check!.feed.slice(d.check!.at)], at: 0 } };
  const refs = () => [checkOf(d)!.item.id, checkOf(d)!.sentence.ref.split(':').pop()];
  const send = (e: { type: 'flag'; why: 'odd' | 'vague' | 'answer' } | { type: 'checkBack' }, t: number) => { d = dispatch(d, { ...e, at: d.seq }, at(DAY, t)); save(w, d.changes); };
  assert.deepEqual(refs(), [row.id, '2']);
  send({ type: 'flag', why: 'vague' }, 900);
  assert.deepEqual([refs(), w.s.flags.filter((f) => f.sentenceRef === `v:${row.id}:2`).map((f) => [f.kind, f.resolved, f.of]), checkOf(d)!.more.map((m) => m.text), checkOf(d)!.canBack], [[row.id, '3'], [['vague', false, row.ex[1]!.text]], [row.ex[0]!.text], true]);
  // 뒤로: 제외를 거두고 그 문장으로 돌아온다
  send({ type: 'checkBack' }, 905);
  assert.deepEqual([refs(), w.s.flags.some((f) => f.sentenceRef === `v:${row.id}:2` && !f.resolved)], [[row.id, '2'], false]);
  // 셋을 모두 제외: 좋은 것 둘, 그다음 밋밋한 것. 마지막을 제외하면 그 말은 지나간다
  send({ type: 'flag', why: 'odd' }, 910);
  send({ type: 'flag', why: 'odd' }, 915);
  assert.deepEqual(refs(), [row.id, '1']);
  const rec = JSON.stringify([recOf(w).checked ?? 0, recOf(w).checkBy]);
  send({ type: 'flag', why: 'answer' }, 920);
  assert.notEqual(checkOf(d)?.item.id, row.id);
  assert.deepEqual([cardOf(w, row.id), w.s.items.some((it) => it.id === row.id), JSON.stringify([recOf(w).checked ?? 0, recOf(w).checkBy]), w.s.flags.filter((f) => f.sentenceRef.startsWith(`v:${row.id}:`) && !f.resolved).length], [undefined, true, rec, 3]);
  // 표현장에서 찾을 수 있다(카드 없음)
  assert.equal(notebook(w.s, [], { q: 'lantern7' }, 'due', at(DAY, 930)).rows.some((r) => r.item.id === row.id), true);
  // 뒤로: 그 말이 마지막 문장과 함께 돌아온다
  send({ type: 'checkBack' }, 935);
  assert.deepEqual([refs(), w.s.items.some((it) => it.id === row.id), w.s.flags.filter((f) => f.sentenceRef.startsWith(`v:${row.id}:`) && !f.resolved).length], [[row.id, '1'], false, 2]);
  // 답하면 그 문장이 처음 문장이 된다
  d = answer(w, d, 1, 940);
  assert.equal(cardOf(w, row.id)!.srcRef, `v:${row.id}:1`);
});

test('말을 대표하는 문장은 어디서나 같은 법으로 고른다: 좋은 것 먼저, 없으면 밋밋한 것. 사용자가 제외한 문장은 서지 않는다(새 단어의 플래시카드, 만난 말의 플래시카드, 빈칸, 복습에 넣기)', () => {
  const row: LibEntry = { ...enRow(907), ex: [{ text: 'The lantern907 is here.', ko: '가', dull: true }, { text: 'She lit the lantern907 before the storm came.', ko: '나' }, { text: 'They hung a lantern907 over the door.', ko: '다' }] };
  const w = bothWorld(DAY);
  const ref = (n: number) => `v:${row.id}:${n}`;
  // 아직 만나지 않은 말의 플래시카드
  const fresh = (s = w.s) => startFlash(s, [], { lang: 'en', fresh: true }, { size: 10, dir: 'mixed' }, [row], at(DAY, 50))!.flash[0]!.sentence.ref;
  assert.equal(fresh(), ref(2));
  assert.equal(fresh({ ...w.s, flags: [...w.s.flags, { sentenceRef: ref(2), at: 1, kind: 'odd', resolved: false }] }), ref(3));
  assert.equal(fresh({ ...w.s, flags: [...w.s.flags, { sentenceRef: ref(2), at: 1, kind: 'odd', resolved: false }, { sentenceRef: ref(3), at: 1, kind: 'odd', resolved: false }] }), ref(1));
  // 복습에 넣기: 처음 문장
  save(w, adopt(w.s, row, at(DAY, 60)));
  assert.equal(cardOf(w, row.id)!.srcRef, ref(2));
  // 만난 말의 플래시카드와 빈칸 고르기
  const met = startFlash(w.s, [], { lang: 'en', filter: { ids: [row.id] } }, { size: 10, dir: 'mixed' }, [], at(DAY, 70))!.flash.find((f) => f.itemId === row.id)!;
  assert.equal(met.sentence.ref, ref(2));
  w.s.settings.prefs = { preset: 'all' } as never;
  const blank = startQuiz(w.s, [], { lang: 'en', filter: { ids: [row.id] } }, 'spell', { size: 5 }, [], at(DAY, 80));
  assert.equal(blank?.refs[row.id], ref(2));
});

test('낱말 확인의 끝: 마지막 답으로 하루의 수가 차도 바로 넘어가지 않는다. 넷의 수를 보이고 한 낱말 뒤로 갈 수 있으며, [다음]을 보내야 넘어간다. 옛 사건은 전처럼 바로 넘어간다', () => {
  const w = bothWorld(DAY);
  let d = checking(w);
  let last = '';
  for (let i = 0; i < 80 && checkOf(d); i++) { last = checkOf(d)!.item.id; d = answer(w, d, 1, 900 + i); }
  assert.deepEqual([d.phase, checkOf(d), checkEnd(d)?.canBack, checkEnd(d)?.by[0] === recOf(w).checkBy![0], cardOf(w, last)!.status], ['check', null, true, true, 'candidate']);
  // 끝에서는 답을 받지 않는다
  assert.equal(dispatch(d, { type: 'check', known: false, g: 1, at: d.seq }, at(DAY, 990)), d);
  // 뒤로: 마지막 말이 돌아온다
  const back = dispatch(d, { type: 'checkBack', at: d.seq }, at(DAY, 991));
  save(w, back.changes);
  assert.deepEqual([checkOf(back)!.item.id, checkEnd(back), cardOf(w, last)], [last, null, undefined]);
  // 다시 답하고 [다음]
  d = answer(w, back, 2, 992);
  assert.equal(checkEnd(d) !== null, true);
  d = dispatch(d, { type: 'next', at: d.seq }, at(DAY, 995)); save(w, d.changes);
  assert.notEqual(d.phase, 'check');
  // 옛 사건
  const w2 = bothWorld(DAY);
  let o = checking(w2);
  for (let i = 0; i < 80 && o.phase === 'check'; i++) { o = dispatch(o, { type: 'check', known: false, at: o.seq }, at(DAY, 900 + i)); save(w2, o.changes); assert.equal(checkEnd(o), null); }
  assert.notEqual(o.phase, 'check');
});
