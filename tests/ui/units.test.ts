// 화면이 쓰는 계산: 조각 나누기, 날짜와 이름, 필터의 이름표, 변경을 사본에 넣기.
import assert from 'node:assert/strict';
import test from 'node:test';
import { builtinPacks } from '../../src/content/index.ts';
import { dayOfYmd, lineSentence } from '../../src/engine/index.ts';
import { applyChanges } from '../../src/ui/changes.ts';
import { chipsOf, isPlain, sameFilter, tidy, toggle } from '../../src/ui/filters.ts';
import { courseName, dateText, dayText, examName, weekdayText } from '../../src/ui/format.ts';
import { findRanges, groupsOf, piecesOf } from '../../src/ui/parts/pieces.ts';
import { ace, runDay, save, world, type World } from '../engine/helpers.ts';
import { newDevice, openApp, sorted } from '../store/device.ts';

const day = (n: number) => dayOfYmd(n);

test('날짜와 이름', () => {
  assert.equal(dateText(day(20261224)), '12.24.');
  assert.equal(dateText(day(20270107)), '1.7.');
  assert.equal(weekdayText(day(20261224)), '목요일');
  assert.deepEqual([0, 1, 2].map((n) => dayText(day(20261224) + n, day(20261224))), ['오늘', '내일', '12.26.']);
  assert.equal(courseName('zh-TW.dialogue'), '중국어 대화');
  assert.equal(courseName('en.reading'), '영어 읽기');
  assert.deepEqual(['tocfl:L1', 'hsk:3', 'cefr:B1', 'none'].map(examName), ['TOCFL 入門', 'HSK 3', 'CEFR B1', '미지정']);
});

test('조각을 이으면 문장이 되고, 문장 부호는 앞 조각에 붙는다', () => {
  for (const pack of builtinPacks) {
    for (const line of pack.lines) {
      const s = lineSentence(pack, line);
      const pieces = piecesOf(s);
      assert.equal(pieces.map((p) => p.head + p.text + p.tail).join(''), line.text);
      assert.ok(pieces.every((p) => line.text.slice(p.from, p.to) === p.text && p.read !== ''), line.text);
    }
  }
  const [first] = piecesOf({ lang: 'zh-TW', text: '「好」。', seg: ['「', '好', '」', '。'], read: ['', 'hǎo', '', ''] });
  assert.deepEqual([first!.head, first!.text, first!.tail], ['「', '好', '」。']);
  assert.deepEqual(piecesOf({ lang: 'en', text: 'Take it, please.' }).map((p) => p.text + p.tail), ['Take', 'it,', 'please.']);
});

test('겹치는 표현은 긴 것으로 묶고, 떨어진 문형은 따로 묶는다', () => {
  const pieces = piecesOf({ lang: 'zh-TW', text: '大杯，謝謝。多少錢？', seg: ['大', '杯', '，', '謝謝', '。', '多少', '錢', '？'], read: ['dà', 'bēi', '', 'xièxie', '', 'duōshǎo', 'qián', ''] });
  const groups = groupsOf(pieces, [{ key: '多少', ranges: [[6, 8]], state: 'due' }, { key: '多少錢', ranges: [[6, 9]], state: 'due' }]);
  assert.deepEqual(groups.map((g) => [g.mark?.key ?? null, g.pieces.map((p) => p.text).join('')]), [[null, '大'], [null, '杯'], [null, '謝謝'], ['多少錢', '多少錢']]);
  assert.deepEqual(findRanges('要咖啡還是茶？', '…還是…？'), [[3, 5], [6, 7]]);
  assert.deepEqual(findRanges('我要去火車站。', '我要去…'), [[0, 3]]);
});

test('필터의 이름표를 지우면 그것만 꺼진다', () => {
  const facets = { packs: [{ id: 'p1', title: '買飲料', n: 21 }], levels: [1], exams: ['none'], courses: ['zh-TW.dialogue'] };
  const f = toggle(toggle({ star: true }, 'kind', 'pattern'), 'packs', 'p1');
  const chips = chipsOf(f, facets);
  assert.deepEqual(chips.map((c) => c.label), ['문형', '買飲料', '북마크']);
  assert.deepEqual(chips[0]!.without, { star: true, packs: ['p1'] });
  assert.deepEqual(toggle(f, 'kind', 'pattern'), { star: true, packs: ['p1'] });
  assert.deepEqual(tidy({ status: [], q: '', star: false }), {});
  assert.ok(isPlain({ q: 'haishi' }) && !isPlain({ noted: true }));
  assert.ok(sameFilter({ star: true, kind: ['word'] }, { kind: ['word'], star: true, status: [] }));
});

test('화면의 사본에 넣은 변경은 저장소에 넣고 다시 읽은 것과 같다', async () => {
  const store = openApp(newDevice());
  const { snapshot } = await store.loadSnapshot();
  let mine = snapshot;
  const w: World = { ...world(snapshot.packs), s: structuredClone(snapshot) };
  w.s.settings = { courses: ['zh-TW.dialogue'], minutes: 20, levels: {} };
  await store.saveSettings(w.s.settings);
  mine = { ...mine, settings: w.s.settings };
  // runDay가 저장하는 것과 같은 변경을 하나씩 가로챈다.
  for (let n = 0; n < 4; n++) {
    const before = structuredClone(w.s);
    const { d } = runDay(w, day(20261220) + n, ace);
    const changes = {
      cards: w.s.cards, removedCards: before.cards.filter((c) => !w.s.cards.some((x) => x.itemId === c.itemId && x.dir === c.dir)).map(({ itemId, dir }) => ({ itemId, dir })),
      progress: w.s.progress, day: d.record, log: [], flags: w.s.flags, marks: w.s.marks, settings: w.s.settings,
    };
    mine = applyChanges(mine, changes);
    await store.saveChanges(changes);
    save(w, changes);
  }
  assert.deepEqual(sorted(mine), sorted((await store.loadSnapshot()).snapshot));
});
