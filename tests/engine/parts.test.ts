// 0.9.0 부분으로 시작하기: 기록을 잃지 않는 시험이 먼저다(ROADMAP 0.9.0의 '먼저 쓸 시험')
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, DayEvent, DayRecord, DayState, HomeRow, LibEntry, PartId } from '../../src/engine/index.ts';
import { promote, answerFlash, backFlash, fixItem, flashAdd, flashAgain, flashCount, flashMissed, flashOf, flashWant, holdItem, startFlash, applyToDay, applyToPractice, cardKey, dispatch, groupOf, home, othersOf, partOf, practiceDispatch, selectCounts, selectFilter, startDay, startPart, startPractice, stepOf } from '../../src/engine/index.ts';
import { expired } from '../../src/engine/candidates.ts';
import { deckDay } from '../../src/engine/util.ts';
import { planText, removeText } from '../../src/engine/reading.ts';
import { emptyChanges } from '../../src/engine/plan.ts';
import { ace, at, leftDays, runDay, save, world, ZH, enRow, zhRow, STORY, bothWorld, steady } from './helpers.ts';

const both = (minutes: 10 | 20 | 30 = 30) => bothWorld(DAY, minutes);

const DAY = 24_200;
const EN = 'en.reading';
const core = (cards: Card[]) => cards.map(({ shown: _s, lastRef: _l, lastMs: _m, ...c }) => c).sort((a, b) => (cardKey(a) < cardKey(b) ? -1 : 1));

test('0.8.0에서 하다 만 하루 넷(복습, 대화, 글, 더 하기)을 이어 하면 0.8.0과 같은 카드와 기록이 나온다', () => {
  const left = leftDays();
  for (const [name, x] of Object.entries(left.days)) {
    const w = { s: structuredClone(x.s), log: structuredClone(x.log) };
    let d: DayState = structuredClone(x.day);
    for (const [e, ms] of x.events) {
      const next = dispatch(d, { ...e, at: d.seq } as DayEvent, { ms, tz: d.tz });
      if (next !== d) save(w, next.changes);
      d = next;
    }
    const noApp = (log: typeof w.log) => (JSON.parse(JSON.stringify(log)) as typeof w.log).map(({ app: _a, rule: _r, how: _h, want: _w, ...e }) => e).sort((a, b) => (a.id < b.id ? -1 : 1));
    assert.deepEqual(d.struck ?? [], [], name);
    assert.deepEqual(JSON.parse(JSON.stringify(core(w.s.cards))), core(x.end.s.cards), `${name}: 카드`);
    assert.deepEqual(JSON.parse(JSON.stringify(w.s.days)), x.end.s.days, `${name}: 하루 기록`);
    assert.deepEqual(JSON.parse(JSON.stringify([...w.s.progress].sort((a, b) => (a.packId < b.packId ? -1 : 1)))), [...x.end.s.progress].sort((a, b) => (a.packId < b.packId ? -1 : 1)), `${name}: 진행`);
    assert.deepEqual(noApp(w.log), noApp(x.end.log), `${name}: 기록`);
    assert.deepEqual([d.phase, d.seq], [x.end.day.phase, x.end.day.seq], name);
  }
});

const recordOf = (r: DayRecord | undefined) => r && { reviewed: r.reviewed, newCards: r.newCards, checked: r.checked ?? 0, deckNew: r.deckNew ?? 0, screens: r.screens, parts: [...(r.parts ?? [])].sort() };
const permutations = <T>(xs: T[]): T[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest])));

test('같은 날의 부분을 어느 순서로 해도 [오늘 시작]으로 한 것과 카드와 하루 기록이 같다. 복습한 카드를 잃지 않는다', () => {
  const whole = both();
  const full = runDay(whole, DAY, ace, { check: (k) => k.index % 3 === 0 });
  const course = full.d.course!;
  const lang = course.startsWith('zh') ? 'zh-TW' : 'en';
  const parts: PartId[] = ['review', `words:${lang}`, `text:${course}`];
  assert.deepEqual(recordOf(whole.s.days.find((r) => r.day === DAY))!.parts, [...parts].sort());
  for (const order of permutations(parts)) {
    const w = both();
    let running: DayState | null = null;
    let t = 0;
    const reviewedBefore = new Map(w.s.cards.filter((c) => c.s !== undefined).map((c) => [cardKey(c), c.reps]));
    for (const part of order) {
      const before = structuredClone(w.s.days.find((r) => r.day === DAY));
      const run = runDay(w, DAY, ace, { check: (k) => k.index % 3 === 0, from: t, start: (s, c) => { const d = startPart(s, running, part, c); assert.ok(d, `${order}: ${part}가 시작되지 않음`); return d; } });
      running = run.d;
      t += 3000;
      // 부분을 열 때마다 하루 기록은 늘기만 한다(앞 부분의 수를 지우지 않는다)
      const now = w.s.days.find((r) => r.day === DAY)!;
      if (before) assert.ok(now.reviewed >= before.reviewed && now.newCards >= before.newCards && now.secs.review >= before.secs.review && now.secs.text >= before.secs.text && (now.checked ?? 0) >= (before.checked ?? 0), `${order}: ${part}가 하루 기록을 줄임`);
      assert.ok(now.parts?.includes(part), `${order}: ${part}가 마친 부분에 없음`);
    }
    for (const [k, reps] of reviewedBefore) assert.ok((w.s.cards.find((c) => cardKey(c) === k)?.reps ?? -1) >= reps, `${order}: 복습한 카드를 잃음 ${k}`);
    // 기억이 있는 카드는 순서와 관계없이 같다. 새 단어의 확인만은 다를 수 있다: 복습보다 먼저 하면 기다리는 후보가 한도에 먼저 닿아 덜 묻는다
    const memory = (cards: Card[]) => core(cards.filter((c) => c.s !== undefined));
    assert.deepEqual(memory(w.s.cards), memory(whole.s.cards), `${order}: 카드`);
    const mine = recordOf(w.s.days.find((r) => r.day === DAY))!;
    const theirs = recordOf(whole.s.days.find((r) => r.day === DAY))!;
    assert.ok(mine.checked <= theirs.checked && (order.indexOf('review') > order.indexOf(parts[1]!) || mine.checked === theirs.checked), `${order}: 확인한 수 ${mine.checked} ${theirs.checked}`);
    assert.deepEqual({ ...mine, checked: 0 }, { ...theirs, checked: 0 }, `${order}: 하루 기록`);
    assert.deepEqual([...w.s.progress].sort((a, b) => (a.packId < b.packId ? -1 : 1)), [...whole.s.progress].sort((a, b) => (a.packId < b.packId ? -1 : 1)), `${order}: 진행`);
    // 부분을 모두 한 날의 [오늘 시작]에는 할 것이 없다
    const again = startDay(w.s, at(DAY, t));
    assert.equal(stepOf(again).kind, 'done', `${order}: 다 한 날에 다시 시작`);
  }
});

test('하루가 열린 채 하는 연습: 시작되고, 한 판의 양을 따르고, 서로 접으면 하루 기록의 수가 줄지 않는다', () => {
  const w = both();
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const answer = (t: number) => { d = dispatch(d, { type: 'review', missed: [], replayed: false, at: d.seq }, at(DAY, t)); save(w, d.changes); };
  answer(10);
  let p = startPractice(w.s, w.log, {}, at(DAY, 20), { size: 20 })!;
  assert.ok(p && p.limit <= 20 && p.limit > 10, `연습 ${p?.limit}`);
  assert.equal(startPractice(w.s, w.log, {}, at(DAY, 20), { size: 10 })!.limit, 10);
  const practise = (t: number) => { p = practiceDispatch(p, { type: 'review', missed: [], replayed: false, at: p.seq }, at(DAY, t)); save(w, p.changes); d = applyToDay(d, p.changes); };
  practise(30);
  // 하루를 이어 한다: 그 변경을 연습에 접는다
  const before = structuredClone(w.s.days.find((r) => r.day === DAY)!);
  answer(40);
  p = applyToPractice(p, d.changes);
  answer(50);
  p = applyToPractice(p, d.changes);
  const mid = structuredClone(w.s.days.find((r) => r.day === DAY)!);
  assert.ok(mid.secs.review > before.secs.review && mid.reviewed > before.reviewed);
  practise(60);
  const after = w.s.days.find((r) => r.day === DAY)!;
  assert.ok(after.secs.review >= mid.secs.review && after.reviewed >= mid.reviewed && after.screens >= mid.screens && (after.extra?.screens ?? 0) >= 2, JSON.stringify([mid, after]));
  answer(70);
  assert.ok(w.s.days.find((r) => r.day === DAY)!.extra!.screens >= 2);
  assert.deepEqual(d.struck ?? [], []);
});

test('찾아본 말의 14일은 복습을 한 날로 센다: 글만 읽은 날에는 늙지 않는다', () => {
  const card: Card = { itemId: 'en:harbour:d1', dir: 'read', status: 'candidate', evidenceAt: [DAY], srcRef: 'en.r.x/L1', reps: 0, lapses: 0, shown: {} };
  const rec = (i: number, parts?: PartId[]): DayRecord => ({ day: DAY + i, course: EN, secs: { review: 0, text: 60, tryout: 0 }, reviewed: 0, newCards: 0, done: false, screens: 0, est: 0, hold: false, started: true, ...(parts ? { parts } : {}) });
  const days = (parts?: PartId[]) => Array.from({ length: 14 }, (_, i) => rec(i + 1, parts));
  assert.deepEqual([expired(card, DAY + 15, days([`text:${EN}`])), expired(card, DAY + 15, days(['review'])), expired(card, DAY + 15, days()), expired(card, DAY + 15, [...days([`text:${EN}`]).slice(0, 7), ...days(['review', `text:${EN}`]).slice(7)])], [false, true, true, false]);
});

test('홈의 줄: 복습, 언어마다의 새 단어, 과정마다의 대화와 글, 연습. 따로 마친 부분은 마친 것으로 보이고 [오늘 시작]에서 빠진다', () => {
  const w = both();
  w.s.groups = { en: { word: 200, phrasal: 30, expr: 10 }, 'zh-TW': { word: 200, expr: 5 } };
  let h = home(w.s, null, w.log, at(DAY));
  assert.deepEqual(h.rows.map((r) => (r.part === 'practice' ? 'practice' : r.id)), ['review', 'words:en', 'words:zh-TW', `text:${ZH}`, `text:${EN}`, 'practice']);
  const row = <P extends HomeRow['part']>(part: P, id?: string) => h.rows.find((r) => r.part === part && (id === undefined || (r.part !== 'practice' && r.id === id))) as Extract<HomeRow, { part: P }>;
  const review = row('review');
  assert.ok(review.count > 0 && review.minutes > 0 && review.state === 'open' && review.done === 0, JSON.stringify(review));
  const en = row('words', 'words:en');
  assert.deepEqual(en.groups.map((g) => [g.group, g.total, g.learned + g.left === g.total]), [['word', 200, true], ['phrasal', 30, true], ['expr', 10, true]]);
  assert.ok(en.groups[0]!.learned > 0 && en.deck?.name === '영어');
  assert.deepEqual(row('words', 'words:zh-TW').groups.map((g) => g.group), ['word', 'expr']);
  assert.ok(row('text', `text:${ZH}`).pack && row('text', `text:${EN}`).pack && row('text', `text:${EN}`).lang === 'en');
  assert.ok(row('practice').count > 0 && row('practice').quick.length === 10);
  assert.equal(h.all.parts.length, 3);
  assert.deepEqual([h.used, h.limit, h.running], [0, 30, null]);
  // 복습만 한다: 마친 것으로 보이고 [오늘 시작]에서 빠진다
  const run = runDay(w, DAY, ace, { start: (s, c) => startPart(s, null, 'review', c)! });
  assert.deepEqual([run.d.phase, run.d.parts?.only, w.s.days.find((r) => r.day === DAY)!.done, w.s.days.find((r) => r.day === DAY)!.parts], ['done', true, false, ['review']]);
  h = home(w.s, run.d, w.log, at(DAY, 4000));
  assert.deepEqual([row('review').state, row('review').done > 0, h.all.parts.includes('review'), h.all.parts.length, h.used > 0], ['done', true, false, 2, true]);
  // 다른 과정의 글을 열었다가 그 자리에 두고 나온다: 하다 만 것으로 보이고, 다시 열면 그 자리다
  const other = h.rows.flatMap((r) => (r.part === 'text' && !h.all.parts.includes(r.id) ? [r.id] : []))[0]!;
  let d = startPart(w.s, run.d, other, at(DAY, 4100))!;
  save(w, d.changes);
  assert.deepEqual([partOf(d), othersOf(w.s, d, at(DAY, 4100)).includes(other), othersOf(w.s, d, at(DAY, 4100)).includes('review')], [other, false, false]);
  const left = dispatch(d, { type: 'leave', at: d.seq }, at(DAY, 4200));
  save(w, left.changes);
  h = home(w.s, left, w.log, at(DAY, 4300));
  assert.deepEqual([row('text', other).state, h.running], ['begun', other]);
  d = startPart(w.s, left, other, at(DAY, 4400))!;
  assert.deepEqual([d.parts?.at, d.seq, d.stageAt, d.pos], [other, left.seq, left.stageAt, left.pos]);
});

test('구분과 빠른 선택: 새 단어를 한 구분에서만 내고, 대상을 표현장의 조건으로 바꾼다', () => {
  const w = both();
  const [deck] = w.s.decks!;
  w.s.feed![deck!.id] = [...w.s.feed![deck!.id]!.slice(0, 6), { ...enRow(900), id: 'en:give up:up1', lemma: 'give up', key: 'give up', kind: 'expr', tags: ['sheet:phrasalverb'], ex: [{ text: 'They give up early.', ko: '번역' }] }];
  assert.deepEqual([groupOf(enRow(1)), groupOf(w.s.feed![deck!.id]!.at(-1)!), groupOf({ kind: 'expr', tags: ['sheet:idiom'] }), groupOf({ kind: 'pattern' }), groupOf({ kind: 'word', tags: ['sheet:zh'] })], ['word', 'phrasal', 'expr', 'expr', 'word']);
  const d = startPart(w.s, null, 'words:en', at(DAY), { group: 'phrasal' })!;
  assert.deepEqual([d.phase, d.check?.feed.map((e) => e.lemma)], ['check', ['give up']]);
  assert.equal(startPart(w.s, null, 'words:en', at(DAY), { group: 'expr' }), null);
  assert.deepEqual(selectFilter({ lang: 'en', group: ['word'], quick: 'due' }), { lang: 'en', group: ['word'], status: ['due'] });
  const counts = selectCounts(w.s, w.log, 'en', at(DAY));
  assert.deepEqual(counts.map((x) => x.group), ['word', 'phrasal', 'expr']);
  assert.ok(counts[0]!.all > 0 && counts[0]!.quick.due <= counts[0]!.all && selectCounts(w.s, w.log, 'zh-TW', at(DAY)).length === 2);
});

test('플래시카드: 뒤에는 언제나 예문이 있다. 답은 그 카드의 복습이 되고 거두면 전의 모습이며, 끝나면 카드 없는 몰랐음을 복습에 넣는다', () => {
  const w = steady(both());
  const sel = { lang: 'en' as const };
  assert.equal(startFlash(w.s, w.log, sel, { size: 10, dir: 'toKo' }, [], at(DAY))!.flash.length, 10);
  // 덱에서 알았음이라 해 카드가 없는 단어도 나온다
  let p = startFlash(w.s, w.log, { ...sel, filter: { status: ['due', 'none'] } }, { size: 30, dir: 'toKo' }, [], at(DAY))!;
  assert.ok(p.flash.length > 10 && p.flash.every((x) => x.sentence.text && x.sentence.ref) && flashCount(w.s, w.log, sel, at(DAY)) >= 10);
  // 기한인 카드가 먼저 나온다
  const first = flashOf(p)!;
  const due = w.s.cards.find((k) => k.itemId === first.itemId && k.status === 'active' && k.dueDay !== undefined && k.dueDay <= DAY);
  assert.ok(due, '첫 장은 기한인 단어');
  const cardsBefore = core(w.s.cards);
  p = answerFlash(p, 3, at(DAY, 5));
  save(w, p.changes);
  // 0.10.0: 알았음도 그 카드의 복습이다(참은 3으로 읽는다)
  const known = w.s.cards.find((k) => k.itemId === first.itemId && k.dir === due!.dir)!;
  assert.deepEqual([known.lastGrade, known.lastDay, known.reps, w.log.at(-1)!.src, w.log.at(-1)!.grade], [3, DAY, due!.reps + 1, 'practice', 3]);
  // 거두고 몰랐음: 카드에 몰랐음이 적힌다. 다시 거두면 카드가 전의 모습이다
  p = backFlash(p, at(DAY, 6));
  save(w, p.changes);
  assert.deepEqual(core(w.s.cards), cardsBefore);
  p = answerFlash(p, 1, at(DAY, 9));
  save(w, p.changes);
  const moved = w.s.cards.find((k) => k.itemId === first.itemId && k.dir === due!.dir)!;
  assert.ok(moved.lastDay === DAY && moved.lastGrade === 1 && moved.reps === due!.reps + 1, JSON.stringify(moved));
  p = backFlash(p, at(DAY, 10));
  save(w, p.changes);
  assert.deepEqual(core(w.s.cards), cardsBefore);
  assert.equal(flashOf(p)!.itemId, first.itemId);
  // 방향은 도중에 바꿀 수 있다(화면이 dir만 바꾼다). 끝까지 넘긴다: 카드가 없는 단어를 몰랐음
  p = { ...p, dir: 'fromKo' };
  const noCard = new Set(p.flash.filter((x) => !w.s.cards.some((k) => k.itemId === x.itemId)).map((x) => x.itemId));
  assert.ok(noCard.size > 0, '카드 없는 만난 단어가 있어야 한다');
  for (let t = 20; flashOf(p); t += 4) { p = answerFlash(p, noCard.has(flashOf(p)!.itemId) ? 1 : 3, at(DAY, t)); save(w, p.changes); }
  assert.deepEqual(flashMissed(p).map((x) => x.itemId).sort(), [...noCard].sort());
  const one = [...noCard][0]!;
  p = flashAdd(p, [one], at(DAY, 200));
  save(w, p.changes);
  const added = w.s.cards.find((k) => k.itemId === one)!;
  assert.deepEqual([added.status, added.pinned, added.srcRef, flashMissed(p).some((x) => x.itemId === one)], ['candidate', true, p.flash.find((x) => x.itemId === one)!.sentence.ref, false]);
  // 몰랐음이라 한 장만으로 다시
  const again = flashAgain(p, at(DAY, 300))!;
  assert.deepEqual([again.flash.map((x) => x.itemId).sort(), again.at, again.known], [[...noCard].sort(), 0, []]);
});

test('플래시카드(아직 만나지 않은 단어): 낱말 파일의 행은 판이 들고 있을 뿐이다. 알았음이면 만난 단어가 되고, 몰랐음은 복습에 넣을 때에만 올라온다', () => {
  const w = both();
  const rows = [enRow(500), enRow(501), enRow(502), { ...enRow(503), ex: [] }];
  const sel = { lang: 'en' as const, fresh: true as const, group: ['word' as const] };
  assert.deepEqual(flashWant(w.s, sel, 20), { query: { lang: 'en' }, deck: null, n: 20, group: ['word'] });
  assert.deepEqual([flashWant(w.s, { lang: 'en' }, 10), flashWant(w.s, { ...sel, deck: w.s.decks![0]!.id }, 10)!.deck], [null, w.s.decks![0]!.id]);
  let p = startFlash(w.s, w.log, sel, { size: 10, dir: 'toKo' }, rows, at(DAY))!;
  assert.deepEqual([p.flash.map((x) => [x.itemId, x.fresh]), Object.keys(p.fresh).length], [[[rows[0]!.id, true], [rows[1]!.id, true], [rows[2]!.id, true]], 3]);
  const items0 = w.s.items.length;
  p = answerFlash(p, 1, at(DAY, 4));
  save(w, p.changes);
  assert.equal(w.s.items.length, items0);
  p = answerFlash(p, 3, at(DAY, 8));
  save(w, p.changes);
  assert.deepEqual([w.s.items.some((it) => it.id === rows[1]!.id && it.met === DAY), w.s.cards.some((k) => k.itemId === rows[1]!.id), w.s.variants.some((v) => v.item === rows[1]!.id)], [true, false, true]);
  p = backFlash(p, at(DAY, 9));
  save(w, p.changes);
  assert.equal(w.s.items.some((it) => it.id === rows[1]!.id), false);
  p = answerFlash(p, 1, at(DAY, 12));
  p = answerFlash(p, 1, at(DAY, 16));
  assert.deepEqual(flashMissed(p).map((x) => x.itemId), rows.slice(0, 3).map((e) => e.id));
  p = flashAdd(p, [rows[0]!.id], at(DAY, 20));
  save(w, p.changes);
  const card = w.s.cards.find((k) => k.itemId === rows[0]!.id)!;
  assert.deepEqual([card.status, card.pinned, card.dir, w.s.items.filter((it) => rows.some((e) => e.id === it.id)).map((it) => it.id), w.s.variants.some((v) => v.id === card.srcRef)], ['candidate', true, 'read', [rows[0]!.id], true]);
  // 밖의 변경을 접는다: 지운 단어와 뺀 단어의 장은 남은 판에서 빠진다
  let q = startFlash(w.s, w.log, { lang: 'en' }, { size: 10, dir: 'toKo' }, [], at(DAY, 30))!;
  const target = q.flash[3]!.itemId;
  const held = holdItem(w.s, target, at(DAY, 31));
  if (held.cards.length) { q = applyToPractice(q, held); assert.equal(q.flash.some((x) => x.itemId === target), false); }
  const fixed = fixItem(w.s, q.flash[1]!.itemId, { ko: '고친 뜻' }, at(DAY, 32));
  q = applyToPractice(q, fixed);
  assert.equal(q.flash[1]!.ko, '고친 뜻');
});

test('구분은 구동사만 시트의 이름으로, 그 밖은 종류로 가른다: 중국어 파일의 시트(hsk)와 이름이 다른 엑셀도. 행과 올라온 항목의 구분이 같다', () => {
  const zhWord = { ...zhRow(1), tags: ['sheet:hsk', 'hsk:3'] };
  const zhExpr: LibEntry = { ...zhRow(2), kind: 'expr', tags: ['sheet:hsk'] };
  const rows: LibEntry[] = [zhWord, zhExpr, enRow(1), { ...enRow(2), kind: 'expr', tags: ['sheet:phrasalverb'] }, { ...enRow(3), kind: 'expr', tags: ['sheet:idiom'] }, { ...enRow(4), tags: ['sheet:myvocab'] }, { ...enRow(5), kind: 'expr', tags: ['sheet:myvocab'] }];
  assert.deepEqual(rows.map(groupOf), ['word', 'expr', 'word', 'phrasal', 'expr', 'word', 'expr']);
  assert.deepEqual(rows.map((e) => groupOf(promote(e, '', DAY).item)), rows.map(groupOf));
  // 오래전에 만난 항목: 행이 없어졌어도, 표시가 없던 때의 것이어도 제 종류로 가른다
  assert.deepEqual([groupOf({ kind: 'word' }), groupOf({ kind: 'expr' }), groupOf({ kind: 'pattern' }), groupOf({ kind: 'word', tags: ['hsk:2'] })], ['word', 'expr', 'expr', 'word']);
});

test('하던 대화는 다른 부분에 다녀와도 같은 날에는 그 줄에서 잇는다: 다른 것 하기, 홈, [오늘 시작], 앱을 닫았다 열어도', () => {
  for (const back of ['part', 'all', 'closed'] as const) {
    const w = both();
    const text = `text:${ZH}` as const;
    let d = startPart(w.s, null, text, at(DAY))!;
    save(w, d.changes);
    // 한 단계 안에서 둘째 자리를 지나도록 간다
    for (let t = 10; d.pos < 2; t += 10) {
      d = dispatch(d, { ...ace(stepOf(d), d).e, at: d.seq } as DayEvent, at(DAY, t));
      save(w, d.changes);
      assert.ok(t < 900 && d.phase === 'lesson', '단계 안의 자리에 닿지 않음');
    }
    const place = [d.stages[d.stageAt], d.pos, JSON.stringify(stepOf(d))];
    // 다른 것 하기: 복습으로 가서 두 화면을 한다
    let r = startPart(w.s, back === 'closed' ? JSON.parse(JSON.stringify(d)) : d, 'review', at(DAY, 700))!;
    save(w, r.changes);
    for (let i = 0; i < 2 && r.phase === 'review'; i++) { r = dispatch(r, { type: 'review', missed: [], replayed: false, at: r.seq }, at(DAY, 710 + i * 9)); save(w, r.changes); }
    if (back === 'closed') r = JSON.parse(JSON.stringify(r));
    // 돌아온다
    let again: DayState;
    if (back === 'all') {
      again = startPart(w.s, r, 'all', at(DAY, 800))!;
      save(w, again.changes);
      for (let t = 810; again.phase !== 'lesson'; t += 7) {
        assert.notEqual(again.phase, 'done', '대화에 닿지 않음');
        again = dispatch(again, (again.phase === 'check' ? { type: 'check', known: true, at: again.seq } : { ...ace(stepOf(again), again).e, at: again.seq }) as DayEvent, at(DAY, t));
        save(w, again.changes);
      }
    } else again = startPart(w.s, r, text, at(DAY, 800))!;
    assert.deepEqual([again.stages[again.stageAt], again.pos, JSON.stringify(stepOf(again))], place, back);
    // 그 자리는 한 번 쓰면 없어진다. 다음 학습일에는 단계를 처음부터 한다
    assert.equal(Object.keys(again.parts?.places ?? {}).length, 0, back);
    const tomorrow = startPart(w.s, again, text, at(DAY + 1))!;
    assert.equal(tomorrow.pos, 0, back);
  }
});

test('하루에 두 언어의 새 단어: 하루 기록이 덱마다 확인한 수와 카드가 된 수를 든다. 덱 하나만 적힌 0.8.0의 기록도 읽는다', () => {
  const w = both();
  const [en, zh] = w.s.decks!;
  runDay(w, DAY, ace, { check: (k) => k.index % 2 === 0, start: (s, c) => startPart(s, null, 'words:en', c)! });
  const first = structuredClone(w.s.days.find((r) => r.day === DAY)!);
  runDay(w, DAY, ace, { check: (k) => k.index % 2 === 0, from: 3000, start: (s, c) => startPart(s, null, 'words:zh-TW', c)! });
  const rec = w.s.days.find((r) => r.day === DAY)!;
  assert.ok(first.byDeck![en!.id]!.checked > 0 && rec.byDeck![zh!.id]!.checked > 0);
  assert.deepEqual([rec.byDeck![en!.id], rec.checked, rec.words, [...rec.parts!].sort()], [first.byDeck![en!.id], first.byDeck![en!.id]!.checked + rec.byDeck![zh!.id]!.checked, zh!.id, ['words:en', 'words:zh-TW']]);
  assert.deepEqual(rec.byDeck![en!.id]!.by, { word: rec.byDeck![en!.id]!.checked });
  // 홈의 '오늘 확인한 수'는 확인한 것만 센다(글에서 만난 단어는 세지 않는다)
  w.s.items.push({ id: 'en:met-in-text:uw1', rev: 1, kind: 'word', lemma: 'heron', ko: '왜가리', by: 'library', lang: 'en', met: DAY, tags: ['sheet:word'] });
  const h = home(w.s, null, w.log, at(DAY, 6000));
  const row = h.rows.find((r) => r.part === 'words' && r.lang === 'en') as Extract<HomeRow, { part: 'words' }>;
  assert.deepEqual([row.done, row.groups[0]!.today, row.state], [rec.byDeck![en!.id]!.checked, rec.byDeck![en!.id]!.checked, 'done']);
  // 덱의 속도: 그 덱을 한 날로 센다. 0.8.0의 기록은 words의 덱 하나
  const old: DayRecord = { day: DAY - 50, course: ZH, secs: { review: 1, text: 1, tryout: 0 }, reviewed: 0, newCards: 3, done: true, screens: 0, est: 0, hold: false, started: true, words: zh!.id, checked: 9, deckNew: 3 };
  assert.deepEqual([deckDay(old, zh!.id), deckDay(old, en!.id), deckDay(rec, en!.id)?.checked, deckDay({ ...rec, byDeck: { [zh!.id]: { checked: 1, deckNew: 0 } } }, en!.id)], [{ checked: 9, deckNew: 3 }, undefined, first.byDeck![en!.id]!.checked, undefined]);
});

test('내 조합: [오늘 시작]은 평일과 주말에 정한 부분만 한다. 뺀 부분은 홈의 줄에서 따로 열 수 있다', () => {
  const w = both();
  const sat = DAY + ((6 - new Date(DAY * 86_400_000).getUTCDay() + 7) % 7);
  const day = sat === DAY ? DAY + 2 : DAY;
  w.s.settings.mix = { weekday: ['review'], weekend: [`text:${ZH}`, `text:${EN}`] };
  const h = home(w.s, null, w.log, at(day));
  assert.deepEqual([h.weekend, h.all.parts], [false, ['review']]);
  const run = runDay(w, day, ace, {});
  const rec = w.s.days.find((r) => r.day === day)!;
  assert.deepEqual([rec.parts, rec.done, rec.checked ?? 0, run.d.parts?.mix, run.steps.some((s) => s.kind === 'lines')], [['review'], true, 0, true, false]);
  assert.ok(startPart(w.s, run.d, `text:${rec.course!}`, at(day, 5000)), '뺀 부분도 따로 열린다');
  // 주말: 대화나 글만
  const d = startDay(w.s, at(sat > day ? sat : sat + 7));
  assert.deepEqual([d.phase, d.parts!.order.every((x) => x.startsWith('text:')), d.parts!.order.length], ['lesson', true, 1]);
});

test('플래시카드에서 복습에 넣은 단어를 열려 있는 하루가 싣고 있을 때: 접으면 하루가 그 후보를 알고, 하루를 마쳐도 그대로다', () => {
  const w = both();
  let d = startPart(w.s, null, `text:${ZH}`, at(DAY))!;
  save(w, d.changes);
  let p = startFlash(w.s, w.log, { lang: 'zh-TW', filter: { status: ['none'] } }, { size: 30, dir: 'toKo' }, [], at(DAY, 5))!;
  const held = p.flash.find((x) => d.items[x.itemId] && !Object.keys(d.cards).some((k) => k.startsWith(`${x.itemId}|`)));
  assert.ok(held, '하루가 싣고 있고 카드가 없는 단어');
  for (let t = 10; flashOf(p); t += 3) { p = answerFlash(p, flashOf(p)!.itemId !== held.itemId ? 3 : 1, at(DAY, t)); save(w, p.changes); d = applyToDay(d, p.changes); }
  p = flashAdd(p, [held.itemId], at(DAY, 300));
  save(w, p.changes);
  d = applyToDay(d, p.changes);
  const key = Object.keys(d.cards).find((k) => k.startsWith(`${held.itemId}|`))!;
  assert.deepEqual([d.cards[key]?.status, d.cards[key]?.pinned, d.elsewhere?.includes(key) ?? false], ['candidate', true, false]);
  const end = runDay(w, DAY, ace, { from: 400, start: () => d });
  const card = w.s.cards.find((k) => k.itemId === held.itemId)!;
  assert.deepEqual([card.status, card.pinned, card.srcRef, end.d.struck ?? []], ['candidate', true, held.sentence.ref, []]);
});

test('글이나 대화를 지워서 끝난 부분은 마친 것이 아니다: 지우고 다시 넣은 글은 오늘의 글이고 [오늘 시작]에 남는다. 하나도 확인하지 못한 새 단어도 마친 것이 아니다', () => {
  const w = world([], 20);
  w.s.settings.courses = [EN];
  w.s.packs.push(...planText(STORY(1), '', w.s, at(DAY - 1)).packs);
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const part = `text:${EN}` as const;
  const gone = removeText(w.s, w.s.packs[0]!.id, at(DAY, 5));
  save(w, gone);
  d = applyToDay(d, gone);
  save(w, d.changes);
  const rec = () => w.s.days.find((r) => r.day === DAY)!;
  assert.deepEqual([d.phase, rec().parts?.includes(part) ?? false, d.parts?.done.includes(part)], ['done', false, false]);
  const added = { ...emptyChanges(), packs: planText(STORY(2), '', w.s, at(DAY, 9)).packs };
  save(w, added);
  d = applyToDay(d, added);
  save(w, d.changes);
  assert.deepEqual([d.phase, partOf(d), rec().done, rec().parts?.includes(part) ?? false, d.parts?.done.includes(part)], ['lesson', part, false, false, false]);
  const h = home(w.s, d, w.log, at(DAY, 20));
  const row = h.rows.find((r) => r.part === 'text') as Extract<HomeRow, { part: 'text' }>;
  assert.deepEqual([row.state, h.running, h.all.parts.includes(part)], ['begun', part, true]);
  // 읽고 나면 마친 것이다
  const end = runDay(w, DAY, ace, { from: 30, start: () => d });
  assert.deepEqual([end.d.phase, rec().parts?.includes(part), rec().done], ['done', true, true]);
  // 새 단어: 확인할 것이 하나도 없이 끝난 날(덱이 비었다)은 마친 것이 아니다. 새 자료로 단어가 생기면 그날 열 수 있다
  const v = both();
  const [en, zh] = v.s.decks!;
  const rows = v.s.feed![zh!.id]!;
  v.s.feed = { [en!.id]: [], [zh!.id]: [] };
  const run = runDay(v, DAY, ace, {});
  const lang = run.d.course!.startsWith('zh') ? 'zh-TW' : 'en';
  assert.equal(v.s.days.find((r) => r.day === DAY)!.parts?.includes(`words:${lang}`) ?? false, false);
  v.s.feed = { [en!.id]: [], [zh!.id]: rows };
  assert.equal(home(v.s, run.d, v.log, at(DAY, 9000)).rows.some((r) => r.part === 'words' && r.state === 'done'), false);
  if (lang === 'zh-TW') assert.ok(startPart(v.s, run.d, 'words:zh-TW', at(DAY, 9001)), '새 단어가 생기면 열린다');
});

test('하루 45분과 60분: 하루가 끝나고, 쓴 시간이 정한 시간을 넘지 않으며, 60분의 날은 30분의 날보다 많이 한다(복습의 몫, 새 카드, 낱말 확인)', () => {
  const base = both(30);
  const run = (minutes: 30 | 45 | 60) => {
    const w = structuredClone(base);
    w.s.settings = { ...w.s.settings, minutes };
    const r = runDay(w, DAY, ace, { check: (k) => k.index % 3 === 0 });
    const rec = w.s.days.find((x) => x.day === DAY)!;
    return { phase: r.d.phase, secs: rec.secs.review + rec.secs.text + rec.secs.tryout, done: rec.reviewed + (rec.checked ?? 0) + rec.newCards, limit: home(w.s, null, [], at(DAY, 3600)).limit };
  };
  const [a, b, c] = [run(30), run(45), run(60)];
  assert.deepEqual([a.phase, b.phase, c.phase, a.limit, b.limit, c.limit], ['done', 'done', 'done', 30, 45, 60]);
  assert.ok(a.secs <= 30 * 60 && b.secs <= 45 * 60 && c.secs <= 60 * 60, JSON.stringify([a, b, c]));
  assert.ok(c.done > a.done && b.done >= a.done && c.done >= b.done, JSON.stringify([a, b, c]));
});

test('0.14.0 내 조합에 부분마다의 분: 복습과 새 단어에 쓸 시간을 정하면 그 안에서 끝난다. 정하지 않으면 전과 같다. 글·대화는 한 편이 단위라 분으로 자르지 않는다', () => {
  const all: PartId[] = ['review', 'words:en', 'words:zh-TW', 'text:zh-TW.dialogue', 'text:en.reading'];
  const run = (minutes?: { review?: number; words?: number }) => {
    const w = both(30);
    w.s.settings = { ...w.s.settings, mix: { weekday: all, weekend: all, ...(minutes ? { minutes } : {}) } };
    const r = runDay(w, DAY, ace, { check: (k) => k.index % 3 === 0, checkSecs: 20, start: (s, c) => startPart(s, null, 'all', c)! });
    const rec = w.s.days.find((x) => x.day === DAY)!;
    return { phase: r.d.phase, review: rec.secs.review, checked: rec.checked ?? 0, reviewed: rec.reviewed };
  };
  const [plain, same, short] = [run(), run({}), run({ review: 1, words: 1 })];
  assert.deepEqual([plain.phase, short.phase, same], ['done', 'done', plain]);
  assert.ok(short.review <= 60 + 20 && short.reviewed < plain.reviewed && short.reviewed > 0, JSON.stringify([plain, short]));
  assert.ok(short.checked >= 1 && short.checked <= 4 && short.checked < plain.checked, JSON.stringify([plain, short]));
});
