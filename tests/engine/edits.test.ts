// 0.11.0 고치기, 조건, 설정: ROADMAP 0.11.0의 '기록의 위험과 먼저 쓸 시험'. 내보낸 0.10.0이 만든 기록(지어낸 낱말)으로 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Changes, DayState, FlashState, LibEntry, Preset, QuizKind, Refused, Snapshot } from '../../src/engine/index.ts';
import { practiceDispatch, startPractice, ORDER, tagsFor, answerFlash, applyToDay, applyToPractice, cardKey, dispatch, flashOf, memoryOf, stepOf, duplicates, dropFilter, fixItem, fixRows, hideWord, mergeWords, notebook, prefsOf, refix, renameWord, restartWord, saveFilter, setPrefs, setPreset, tagItems, tagList, tidy, unfix, unhideWord, unmergeWord } from '../../src/engine/index.ts';
import { undoMerges } from '../../src/engine/decks.ts';
import { KINDS_BEFORE, PRESETS } from '../../src/engine/prefs.ts';
import { keptRecord, save, type World } from './helpers.ts';
import { recorded } from '../store/device.ts';

const kept = () => { const k = keptRecord('0.10.0'); return { k, w: { s: structuredClone(k.s), log: structuredClone(k.log) } as World, c: { ms: k.views.ms, tz: 540 }, day: k.day.day }; };
const cardsOf = (w: World, id: string) => w.s.cards.filter((x) => x.itemId === id).sort((a, b) => (a.dir < b.dir ? -1 : 1));
const ok = (r: Changes | Refused): Changes => { assert.ok(!('refused' in r), JSON.stringify(r)); return r as Changes; };
const sorted = (cards: Card[]) => [...cards].sort((a, b) => (cardKey(a) < cardKey(b) ? -1 : 1));

test('0.10.0의 기록을 여는 손질은 카드, 표시, 기록을 바꾸지 않는다', () => {
  const { w } = kept();
  const ch = tidy(w.s);
  assert.deepEqual([ch.cards, ch.removedCards, ch.marks, ch.log, ch.items ?? [], ch.packs ?? []], [[], [], [], [], [], []]);
});

test('합치기: 더 많이 복습한 쪽의 기억이 남고, 풀면 두 카드가 합치기 전과 같다. 기록의 줄은 그대로다. 하루를 여는 손질이 손으로 합친 것을 풀지 않는다', () => {
  const { w, c, day, k } = kept();
  const before = sorted(w.s.cards);
  const [weak, strong] = [cardsOf(w, 'en:ladder:uw1')[0]!, cardsOf(w, 'en:ladder:uw2')[0]!];
  assert.deepEqual([weak.reps, strong.reps], [4, 6]);
  // 덜 복습한 쪽을 더 복습한 쪽으로: 남는 카드는 그대로다
  save(w, ok(mergeWords(w.s, 'en:ladder:uw1', 'en:ladder:uw2', c)));
  assert.deepEqual([cardsOf(w, 'en:ladder:uw1'), cardsOf(w, 'en:ladder:uw2'), w.s.items.find((it) => it.id === 'en:ladder:uw1')!.aliasOf], [[], [strong], 'en:ladder:uw2']);
  assert.deepEqual(duplicates(w.s, w.log, c).some((g) => g.rows.some((r) => r.item.id.startsWith('en:ladder'))), false, '합친 뒤에는 같은 단어가 하나다');
  assert.deepEqual(undoMerges(w.s, day), { items: [], cards: [] });
  save(w, ok(unmergeWord(w.s, 'en:ladder:uw1', c)));
  assert.deepEqual(sorted(w.s.cards), before);
  assert.equal(w.s.items.find((it) => it.id === 'en:ladder:uw1')!.aliasOf, undefined);
  // 더 복습한 쪽을 덜 복습한 쪽으로: 기억이 옮겨 온다
  save(w, ok(mergeWords(w.s, 'en:ladder:uw2', 'en:ladder:uw1', c)));
  assert.deepEqual(cardsOf(w, 'en:ladder:uw1'), [{ ...strong, itemId: 'en:ladder:uw1' }]);
  save(w, ok(unmergeWord(w.s, 'en:ladder:uw2', c)));
  assert.deepEqual(sorted(w.s.cards), before);
  // 낱말 파일의 말을 직접 만든 말로, 그리고 못 하는 것
  save(w, ok(mergeWords(w.s, 'zh:雨傘:uw1', 'zh-TW:雨傘:mqglpdtpk', c)));
  assert.deepEqual([cardsOf(w, 'zh:雨傘:uw1').length, cardsOf(w, 'zh-TW:雨傘:mqglpdtpk')[0]!.reps], [0, 8]);
  assert.deepEqual([mergeWords(w.s, 'en:ladder:uw1', 'zh:雨傘:uw1', c), mergeWords(w.s, 'zh:名片:o1', 'zh:雨傘:uw1', c), mergeWords(w.s, 'en:ladder:uw1', 'en:nothing:x', c)], [{ refused: 'lang' }, { refused: 'pack' }, { refused: 'none' }]);
  assert.deepEqual(w.log, k.log);
});

test('지우기: 낱말 파일과 대화의 말은 숨긴다. 카드는 쉬는 카드로 남고 되살리면 전의 간격이다. 다른 이름으로 가진 행의 표시에도 적는다. 직접 만든 말은 지워진다', () => {
  const { w, c } = kept();
  const before = sorted(w.s.cards);
  const card = w.s.cards.find((x) => x.status === 'active' && x.itemId.startsWith('en:') && x.itemId.endsWith(':uw1'))!;
  const word = card.itemId;
  save(w, hideWord(w.s, word, c));
  const hidden = cardsOf(w, word)[0]!;
  assert.deepEqual([hidden.status, hidden.heldBy, hidden.s, hidden.dueDay, hidden.reps], ['suspended', 'user', card.s, card.dueDay, card.reps]);
  const names = (f: Parameters<typeof notebook>[2]) => notebook(w.s, w.log, f, 'due', c).rows.map((r) => r.item.id);
  assert.deepEqual([names({}).includes(word), names({ off: true })], [false, [word]]);
  assert.ok(fixRows(w.s).some((r) => r.id === word && r.field === 'removed' && r.now === '지움'));
  save(w, unhideWord(w.s, word, c));
  assert.deepEqual(sorted(w.s.cards), before);
  // 쉬고 있던 카드는 되살려도 쉰다
  save(w, hideWord(w.s, 'en:ladder:uw1', c));
  save(w, unhideWord(w.s, 'en:ladder:uw1', c));
  assert.deepEqual(sorted(w.s.cards), before);
  save(w, hideWord(w.s, 'zh:名片:o1', c));
  assert.deepEqual(['zh:名片:o1', 'zh:名片:uw1'].map((id) => w.s.marks.find((m) => m.itemId === id)?.off !== undefined), [true, true]);
  // 아직 만나지 않은 행
  const row = { id: 'en:anvil:uw1', lang: 'en', lemma: 'anvil', ko: '모루' } as LibEntry;
  save(w, hideWord(w.s, row.id, c, row));
  assert.ok(w.s.marks.find((m) => m.itemId === row.id)?.off);
  save(w, hideWord(w.s, 'en:lantern:mqglpdsxs', c));
  assert.deepEqual([w.s.items.some((it) => it.id === 'en:lantern:mqglpdsxs'), cardsOf(w, 'en:lantern:mqglpdsxs')], [false, []]);
});

test('기록 지우고 새로: 이름으로 청한 말 하나의 카드만 후보로 돌아가고 지난 줄은 남는다. 이름이 없는 변경이 복습한 카드를 비우는 것은 막힌다', () => {
  const { w, c, k } = kept();
  const ch = restartWord(w.s, 'en:ladder:uw2', c);
  assert.deepEqual([ch.restarted, ch.cards.map((x) => [x.status, x.s, x.reps, x.pinned]), ch.log.map((e) => [e.src, e.itemId, e.grade])], [['en:ladder:uw2'], [['candidate', undefined, 0, true]], [['reset', 'en:ladder:uw2', undefined]]]);
  const others = sorted(w.s.cards.filter((x) => x.itemId !== 'en:ladder:uw2'));
  const { restarted: _r, ...unnamed } = ch;
  assert.throws(() => save(structuredClone(w), unnamed), /빈 카드로 덮는/);
  save(w, ch);
  assert.deepEqual([sorted(w.s.cards.filter((x) => x.itemId !== 'en:ladder:uw2')), w.log.length, k.log.every((e) => w.log.some((x) => x.id === e.id))], [others, k.log.length + 1, true]);
  // 기억 곡선은 '새로' 줄 뒤만 읽는다: 지난 복습의 점이 새 카드의 것으로 보이지 않는다
  assert.ok(memoryOf('en:ladder:uw2', k.s, k.log, c, 'read')!.reviews.length > 0);
  assert.deepEqual(memoryOf('en:ladder:uw2', w.s, w.log, { ms: c.ms + 1000, tz: 540 }, 'read')?.reviews ?? [], []);
  assert.deepEqual(restartWord(w.s, 'en:ladder:uw2', c).cards, [], '이미 새로 시작한 말');
});

test('모든 칸 고치기: 풀이와 분류의 칸이 항목에 서고, 새 자료가 와도 고친 값이 서며, 버리면 자료의 값으로 돌아간다. 모르는 칸은 던진다', () => {
  const { w, c, k } = kept();
  const id = 'en:kettle:uw1';
  const item = () => w.s.items.find((it) => it.id === id)!;
  const src = k.libs.flatMap((l) => l.entries).find((e) => e.id === id)! as LibEntry;
  const was = { pos: item().pos, colloc: item().extra?.colloc };
  save(w, fixItem(w.s, id, { pos: 'noun', extra: { colloc: 'put the kettle on', usage: '물을 끓일 때' }, attrs: { freq: '2', cefr: 'A2' } }, c));
  const mark = () => w.s.marks.find((m) => m.itemId === id)!;
  assert.deepEqual([item().pos, item().extra?.colloc, item().extra?.usage, mark().attrs?.freq, mark().fix?.extra?.colloc?.old, mark().fix?.ko?.v !== undefined], ['noun', 'put the kettle on', '물을 끓일 때', { v: '2', by: 'user' }, was.colloc ?? '', true]);
  assert.deepEqual(fixRows(w.s).filter((r) => r.id === id).map((r) => r.field).sort(), ['a.cefr', 'a.freq', 'ko', 'pos', 'x.colloc', 'x.usage']);
  // 새 자료: 연어가 사용자의 값과 같아졌으면 그 고침은 없어지고, 다르게 바뀌었으면 사용자의 값이 이긴다
  const own = { mark: mark(), flags: w.s.flags };
  const same = refix(id, { ...src, extra: { ...src.extra, colloc: 'put the kettle on' } }, own, w.s.variants.filter((v) => v.item === id), cardsOf(w, id));
  assert.deepEqual([same.marks[0]!.fix?.extra?.colloc, same.marks[0]!.fix?.extra?.usage?.v, same.entry?.extra?.usage], [undefined, '물을 끓일 때', '물을 끓일 때']);
  const other = refix(id, { ...src, pos: 'verb' }, own, w.s.variants.filter((v) => v.item === id), cardsOf(w, id));
  assert.deepEqual([other.marks[0]!.fix?.pos, other.entry?.pos], [{ ...mark().fix!.pos!, old: 'verb', changed: true }, 'noun']);
  save(w, unfix(w.s, { itemId: id, field: 'extra', key: 'colloc' }, c));
  save(w, unfix(w.s, { itemId: id, field: 'pos' }, c));
  save(w, fixItem(w.s, id, { attrs: { freq: '', cefr: '' } }, c));
  assert.deepEqual([item().pos, item().extra?.colloc, mark().fix?.extra?.colloc, mark().attrs], [was.pos, was.colloc, undefined, undefined]);
  assert.throws(() => fixItem(w.s, id, { extra: { nonsense: 'x' } }, c), /모르는 칸/);
  // 직접 만든 말은 그대로 바뀐다
  save(w, fixItem(w.s, 'en:lantern:mqglpdsxs', { pos: 'noun', extra: { colloc: 'light a lantern' } }, c));
  const mine = w.s.items.find((it) => it.id === 'en:lantern:mqglpdsxs')!;
  assert.deepEqual([mine.pos, mine.extra?.colloc, w.s.marks.find((m) => m.itemId === mine.id)?.fix], ['noun', 'light a lantern', undefined]);
});

test('기본형: 직접 만든 말은 고친 새 말이 기억을 이어받는다. 낱말 파일과 대화의 말은 받지 않는다', () => {
  const { w, c } = kept();
  const old = cardsOf(w, 'en:lantern:mqglpdsxs')[0]!;
  save(w, ok(renameWord(w.s, 'en:lantern:mqglpdsxs', 'lanthorn', c)));
  const fresh = w.s.items.find((it) => it.lemma === 'lanthorn')!;
  assert.deepEqual([cardsOf(w, fresh.id), cardsOf(w, 'en:lantern:mqglpdsxs'), w.s.items.find((it) => it.id === 'en:lantern:mqglpdsxs')!.aliasOf, fresh.by], [[{ ...old, itemId: fresh.id }], [], fresh.id, 'user']);
  assert.deepEqual([renameWord(w.s, 'en:kettle:uw1', 'kettel', c), renameWord(w.s, 'zh:名片:o1', '名牌', c), renameWord(w.s, fresh.id, 'lanthorn', c), renameWord(w.s, 'en:none:m1', 'x', c)], [{ refused: 'file' }, { refused: 'pack' }, { refused: 'same' }, { refused: 'none' }]);
});

test('문장 제외의 이유가 복습과 뜻 떠올리기의 기록에 남고, 이유가 없으면 어색한 문장이다', () => {
  for (const why of ['answer', 'vague', undefined] as const) {
    const { w, c, k } = kept();
    assert.equal(stepOf(k.day).kind, 'review');
    const recall = startPractice(w.s, w.log, {}, c)!;
    const day = dispatch(structuredClone(k.day), { type: 'flag', at: k.day.seq, ...(why && { why }) }, c);
    const after = practiceDispatch(recall, { type: 'flag', at: recall.seq, ...(why && { why }) }, c);
    assert.deepEqual([day.changes.flags.at(-1)!.kind, after.changes.flags.at(-1)!.kind], [why ?? 'odd', why ?? 'odd']);
  }
});

test('조건 ids: 고른 말만 보인다. 다른 조건과 함께 걸리고, 빈 목록이면 아무것도 없고, 모르는 ID는 무시한다', () => {
  const { w, c } = kept();
  const ids = (f: Parameters<typeof notebook>[2]) => notebook(w.s, w.log, f, 'recent', c).rows.map((r) => r.item.id).sort();
  const all = ids({}); const some = all.slice(0, 3);
  assert.ok(all.length > 3);
  assert.deepEqual([ids({ ids: some }), ids({ ids: [...some, 'en:없음:uw1'] }), ids({ ids: [] })], [some, some, []]);
  assert.deepEqual(ids({ ids: some, lang: 'en' }), some.filter((id) => id.startsWith('en')));
});

test('조건과 정렬: 태그, 빼기, 같은 단어, 오답노트, 이름 붙인 조건. 정렬 여덟은 같은 말들을 차례만 바꾸고 무작위는 씨앗이 같으면 같다', () => {
  const { w, c } = kept();
  const ids = (f: Parameters<typeof notebook>[2], sort: Parameters<typeof notebook>[3] = 'due', seed = 0) => notebook(w.s, w.log, f, sort, c, seed).rows.map((r) => r.item.id);
  const all = ids({});
  save(w, tagItems(w.s, ['en:kettle:uw1', 'en:candle:uw1'], [' 시험전 ', '부엌'], [], c));
  save(w, tagItems(w.s, ['en:candle:uw1'], [], ['부엌'], c));
  assert.deepEqual([ids({ tags: ['부엌'] }), ids({ tags: ['시험전'] }).sort(), ids({ tags: ['none'] }).length, tagList(w.s).filter((t) => t.n).map((t) => [t.tag, t.n])], [['en:kettle:uw1'], ['en:candle:uw1', 'en:kettle:uw1'], all.length - 2, [['시험전', 2], ['부엌', 1]]]);
  assert.deepEqual(ids({ not: { tags: ['시험전'] } }).length, all.length - 2);
  assert.deepEqual(ids({ lang: 'en', not: { star: true, tags: ['부엌'] } }).filter((id) => id === 'en:kettle:uw1' || id === 'en:candle:uw1'), [], '빼기의 칸끼리는 또는');
  for (const id of ['en:ladder:uw1', 'en:ladder:uw2', 'zh-TW:雨傘:mqglpdtpk', 'zh:雨傘:uw1']) assert.ok(ids({ dup: true }).includes(id), id);
  assert.ok(duplicates(w.s, w.log, c).every((g) => g.rows.length > 1) && duplicates(w.s, w.log, c).flatMap((g) => g.rows).length === ids({ dup: true }).length);
  const wrong = new Set(w.s.cards.filter((x) => x.lastGrade === 1).map((x) => x.itemId));
  assert.ok(wrong.size > 0 && ids({ wrong: true }).every((id) => wrong.has(id)) && ids({ wrong: true }).length > 0);
  for (const sort of ['due', 'recent', 'alpha', 'added', 'missRate', 'hitRate', 'reps', 'random'] as const) assert.deepEqual(ids({}, sort, 7).sort(), [...all].sort(), sort);
  assert.deepEqual([ids({}, 'random', 7), ids({}, 'random', 7).join() !== ids({}, 'random', 8).join(), ids({}, 'random', 7).join() !== all.join()], [ids({}, 'random', 7), true, true]);
  const en = ids({ lang: 'en' }, 'alpha').map((id) => w.s.items.find((it) => it.id === id)?.lemma.toLowerCase()).filter(Boolean);
  assert.deepEqual(en, [...en].sort());
  save(w, saveFilter(w.s, ' 부엌 말 ', { tags: ['부엌'], q: '찾는 말' }, c, 'en'));
  save(w, saveFilter(w.s, '부엌 말', { tags: ['부엌'], star: true }, c, 'en'));
  const named = w.s.settings.filters!;
  assert.deepEqual([named.length, named[0]!.name, named[0]!.filter], [1, '부엌 말', { tags: ['부엌'], star: true }]);
  save(w, dropFilter(w.s, named[0]!.id, c));
  assert.deepEqual(w.s.settings.filters, []);
});

test('설정: 없으면 보통이고 무작위가 기본이다. 프리셋은 보이는 것과 하루의 양만 놓고 순서, 소리, 글자는 그대로 둔다', () => {
  const { w, c } = kept();
  assert.deepEqual([w.s.settings.prefs, prefsOf(w.s.settings).preset, prefsOf(w.s.settings).order, prefsOf(w.s.settings).show.tags], [undefined, 'normal', ORDER, true]);
  assert.deepEqual(ORDER, { review: 'mixed', practice: 'random', words: 'deck', dir: 'toKo', sentence: 'random' });
  save(w, setPrefs(w.s, { order: { review: 'urgent' }, sound: { en: 'GB' }, newPerDay: 99 }, c));
  save(w, setPreset(w.s, 'simple', c));
  const p = prefsOf(w.s.settings);
  assert.deepEqual([p.preset, p.order.review, p.order.practice, p.sound.en, p.show, p.newPerDay], ['simple', 'urgent', 'random', 'GB', { tags: false, stats: 'off', streak: false, badge: false, koFirst: false }, 20]);
  save(w, setPrefs(w.s, { newPerDay: 99 }, c));
  assert.equal(prefsOf(w.s.settings).newPerDay, 40);
});

/** 하던 플래시카드와 복습을 끝까지: 플래시카드는 모두 알았음, 복습은 누르지 않고 넘긴다. 서로의 변경을 접는다 */
function finish(x: { w: World; day: DayState; flash: FlashState; ms: number }) {
  let { day, flash } = x;
  let ms = x.ms;
  while (flashOf(flash)) {
    flash = answerFlash(flash, 3, { ms: (ms += 4000), tz: 540 });
    save(x.w, flash.changes);
    day = applyToDay(day, flash.changes);
  }
  for (let step = stepOf(day); step.kind === 'review'; step = stepOf(day)) {
    const e = step.screen.dir === 'produce' ? { type: 'produce' as const, result: 'known' as const } : { type: 'review' as const, missed: [], replayed: false };
    day = dispatch(day, { ...e, at: day.seq }, { ms: (ms += 9000), tz: 540 });
    save(x.w, day.changes);
  }
  return { day, flash };
}
const open = () => { const { k, w, c } = kept(); return { k, w, c, day: structuredClone(k.day), flash: structuredClone(k.flash) }; };
const pending = (flash: FlashState) => flash.flash.slice(flash.at).map((f) => f.itemId);
const asked = (day: DayState) => day.screens.slice(day.screenAt).flatMap((sc) => sc.targets.filter((key) => day.cards[key] && day.cards[key]!.status !== 'suspended'));

test('판과 복습이 열린 채 지우기: 그 말은 남은 장과 화면에서 빠지고, 그 뒤의 답이 그 말의 카드와 기록을 쓰지 않는다. 열린 채 되살려도 해가 없다', () => {
  const x = open();
  const id = 'en:bucket:uw1';
  const before = cardsOf(x.w, id);
  assert.ok(pending(x.flash).includes(id) && asked(x.day).includes(`${id}|read`), '하던 판과 복습에 그 말이 있다');
  const hide = hideWord(x.w.s, id, x.c);
  save(x.w, hide);
  let [flash, day] = [applyToPractice(x.flash, hide), applyToDay(x.day, hide)];
  assert.deepEqual([pending(flash).includes(id), asked(day).includes(`${id}|read`)], [false, false]);
  const back = unhideWord(x.w.s, id, x.c);
  save(x.w, back);
  [flash, day] = [applyToPractice(flash, back), applyToDay(day, back)];
  const lines = x.w.log.length;
  finish({ w: x.w, day, flash, ms: x.c.ms });
  assert.deepEqual([cardsOf(x.w, id), x.w.log.slice(lines).some((e) => e.itemId === id)], [before, false]);
});

test('판과 복습이 열린 채 합치기와 기본형 고치기: 옛 ID의 장과 화면은 빠지고, 그 뒤의 답이 옛 ID의 카드도 기록도 만들지 않는다', () => {
  const x = open();
  // 플래시카드에 남은 두 말을 합치고, 복습에 남은 낱말 파일의 말을 직접 만든 말로 합친다
  const a = ok(mergeWords(x.w.s, 'en:basket:uw1', 'en:candle:uw1', x.c));
  save(x.w, a);
  let [flash, day] = [applyToPractice(x.flash, a), applyToDay(x.day, a)];
  const b = ok(mergeWords(x.w.s, 'zh:雨傘:uw1', 'zh-TW:雨傘:mqglpdtpk', x.c));
  save(x.w, b);
  [flash, day] = [applyToPractice(flash, b), applyToDay(day, b)];
  // 복습에 남은 직접 만든 말의 기본형을 고친다
  const r = ok(renameWord(x.w.s, 'zh-TW:雨傘:mqglpdtpk', '陽傘', x.c, 'yángsǎn'));
  save(x.w, r);
  [flash, day] = [applyToPractice(flash, r), applyToDay(day, r)];
  const old = ['en:basket:uw1', 'zh:雨傘:uw1', 'zh-TW:雨傘:mqglpdtpk'];
  assert.deepEqual([pending(flash).filter((id) => old.includes(id)), asked(day).filter((key) => old.some((id) => key.startsWith(`${id}|`)))], [[], []]);
  const fresh = x.w.s.items.find((it) => it.lemma === '陽傘')!;
  const carried = cardsOf(x.w, fresh.id);
  assert.deepEqual([carried.length, carried[0]!.reps], [1, 8]);
  const lines = x.w.log.length;
  finish({ w: x.w, day, flash, ms: x.c.ms });
  assert.deepEqual([old.flatMap((id) => cardsOf(x.w, id)), x.w.log.slice(lines).filter((e) => old.includes(e.itemId)).map((e) => e.itemId)], [[], []]);
  assert.ok(cardsOf(x.w, fresh.id)[0]!.reps >= 8 && cardsOf(x.w, 'en:candle:uw1').length > 0);
});

test('엑셀의 태그: 자기 태그가 없는 말은 파일의 태그를 보이고, 처음 고칠 때 표시로 옮겨 와 그 뒤로는 표시가 선다. 비운 목록도 남아 뗀 태그가 돌아오지 않는다', () => {
  const { w, c } = kept();
  const id = 'en:candle:uw1';
  w.s.items = w.s.items.map((it) => (it.id === id ? { ...it, extra: { ...it.extra, tags: '시험전, 부엌' } } : it));
  const item = () => w.s.items.find((it) => it.id === id)!;
  const mark = () => w.s.marks.find((m) => m.itemId === id);
  const rowTags = () => notebook(w.s, w.log, {}, 'due', c).rows.find((r) => r.item.id === id)!.tags;
  const found = (tag: string) => notebook(w.s, w.log, { tags: [tag] }, 'due', c).rows.some((r) => r.item.id === id);
  const table = () => fixRows(w.s).filter((r) => r.id === id && r.field === 'tags').map((r) => [r.old, r.now]);
  // 파일의 태그가 보이고 조건에 걸리고 수에 든다. 표시에는 아직 없고 표에 나갈 것도 없다
  assert.deepEqual([tagsFor(mark(), item()), rowTags(), found('부엌'), mark()?.tags, table(), tagList(w.s).find((t) => t.tag === '부엌')?.n], [['시험전', '부엌'], ['시험전', '부엌'], true, undefined, [], 1]);
  // 처음 고칠 때 옮겨 온다
  save(w, tagItems(w.s, [id], ['회화'], ['부엌'], c));
  assert.deepEqual([mark()!.tags, rowTags(), found('부엌'), found('회화'), table()], [['시험전', '회화'], ['시험전', '회화'], false, true, [['시험전, 부엌', '시험전, 회화']]]);
  // 모두 떼어도 빈 목록이 남는다: 파일의 태그가 돌아오지 않는다
  save(w, tagItems(w.s, [id], [], ['시험전', '회화'], c));
  assert.deepEqual([mark()!.tags, rowTags(), found('시험전'), found('none'), tagList(w.s).find((t) => t.tag === '부엌'), table()], [[], undefined, false, true, undefined, [['시험전, 부엌', '']]]);
  // 파일과 같아지면 표에 나가지 않는다(차례가 달라도)
  save(w, tagItems(w.s, [id], ['부엌', '시험전'], [], c));
  assert.deepEqual([mark()!.tags, table()], [['부엌', '시험전'], []]);
  // 파일에 태그가 없는 말은 전과 같다: 비우면 칸이 없어진다
  save(w, tagItems(w.s, ['en:kettle:uw1'], ['부엌'], [], c));
  save(w, tagItems(w.s, ['en:kettle:uw1'], [], ['부엌'], c));
  assert.equal(w.s.marks.find((m) => m.itemId === 'en:kettle:uw1')!.tags, undefined);
});

test('프리셋이 놓은 연습의 종류는 그 프리셋의 오늘의 목록이다: 앞 버전에서 [모두]를 누른 설정에도 새 종류가 보인다. 하나라도 바꾼 목록은 그대로다', () => {
  // 내보낸 0.12.0과 0.13.0이 저장한 설정 그대로(두 기록 모두 '모두'를 눌렀다)
  for (const version of ['0.12.0', '0.13.0']) {
    const settings = recorded(version).stores.settings!.rows.find((r) => (r as { name: string }).name === 'main') as unknown as Snapshot['settings'];
    const old = settings.prefs!.practice!.kinds;
    assert.deepEqual([settings.prefs!.preset, old.length], ['all', 11]);
    const kindsOf = (kinds: QuizKind[], more: object = {}) => prefsOf({ ...settings, prefs: { ...settings.prefs!, practice: { ...settings.prefs!.practice!, kinds, ...more } } }).practice.kinds;
    assert.deepEqual(kindsOf(old), PRESETS.all.practice.kinds, version);
    assert.deepEqual(kindsOf([...old].reverse()), PRESETS.all.practice.kinds, '차례는 상관없다');
    for (const less of [old.slice(1), old.filter((k) => k !== 'dictate'), [...old, 'write' as const]]) assert.deepEqual(kindsOf(less), less, '바꾼 목록');
    // 다른 칸은 건드리지 않는다
    const now = prefsOf(settings);
    assert.deepEqual({ ...now, practice: { ...now.practice, kinds: old } }, settings.prefs!.show.koFirst === undefined ? { ...settings.prefs, show: { ...settings.prefs!.show, koFirst: false } } : settings.prefs);
  }
  // 지금 버전에서 새 종류 둘을 끈 것은 옛 목록과 같아져도 사용자가 정한 것이다. 프리셋을 다시 누르거나 처음으로 돌리면 오늘의 목록이다
  const { w, c } = kept();
  save(w, setPreset(w.s, 'all', c));
  const eleven = PRESETS.all.practice.kinds.filter((k) => k !== 'write' && k !== 'collocType');
  save(w, setPrefs(w.s, { practice: { kinds: eleven } }, c));
  assert.deepEqual(prefsOf(w.s.settings).practice.kinds, eleven);
  save(w, setPrefs(w.s, { practice: { hint: false } }, c));
  assert.deepEqual(prefsOf(w.s.settings).practice.kinds, eleven, '다른 칸을 바꾸어도');
  save(w, setPrefs(w.s, { practice: PRESETS.all.practice }, c));
  assert.deepEqual([prefsOf(w.s.settings).practice, w.s.settings.prefs!.practice], [PRESETS.all.practice, PRESETS.all.practice]);
  // 표의 목록은 어느 것도 오늘의 것과 같지 않다: 바꾸면 전의 목록을 표에 남긴다
  for (const [preset, lists] of Object.entries(KINDS_BEFORE)) for (const list of lists) assert.notDeepEqual([...list].sort(), [...PRESETS[preset as Preset].practice.kinds].sort());
});
