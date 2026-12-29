// 0.10.0 채점 넷: ROADMAP 0.10.0의 '기록의 위험과 먼저 쓸 시험'. 낱말은 모두 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, DayEvent, FlashState, Item, Step } from '../../src/engine/index.ts';
import { RULE, answerDrill, answerFlash, applyToDay, applyToPractice, backDrill, backFlash, cardKey, dispatch, drillOf, flashEnd, flashNext, flashOf, markDrill, pickUses, startDrill, startFlash, startPart, stepOf, usesOf, withKo } from '../../src/engine/index.ts';
import { EARLY_SHARE, RETENTION } from '../../src/engine/constants.ts';
import { dueAfter, grade } from '../../src/engine/memory.ts';
import { daysOf, gradeOf } from '../../src/engine/grading.ts';
import { planText } from '../../src/engine/reading.ts';
import { ace, at, bothWorld, keptRecord, rng, runDay, save, world, type Learner, type World } from './helpers.ts';
import { synthPacks } from './synth.ts';

const DAY = 24_200;
const blank = (o: Partial<Card> = {}): Card => ({ itemId: 'en:lantern:x', dir: 'read', status: 'candidate', evidenceAt: [], reps: 0, lapses: 0, shown: {}, ...o });
const mem = (k: Card) => [Number(k.s!.toFixed(1)), k.dueDay! - k.lastDay!];
const core = (cards: Card[]) => cards.map(({ shown: _s, lastRef: _l, lastMs: _m, ...c }) => c).sort((a, b) => (cardKey(a) < cardKey(b) ? -1 : 1));

test('쉬움과 어려움: 첫 답이 쉬움이면 8일, 이어 알았음이면 39일. 어려움은 맞힌 것이라 간격이 준 적이 없다', () => {
  const easy = grade(blank(), 4, DAY).card;
  assert.deepEqual([mem(easy), easy.lastGrade], [[8.3, 8], 4]);
  assert.deepEqual(mem(grade(easy, 3, DAY + 8).card), [38.9, 39]);
  let k = grade(blank(), 2, DAY).card;
  const days = [k.dueDay! - DAY];
  for (let i = 0; i < 4; i++) { const from = k.dueDay!; k = grade(k, 2, from).card; days.push(k.dueDay! - from); }
  assert.deepEqual(days, [2, 4, 9, 15, 23]);
});

test('이른 답: 간격의 절반이 지나기 전의 맞힘은 아무것도 바꾸지 않고, 지난 뒤의 맞힘은 제때보다 적게 늘린다. 날마다 답해도 간격이 부풀지 않는다', () => {
  assert.equal(EARLY_SHARE, 0.5);
  let k = grade(blank(), 3, DAY).card;
  k = grade(k, 3, DAY + 3).card; // 14일 뒤가 예정
  assert.deepEqual(mem(k), [13.8, 14]);
  for (const g of [2, 3, 4] as const) assert.deepEqual(grade(k, g, DAY + 3 + 6, 'half'), { card: k, changed: false, peeked: false }, '절반 전');
  const half = grade(k, 3, DAY + 3 + 7, 'half');
  const onTime = grade(k, 3, DAY + 3 + 14, 'half');
  assert.ok(half.changed && onTime.changed && half.card.s! < onTime.card.s!, `${half.card.s} < ${onTime.card.s}`);
  // 몰랐음은 언제든 계산한다
  assert.equal(grade(k, 1, DAY + 4, 'half').card.dueDay, DAY + 5);
  // 60일 동안 날마다 '알았음'이라 답한 카드와 제때에만 답한 카드
  const run = (early: boolean) => {
    let c = grade(blank(), 3, DAY).card;
    let n = 1;
    for (let d = DAY + 1; d <= DAY + 60; d++) {
      if (!early && c.dueDay! > d) continue;
      const r = grade(c, 3, d, 'half');
      if (r.changed) n++;
      c = r.card;
    }
    return { s: Math.round(c.s!), n };
  };
  const [daily, timely] = [run(true), run(false)];
  assert.ok(daily.n <= timely.n + 3 && daily.s <= timely.s * 2, JSON.stringify({ daily, timely }));
});

test('문장 화면: 두 번 누른 말은 어려움, 말 하나만 묻는 화면의 쉬움은 4. 기록에 규칙의 이름, 답한 방법, 목표 기억률이 남는다', () => {
  const w = bothWorld(DAY);
  let d = startPart(w.s, null, 'review', at(DAY))!;
  save(w, d.changes);
  const send = (e: Record<string, unknown>, secs: number) => { d = dispatch(d, { ...e, at: d.seq } as DayEvent, at(DAY, secs)); save(w, d.changes); };
  const seen = { hard: false, easy: false, many: false };
  for (let t = 10, step: Step = stepOf(d); step.kind === 'review'; t += 10, step = stepOf(d)) {
    const ts = step.screen.targets;
    assert.ok(ts.every((x) => (x.ifEasy !== null) === (ts.length === 1 && !step.screen.hinted)), '쉬움은 말 하나만 묻는 화면에만');
    if (step.screen.dir === 'produce') { send({ type: 'produce', result: 'easy' }, t); assert.deepEqual([w.log.at(-1)!.grade, w.log.at(-1)!.how], [step.screen.hinted ? 2 : 4, 'button']); continue; }
    if (ts.length > 1) {
      send({ type: 'review', missed: [ts[0]!.item.id], hard: [ts[1]!.item.id], easy: true, replayed: false }, t);
      const lines = w.log.slice(-ts.length);
      assert.deepEqual(lines.slice(0, 2).map((e) => [e.grade, e.how]), [[1, 'tap'], [2, 'twice']]);
      assert.ok(lines.slice(2).every((e) => e.grade === 3 && e.how === 'untouched'), '여럿을 묻는 화면의 쉬움은 받지 않는다');
      seen.many = true;
    } else if (!seen.hard) {
      send({ type: 'review', missed: [], hard: [ts[0]!.item.id], replayed: false }, t);
      assert.deepEqual([w.log.at(-1)!.grade, w.log.at(-1)!.how, w.log.at(-1)!.rule, w.log.at(-1)!.want], [2, 'twice', RULE, RETENTION]);
      seen.hard = true;
    } else {
      send({ type: 'review', missed: [], easy: true, replayed: false }, t);
      assert.deepEqual([w.log.at(-1)!.grade, w.log.at(-1)!.how], [4, 'button']);
      const k = w.s.cards.find((c) => c.itemId === ts[0]!.item.id && c.dir === step.screen.dir)!;
      assert.deepEqual([k.lastGrade, k.dueDay], [4, ts[0]!.ifEasy]);
      seen.easy = true;
    }
  }
  assert.deepEqual(seen, { hard: true, easy: true, many: true });
});

test('플래시카드의 답은 복습이다: 기한인 단어는 그날 다시 나오지 않고 한 번만 계산된다. 거두면 전의 모습 그대로다. 판이 끝나면 남은 복습과 장마다의 다음 날을 보인다', () => {
  const w = bothWorld(DAY);
  let d = startPart(w.s, null, 'review', at(DAY))!;
  save(w, d.changes);
  let p = startFlash(w.s, w.log, { lang: 'en', filter: { status: ['due'] } }, { size: 10, dir: 'toKo' }, [], at(DAY, 1))!;
  const x = flashOf(p)!;
  const key = `${x.itemId}|read`;
  const before = w.s.cards.find((k) => cardKey(k) === key)!;
  assert.deepEqual([x.front, x.card, before.dueDay! <= DAY], ['word', 'read', true]);
  const next = flashNext(p);
  assert.ok(next.moves && next[1] === DAY + 1 && next[2]! <= next[3]! && next[3]! < next[4]!, JSON.stringify(next));
  const all = core(w.s.cards);
  p = answerFlash(p, 4, at(DAY, 5));
  save(w, p.changes);
  d = applyToDay(d, p.changes);
  const after = w.s.cards.find((k) => cardKey(k) === key)!;
  const line = w.log.at(-1)!;
  assert.deepEqual([after.lastGrade, after.lastDay, after.reps, after.dueDay, p.grades, p.known], [4, DAY, before.reps + 1, next[4], [4], [true]]);
  assert.deepEqual([line.src, line.grade, line.how, line.rule, line.changed, line.due], ['practice', 4, 'button', RULE, true, true]);
  const end = flashEnd(w.s, p, at(DAY, 6));
  assert.deepEqual([end.left.before - end.left.after, end.cards], [1, [{ itemId: x.itemId, word: x.word, grade: 4, next: next[4], moved: true }]]);
  // 복습을 끝까지: 그 단어는 다시 묻지 않고 다시 계산되지 않는다
  let asked = 0;
  for (let t = 20, step: Step = stepOf(d); step.kind === 'review'; t += 8, step = stepOf(d)) {
    asked += step.screen.targets.filter((tg) => tg.item.id === x.itemId).length;
    d = dispatch(d, { ...ace(step, d).e, at: d.seq } as DayEvent, at(DAY, t));
    save(w, d.changes);
    p = applyToPractice(p, d.changes);
  }
  assert.ok(d.record.reviewed > 0);
  assert.deepEqual([asked, w.log.filter((e) => e.itemId === x.itemId && e.day === DAY && e.changed).length], [0, 1]);
  assert.deepEqual(core([w.s.cards.find((k) => cardKey(k) === key)!]), core([after]));
  // 거두기: 다른 판에서 같은 일을 하고 바로 거둔다
  const w2 = bothWorld(DAY);
  let q = startFlash(w2.s, w2.log, { lang: 'en', filter: { status: ['due'] } }, { size: 10, dir: 'toKo' }, [], at(DAY, 1))!;
  q = answerFlash(q, 3, at(DAY, 5));
  save(w2, q.changes);
  q = backFlash(q, at(DAY, 6));
  save(w2, q.changes);
  assert.deepEqual([core(w2.s.cards), q.grades, q.known, w2.log.at(-1)!.src], [all, [], [], 'undo']);
});

test('플래시카드: 기한 전이고 간격의 절반이 안 된 단어의 맞힘은 기록만. 중국어 듣기 카드의 앞면은 소리이고 글자를 먼저 보면 어려움까지다. 카드 없는 단어의 답은 기록만', () => {
  const w = bothWorld(DAY);
  const cardOf = (id: string) => w.s.cards.find((k) => k.itemId === id && k.dir === 'listen')!;
  let p = startFlash(w.s, w.log, { lang: 'zh-TW', filter: { status: ['due'] } }, { size: 10, dir: 'toKo' }, [], at(DAY, 1))!;
  const [a, b] = [p.flash[0]!, p.flash[1]!];
  assert.deepEqual([a.front, a.card, b.front], ['sound', 'listen', 'sound']);
  const next = flashNext(p);
  p = answerFlash(p, 4, at(DAY, 5), { saw: true });
  save(w, p.changes);
  assert.deepEqual([cardOf(a.itemId).lastGrade, cardOf(a.itemId).dueDay, p.grades], [2, next[2], [2]]);
  p = answerFlash(p, 3, at(DAY, 9));
  save(w, p.changes);
  const young = cardOf(b.itemId);
  assert.ok(young.lastDay === DAY && young.dueDay! - DAY >= 4, JSON.stringify(young));
  // 다음 날 같은 단어: 간격의 절반이 지나지 않았다. 맞힘은 기록만, 몰랐음은 계산한다
  let q = startFlash(w.s, w.log, { lang: 'zh-TW', filter: { status: ['learning'] } }, { size: 30, dir: 'toKo' }, [], at(DAY + 1, 1))!;
  while (flashOf(q)!.itemId !== b.itemId) q = { ...q, at: q.at + 1 };
  assert.deepEqual([flashNext(q).moves, flashNext(q)[3], flashNext(q)[1]], [false, young.dueDay, DAY + 2]);
  q = answerFlash(q, 3, at(DAY + 1, 5));
  save(w, q.changes);
  assert.deepEqual([cardOf(b.itemId), w.log.at(-1)!.changed, w.log.at(-1)!.grade, q.moved!.at(-1)], [young, false, 3, false]);
  q = backFlash(q, at(DAY + 1, 6));
  q = answerFlash(q, 1, at(DAY + 1, 8));
  save(w, q.changes);
  assert.deepEqual([cardOf(b.itemId).dueDay, cardOf(b.itemId).lastGrade, cardOf(b.itemId).lapses], [DAY + 2, 1, young.lapses]);
  // 카드 없는 만난 단어
  let r = startFlash(w.s, w.log, { lang: 'en', filter: { status: ['none'] } }, { size: 10, dir: 'toKo' }, [], at(DAY + 1, 20))!;
  const cards = structuredClone(w.s.cards);
  assert.deepEqual([flashOf(r)!.front, flashOf(r)!.card, flashNext(r)], ['word', undefined, { 1: null, 2: null, 3: null, 4: null, held: false, moves: false }]);
  r = answerFlash(r, 3, at(DAY + 1, 24));
  save(w, r.changes);
  assert.deepEqual([w.s.cards, w.log.at(-1)!.src, w.log.at(-1)!.drill], [cards, 'drill', { kind: 'flash', ok: true, g: 3 }]);
});

test('0.9.0의 기록을 이어 마치면: 복습의 사건만으로는 플래시카드에 나온 단어 밖의 카드가 0.9.0과 같고, 플래시카드까지 하면 그 단어들만 달라지며 잃는 카드와 고쳐 쓴 줄이 없다', () => {
  const kept = keptRecord();
  const inFlash = new Set(kept.flash.flash.map((x) => x.itemId));
  const rest = (cards: Card[]) => core(cards.filter((k) => !inFlash.has(k.itemId)));
  const run = (withFlash: boolean) => {
    const w: World = { s: structuredClone(kept.s), log: structuredClone(kept.log) };
    let [day, flash] = [kept.day, kept.flash as FlashState];
    for (const [to, event, ms] of kept.events) {
      const c = { ms, tz: 540 };
      if (to === 'flash') {
        if (!withFlash) continue;
        flash = 'back' in event ? backFlash(flash, c) : answerFlash(flash, event.known ? 3 : 1, c);
        save(w, flash.changes);
        day = applyToDay(day, flash.changes);
        save(w, day.changes);
      } else {
        // 플래시카드가 먼저 답한 말의 화면은 건너뛰므로 0.9.0의 사건이 남을 수 있다: 받지 않은 것은 넘긴다
        const next = dispatch(day, { ...event, at: day.seq } as DayEvent, c);
        assert.ok(withFlash || next !== day, `${event.type}을 받지 않음`);
        day = next;
        save(w, day.changes);
        flash = applyToPractice(flash, day.changes);
      }
    }
    return w;
  };
  assert.deepEqual(JSON.parse(JSON.stringify(rest(run(false).s.cards))), rest(kept.end.s.cards));
  const w = run(true);
  const was = new Map(kept.end.s.cards.map((k) => [cardKey(k), k]));
  const now = new Map(w.s.cards.map((k) => [cardKey(k), k]));
  assert.ok([...was.keys()].every((key) => now.get(key)?.s !== undefined === (was.get(key)!.s !== undefined) && now.get(key)!.reps >= kept.s.cards.find((k) => cardKey(k) === key)!.reps), '기억을 잃은 카드가 없다');
  assert.equal(w.s.cards.length, kept.end.s.cards.length);
  assert.ok(w.s.cards.some((k) => inFlash.has(k.itemId) && JSON.stringify(core([k])) !== JSON.stringify(core([was.get(cardKey(k))!]))), '플래시카드의 맞힘이 계산됐다');
  // 옛 줄은 그대로다: 고쳐 쓰지 않는다. 새 줄에는 규칙의 이름이 있다
  const lines = new Map(w.log.map((e) => [e.id, e]));
  assert.ok(kept.log.every((e) => JSON.stringify(lines.get(e.id)) === JSON.stringify(e)));
  assert.ok(w.log.filter((e) => !kept.log.some((o) => o.id === e.id)).every((e) => e.rule === RULE || e.grade === undefined));
});

const TEXT = 'When the old sailor came back to the harbour last spring, most of the neighbours believed that he would give up within a month, because nobody had stayed for long. He did not give up.';
test('빈칸: 맞게 쳐 넣으면 읽기 카드의 알았음, 한 글자 다르면 어려움, 틀리면 기록만. 짧은 낱말과 첫 글자가 다르면 다른 말이다', () => {
  const w = world([]);
  w.s.settings.courses = ['en.reading'];
  w.s.packs.push(...planText(TEXT, '', w.s, at(DAY - 9)).packs);
  const a = TEXT.indexOf('give up');
  const pick = { type: 'pick', line: 0, rank: 0, sense: { from: 'dict', lemma: 'give up', ko: '그만두다', kind: 'expr', r: [[a, a + 7]], newId: 'en:give up:d1' } };
  runDay(w, DAY - 8, ace, { read: (r) => (r.kind === 'chunk' ? { e: { type: 'next' }, secs: 5 } : { before: [pick as never], e: { type: 'read', activeMs: 60_000 }, secs: 60 }) });
  for (const d of [7, 4]) runDay(w, DAY - d, ace);
  const card = () => w.s.cards.find((k) => k.itemId === 'en:give up:d1' && k.dir === 'read')!;
  const before = card();
  assert.ok(before.status === 'active' && before.dueDay! > DAY, JSON.stringify(before));
  const D2 = before.dueDay!; // 기한인 날에 한다
  let p = startDrill(w.s, [], {}, 'cloze', at(D2))!;
  const d = drillOf(p)!;
  const marks = ['give up', 'gave up', 'give in', 'live up', 'quit'].map((text) => markDrill(d, { kind: 'cloze', text }));
  assert.deepEqual(marks.map((m) => [m.ok, m.near ?? false]), [[true, false], [true, true], [false, false], [false, false], [false, false]]);
  p = answerDrill(p, { kind: 'cloze', text: 'quit' }, at(D2, 5));
  save(w, p.changes);
  assert.deepEqual(card(), before);
  p = backDrill(p, at(D2, 6));
  p = answerDrill(p, { kind: 'cloze', text: 'gave up' }, at(D2, 9));
  save(w, p.changes);
  assert.deepEqual([card().lastGrade, card().lastDay, w.log.at(-1)!.how, w.log.at(-1)!.src], [2, D2, 'typed', 'practice']);
  p = backDrill(p, at(D2, 10));
  save(w, p.changes);
  assert.deepEqual(core([card()]), core([before]));
  p = answerDrill(p, { kind: 'cloze', text: 'give up' }, at(D2, 12));
  save(w, p.changes);
  assert.deepEqual([card().lastGrade, card().reps], [3, before.reps + 1]);
});

test('쓰임 줄: 칸에서 고르고 셋까지. 몰랐을 때는 글자 그대로의 뜻과 헷갈리는 말이, 알았을 때는 함께 쓰는 말이 먼저다. 뜻 없는 짝은 뒤로 가고 영어 풀이는 맨 뒤다', () => {
  const item: Pick<Item, 'extra'> = { extra: { colloc: 'light the lantern, a paper lantern, lantern light, by lantern', syn: 'lamp, torch', similar: 'lamp', ant: 'shade', literal: 'paper light', error: '등불을 켜다 (*open the lantern)', en: 'a light in a case' } };
  const all = usesOf(item, 'en', (lemma) => (lemma === 'torch' ? '횃불' : undefined));
  assert.deepEqual(all.map((u) => [u.kind, u.parts.length, u.say, u.note ?? false]), [['colloc', 4, true, false], ['near', 2, true, false], ['opposite', 1, true, false], ['literal', 1, false, true], ['error', 1, false, true], ['gloss', 1, false, true]]);
  assert.deepEqual(pickUses(all, 'miss').map((u) => u.kind), ['literal', 'near', 'error']);
  assert.deepEqual(pickUses(all, 'ok').map((u) => [u.kind, u.parts]), [['colloc', all[0]!.parts.slice(0, 3)], ['literal', [{ text: 'paper light' }]], ['near', [{ text: 'torch', ko: '횃불' }]]]);
  // 저장 층이 찾은 뜻을 얹으면 반대말이 제자리로 온다. 엔진이 아는 뜻은 그대로다
  const more = withKo(all, { shade: '그늘', torch: '다른 뜻' });
  assert.deepEqual([pickUses(more, 'miss').map((u) => u.kind), more[1]!.parts[1], more[2]!.parts[0]], [['literal', 'near', 'opposite'], { text: 'torch', ko: '횃불' }, { text: 'shade', ko: '그늘' }]);
  // 줄이 모자라면 영어 풀이가 선다
  assert.deepEqual(pickUses(usesOf({ extra: { literal: 'crack the frost', en: 'make people relax' } }, 'en'), 'ok').map((u) => u.kind), ['literal', 'gloss']);
  // 흔한 오류: '*틀린 꼴 (X)'만 틀린 꼴로 읽는다. 다른 부호와 다른 모양은 적힌 대로
  const err = (error: string) => usesOf({ extra: { error } }, 'en')[0]!;
  assert.deepEqual([err('*discuss about it (X)'), err('*informations (X) = information'), err('*more easy (X) → easier')].map((u) => [u.wrong, u.note, u.parts]), [[true, undefined, [{ text: 'discuss about it' }]], [true, undefined, [{ text: 'informations', right: 'information' }]], [true, undefined, [{ text: 'more easy', right: 'easier' }]]]);
  assert.deepEqual(['*lanterne (영국식)', '*lantern (동일)', '*lantern (O)', 'lantern =등, lamp =램프', '*a (X) b (X)'].map((e) => [err(e).wrong, err(e).note, err(e).parts[0]!.text === e]), Array(5).fill([undefined, true, true]));
  // 대만에서 쓰는 말: 한자뿐이면 들을 수 있다
  assert.deepEqual(usesOf({ extra: { measure: '本, 冊', tw: '甲乙/丙丁' } }, 'zh-TW').map((u) => [u.kind, u.say, u.parts.map((p) => p.text)]), [['measure', true, ['本', '冊']], ['tw', true, ['甲乙', '丙丁']]]);
  assert.deepEqual(usesOf({ extra: { tw: '甲乙 (입말에서)' } }, 'zh-TW').map((u) => [u.say, u.note]), [[false, true]]);
  assert.deepEqual(usesOf({}, 'en'), []);
});

/** 쉬움 20%, 어려움 15%를 섞는 학습자(문장 화면에서는 말 하나만 묻는 화면에서만 쉬움이 받아진다) */
function mixed(seed: number, seen: Set<string>): Learner {
  const next = rng(seed);
  return (step, d) => {
    if (step.kind === 'review') {
      const fresh = step.screen.targets.some((t) => t.card.status === 'candidate');
      const r = next();
      if (step.screen.dir === 'produce') return { e: { type: 'produce', result: r < (fresh ? 0.4 : 0.1) ? 'missed' : r < (fresh ? 0.55 : 0.25) ? 'partly' : r > 0.8 ? 'easy' : 'known' }, secs: 20 };
      const ids = step.screen.targets.map((t) => t.item.id);
      const missed = ids.filter(() => next() < (fresh ? 0.4 : 0.1));
      const hard = ids.filter((id) => !missed.includes(id) && next() < 0.15);
      return { e: { type: 'review', missed, hard, easy: next() < 0.2, replayed: false }, secs: 8 + 3 * ids.length };
    }
    if (step.kind === 'lines') {
      const lookups = step.pack.lines[step.line]!.spans.filter((sp) => d.items[sp.item]?.kind === 'word' && !seen.has(sp.item)).map((sp) => ({ itemId: sp.item, pos: sp.r[0]![0] }));
      for (const l of lookups) seen.add(l.itemId);
      return { e: { type: 'next' }, secs: 14 + 4 * lookups.length, lookups };
    }
    return { ...ace(step, d), secs: step.kind === 'listen' ? 40 : 15 };
  };
}

test('60일: 쉬움 20%와 어려움 15%를 섞어도 날마다 끝나고, 복습이 상한을 한 화면보다 더 넘지 않고, 새 카드는 20개 이하이며 같은 문장이 하루에 두 번 나오지 않는다', () => {
  const w = world(synthPacks(60), 20);
  const play = mixed(11, new Set());
  for (let i = 0; i < 60; i++) {
    const r = runDay(w, 20_000 + i, play, { roundTrip: i % 5 === 0 });
    assert.equal(r.steps.at(-1)!.kind, 'done', `${i + 1}일째`);
    assert.equal(new Set(r.refs).size, r.refs.length, `${i + 1}일째: 같은 문장이 두 번`);
    assert.ok(r.reviewSecsAtLastScreenStart < r.d.cap && r.d.record.newCards <= 20, `${i + 1}일째`);
  }
  const grades: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const e of w.log) if (e.src === 'review' && e.grade) grades[e.grade]!++;
  const total = grades[1]! + grades[2]! + grades[3]! + grades[4]!;
  assert.ok(total > 800 && grades[4]! / total > 0.03 && grades[2]! / total > 0.08, JSON.stringify(grades));
  assert.ok(w.s.cards.every((k) => k.status !== 'active' || (k.s! > 0 && k.dueDay! > k.lastDay!)));
  assert.ok(w.s.cards.some((k) => k.lastGrade === 4) && w.log.every((e) => e.rule === RULE || e.grade === undefined || e.src === 'undo'));
});

test('말 하나만 묻는 문장 화면의 단추: 알았음도 스스로 답한 것이다. 연습에서 간격의 절반이 지난 카드는 네 단추가 모두 새 날을 보이고 그대로 계산된다', () => {
  const screen = { dir: 'read' as const, hinted: false, targets: ['en:lantern:x|read'] };
  const e = { type: 'review' as const, missed: [], replayed: false };
  assert.deepEqual(gradeOf({ ...e, button: true }, 'en:lantern:x', screen), { g: 3, how: 'button', explicit: true });
  assert.deepEqual(gradeOf(e, 'en:lantern:x', screen), { g: 3, how: 'untouched', explicit: false });
  assert.deepEqual([gradeOf({ ...e, button: true, missed: ['en:lantern:x'] }, 'en:lantern:x', screen), gradeOf({ ...e, button: true, hard: ['en:lantern:x'] }, 'en:lantern:x', screen), gradeOf({ ...e, button: true, easy: true }, 'en:lantern:x', screen)].map((a) => [a.g, a.how, a.explicit]), [[1, 'button', true], [2, 'button', true], [4, 'button', true]]);
  // 답을 열기 전에 다시 들은 듣기 화면의 알았음은 단추로 답해도 어려움이다
  assert.deepEqual(gradeOf({ ...e, button: true, replayed: true }, 'en:lantern:x', { ...screen, dir: 'listen' }), { g: 2, how: 'button', explicit: true });
  // 여러 말을 묻는 화면은 단추가 없다: 표시가 와도 누르지 않은 말은 답한 것이 아니다
  assert.deepEqual(gradeOf({ ...e, button: true }, 'en:lantern:x', { ...screen, targets: ['a|read', 'b|read'] }), { g: 3, how: 'untouched', explicit: false });
  let k = grade(blank(), 3, DAY).card;
  k = grade(k, 3, DAY + 3).card; // 14일 뒤가 예정
  const day = DAY + 3 + 7;
  const alone = daysOf(k, screen, true, day, false, true);
  assert.deepEqual([alone.ifKnown, alone.ifPartly, alone.ifEasy], [dueAfter(k, 3, day, 'half'), dueAfter(k, 2, day, 'half'), dueAfter(k, 4, day, 'half')]);
  assert.ok(alone.ifKnown !== k.dueDay && alone.ifPartly <= alone.ifKnown && alone.ifKnown < alone.ifEasy!, JSON.stringify(alone));
  assert.equal(daysOf(k, screen, false, day, false, true).ifKnown, k.dueDay, '여러 말을 묻는 화면의 누르지 않은 말');
  assert.equal(daysOf(k, screen, true, day, true, false).ifKnown, k.dueDay, '하루의 복습은 전과 같다(확인일로 나온 기한 전 카드)');
});
