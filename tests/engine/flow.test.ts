import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { Card, Pack, Step } from '../../src/engine/index.ts';
import { dayOfYmd, homeSummary, memoryOf, startDay, studyDay, ymd } from '../../src/engine/index.ts';
import { unstarted } from '../../src/engine/plan.ts';
import { ace, at, beginner, blankProgress, cardOf, dayRec, fixture, open, runDay, TZ, world, ZH, type Learner, steady } from './helpers.ts';
import { synthPacks } from './synth.ts';

const T = 400;
const pack = () => fixture('zh.d.orig-0001');
const P = 'zh.d.orig-0001';
const kinds = (steps: Step[]) =>
  steps.map((s) => (s.kind === 'listen' ? (s.again ? 'again' : 'listen') : s.kind === 'shadow' ? (s.line === 'all' ? 'shadowAll' : 'shadow') : s.kind === 'tryout' ? s.tryout.when : s.kind));
const wrong: Learner = (step, d) => (step.kind === 'questions' ? { e: { type: 'answers', picked: step.pack.questions!.map((q) => (q.answer + 1) % 3) }, secs: 20 } : ace(step, d));
const cand = (itemId: string, day: number, srcRef: string): Card => ({ itemId, dir: 'listen', status: 'candidate', priority: 3, evidenceAt: [day], srcRef, reps: 0, lapses: 0, shown: {} });

test('학습일은 기기 현지 시각 04시에 바뀜', () => {
  const local = (h: number, m = 0) => ({ ms: Date.UTC(2026, 11, 24, h, m) - TZ * 60_000, tz: TZ });
  const d = studyDay(local(12));
  assert.equal(ymd(d), 20261224);
  assert.equal(studyDay(local(3, 59)), d - 1);
  assert.equal(studyDay(local(4, 0)), d);
  assert.equal(studyDay(local(27, 59)), d);
  assert.equal(studyDay(local(28, 0)), d + 1);
  assert.equal(dayOfYmd(20261224), d);
  assert.equal(studyDay({ ms: Date.UTC(2026, 11, 24, 12), tz: -480 }), d, '시간대가 달라도 그곳의 날짜');
});

test('5.7 첫날: 처음 듣기, 질문, 줄 보기, 줄 따라 말하기, 두 번째 화자의 역할 말하기', () => {
  const w = world([pack()]);
  const r = runDay(w, T, wrong);
  assert.deepEqual(kinds(r.steps), ['listen', 'questions', ...Array(5).fill('lines'), ...Array(5).fill('shadow'), 'role', 'role', 'done']);
  const p = w.s.progress[0];
  assert.deepEqual([p!.status, p!.step, p!.startedDay, p!.lastDay, p!.days, p!.firstListen, p!.tokens], ['active', 'D4', T, T, 1, { right: 0, of: 2 }, 23]);
  const done = r.steps.at(-1)!;
  assert.ok(done.kind === 'done');
  assert.deepEqual(done.summary.stepLabels, ['처음 듣기', '줄 보기', '줄 따라 말하기', '역할 말하기']);
  assert.deepEqual([done.summary.packTitle, done.summary.tomorrowStep, done.summary.noNewPack], ['買飲料', '다시 듣기', false]);
  assert.deepEqual(w.s.days.map((x) => [x.day, x.course, x.done]), [[T, ZH, true]]);
});

test('5.7 다음 학습일: 다시 듣기, 이어 따라 말하기, 첫 번째 화자의 역할 말하기, 새 상황 후 종료', () => {
  const w = world([pack()]);
  runDay(w, T, wrong);
  const r = runDay(w, T + 1, wrong);
  assert.deepEqual(kinds(r.steps), ['again', 'shadowAll', 'role', 'role', 'role', 'now', 'done']);
  const role = r.steps.find((s) => s.kind === 'role')!;
  assert.ok(role.kind === 'role' && role.speaker === 'A');
  const p = w.s.progress[0];
  assert.deepEqual([p!.status, p!.step, p!.endedDay, p!.days], ['done', 'END', T + 1, 2]);
});

test('5.7 역할 말하기는 D3을 마친 묶음에만, 마치지 못한 단계는 다음 학습일에 그 단계부터', () => {
  const w = world([pack()], 10);
  const slow: Learner = (step, d) => (step.kind === 'lines' ? { e: { type: 'next' }, secs: 80 } : wrong(step, d));
  const r = runDay(w, T, slow);
  assert.deepEqual(kinds(r.steps), ['listen', 'questions', ...Array(5).fill('lines'), 'done'], '글·대화 시간을 넘겨 D3과 역할 말하기 없음');
  assert.equal(w.s.progress[0]!.step, 'D3');
  const next = runDay(w, T + 1, wrong);
  assert.deepEqual(kinds(next.steps), [...Array(5).fill('shadow'), 'role', 'role', 'done']);
});

test('5.7 질문을 모두 맞히고 아무 뜻도 열어 보지 않으면 D3~D5를 건너뛰고 같은 날 역할 말하기와 새 상황 후 종료', () => {
  const w = world([pack()]);
  const r = runDay(w, T, ace);
  assert.deepEqual(kinds(r.steps), ['listen', 'questions', ...Array(5).fill('lines'), 'role', 'role', 'now', 'done']);
  const role = r.steps.find((s) => s.kind === 'role')!;
  assert.ok(role.kind === 'role' && role.speaker === 'B');
  assert.deepEqual([w.s.progress[0]!.status, w.s.progress[0]!.short, w.s.progress[0]!.endedDay], ['done', true, T]);
});

test('5.8 지연 확인: 종료한 후 달력으로 3일, 14일이 지난 묶음의 상황', () => {
  const w = world([pack()]);
  runDay(w, T, ace);
  assert.deepEqual(kinds(runDay(w, T + 2, ace).steps), ['again', 'done']);
  assert.deepEqual(kinds(runDay(w, T + 3, ace).steps), ['again', 'd3', 'done']);
  assert.deepEqual(kinds(runDay(w, T + 4, ace).steps), ['again', 'done'], '한 번 한 상황은 다시 내지 않음');
  assert.deepEqual(kinds(runDay(w, T + 14, ace).steps).slice(-2), ['d14', 'done']);
});

test('5.3 묶음을 마치고 남은 시간이 기준 이상이면 다음 묶음을 시작, 진행 중인 묶음이 있으면 시작하지 않음', () => {
  const packs = synthPacks(3);
  const w = world(packs);
  const day1 = runDay(w, T, wrong);
  assert.equal(new Set(day1.steps.flatMap((s) => ('pack' in s ? [s.pack.id] : []))).size, 1, '첫 편이 진행 중이라 둘째 편을 시작하지 않음');
  const day2 = runDay(w, T + 1, wrong);
  assert.deepEqual(w.s.progress.map((p) => [p.packId.slice(-1), p.status, p.step]), [['1', 'done', 'END'], ['2', 'active', 'D4']]);
  assert.ok(kinds(day2.steps).indexOf('listen') > kinds(day2.steps).indexOf('now'));
});

test('5.3 남은 시간이 첫날 단계의 예상 시간(줄 수 × 45초 + 1분)보다 적으면 다음 묶음을 시작하지 않음', () => {
  const packs = synthPacks(2);
  const w = world(packs, 10);
  runDay(w, T, wrong);
  const slow: Learner = (step, d) => (step.kind === 'shadow' ? { e: { type: 'next' }, secs: 290 } : wrong(step, d));
  runDay(w, T + 1, slow);
  assert.deepEqual(w.s.progress.map((p) => p.status), ['done'], '10분 가운데 330초가 남지 않음');
  runDay(w, T + 2, wrong);
  assert.equal(w.s.progress.length, 2, '글·대화를 하지 않은 날은 남은 시간을 보지 않고 시작');
});

test('5.7 다음 묶음의 순서: 과정 수준, order, 가까운 아래 수준, 위 수준. 확인용과 초안은 제외', () => {
  const mk = (id: string, level: number, order: number, o: Partial<Pack> = {}): Pack => ({ ...synthPacks(1)[0]!, id, level, order, ...o });
  const w = world([mk('up', 4, 1), mk('b', 3, 2), mk('low1', 1, 1), mk('a', 3, 1), mk('low2', 2, 9), mk('held', 3, 0, { heldOut: true }), mk('done', 3, 0)]);
  w.s.settings.levels[ZH] = 3;
  w.s.progress = [blankProgress('done', { status: 'done', step: 'END' })];
  assert.deepEqual(unstarted(w.s, ZH).map((p) => p.id), ['a', 'b', 'low2', 'low1', 'up']);
});

test('5.7 보류: 과정의 후보가 20개 이상이면 새 묶음을 시작하지 않고 복습 비중 60%, 가장 최근에 종료한 묶음의 D4·D5', () => {
  const packs = synthPacks(4);
  const w = world(packs);
  w.s.progress = [0, 1].map((i) => blankProgress(packs[i]!.id, { status: 'done', step: 'END', startedDay: T - 9 + i, endedDay: T - 8 + i, days: 2, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } }));
  w.s.days = [dayRec(T - 9), dayRec(T - 8), dayRec(T - 7)];
  // 오늘 생긴 후보는 복습에 들어가지 않으므로 후보 수가 줄지 않는다
  const stock = (day: number) => (w.s.cards = [...packs[0]!.items, ...packs[1]!.items].slice(0, 24).map((it) => cand(it.id, day, `${packs[0]!.id}/L1`)));
  stock(T);
  const d = startDay(w.s, at(T));
  assert.deepEqual([d.hold, d.cap, d.total], [true, 720, 1200]);
  const r = runDay(w, T, ace);
  assert.deepEqual(kinds(r.steps), ['again', 'shadowAll', 'done']);
  assert.ok(r.steps[0]!.kind === 'listen' && r.steps[0]!.pack.id === packs[1]!.id);
  assert.equal(w.s.days.at(-1)!.hold, true);
  assert.equal(w.s.progress.length, 2);
  stock(T + 1);
  assert.equal(runDay(w, T + 1, ace).d.hold, true);
  stock(T + 2);
  const third = runDay(w, T + 2, ace);
  assert.equal(third.d.hold, false, '보류는 연속 2일까지');
  assert.equal(third.d.cap, 480);
  assert.equal(w.s.progress.length, 3, '그 후에는 후보 수와 관계없이 시작');
});

test('5.7 후보가 20개 미만이면 보류하지 않음', () => {
  const packs = synthPacks(2);
  const w = world(packs);
  w.s.cards = packs[0]!.items.slice(0, 19).map((it) => cand(it.id, T, `${packs[0]!.id}/L1`));
  assert.equal(startDay(w.s, at(T)).hold, false);
});

test('5.3 7일 이상 쉬고 돌아온 날은 새 묶음을 시작하지 않고 마지막으로 하던 묶음의 다시 듣기', () => {
  const packs = synthPacks(2);
  const w = world(packs);
  runDay(w, T, ace);
  const r = runDay(w, T + 8, ace);
  assert.equal(r.d.back, true);
  assert.deepEqual(kinds(r.steps), ['again', 'd3', 'done']);
  assert.equal(w.s.progress.length, 1);
  const w2 = world(synthPacks(2));
  runDay(w2, T, ace);
  assert.equal(runDay(w2, T + 7, ace).d.back, false, '6일 쉰 날');
  assert.equal(w2.s.progress.length, 2);
});

test('5.10 묶음이 없는 날에도 하루는 성립: 복습, 종료한 묶음의 다시 듣기(돌아가며), 지연 확인', () => {
  const packs = synthPacks(2);
  const w = world(packs);
  const seen = new Set<string>();
  for (let i = 0; i < 4; i++) runDay(w, T + i, beginner(seen));
  assert.deepEqual(w.s.progress.map((p) => p.status), ['done', 'done']);
  const heard: string[] = [];
  for (let i = 4; i < 8; i++) {
    const r = runDay(w, T + i, ace);
    const again = r.steps.find((s) => s.kind === 'listen');
    assert.ok(again && again.kind === 'listen' && again.again);
    heard.push(again.pack.id.slice(-1));
    const done = r.steps.at(-1)!;
    assert.ok(done.kind === 'done' && done.summary.noNewPack && done.summary.tomorrowStep === null);
    assert.equal(w.s.days.at(-1)!.done, true);
  }
  assert.ok(heard.every((h, i) => i === 0 || h !== heard[i - 1]), `같은 묶음이 이어서 나오지 않음: ${heard}`);
});

test('5.3 여기까지: 복습을 마쳤으면 완료한 날, 더 하기는 남은 단계를 잇고 새 카드를 더 넣지 않음', () => {
  const p = pack();
  const w = steady(world([p]));
  w.s.progress = [blankProgress(P, { status: 'active', step: 'D4', startedDay: T - 1, lastDay: T - 1, days: 1 })];
  w.s.days = [dayRec(T - 1)];
  w.s.cards = [
    { itemId: 'zh:喝:o1', dir: 'listen', status: 'active', evidenceAt: [T - 5], srcRef: `${P}/L1`, s: 3, d: 5, dueDay: T, lastDay: T - 3, reps: 1, lapses: 0, shown: {} },
    { itemId: 'zh:六十:o1', dir: 'listen', status: 'active', evidenceAt: [T - 5], srcRef: `${P}/L5`, s: 9, d: 5, dueDay: T, lastDay: T - 3, reps: 1, lapses: 0, shown: {} },
    cand('zh:錢:o1', T - 1, `${P}/L4`),
  ];
  const day = open(w, T);
  day.send({ type: 'review', missed: [], replayed: false });
  day.send({ type: 'stop' });
  const s = day.step;
  assert.ok(s.kind === 'done' && s.summary.canMore);
  assert.equal(w.s.days.at(-1)!.done, false, '복습 도중에 마침');
  assert.equal(day.send({ type: 'next' }), false);
  day.send({ type: 'more' });
  const rest = [day.step.kind];
  const end = day.finish();
  assert.deepEqual(rest, ['review']);
  assert.ok(end.kind === 'done' && !end.summary.canMore && end.summary.newCards === 0);
  assert.equal(cardOf(w, 'zh:錢:o1', 'listen')!.status, 'candidate', '새 카드는 더 넣지 않음');
  assert.equal(cardOf(w, 'zh:六十:o1', 'listen')!.reps, 2);
  assert.deepEqual([w.s.progress[0]!.status, w.s.days.at(-1)!.done], ['done', true]);
  assert.equal(day.send({ type: 'more' }), false);

  const w2 = world([pack()]);
  const d2 = open(w2, T);
  d2.until((x) => x.kind === 'lines' && x.line === 2, ace);
  d2.send({ type: 'stop' });
  assert.equal(w2.s.days[0]!.done, true, '복습할 것이 없던 날');
  d2.send({ type: 'more' });
  assert.deepEqual(d2.step.kind === 'lines' && d2.step.line, 2, '멈춘 줄부터');
});

test('5.4 실제 시간이 상한에 닿으면 진행 중인 화면까지만 하고, 남은 예정 카드는 다음 날', () => {
  const packs = synthPacks(1);
  const w = world(packs, 10);
  w.s.progress = [blankProgress(packs[0]!.id, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 8, days: 2, heardDay: T - 1, tryouts: { T1: { day: 1, result: 'ok' }, T2: { day: 1, result: 'ok' }, T3: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 1)];
  w.s.cards = packs[0]!.items.map((it, i) => ({ itemId: it.id, dir: 'listen', status: 'active', evidenceAt: [T - 9], s: 2 + i, d: 5, dueDay: T, lastDay: T - 2, reps: 2, lapses: 0, shown: {} }));
  const slow: Learner = (step, d) => (step.kind === 'review' ? { e: { type: 'review', missed: [], replayed: false }, secs: 60 } : ace(step, d));
  const r = runDay(w, T, slow);
  const shown = r.steps.filter((s) => s.kind === 'review').length;
  assert.equal(r.d.cap, 240);
  assert.equal(shown, 4, '180초에서 시작한 네 번째 화면까지');
  assert.ok(r.d.screens.length > shown);
  assert.equal(w.s.days.at(-1)!.done, true);
  const left = w.s.cards.filter((c) => c.dueDay! <= T).length;
  assert.ok(left > 0);
  const next = startDay(w.s, at(T + 1));
  assert.ok(next.screens[0]!.targets.some((k) => w.s.cards.find((c) => `${c.itemId}|${c.dir}` === k)!.dueDay === T), '밀린 카드가 목록의 앞');
});

test('5.1 화면 기록이 50건 쌓이면 실제 평균과의 비율로 예상 시간을 조정(0.5~3배)', () => {
  const w = world(synthPacks(1));
  w.s.days = [dayRec(T - 2, { screens: 30, est: 300, secs: { review: 600, text: 0, tryout: 0 } }), dayRec(T - 1, { screens: 19, est: 200, secs: { review: 400, text: 0, tryout: 0 } })];
  assert.equal(startDay(w.s, at(T)).scale, 1);
  w.s.days[1]!.screens = 20;
  assert.equal(startDay(w.s, at(T)).scale, 2);
  w.s.days[1]!.secs.review = 4000;
  assert.equal(startDay(w.s, at(T)).scale, 3);
});

test('도중에 닫고 다시 열기: DayState를 JSON으로 저장했다 되살려도 같은 결과', () => {
  const run = (roundTrip: boolean) => {
    const w = world(synthPacks(3));
    const seen = new Set<string>();
    const finals: string[] = [];
    for (let i = 0; i < 6; i++) finals.push(JSON.stringify(runDay(w, T + i, beginner(seen), { roundTrip }).d));
    return JSON.stringify([w.s, w.log, finals]);
  };
  assert.equal(run(true), run(false));
});

test('자정과 04시를 넘겨도 시작한 학습일로 기록하고 예정일도 그 날에서 계산', () => {
  const w = world([pack()]);
  w.s.progress = [blankProgress(P, { status: 'done', step: 'END', startedDay: T - 9, endedDay: T - 1, days: 2, tryouts: { T1: { day: 1, result: 'ok' } } })];
  w.s.days = [dayRec(T - 1)];
  w.s.cards = [{ itemId: 'zh:六十:o1', dir: 'listen', status: 'active', evidenceAt: [T - 5], srcRef: `${P}/L5`, s: 2.3065, d: 2.118, dueDay: T, lastDay: T - 3, reps: 1, lapses: 0, shown: {} }];
  const late = 14 * 3600 + 50 * 60; // 현지 23시 50분
  const day = open(w, T, late);
  assert.equal(studyDay(at(T, late + 5 * 3600)), T + 1);
  day.send({ type: 'review', missed: [], replayed: false }, 5 * 3600);
  const c = cardOf(w, 'zh:六十:o1', 'listen')!;
  assert.equal(c.lastDay, T);
  assert.equal(c.dueDay! - T, 14, '학습일 T에서 센 간격');
  assert.deepEqual([w.log[0]!.day, w.log[0]!.ymd], [T, ymd(T)]);
  day.finish();
  assert.deepEqual(w.s.days.map((r) => r.day), [T - 1, T]);
  assert.ok(w.s.days.at(-1)!.secs.review <= 300, '닫혀 있던 시간은 구간 시간에 넣지 않음');
  assert.equal(homeSummary(w.s, at(T + 1)).doneToday, false, '다음 학습일은 새 하루');
  assert.equal(homeSummary(w.s, at(T, late + 5 * 3600 - 86400 + 600)).doneToday, true);
});

test('8장 학습일 번호가 거꾸로 가면 기록된 마지막 날로 봄', () => {
  const w = world([pack()]);
  runDay(w, T, ace);
  const back = startDay(w.s, { ms: at(T).ms - 20 * 3_600_000, tz: -480 });
  assert.equal(back.day, T);
});

test('5.3 과정이 둘이면 학습한 날을 기준으로 번갈아 하루에 한 과정', () => {
  const zh = synthPacks(2);
  const other: Pack[] = synthPacks(2).map((p) => ({ ...p, id: p.id.replace('zh.', 'en.'), lang: 'en' }));
  const w = world([...zh, ...other]);
  w.s.settings.courses = [ZH, 'en.dialogue', 'en.reading'];
  const seen = new Set<string>();
  const courses: (string | null)[] = [];
  for (const day of [T, T + 1, T + 4, T + 5]) courses.push(runDay(w, day, beginner(seen)).d.course);
  assert.deepEqual(courses, [ZH, 'en.dialogue', ZH, 'en.dialogue']);
  assert.equal(startDay(w.s, at(T + 5)).course, 'en.dialogue', '같은 날 다시 열면 같은 과정');
  assert.equal(runDay(w, T + 6, ace).d.course, ZH);
});

test('5.15 홈 요약: 과정, 구간별 시간, 오늘이 기한인 표현 수, 오늘의 대화', () => {
  const w = world([pack()]);
  const h0 = homeSummary(w.s, at(T));
  assert.deepEqual(h0, { course: ZH, minutes: { review: 0, text: 5, tryout: 1, words: 0 }, dueItems: 0, newItems: 0, pack: { id: P, title: '買飲料', titleKo: '음료 사기', studyDay: 1, stepLabel: '처음 듣기' }, then: null, tryouts: 1, doneToday: false, notebook: { all: 0, due: 0, lost: 0 }, deck: null, words: null });
  const seen = new Set<string>();
  runDay(w, T, beginner(seen));
  assert.equal(homeSummary(w.s, at(T, 9000)).doneToday, true);
  const h1 = homeSummary(w.s, at(T + 1));
  assert.deepEqual([h1.pack!.studyDay, h1.pack!.stepLabel, h1.tryouts, h1.dueItems], [2, '다시 듣기', 2, 0]);
  assert.ok(h1.minutes.review >= 2);
  runDay(w, T + 1, ace);
  assert.equal(homeSummary(w.s, at(T + 4)).dueItems, w.s.cards.filter((c) => c.dueDay! <= T + 4).length);
  assert.equal(homeSummary(world([]).s, at(T)).pack, null);
});

test('5.10 완료 화면: 오늘 한 것과 앞으로 14일의 날짜별 복습 수', () => {
  const w = world([pack()]);
  const seen = new Set<string>();
  runDay(w, T, beginner(seen));
  const n = w.s.cards.length;
  const r = runDay(w, T + 1, ace);
  const done = r.steps.at(-1)!;
  assert.ok(done.kind === 'done');
  const s = done.summary;
  assert.deepEqual([s.known, s.missed, s.newCards, s.added, s.tryouts, s.forecast.length, s.forecast[0]!.day], [n, 0, n, 0, { ok: 1, other: 0, stuck: 0 }, 14, T + 2]);
  assert.equal(s.forecast[2]!.count, n, '알았음은 3일 후');
  assert.equal(s.minutes, Math.round((s.secs.review + s.secs.text + s.secs.tryout) / 60));
});

test("5.15 표현 자세히: 기록의 지난 구간, 지금 구간, 기한에 '알았음'일 때의 다음 구간", () => {
  const w = world([pack()]);
  const seen = new Set<string>();
  runDay(w, T, beginner(seen));
  runDay(w, T + 1, ace);
  runDay(w, T + 4, ace);
  const m = memoryOf('zh:喝:o1', w.s, w.log, at(T + 6))!;
  assert.deepEqual([m.dir, m.status, m.dueDay, m.intervals, m.reviews], ['listen', 'active', T + 18, [3, 14], [{ day: T + 1, grade: 3 }, { day: T + 4, grade: 3 }]]);
  const seg = (name: string) => m.curve.filter((p) => p.seg === name);
  assert.deepEqual([seg('past')[0], seg('past').at(-1)!.day], [{ day: T + 1, r: 1, seg: 'past' }, T + 4]);
  assert.ok(Math.abs(seg('past').at(-1)!.r - 0.9) < 0.02);
  assert.deepEqual([seg('now')![0]!.day, seg('now').at(-1)!.day, seg('next')![0]!.day, seg('next').at(-1)!.day], [T + 4, T + 18, T + 18, T + 18 + 57]);
  assert.ok(m.r! > 0.9 && m.r! < 1);
  assert.equal(memoryOf('zh:없음:o1', w.s, w.log, at(T + 6)), null);
  assert.equal(memoryOf('zh:喝:o1', w.s, w.log, at(T + 6), 'produce'), null);
});

test('엔진은 시각, 난수, 화면, 저장을 직접 쓰지 않음', () => {
  const banned = /Date\.now|Math\.random|new Date\(\)|\bdocument\b|\bwindow\b|localStorage|indexedDB|performance\.now|setTimeout/;
  for (const dir of ['../../src/engine/', '../../src/lang/']) {
    for (const f of readdirSync(new URL(dir, import.meta.url))) {
      const text = readFileSync(new URL(dir + f, import.meta.url), 'utf8');
      assert.ok(!banned.test(text), f);
      assert.ok(text.split('\n').length <= 400, `${f}: 400줄 이하`);
    }
  }
});
