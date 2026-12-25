// 0.9.0 부분으로 시작하기: 기록을 잃지 않는 시험이 먼저다(ROADMAP 0.9.0의 '먼저 쓸 시험')
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, DayEvent, DayRecord, DayState, LibEntry, PartId } from '../../src/engine/index.ts';
import { cardKey, dispatch, makeDeck, startDay, startPart, stepOf } from '../../src/engine/index.ts';
import { planText } from '../../src/engine/reading.ts';
import { ace, at, beginner, builtin, leftDays, runDay, save, world, ZH } from './helpers.ts';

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
    const noApp = (log: typeof w.log) => (JSON.parse(JSON.stringify(log)) as typeof w.log).map(({ app: _a, ...e }) => e).sort((a, b) => (a.id < b.id ? -1 : 1));
    assert.deepEqual(d.struck ?? [], [], name);
    assert.deepEqual(JSON.parse(JSON.stringify(core(w.s.cards))), core(x.end.s.cards), `${name}: 카드`);
    assert.deepEqual(JSON.parse(JSON.stringify(w.s.days)), x.end.s.days, `${name}: 하루 기록`);
    assert.deepEqual(JSON.parse(JSON.stringify([...w.s.progress].sort((a, b) => (a.packId < b.packId ? -1 : 1)))), [...x.end.s.progress].sort((a, b) => (a.packId < b.packId ? -1 : 1)), `${name}: 진행`);
    assert.deepEqual(noApp(w.log), noApp(x.end.log), `${name}: 기록`);
    assert.deepEqual([d.phase, d.seq], [x.end.day.phase, x.end.day.seq], name);
  }
});

const CH = '乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥天地玄黃宇宙洪荒日月盈昃辰宿列張寒來暑往秋收冬藏';
const enRow = (i: number): LibEntry => ({ id: `en:word${i}:uw1`, rev: 1, lang: 'en', kind: 'word', lemma: `lantern${i}`, key: `lantern${i}`, ko: `등불 ${i}`, attrs: {}, tags: ['sheet:word'], upload: 'u1', n: i, ex: [{ text: `The lantern${i} stood by the gate.`, ko: '번역' }] });
const zhRow = (i: number): LibEntry => ({ id: `zh:甲${i}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma: `${CH[i % 40]}${CH[Math.floor(i / 40)]}甲`, key: `${CH[i % 40]}${CH[Math.floor(i / 40)]}甲`, read: 'jiǎ yǐ', ko: `뜻 ${i}`, attrs: {}, tags: ['sheet:word'], upload: 'u1', n: i, ex: [{ text: `這個${CH[i % 40]}${CH[Math.floor(i / 40)]}甲很好。`, ko: '번역', seg: ['這個', `${CH[i % 40]}${CH[Math.floor(i / 40)]}甲`, '很', '好', '。'] }] });
const STORY = (n: number) => `The old harbour number ${n} was quiet that morning, and nobody on the long grey quay had anything to say about the weather. By noon the harbour was full of boats again.`;

/** 두 과정과 두 덱이 켜진 세계. 며칠 배운 뒤다: 기한인 카드, 하다 만 대화, 읽을 글, 새 단어가 모두 있다 */
function both(minutes: 10 | 20 | 30 = 30) {
  const w = world(builtin(), minutes);
  w.s.settings.courses = [ZH, EN];
  save(w, makeDeck(w.s, { name: '영어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY - 9)));
  save(w, makeDeck(w.s, { name: '중국어', kind: 'words', on: true, query: { lang: 'zh-TW' } }, at(DAY - 9, 1)));
  const feed = () => {
    const [en, zh] = w.s.decks!;
    const unmet = (rows: LibEntry[]) => rows.filter((e) => !w.s.items.some((it) => it.id === e.id));
    w.s.feed = { [en!.id]: unmet(Array.from({ length: 200 }, (_, i) => enRow(i))), [zh!.id]: unmet(Array.from({ length: 200 }, (_, i) => zhRow(i))) };
    w.s.counts = { [en!.id]: { total: 200, unseen: w.s.feed[en!.id]!.length }, [zh!.id]: { total: 200, unseen: w.s.feed[zh!.id]!.length } };
  };
  const seen = new Set<string>();
  for (let i = 0; i < 6; i++) {
    if (i % 2 === 0) w.s.packs.push(...planText(STORY(i), '', w.s, at(DAY - 8 + i, 2)).packs);
    feed();
    runDay(w, DAY - 8 + i, beginner(seen), { check: (k) => k.index % 5 !== 0 });
  }
  w.s.packs.push(...planText(STORY(9), '', w.s, at(DAY - 1, 2)).packs);
  feed();
  return w;
}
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
