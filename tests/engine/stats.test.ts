// 0.12.0 통계: 기록에서 바로 세고, 읽기만 한다. 0.11.0의 기록(여섯 주)과 지어낸 줄로 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { LogEntry } from '../../src/engine/index.ts';
import { STATS, badgeOf, dataCheck, flagReport, goalOf, recordsCsv, statsOf, statsReport } from '../../src/engine/index.ts';
import { counted } from '../../src/engine/stats.ts';
import { keptRecord } from './helpers.ts';

const kept = keptRecord('0.11.0');
const c = { ms: kept.views.ms, tz: 540 };
const { s, log } = kept.end;

test('통계는 읽기만 한다: 기록도 카드도 바뀌지 않는다. 0.9.0과 0.10.0의 기록(규칙의 이름이 없는 줄)으로도 센다', () => {
  const before = JSON.stringify([s, log]);
  statsOf(s, log, 0, c); statsOf(s, log, 7, c, 'zh-TW'); recordsCsv(s, c); flagReport(s); badgeOf(s, c); goalOf(s, c);
  assert.equal(JSON.stringify([s, log]), before);
  for (const v of ['0.9.0', '0.10.0'] as const) {
    const old = keptRecord(v);
    const st = statsOf(old.end.s, old.end.log, 0, { ms: old.views.ms, tz: 540 });
    assert.ok(st.sum.answers > 0 && st.kept.every((k) => k.right <= k.n && k.grades.reduce((a, b) => a + b, 0) === k.n), v);
  }
});

test('셀 줄: 되돌린 줄과 되돌림 줄, 새로 시작한 말의 그 전 줄은 세지 않는다. 합쳐진 말의 줄은 남은 말의 것으로 센다', () => {
  const lines = counted(s, log);
  const undone = new Set(log.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : [])));
  const reset = log.find((e) => e.src === 'reset')!;
  assert.ok(undone.size > 0 && log.some((e) => e.itemId === reset.itemId && e.dir === reset.dir && e.ts < reset.ts));
  assert.deepEqual([lines.some((e) => undone.has(e.id) || e.src === 'undo' || e.src === 'reset'), lines.some((e) => e.itemId === reset.itemId && e.dir === reset.dir && e.ts <= reset.ts)], [false, false]);
  const merged = s.items.find((it) => it.aliasOf)!;
  const mine: LogEntry = { ...log.find((e) => e.grade !== undefined)!, id: 'x:1:1', itemId: merged.id };
  assert.deepEqual(counted(s, [...log, mine]).filter((e) => e.id === 'x:1:1').map((e) => e.itemId), [merged.aliasOf]);
});

test('실제 기억률: 기한에 물은 복습의 첫 답만 센다(처음 묻는 것, 같은 날 다시 물은 것, 찾아본 것은 아니다). 몇 개의 답인지와 등급 넷의 수가 함께 온다', () => {
  const st = statsOf(s, log, 0, c);
  const lines = counted(s, log);
  for (const k of st.kept) {
    const asked = lines.filter((e) => e.dir === k.dir && e.grade !== undefined && e.changed && !e.first && (e.elapsedDays ?? 0) >= 1 && (e.src === 'review' || (e.src === 'practice' && e.due === true)));
    assert.deepEqual([k.n, k.right, k.grades], [asked.length, asked.filter((e) => e.grade! > 1).length, [1, 2, 3, 4].map((g) => asked.filter((e) => e.grade === g).length)], k.dir);
    assert.ok(Math.abs(k.want - 0.9) < 1e-9 && k.guess !== null && k.guess > 0 && k.guess < 1);
  }
  assert.deepEqual(st.kept.map((k) => k.dir), ['read', 'listen', 'produce']);
  // 기간을 좁히면 그 기간의 것만, 앞 기간이 함께 온다. 언어로 가를 수 있다
  const week = statsOf(s, log, 7, c);
  assert.deepEqual([week.from, week.to - week.from, week.before !== null, week.sum.answers < st.sum.answers], [st.to - 6, 6, true, true]);
  const [en, zh] = [statsOf(s, log, 0, c, 'en'), statsOf(s, log, 0, c, 'zh-TW')];
  assert.equal(en.sum.answers + zh.sum.answers, st.sum.answers);
});

test('자꾸 잊는 말: 간격이 7일을 넘었다가 틀린 말이 앞에 서고, 마지막 일곱 답이 함께 온다. 숨긴 말은 없다. 수마다 그 말들의 ID가 온다', () => {
  const st = statsOf(s, log, 0, c);
  const hidden = new Set(s.marks.filter((m) => m.off).map((m) => m.itemId));
  assert.ok(st.hard.length > 0 && st.hard.length <= STATS.hard && st.hard[0]!.lost >= 1);
  for (const h of st.hard) {
    const own = counted(s, log).filter((e) => e.itemId === h.itemId && e.grade !== undefined && e.changed);
    assert.deepEqual([h.miss, h.lost, h.last, hidden.has(h.itemId)], [own.filter((e) => e.grade === 1).length, own.filter((e) => e.grade === 1 && (e.sBefore ?? 0) >= 7).length, own.slice(-7).map((e) => e.grade! > 1), false], h.itemId);
  }
  assert.deepEqual([...st.hard].sort((a, b) => b.lost - a.lost || b.miss - a.miss || (a.itemId < b.itemId ? -1 : 1)), st.hard);
  // 앞으로 30일, 밀린 것, 간격의 구간: 수와 ID가 맞는다
  assert.deepEqual([st.ahead.length, st.calendar.length, st.overdue], [30, 84, st.overdueIds.length]);
  const active = s.cards.filter((k) => k.status === 'active' && k.dueDay !== undefined);
  for (const a of st.ahead) assert.deepEqual([a.n, [...a.ids].sort()], [active.filter((k) => k.dueDay === a.day).length, [...new Set(active.filter((k) => k.dueDay === a.day).map((k) => k.itemId))].sort()]);
  assert.ok(st.ahead.some((a) => a.n > 0 && a.secs > 0));
  for (const sp of st.spread) assert.deepEqual(sp.s, sp.sIds.map((x) => x.length));
  assert.equal(st.spread.reduce((n, sp) => n + sp.s.reduce((a, b) => a + b, 0), 0), s.cards.filter((k) => k.status === 'active' && k.s !== undefined).length);
  assert.ok(st.streak.best >= st.streak.now && st.streak.best > 1 && st.calendar.at(-1)!.day === st.to);
});

test('종류마다: 다시 낸 답은 세지 않는다. 알아보기와 떠올리기의 맞힌 비율은 다섯 번부터. 답 하나가 줄 둘을 남겨도 한 번으로 센다. 제안은 밀린 복습, 낮은 종류, 둘의 차이', () => {
  const base = log.find((e) => e.drill?.kind === 'tone')!;
  const day = statsOf(s, log, 0, c).to;
  const line = (i: number, kind: string, ok: boolean, o: Partial<LogEntry> = {}): LogEntry => ({ ...base, id: `${day}:9000:${i}`, ts: c.ms - 1000 + i, day, itemId: 'en:candle:uw1', dir: 'read', drill: { kind: kind as never, ok }, totalMs: 4000, ...o });
  const more = [
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => line(i, 'pickKo', true)), ...[8, 9].map((i) => line(i, 'pickKo', false)),
    ...[10, 11, 12, 13].map((i) => line(i, 'spell', i < 12)), line(14, 'spell', false), line(15, 'spell', true, { retry: true }),
    // 계산된 답: 같은 판의 등급 줄
    { ...log.find((e) => e.src === 'practice' && e.grade !== undefined)!, id: `${day}:9000:16`, ts: c.ms - 900, day, itemId: 'en:candle:uw1' },
  ];
  const [a, b] = [statsOf(s, log, 0, c, 'en'), statsOf(s, [...log, ...more], 0, c, 'en')];
  const of = (kind: string) => b.kinds.find((k) => k.kind === kind && k.lang === 'en');
  assert.deepEqual([of('pickKo'), of('spell'), b.sum.answers - a.sum.answers], [{ kind: 'pickKo', lang: 'en', n: 10, right: 8, secs: 40 }, { kind: 'spell', lang: 'en', n: 5, right: 2, secs: 20 }, 16]);
  assert.deepEqual([a.recognise, b.recognise, b.rounds.find((r) => r.kind === 'pickKo')], [null, 0.8, { at: c.ms - 1000, kind: 'pickKo', lang: 'en', n: 15, right: 10, secs: 60 }]);
  assert.ok(b.recall !== null && b.recall < 0.8);
  const low = b.kinds.filter((k) => k.n >= STATS.few).sort((x, y) => x.right / x.n - y.right / y.n)[0]!;
  assert.deepEqual([b.tips.find((t) => t.tip === 'kind'), of('spell')!.right / of('spell')!.n < STATS.lowKind], [{ tip: 'kind', kind: low.kind, share: low.right / low.n }, true]);
  assert.equal(statsOf(s, log, 0, c).tips.some((t) => t.tip === 'overdue'), statsOf(s, log, 0, c).overdue > 0);
});

test('표와 신고와 숫자: 표에는 숨긴 말이 없고 카드마다 한 줄이다. 신고한 문장은 이유와 함께 모인다. 아이콘의 숫자는 기한인 말의 수. 일일 목표는 켰을 때만', () => {
  const rows = recordsCsv(s, c).split('\n');
  const hidden = s.marks.find((m) => m.off)!.itemId;
  assert.equal(rows[0], 'id,lang,lemma,read,ko,group,tags,status,dir,due,interval,reps,miss,last,met');
  assert.deepEqual([rows.some((r) => r.startsWith(`${hidden},`)), rows.some((r) => r.startsWith('en:candle:uw1,')), rows.slice(1).every((r) => /^(en|zh)[^,]*:/.test(r))], [false, true, true]);
  // 태그는 쉼표로 잇는다: 빈칸이 든 태그가 갈라지지 않고, 칸은 따옴표로 싸인다
  const tagged = { ...s, marks: [...s.marks.filter((m) => m.itemId !== 'en:kettle:uw1'), { ...s.marks.find((m) => m.itemId === 'en:kettle:uw1')!, tags: ['시험 전', '여행'] }] };
  const row = recordsCsv(tagged, c).split('\n').find((r) => r.startsWith('en:kettle:uw1,'))!;
  assert.ok(row.includes(',"시험 전,여행",'), row);
  const report = flagReport({ ...s, flags: [...s.flags, { sentenceRef: 'v:none', at: 5, kind: 'vague', resolved: false }, { sentenceRef: 'v:done', at: 6, kind: 'answer', resolved: true }] });
  assert.deepEqual(report.split('\n').map((l) => l.split('\t')[0]).sort(), [...s.flags.filter((f) => !f.resolved).map((f) => f.kind), 'vague'].sort());
  assert.equal(badgeOf(s, c), statsOf(s, log, 0, c).spread.reduce((n, sp) => n + (sp.status.due ?? 0), 0));
  assert.deepEqual(goalOf(s, c), []);
  const on = { ...s, settings: { ...s.settings, prefs: { ...s.settings.prefs, goal: { on: true, n: { word: 10, phrasal: 0, expr: 3 } } } as never } };
  assert.deepEqual(goalOf(on, c).map((g) => [g.group, g.goal, g.done >= 0]), [['word', 10, true], ['expr', 3, true]]);
});

test('0.14.0 주와 달의 막대, 글자 리포트: 기록에서 바로 센다. 막대의 합은 그 기간의 답과 시간이다. 리포트는 숫자만 담은 글이다', () => {
  const st = statsOf(s, log, 0, c);
  assert.deepEqual([st.bars.weeks.length, st.bars.months.length, st.bars.weeks.at(-1)!.to, st.bars.weeks.every((w) => w.to - w.from === 6)], [12, 6, st.to, true]);
  const lines = counted(s, log).filter((e) => e.grade !== undefined || e.drill !== undefined);
  const inWeeks = statsOf(s, log, 90, c).sum;
  assert.ok(st.bars.weeks.reduce((n, w) => n + w.secs, 0) > 0 && st.bars.weeks.reduce((n, w) => n + w.answers, 0) <= lines.length && st.bars.weeks.reduce((n, w) => n + w.days, 0) <= inWeeks.days);
  assert.equal(st.bars.months.reduce((n, m) => n + m.secs, 0) >= st.bars.weeks.slice(-4).reduce((n, w) => n + w.secs, 0), true);
  const text = statsReport(st);
  assert.ok(text.split('\n').length >= 5 && text.includes(String(st.sum.answers)) && !/undefined|NaN|null/.test(text), text);
  assert.equal(statsReport(statsOf(s, log, 7, c, 'zh-TW')).includes('중국어'), true);
});

test('0.14.0 자료 점검: 번역 없는 예문, 쓸 예문이 없는 말, 뜻이 겹치는 말, 음절로 나눌 수 없는 읽기, 조각과 글이 안 맞는 예문, 個만인 양사를 찾는다. 읽기만 한다', () => {
  const mk = (id: string, o: Record<string, unknown>) => ({ id, rev: 1, kind: 'word' as const, lemma: id.split(':')[1]!, ko: '뜻', by: 'library' as const, lang: id.startsWith('zh') ? 'zh-TW' as const : 'en' as const, ...o });
  const snap = { ...s, items: [...s.items, mk('en:alpha:uw9', { ko: '같은 뜻' }), mk('en:beta:uw9', { ko: '같은 뜻' }), mk('en:gamma:uw9', { ko: '감마의 뜻' }), mk('zh:甲乙:uw9', { ko: '갑을의 뜻', read: 'jiǎ' }), mk('zh:丙丁:uw9', { ko: '병정의 뜻', read: 'bǐngdīng', extra: { measure: '個' } })],
    variants: [...s.variants, { id: 'v:en:alpha:uw9:1', item: 'en:alpha:uw9', text: 'An alpha.', ko: '', r: [[3, 8]] as [number, number][], origin: 'user' as const }, { id: 'v:en:beta:uw9:1', item: 'en:beta:uw9', text: 'A beta.', ko: '번역', r: [[2, 6]] as [number, number][], origin: 'user' as const },
      { id: 'v:zh:丙丁:uw9:1', item: 'zh:丙丁:uw9', text: '丙丁好。', ko: '번역', r: [[0, 2]] as [number, number][], origin: 'user' as const, seg: ['丙丁', '很', '好'], read: ['bǐngdīng', 'hěn', 'hǎo'] }, { id: 'v:zh:甲乙:uw9:1', item: 'zh:甲乙:uw9', text: '甲乙。', ko: '번역', r: [[0, 2]] as [number, number][], origin: 'user' as const }] };
  const before = JSON.stringify(snap);
  const got = dataCheck(snap).filter((x) => x.itemId.endsWith(':uw9')).map((x) => [x.itemId.split(':')[1], x.what]).sort();
  assert.deepEqual(got, [['alpha', 'noKo'], ['alpha', 'sameKo'], ['beta', 'sameKo'], ['gamma', 'noExample'], ['丙丁', 'onlyGe'], ['丙丁', 'seg'], ['甲乙', 'read']].sort());
  assert.equal(JSON.stringify(snap), before);
  assert.ok(dataCheck(snap, 'en').every((x) => x.itemId.startsWith('en')));
});
