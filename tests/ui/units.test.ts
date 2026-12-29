// 화면이 쓰는 계산: 조각 나누기, 날짜와 이름, 필터의 이름표, 변경을 사본에 넣기.
import assert from 'node:assert/strict';
import test from 'node:test';
import { builtinPacks } from '../../src/content/index.ts';
import { askLater, unflag, drillOf, parseWords, unknownWords, planText, adopt, checkOf, dayOfYmd, deckStatus, fixEntry, fixRows, homeSummary, type Item, type LibEntry, type Pack, type Variant, lineSentence, makeDeck, markItem, practiceStep, type PracticeState, removeDeck, setDeck, stepOf, wordsDeck, type Clock, type LibFile, type LogEntry, type Snapshot, type Upload } from '../../src/engine/index.ts';
import { createApp, isDrill, isUnderway, todayIn, type View } from '../../src/ui/app.ts';
import { applyChanges, NO_CHANGES } from '../../src/ui/changes.ts';
import { groupsOf as attrGroups, partsOf, registerParts } from '../../src/ui/attrs.ts';
import { presetsOf, queryLabel, queryText, sortsOf } from '../../src/ui/decks.ts';
import { chipsOf, isPlain, sameFilter, stateOf, tidy, turn, type Atom } from '../../src/ui/filters.ts';
import { courseName, dateText, dayOfIso, dayText, examName, farText, isoOf, itemLang, posName, titleTag, weekdayText } from '../../src/ui/format.ts';
import { groupPacks, previewOf } from '../../src/ui/imports.ts';
import { findRanges, groupsOf, piecesOf } from '../../src/ui/parts/pieces.ts';
import { lastRead, markedPieces, openingOf, readMinutes } from '../../src/ui/reading.ts';
import type { FeedFile, FeedState } from '../../src/engine/feedTypes.ts';
import { StoreError, type Received } from '../../src/store/index.ts';
import { checkStep, checkText, iosVersion, type SoundAsk, type SoundTry } from '../../src/ui/sound.ts';
import { fixChanges, hasFix, isOut, placesOf, sentenceAt, withItemRead, withPiece, withWord, wordOf, type Draft } from '../../src/ui/fix.ts';
import { addedIn, backForAnswer, clearChoice, countPicks, formsOf, groupOf, groupsIn, keepWordDraft, leaveForAnswer, picksOf, takeEntry, textOf, togglePick, wordDraft } from '../../src/ui/words.ts';
import type { Card, WordChoice, WordHit } from '../../src/engine/index.ts';
import { plainOf, retyped, syllables, withTone, type Tone } from '../../src/lang/pinyin.ts';
import { createReceiver, keyProblem, NOT_RECEIVED, type ReceiveState, rowsOf, tokenUrl } from '../../src/ui/receive.ts';
import { ace, runDay, save, world, type World } from '../engine/helpers.ts';
import { everything, failAt, newDevice, openApp, plain, sorted } from '../store/device.ts';
import { entry, file, manyEntries } from '../store/lib.ts';
import { workbook } from '../store/xlsx.ts';

const day = (n: number) => dayOfYmd(n);

/** 바쁜 컴퓨터에서도 통과하도록, 정한 시간이 아니라 될 때까지 기다린다 */
async function until(isTrue: () => boolean): Promise<void> {
  for (const end = Date.now() + 5000; !isTrue(); await new Promise((done) => { setTimeout(done, 5); })) assert.ok(Date.now() < end, '5초 안에 되지 않음');
}

test('날짜와 이름', () => {
  assert.equal(dateText(day(20261224)), '12.24.');
  assert.equal(dateText(day(20270107)), '1.7.');
  assert.equal(weekdayText(day(20261224)), '목요일');
  assert.deepEqual([0, 1, 2].map((n) => dayText(day(20261224) + n, day(20261224))), ['오늘', '내일', '12.26.']);
  assert.deepEqual([farText(day(20270301), day(20261224)), farText(day(20280301), day(20261224))], ['3.1.', '2028.3.1.'], '반년보다 멀면 연도까지');
  assert.equal(courseName('zh-TW.dialogue'), '중국어 대화');
  assert.equal(courseName('en.reading'), '영어 읽기');
  assert.deepEqual(['tocfl:L1', 'hsk:3', 'cefr:B1', 'none'].map(examName), ['TOCFL 入門', 'HSK 3', 'CEFR B1', '미지정']);
});

test('제목과 항목의 언어: 한자가 있으면 중국어, 한글 없이 로마자면 영어, 나머지는 정하지 않는다', () => {
  assert.deepEqual(['買飲料', 'A Quiet Harbour', 'BBC 기사', '2026.12.24.', '좋은 아침 早安'].map(titleTag), ['zh-Hant-TW', 'en', undefined, undefined, 'zh-Hant-TW']);
  assert.deepEqual([{ id: 'en:harbour:uw1', lang: 'en' as const }, { id: 'en:give up:d1' }, { id: 'zh:你:o1' }].map(itemLang), ['en', 'en', 'zh-TW']);
});

test('읽는 글의 줄: 조각을 이으면 그 줄이고, 떨어진 표현과 겹친 표시와 덩어리에서도 맞다', () => {
  const text = 'He put it off until spring.';
  const marks = [{ key: 'a', r: [[3, 6], [10, 13]] as [number, number][], look: 'found' as const }, { key: 'b', r: [[3, 6]] as [number, number][], look: 'picked' as const }];
  const list = markedPieces(text, marks, [[10, 13]]);
  assert.equal(list.map((p) => p.text).join(''), text);
  assert.deepEqual(list.filter((p) => p.look).map((p) => [p.text, p.look, p.key, p.isOpen]), [['put', 'picked', 'b', false], ['off', 'found', 'a', true]]);
  assert.deepEqual(markedPieces(text, marks, [], 7, 19).map((p) => p.text), ['it ', 'off', ' until']);
  assert.deepEqual(markedPieces(text, []).map((p) => p.text), [text]);
});

test('자료의 열쇠: 저장소 하나로 좁힐 수 있는 종류만 받고, 만드는 화면은 저장소만 빼고 채워져 열린다', () => {
  assert.deepEqual([' github_pat_11ABC\n', 'ghp_abc', 'gho_abc', 'https://github.com', ''].map(keyProblem), [null, 'wide', 'wide', 'other', 'other']);
  const at = (minute: number) => new URL(tokenUrl({ repo: 'someone/some-data', dir: 'for-app' }, new Date(2026, 11, 24, 9, minute))).searchParams;
  assert.deepEqual(Object.fromEntries(at(5)), { name: 'CEMS 2026-12-24 0905', description: 'Only select repositories → some-data / Generate token / 나온 글자 복사', expires_in: '365', contents: 'read' });
  assert.notEqual(at(5).get('name'), at(6).get('name'), '같은 이름의 열쇠는 만들 수 없다');
});

test('자료의 줄은 목록 파일의 차례로, 거기에 없는 파일은 뒤에 나온다', () => {
  const files = ['a.lib.json', 'b.packs.json', 'c.cemslib'].map((name) => ({ name, path: `for-app/${name}`, size: 1, sha: name }));
  const row = (name: string) => ({ name, kind: 'lib' as const, lang: 'en' as const, title: name, count: 1, madeAt: '2026-12-24' });
  assert.deepEqual(rowsOf({ got: {}, files, index: { format: 'cems-feed-1', madeAt: '', files: [row('c.cemslib'), row('b.packs.json'), row('없는 것.cemslib')] } }).map((r) => r.file.name), ['c.cemslib', 'b.packs.json', 'a.lib.json']);
  assert.deepEqual([rowsOf(undefined), rowsOf({ got: {} })], [[], []]);
});

test('제목 없는 글의 이름: 첫 문장을 단어 사이에서 줄인다', () => {
  assert.equal(openingOf('The boats came in.'), 'The boats came in');
  assert.equal(openingOf('The ferry had been out of service since March, and most people gave up waiting.'), 'The ferry had been out of service since March…');
  assert.equal(openingOf(`https://example.com/${'a'.repeat(80)} is gone.`), `https://example.com/${'a'.repeat(28)}…`);
  assert.equal(openingOf(''), '');
});

test('여기까지 읽음: 기준선 위에서 끝난 마지막 문단', () => {
  const paras = [{ para: 2, bottom: -200 }, { para: 3, bottom: 300 }, { para: 4, bottom: 900 }];
  assert.deepEqual([lastRead(paras, 500), lastRead(paras, -900), lastRead([], 500), readMinutes(412), readMinutes(20, 180)], [3, 2, 1, 3, 1]);
});

test('넣은 대화가 많으면 권마다 모으고, 문제가 있는 것만 하나씩 앞에 둔다', () => {
  const packs = Array.from({ length: 9 }, (_, i) => ({ ...builtinPacks[0]!, id: `zh.d.t-${i}`, title: `題${i}`, source: { type: 'textbook' as const, name: `책 ${i < 6 ? 1 : 2}권 ${1 + (i % 6)}과`, private: true } }));
  const reports = packs.map((p, i) => ({ id: p.id, title: p.title, result: i === 8 ? 'failed' as const : 'added' as const, errors: [] }));
  const { bad, groups } = groupPacks(reports, packs);
  assert.deepEqual(bad.map((r) => r.title), ['題8']);
  assert.deepEqual(groups.map((g) => [g.name, g.lessons, g.list.length]), [['책 1권', '1~6과', 6], ['책 2권', '1~2과', 2]]);
  assert.deepEqual(groupPacks([{ id: 'x', title: '題', result: 'same', errors: [] }], []).groups.map((g) => [g.name, g.lessons]), [['대화', null]]);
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
  // 영어의 틈은 원문에 빈칸이 있는 곳에만 난다. 여는 따옴표와 돈 표시는 뒤의 단어에 붙는다
  const spaced = (text: string) => piecesOf({ lang: 'en', text }).map((p) => p.head + p.text + p.tail);
  for (const text of [
    'We met at 10:30 p.m. and/or 3.5 hours later.', 'She said "yes" and paid $5.50 (in cash).', "It's 1,000 miles, he wrote to a.b@example.com today.",
    'The page https://example.com/a/b?c=one is gone.', '"Stop," he said.', "He called it 'odd'; we called it \"fine\".", 'About #3 & the U.S. team - a well-known one.',
  ]) assert.equal(spaced(text).join(' ').replaceAll('\u00a0', ' '), text);
  assert.deepEqual(spaced('Rain — heavy rain & wind.'), ['Rain\u00a0—', 'heavy', 'rain\u00a0&', 'wind.'], '홀로 선 부호는 앞 단어와 한 줄에 남는다');
  assert.deepEqual(spaced('He waited—not long—for it.'), ['He', 'waited—', 'not', 'long—', 'for', 'it.']);
  const marked = groupsOf(piecesOf({ lang: 'en', text: 'He said "give up" to me.' }), [{ key: 'k', ranges: [[9, 16]], state: 'key' }]).find((g) => g.mark)!;
  assert.deepEqual([marked.pieces[0]!.head, marked.pieces.map((p) => p.text), marked.pieces.at(-1)!.tail], ['"', ['give', 'up'], '"']);
});

test('나누어 적지 않은 중국어 문장은 기기의 사전으로 나누고, 표시할 자리에서는 늘 끊는다', () => {
  const text = '外面下雨，你帶雨傘了嗎？';
  for (const cut of [[6, 7], [7, 9], [2, 4]] as [number, number][]) {
    const pieces = piecesOf({ lang: 'zh-TW', text }, [cut]);
    assert.equal(pieces.map((p) => p.head + p.text + p.tail).join(''), text);
    assert.ok(pieces.some((p) => p.from === cut[0] && p.to === cut[1]), text.slice(...cut));
    const marked = groupsOf(pieces, [{ key: 'k', ranges: [cut], state: 'key' }]).filter((g) => g.mark);
    assert.deepEqual(marked.map((g) => g.pieces.map((p) => p.text).join('')), [text.slice(...cut)]);
  }
});

test('겹치는 표현은 긴 것으로 묶고, 떨어진 문형은 따로 묶는다', () => {
  const pieces = piecesOf({ lang: 'zh-TW', text: '大杯，謝謝。多少錢？', seg: ['大', '杯', '，', '謝謝', '。', '多少', '錢', '？'], read: ['dà', 'bēi', '', 'xièxie', '', 'duōshǎo', 'qián', ''] });
  const groups = groupsOf(pieces, [{ key: '多少', ranges: [[6, 8]], state: 'due' }, { key: '多少錢', ranges: [[6, 9]], state: 'due' }]);
  assert.deepEqual(groups.map((g) => [g.mark?.key ?? null, g.pieces.map((p) => p.text).join('')]), [[null, '大'], [null, '杯'], [null, '謝謝'], ['多少錢', '多少錢']]);
  assert.deepEqual(findRanges('要咖啡還是茶？', '…還是…？'), [[3, 5], [6, 7]]);
  assert.deepEqual(findRanges('我要去火車站。', '我要去…'), [[0, 3]]);
});

test('필터: 값마다 포함, 뺌, 해제로 돌고, 이름표를 지우면 그것만 꺼진다', () => {
  const facets = { packs: [{ id: 'p1', title: '買飲料', n: 21 }], levels: [1], exams: ['none'], courses: ['zh-TW.dialogue'] };
  const f = turn(turn({ star: true }, { key: 'kind', v: 'pattern' }), { key: 'packs', v: 'p1' });
  const chips = chipsOf(f, facets);
  assert.deepEqual(chips.map((c) => c.label), ['문형', '買飲料', '북마크']);
  assert.deepEqual(chips[0]!.without, { star: true, packs: ['p1'] });
  // 두 번째 누름은 뺀다, 세 번째는 끈다
  const old: Atom = { key: 'attrs', name: 'currency', v: '옛말' };
  const out = turn(turn({}, old), old);
  assert.deepEqual([out, stateOf(out, old), turn(out, old)], [{ not: { attrs: { currency: ['옛말'] } } }, 'out', {}]);
  assert.deepEqual(chipsOf(turn(out, { key: 'tags', v: 'none' }), facets).map((c) => [c.label, c.isOut, c.without]), [['태그 없음', false, out], ['옛말', true, { tags: ['none'] }]]);
  assert.deepEqual([turn({ added: 'today' }, { key: 'added', v: '7' }), turn(turn({}, { key: 'star' }), { key: 'star' })], [{ added: '7' }, { not: { star: true } }], '하나만 켜는 것은 바뀐다');
  assert.deepEqual(turn(turn({}, { key: 'off' }), { key: 'off' }), {}, '숨긴 말은 뺄 것이 없다');
  assert.deepEqual(tidy({ status: [], q: '', star: false, not: { tags: [] } }), {});
  assert.ok(isPlain({ q: 'haishi' }) && !isPlain({ noted: true }) && !isPlain(out));
  assert.ok(sameFilter({ star: true, kind: ['word'], attrs: { cefr: ['A1', 'B1'] } }, { attrs: { cefr: ['B1', 'A1'] }, kind: ['word'], star: true, status: [] }));
});

const UPLOAD: Upload = {
  id: 'lib:en:x', name: '영어 단어 자료', bytes: 1, sha256: '', at: 1, lang: 'en', sheets: [],
  attrs: { priority: { label: '우선순위', values: ['P1', 'P2'], src: '빈도' }, cefr: { label: 'CEFR', values: ['A1', 'A2', 'B1'], src: '공개 목록' }, register: { label: '격식', values: ['격식', '중립'] } },
};

test('속성: 그룹의 순서와 값의 순서, 추정과 출처, 답 화면에는 중립이 아닌 격식만', () => {
  const n = { all: 1, sure: 1 };
  const many = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`v${i}`, n]));
  const groups = attrGroups({ register: { 중립: n, 격식: n }, cefr: { B1: n, A2: n }, kind: { word: n, expr: n }, sheet: { word: n, phrasalverb: n, idiom: n }, topic: many }, [UPLOAD]);
  assert.deepEqual(groups.map((g) => [g.label, g.values.map((v) => v.label)]), [['종류', ['단어', '표현']], ['표현 종류', ['숙어', '구동사']], ['CEFR', ['A2', 'B1']], ['격식', ['격식', '중립']]], '값이 13종인 속성은 뺀다');
  assert.deepEqual(attrGroups({ topic: { 일상: n }, register: { 중립: n }, medium: { 글: n }, cefr: { B1: n } }, [UPLOAD]).map((g) => g.name), ['cefr', 'medium', 'register', 'topic'], '추정뿐인 격식과 주제는 모르는 속성보다도 뒤다');
  assert.deepEqual(attrGroups({ kind: { word: n } }, [UPLOAD], { kind: ['word'], sheet: ['idiom'], cefr: ['B1'] }).map((g) => [g.name, g.values.map((v) => [v.v, v.all])]), [['sheet', [['idiom', 0]]], ['cefr', [['B1', 0]]]], '켠 값은 맞는 것이 없어도 끌 수 있게 남는다');
  const attrs = { cefr: { v: 'B1', by: 'source' as const }, priority: { v: 'P1', by: 'calc' as const }, register: { v: '격식', by: 'guess' as const }, list: { v: '가|나', by: 'source' as const } };
  assert.deepEqual(partsOf(attrs, [UPLOAD]).map((p) => [p.text, p.isGuess]), [['P1', false], ['CEFR B1', false], ['가', false], ['나', false], ['격식', true]]);
  assert.deepEqual(partsOf(attrs, [UPLOAD]).slice(0, 2).map((p) => p.from), ['우선순위 · 계산값 · 빈도', 'CEFR · 공개 목록']);
  assert.deepEqual([registerParts(attrs).length, registerParts({ register: { v: '중립', by: 'guess' } }).length], [1, 0]);
  assert.deepEqual([posName({ pos: '성어', kind: 'expr' }), posName({ pos: 'noun', kind: 'word' }), posName({ pos: 'V', kind: 'word' })], ['성어', '단어', '동사']);
});

test('새 덱의 제안: 영어는 표현, 중국어는 자주 쓰는 단어가 먼저다', () => {
  const n = { all: 1, sure: 1 };
  const counts = { kind: { word: n, expr: n }, priority: { P2: n, P1: n }, list: { 시험: n }, tocfl: { L1: n, N1: n } };
  const en = presetsOf('en', counts, [UPLOAD]);
  assert.deepEqual(en.map((p) => p.label), ['표현', '자주 쓰는 단어', '시험', '전체']);
  assert.deepEqual(en[1]!.query, { kind: ['word'], attrs: { priority: ['P1'] } });
  assert.deepEqual(presetsOf('zh-TW', counts, [UPLOAD]).map((p) => p.label), ['자주 쓰는 단어', 'TOCFL 단어', '표현', '시험', '전체']);
  assert.deepEqual(presetsOf('en', { kind: { word: n } }, []).map((p) => [p.label, p.sort]), [['전체', ['file']]], '속성이 없는 자료');
  // 조건을 바꾼 덱의 이름도 담은 것에서 나온다
  for (const [query, label] of [
    [{ kind: ['expr'], attrs: { cefr: ['B2'] } }, '표현'], [{ kind: ['expr'], sheet: ['idiom', 'phrasalverb'] }, '숙어·구동사'], [{ attrs: { list: ['시험'], cefr: ['B2'] } }, '시험'],
    [{ kind: ['word'], attrs: { priority: ['P2'] } }, '단어'], [{ attrs: { tocfl: ['L1'] } }, 'TOCFL 단어'], [{ kind: ['word', 'expr'] }, '단어'], [{}, '단어'],
  ] as const) assert.equal(queryLabel(query as Parameters<typeof queryLabel>[0], [UPLOAD]), label);
  assert.deepEqual(sortsOf('en', { ...counts, cefr: { A1: n } }, ['file']).map((s) => s.label), ['우선순위순', 'CEFR순', '파일순', '무작위']);
  assert.equal(queryText({ query: { lang: 'en', kind: ['expr'], attrs: { cefr: ['A2', 'B1'] }, sure: true }, sort: ['file'] }, [UPLOAD]), '표현 · CEFR A2, CEFR B1 · 확인된 값만 · 파일순');
  assert.equal(queryText({ query: { lang: 'en', attrs: { cefr: ['A1', 'A2', 'B1'] } }, sort: ['cefr'] }, [UPLOAD]), 'CEFR 전체 · CEFR순');
});

test('속성 필터: 마지막 값을 끄면 확인된 값만도 꺼진다. 날짜 칸의 값은 학습일과 오간다', () => {
  const [b1, plain]: Atom[] = [{ key: 'attrs', name: 'cefr', v: 'B1' }, { key: 'attrs', name: 'register', v: 'none' }];
  const f = turn({ attrs: {}, sure: true }, b1!);
  assert.deepEqual(f, { attrs: { cefr: ['B1'] }, sure: true });
  assert.deepEqual(turn(f, b1!), { not: { attrs: { cefr: ['B1'] }, sure: true }, sure: true }, '뺄 때도 확인된 값만 본다');
  assert.deepEqual(turn(turn(f, b1!), b1!), {});
  const facets = { packs: [], levels: [], exams: [], courses: [] };
  assert.deepEqual(chipsOf(turn(f, plain!), facets, [UPLOAD]).map((c) => c.label), ['CEFR B1', '격식 미지정', '확인된 값만']);
  for (const n of [20261224, 20270101, 20280229]) assert.equal(dayOfIso(isoOf(day(n))), day(n));
  assert.equal(isoOf(day(20270107)), '2027-01-07');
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

test('덱과, 자료실에서 올라온 단어도 저장소와 사본이 같다', async () => {
  const store = openApp(newDevice());
  let mine = (await store.loadSnapshot()).snapshot;
  const c = { ms: Date.parse('2026-12-24T12:00:00+09:00'), tz: 540 };
  const e = { ...entry('lantern'), upload: 'u', n: 0 };
  for (const make of [
    (s: Snapshot) => makeDeck(s, { name: '하나', kind: 'words', on: true, query: { lang: 'en' }, sort: ['file'] }, c),
    (s: Snapshot) => makeDeck(s, { name: '둘', kind: 'words', on: true, query: { lang: 'en', kind: ['expr'] }, sort: ['file'] }, { ...c, ms: c.ms + 1 }),
    (s: Snapshot) => adopt(s, e, c),
    (s: Snapshot) => makeDeck(s, { name: '셋', kind: 'words', on: false, query: { lang: 'en' }, sort: ['file'] }, { ...c, ms: c.ms + 2 }),
    (s: Snapshot) => removeDeck(s, s.decks!.find((d) => d.name === '셋')!.id),
  ]) {
    const changes = make(mine);
    mine = applyChanges(mine, changes);
    await store.saveChanges(changes);
  }
  assert.deepEqual(sorted(mine), sorted((await store.loadSnapshot()).snapshot));
  assert.deepEqual(mine.decks?.map((d) => [d.name, d.on]), [['하나', false], ['둘', true]]);
  assert.ok(mine.items.some((it) => it.id === e.id) && mine.variants.some((v) => v.item === e.id));
});

/** 화면 없이 앱의 상태만. 저장소는 메모리에 있다 */
async function openState(courses: string[] = []) {
  const store = openApp(newDevice());
  const app = createApp(store);
  await app.load();
  app.saveSettings({ courses, minutes: 20, levels: {} });
  await store.loadSnapshot();
  return app;
}

test('하루 도중에 고친 자료를 가져오면 남은 확인 단어와 복습의 뜻이 새 것이 된다. 쓸 예문이 없어진 단어는 있던 것을 쓴다', async () => {
  const app = await openState();
  const words = (ko: string, edit: (e: ReturnType<typeof entry>) => object = () => ({})) => file(['harbour', 'ladder', 'orchard', 'lantern'].map((lemma) => { const e = entry(lemma, { ko: `${lemma} ${ko}` }); return { ...e, ...edit(e) }; }));
  await app.importLib(words('틀린 뜻'), 1, 'a');
  await app.changeDecks((s, c) => makeDeck(s, { name: '덱', kind: 'words', on: true, query: { lang: 'en' }, sort: ['file'] }, c));
  app.openDay();
  app.move(app.get().day!.seq, { type: 'check', known: false });
  await app.importLib(words('고친 뜻', (e) => (e.lemma === 'orchard' ? { ex: [], tags: e.tags.filter((t) => t !== 'use:deck') } : {})), 1, 'b');
  const { day } = app.get();
  assert.deepEqual([day!.check!.at, day!.seq, checkOf(day!)!.item.ko], [1, 1, 'ladder 고친 뜻']);
  assert.equal(day!.items['en:harbour:uw1']!.ko, 'harbour 고친 뜻');
  for (let i = 0; i < 3; i++) app.move(app.get().day!.seq, { type: 'check', known: true });
  assert.deepEqual(app.get().snapshot.items.filter((it) => it.by === 'library').map((it) => it.ko).sort(), ['harbour 고친 뜻', 'ladder 고친 뜻', 'lantern 고친 뜻', 'orchard 틀린 뜻']);
});

/** 저장소를 다 읽은 순간에 할 일 하나를 끼운다: 화면이 답을 기다리는 동안의 누름 */
function openMidway(idb = newDevice()) {
  const store = openApp(idb);
  let work: (() => void) | null = null;
  const after = async <T>(reading: Promise<T>): Promise<T> => {
    const value = await reading;
    const now = work;
    work = null;
    now?.();
    return value;
  };
  const library = { ...store.library, entries: (...a: Parameters<typeof store.library.entries>) => after(store.library.entries(...a)) };
  const app = createApp({ ...store, library, loadSnapshot: () => after(store.loadSnapshot()) });
  /** 화면에 있는 것이 저장된 것과 같다 */
  const same = async () => {
    await store.recentLog(1, app.get().now);
    await store.loadSnapshot(); // 앞의 저장이 끝난 후
    const { loaded, log } = await everything(idb);
    const { feed: _feed, status: _status, ...snapshot } = app.get().snapshot;
    assert.deepEqual(plain({ snapshot: sorted(snapshot as Snapshot), day: app.get().day, practice: app.get().practice }), loaded);
    return log as LogEntry[];
  };
  return { app, store, idb, same, midway: (run: () => void) => { work = run; }, isDone: () => work === null };
}
const WORD_DECK = (s: Snapshot, c: Clock) => makeDeck(s, { name: '덱', kind: 'words', on: true, query: { lang: 'en' }, sort: ['file'] }, c);

test('자료를 다시 읽는 동안의 답과 표시는 화면과 기록에 그대로 남는다: 가져오기, 삭제, 대화 넣기, 받기', async () => {
  const { app, store, midway, isDone, same } = openMidway();
  await app.load();
  app.saveSettings({ courses: [], minutes: 20, levels: {} });
  await app.importLib(file(manyEntries(40)), 1, 'a');
  await app.changeDecks(WORD_DECK);
  app.openDay();
  const answer = () => { app.move(app.get().day!.seq, { type: 'check', known: false }); };
  const more = file(manyEntries(3), { name: '둘째 자료' });
  const pack = JSON.stringify({ ...builtinPacks[0]!, id: 'zh.d.made-up-9', source: { type: 'textbook', name: '시험 책', private: true } });
  const works: [string, () => Promise<unknown>][] = [
    ['가져오기', () => app.importLib(more, 1, 'b')], ['삭제', () => app.removeUpload(`lib:en:${more.name}`)], ['대화 넣기', () => app.importPacks(pack)],
  ];
  for (const [name, work] of works) {
    const { seq, check } = app.get().day!;
    midway(answer);
    await work();
    assert.ok(isDone(), name);
    assert.deepEqual([app.get().day!.seq, app.get().day!.check!.at], [seq + 1, check!.at + 1], `${name}: 답이 되돌아가지 않는다`);
    await same();
  }
  // 답이 아닌 것도: 북마크, 하루 시간
  const id = app.get().snapshot.items.find((it) => it.by === 'library')!.id;
  midway(() => { app.outside((s, c) => markItem(s, id, { star: true }, c)); app.saveSettings({ minutes: 30 }); });
  await app.importLib(more, 1, 'b');
  assert.deepEqual([app.get().snapshot.marks.map((m) => m.star), app.get().snapshot.settings.minutes], [[true], 30]);
  assert.equal((await same()).length, (await store.logSince(0)).length);
});

test('표현장의 변경은 받지 않으면 null이고, 받은 것은 정말 저장된 뒤에 true다. 다른 창이 먼저 저장했으면 false다', async () => {
  const { app, idb, store, midway, isDone } = openMidway();
  await app.load();
  app.saveSettings({ courses: [], minutes: 20, levels: {} });
  const ask = (word: string) => app.outside((s) => askLater(s, [{ lang: 'en', word }], true));
  const words = () => unknownWords(app.get().snapshot).map((l) => l.word);
  assert.equal(await ask('one'), true);
  const other = createApp(openApp(idb));
  await other.load();
  assert.equal(await other.outside((s) => askLater(s, [{ lang: 'en', word: 'two' }], true)), true);
  let busy: unknown;
  midway(() => { busy = ask('four'); });
  assert.equal(await ask('three'), false, '다른 창이 먼저 저장함');
  await until(isDone);
  await new Promise((done) => { setTimeout(done, 60); });
  assert.equal(busy, null, '다시 읽는 동안');
  assert.deepEqual(words(), ['one', 'two']);
  assert.equal(await app.changeDecks(WORD_DECK), true);
  assert.equal(await ask('five'), true);
  void store;
});

test('다른 창이 먼저 저장해 다시 읽는 동안과, 백업을 복원하는 동안의 누름은 옛 자료로 계산한 것이라 받지 않는다', async () => {
  const { app, store, idb, midway, isDone, same } = openMidway();
  await app.load();
  app.saveSettings({ courses: [], minutes: 20, levels: {} });
  await app.importLib(file(manyEntries(40)), 1, 'a');
  await app.changeDecks(WORD_DECK);
  app.openDay();
  await same();
  const other = createApp(openApp(idb));
  await other.load();
  for (let i = 0; i < 3; i++) other.move(other.get().day!.seq, { type: 'check', known: false });
  await new Promise((done) => { setTimeout(done, 30); });
  const answer = () => { app.move(app.get().day!.seq, { type: 'check', known: true }); };
  midway(answer);
  answer();
  await until(isDone);
  await new Promise((done) => { setTimeout(done, 60); });
  assert.deepEqual([app.get().trouble, app.get().day!.check!.at], ['stale', 3], '다른 창의 답 셋');
  await same();
  app.dismiss();
  const { bytes } = await store.exportBackupFile();
  answer();
  answer();
  await same();
  midway(answer);
  assert.deepEqual((await app.restoreBackup(bytes)).ok, true);
  assert.ok(isDone());
  assert.equal(app.get().day!.check!.at, 3, '백업한 때');
  await same();
  answer();
  assert.equal(app.get().day!.check!.at, 4, '복원한 후에는 다시 받는다');
  await same();
});

/** 시험하는 동안의 시계. 돌려준 함수로 되돌린다 */
function clockAt(iso: string): { go: (iso: string) => void; back: () => void } {
  const real = Date.now;
  const go = (at: string) => { const from = Date.parse(at) - real(); Date.now = () => real() + from; };
  go(iso);
  return { go, back: () => { Date.now = real; } };
}

test('볼 것이 없어진 화면은 비지 않고 홈으로 간다: 하루 없는 하루 화면, 연습 없는 연습 화면', async () => {
  const views: Record<View, true> = { home: true, day: true, notebook: true, words: true, ask: true, pick: true, new: true, practice: true, stats: true, settings: true, texts: true, key: true };
  const { app, store, midway } = openMidway();
  await app.load();
  app.saveSettings({ courses: ['zh-TW.dialogue'], minutes: 20, levels: {} });
  for (const view of Object.keys(views) as View[]) {
    app.show(view);
    const { view: shown, day, practice } = app.get();
    assert.deepEqual([shown, day, practice], [view === 'day' || view === 'practice' ? 'home' : view, null, null], view);
  }
  app.show('home');
  const { bytes: empty } = await store.exportBackupFile();
  // 하루가 없는 백업을 하루 화면에서 되돌림(다른 창의 저장도 같은 길이다)
  app.openDay();
  assert.equal(app.get().view, 'day');
  await store.recentLog(1, app.get().now);
  assert.ok((await app.restoreBackup(empty)).ok);
  assert.deepEqual([app.get().view, app.get().day], ['home', null]);
  // 되돌리는 동안의 [오늘 시작]은 받지 않고, 끝나면 홈에서 시작할 수 있다
  midway(() => { app.openDay(); });
  assert.ok((await app.restoreBackup(empty)).ok);
  assert.deepEqual([app.get().view, app.get().day, app.get().isOutdated], ['home', null, false]);
  app.openDay();
  assert.equal(app.get().view, 'day');
});

test('채점하는 연습은 하던 자리를 잃지 않는다: 홈에 다녀와도, 앱을 다시 열어도. 답은 한 번만 받고 하나까지 거둔다. 다 하면 홈에서 닫힌다', async () => {
  const time = clockAt('2026-12-24T09:00:00+09:00');
  try {
    const { app, store, same } = openMidway();
    await app.load();
    // 문제의 차례를 값으로 보는 시험이라 순서는 급한 것부터로 둔다(0.11.0부터 기본은 무작위)
    app.saveSettings({ courses: ['zh-TW.dialogue'], minutes: 20, levels: {}, prefs: { order: { review: 'urgent', practice: 'urgent', words: 'deck', dir: 'toKo', sentence: 'oldest' } } as never });
    // 중국어 단어 셋을 손으로 넣는다. 읽기가 있어 성조를 물을 수 있다
    const words: [string, string, string][] = [['雨傘', 'yǔsǎn', '우산'], ['蛋糕', 'dàngāo', '케이크'], ['散步', 'sànbù', '산책하다']];
    app.outside(() => ({ ...NO_CHANGES, items: words.map(([lemma, read, ko]) => ({ id: `zh:${lemma}:m1`, rev: 1, kind: 'word', lemma, read, ko, by: 'user', lang: 'zh-TW', met: 20000 }) as Item) }));
    assert.ok(await app.startRound({ kind: 'tone', size: 10, select: { lang: 'zh-TW' } }));
    const now = () => { const { practice } = app.get(); assert.ok(practice && isDrill(practice)); return practice; };
    assert.equal(app.get().view, 'practice');
    assert.equal(now().drills.length, 3);
    app.answerDrill(0, { kind: 'tone', tones: [1, 1] });
    app.answerDrill(0, { kind: 'tone', tones: [1, 1] });
    assert.deepEqual([now().at, now().results.map((r) => r.ok)], [1, [false]], '같은 화면을 두 번 눌러도 한 번');
    app.backDrill();
    app.backDrill();
    assert.deepEqual([now().at, now().results.length], [0, 0]);
    app.answerDrill(now().seq, { kind: 'tone', tones: [3, 3] });
    assert.equal(now().at, 1);
    app.show('home');
    assert.equal(now().at, 1, '홈에 다녀와도 남는다');
    app.openPractice();
    assert.equal(app.get().view, 'practice');
    await store.recentLog(1, app.get().now);
    await app.load();
    assert.equal(now().at, 1, '앱을 다시 열어도 남는다');
    assert.equal(app.movePractice(now().seq, { type: 'stop' }), null, '지금의 연습의 손짓은 채점하는 연습에 닿지 않는다');
    for (let i = 0; i < 2; i++) app.answerDrill(now().seq, { kind: 'tone', tones: [1, 1] });
    assert.equal(drillOf(now()), null);
    app.show('home');
    assert.equal(app.get().practice, null, '다 한 연습은 닫힌다');
    const log = await same();
    assert.deepEqual(log.map((e) => [e.src, e.itemId.split(':')[1]]), [['drill', '雨傘'], ['undo', '雨傘'], ['drill', '雨傘'], ['drill', '蛋糕'], ['drill', '散步']]);
  } finally { time.back(); }
});

test('손상된 하루와 연습은 [오늘은 여기까지]나 다음 날에 하던 자리만 버리고, 답한 기록은 남는다', async () => {
  const time = clockAt('2026-12-24T09:00:00+09:00');
  try {
    for (const when of ['그날', '다음 날'] as const) {
      const { app, store, same } = openMidway();
      await app.load();
      app.saveSettings({ courses: ['zh-TW.dialogue'], minutes: 20, levels: {} });
      app.openDay();
      const { day } = app.get();
      assert.ok(day?.record);
      // 하루의 대화가 사라진 모습을 저장소에 둔다
      await store.saveChanges(day.changes, { day: { ...day, packs: {} } });
      if (when === '다음 날') time.go('2026-12-25T09:00:00+09:00');
      await app.load();
      const { days, cards } = app.get().snapshot;
      if (when === '그날') {
        assert.notEqual(app.get().day, null);
        app.endDay(day.seq);
      }
      assert.deepEqual([app.get().phase, app.get().view, app.get().day], ['ready', 'home', null], when);
      assert.deepEqual([app.get().snapshot.days, app.get().snapshot.cards], [days, cards], when);
      app.openDay();
      assert.deepEqual([app.get().view, Object.keys(app.get().day!.packs).length > 0], ['day', true], `${when}: 새로 시작한다`);
      await same();
      // 꺼낼 것이 없는 연습도 앱을 막지 않는다
      await store.saveChanges(NO_CHANGES, { practice: { day: app.get().day!.day } as PracticeState });
      await app.load();
      assert.deepEqual([app.get().phase, app.get().practice], ['ready', null], when);
      time.go('2026-12-24T09:00:00+09:00');
    }
  } finally { time.back(); }
});

test('하루나 연습을 하는 동안 자료가 들어와도 보던 화면이 그대로다: 04시를 넘긴 하루, 마친 연습', async () => {
  const time = clockAt('2026-12-24T09:00:00+09:00');
  try {
    const { app, same } = openMidway();
    await app.load();
    app.saveSettings({ courses: ['zh-TW.dialogue'], minutes: 20, levels: {} });
    await app.importLib(file(manyEntries(20)), 1, 'a');
    await app.changeDecks(WORD_DECK);
    app.openDay();
    for (let i = 0; i < 4; i++) app.move(app.get().day!.seq, { type: 'check', known: false });
    app.show('home');
    // 다음 날 새벽 3시 57분에 시작해 04시를 넘긴다
    time.go('2026-12-26T03:57:00+09:00');
    app.show('home');
    app.openDay();
    const { day } = app.get().day!;
    time.go('2026-12-26T04:01:00+09:00');
    await app.importLib(file(manyEntries(22)), 1, 'b');
    assert.deepEqual([app.get().view, app.get().day?.day, app.get().day?.record.done], ['day', day, false], '쉬지 않고 이어 하던 하루');
    await same();
    // 복습한 카드로 하는 연습을 마친 화면
    while (checkOf(app.get().day!) === null && stepOf(app.get().day!).kind === 'review') app.move(app.get().day!.seq, { type: 'review', missed: [], replayed: false });
    app.move(app.get().day!.seq, { type: 'stop' });
    time.go('2026-12-27T09:00:00+09:00');
    app.show('home');
    app.show('notebook');
    assert.ok(await app.startRound({ kind: 'recall', size: 10, select: { lang: 'en' } }));
    const recall = () => app.get().practice as PracticeState;
    for (let i = 0; i < 40 && practiceStep(recall()).kind !== 'done'; i++) app.movePractice(app.get().practice!.seq, { type: 'review', missed: [], replayed: false });
    assert.equal(practiceStep(recall()).kind, 'done');
    await app.importLib(file(manyEntries(24)), 1, 'c');
    assert.deepEqual([app.get().view, app.get().practice === null], ['practice', false], '연습 완료의 화면');
    app.closePractice();
    assert.deepEqual([app.get().view, app.get().practice], ['notebook', null]);
  } finally { time.back(); }
});

/** 자료 받기의 부품만. 답은 시험이 정한 때에 온다 */
function openReceiver() {
  // 받는 동안 화면을 켜 두는 일(keepAwake)이 문서를 본다
  Object.assign(globalThis, { document: { visibilityState: 'hidden', addEventListener: () => {}, removeEventListener: () => {} } });
  let state: ReceiveState = { ...NOT_RECEIVED };
  let feed: FeedState | undefined;
  let key: string | null = null;
  const file = (name: string, sha: string) => ({ name, path: `for-app/${name}`, size: 1, sha });
  /** 폴더에 지금 있는 것 */
  const folder: Record<string, string> = { 'a.cemslib': '1', 'b.cemslib': '1', 'c.cemslib': '1' };
  const asked: { key: string | null; answer: () => void }[] = [];
  const got: string[] = [];
  let isHeld = false;
  let again: () => Promise<void> = async () => {};
  const receiver = createReceiver({
    store: {
      secrets: { hints: async () => (key ? { github: key.slice(-4) } : {}), get: async () => key, set: async (_: 'github' | 'ai', k: string | null) => { key = k; } },
      feed: {
        look: async () => {
          const mine = key;
          if (isHeld) await new Promise<void>((done) => { asked.push({ key: mine, answer: done }); });
          if (mine === 'old!') return { ok: false, problem: 'bad-key', detail: '401' };
          feed = { got: {}, ...feed, files: Object.entries(folder).map(([n, sha]) => file(n, sha)), seenAt: Date.now(), keyExpires: mine === 'soon' ? '2026-12-28' : '2027-12-24' };
          return { ok: true, feed };
        },
        receive: async (_, f) => {
          got.push(`${f.name}:${f.sha}`);
          if (!(f.name in folder)) return { ok: false, problem: 'not-found', detail: '404' };
          if (folder[f.name] !== f.sha) return { ok: false, problem: 'broken', detail: '1/2' };
          feed = { ...feed!, got: { ...feed!.got, [f.path]: { sha: f.sha, at: 1, size: 1 } } };
          return { ok: true, kind: 'lib', file: { lang: 'en', entries: [] } as unknown as LibFile, counts: { added: 1, changed: 0, same: 0 } };
        },
      },
    },
    get: () => ({ receive: state, feed }), set: (part) => { state = { ...state, ...part }; }, onList: (f) => { feed = f; }, onReceived: () => again(), hold: () => {},
  });
  const soon = () => new Promise((done) => { setTimeout(done, 5); });
  return { receiver, folder, asked, got, soon, see: () => state, feed: () => feed, hold: (on: boolean) => { isHeld = on; }, setKey: (k: string | null) => { key = k; state = { ...state, hint: k?.slice(-4) ?? null }; }, onReceived: (f: () => Promise<void>) => { again = f; } };
}
/** 저장하기 전의 열쇠를 물어보는 길(githubFeed)의 답 */
async function answering(ok: boolean, run: (go: () => void) => Promise<void>): Promise<void> {
  const real = globalThis.fetch;
  let go = () => {};
  const held = new Promise<void>((done) => { go = done; });
  globalThis.fetch = (async () => { await held; return new Response(ok ? '[]' : '{}', { status: ok ? 200 : 401 }); }) as typeof fetch;
  try { await run(go); } finally { globalThis.fetch = real; }
}

test('앞 열쇠로 물은 답은 새 열쇠나 지운 열쇠에 붙지 않는다', async () => {
  for (const [old, name] of [['old!', '틀린 열쇠의 늦은 답'], ['soon', '만료가 가까운 열쇠의 늦은 답']] as const) {
    const r = openReceiver();
    r.setKey(old);
    r.hold(true);
    void r.receiver.look();
    await r.soon();
    r.hold(false);
    await answering(true, async (go) => { go(); await r.receiver.enter('github_pat_new'); });
    assert.deepEqual([r.see().hint, r.see().trouble, r.see().isLooking, r.feed()?.keyExpires], ['_new', null, false, '2027-12-24'], `${name}: 새 열쇠의 답`);
    r.asked[0]!.answer();
    await r.soon();
    assert.deepEqual([r.see().hint, r.see().trouble, r.see().isLooking, r.feed()?.keyExpires], ['_new', null, false, '2027-12-24'], name);
  }
  const r = openReceiver();
  r.setKey('old!');
  r.hold(true);
  void r.receiver.look();
  await r.soon();
  await r.receiver.forget();
  r.asked[0]!.answer();
  await r.soon();
  assert.deepEqual([r.see().hint, r.see().trouble, r.see().isLooking], [null, null, false], '지운 열쇠');
});

test('확인하는 동안 화면을 떠났으면 틀린 열쇠의 말은 남지 않고, 그 사이에 지웠으면 저장하지 않는다', async () => {
  const r = openReceiver();
  await answering(false, async (go) => {
    const asked = r.receiver.enter('github_pat_cut');
    r.receiver.leaveTried();
    go();
    await asked;
  });
  assert.deepEqual([r.see().tried, r.see().hint], [null, null]);
  await answering(true, async (go) => {
    r.setKey('keep');
    const asked = r.receiver.enter('github_pat_new');
    r.receiver.leaveTried();
    await r.receiver.forget();
    go();
    await asked;
  });
  assert.deepEqual([r.see().tried, r.see().hint], [null, null], '지운 뒤에 온 답');
});

test('모두 받기: 없어진 자료의 이름이 모두 남고, 목록이 바뀌었으면 새 목록의 것을 받는다', async () => {
  const r = openReceiver();
  r.setKey('good');
  await r.receiver.look();
  delete r.folder['a.cemslib'];
  r.folder['b.cemslib'] = '2';
  await r.receiver.receiveAll();
  assert.deepEqual(r.see().gone, ['a.cemslib']);
  assert.deepEqual(r.got, ['a.cemslib:1', 'b.cemslib:2', 'c.cemslib:1'], '첫 파일에서 다시 본 목록으로 나머지를 받는다');
  delete r.folder['b.cemslib'];
  delete r.folder['c.cemslib'];
  const [b, c] = r.feed()!.files!;
  await r.receiver.receive(b!);
  assert.deepEqual(r.see().gone, ['b.cemslib'], '새로 누르면 앞의 말은 없어진다');
  await r.receiver.receive(c!);
  assert.deepEqual(r.see().gone, ['c.cemslib']);
});

test('목록을 보는 중에 받다가 끊겨도, 그 답을 기다려 다시 보고 새 파일을 받는다', async () => {
  const r = openReceiver();
  r.setKey('good');
  await r.receiver.look();
  const [a] = r.feed()!.files!;
  r.hold(true);
  void r.receiver.look();
  await r.soon();
  r.folder['a.cemslib'] = '2';
  r.hold(false);
  const receiving = r.receiver.receive(a!);
  await r.soon();
  r.asked[0]!.answer();
  await receiving;
  assert.deepEqual([r.got, r.see().done['for-app/a.cemslib']?.ok], [['a.cemslib:1', 'a.cemslib:2'], true]);
});

test('자료를 넣은 뒤에 다시 읽지 못해도 바뀐 것이 없다고 하지 않는다. 복원하면 그 전에 받은 결과는 없어진다', async () => {
  const { app, store, midway, same } = openMidway();
  await app.load();
  app.saveSettings({ courses: ['zh-TW.dialogue'], minutes: 20, levels: {} });
  const { bytes } = await store.exportBackupFile();
  midway(() => { throw new StoreError('failed'); });
  await app.importLib(file(manyEntries(20)), 1, 'a');
  assert.deepEqual([app.get().phase, app.get().snapshot.uploads!.length], ['ready', 1]);
  await same();
  // 바로 받기도 같은 길이다
  const idb = newDevice();
  const one = openApp(idb);
  let isBad = true;
  const words = file(manyEntries(3));
  const row: FeedFile = { name: 'a.cemslib', path: 'for-app/a.cemslib', size: 1, sha: '1' };
  const feed = { look: async () => ({ ok: true as const, feed: await one.updateFeed((old) => ({ ...old, files: [row], seenAt: Date.now() })) }), receive: async (): Promise<Received> => ({ ok: true, kind: 'lib', file: words, counts: await one.library.saveLibFile(words, 1, 'a', 1) }) };
  const other = createApp({ ...one, feed, loadSnapshot: async () => { if (isBad && one) { const loaded = await one.loadSnapshot(); if (loaded.snapshot.uploads!.length) { isBad = false; throw new StoreError('failed'); } return loaded; } return one.loadSnapshot(); } } as unknown as Parameters<typeof createApp>[0]);
  Object.assign(globalThis, { document: { visibilityState: 'hidden', addEventListener: () => {}, removeEventListener: () => {} } });
  await other.load();
  await other.receive.look();
  await other.receive.receive(row);
  assert.deepEqual([other.get().receive.done[row.path]?.ok, other.get().snapshot.uploads!.length], [true, 1]);
  assert.ok((await other.restoreBackup(bytes)).ok);
  assert.deepEqual([other.get().receive.done, other.get().snapshot.uploads], [{}, []]);
});

test('단어 확인이 열려 있는 동안 원본이 고친 값을 따라오면 고침이 걷히고, 뒤에 북마크를 해도 앞의 뜻으로 돌아가지 않는다', async () => {
  const { app, same } = openMidway();
  await app.load();
  app.saveSettings({ courses: ['zh-TW.dialogue'], minutes: 20, levels: {} });
  const rows = manyEntries(20);
  await app.importLib(file(rows), 1, 'a');
  await app.changeDecks(WORD_DECK);
  app.openDay();
  const at = () => checkOf(app.get().day!)!;
  const { entry: row, sentence } = at();
  assert.equal(await app.fix({ ref: sentence.ref, entry: row, ko: '고친 번역', items: { [row.id]: { ko: '고친 뜻' } } }), true);
  const shown = () => [at().entry.id, at().item.ko, at().sentence.ko];
  assert.deepEqual(shown(), [row.id, '고친 뜻', '고친 번역'], '보고 있는 단어가 그 자리에서 바뀐다');
  // 원본도 같은 값이 되어 돌아온다
  await app.importLib(file(rows.map((e) => (e.id === row.id ? { ...e, ko: '고친 뜻', ex: e.ex.map((x, i) => (i ? x : { ...x, ko: '고친 번역' })) } : e)), { madeAt: '2027-02-01' }), 1, 'b');
  assert.deepEqual([shown(), app.get().snapshot.marks, app.get().snapshot.flags], [[row.id, '고친 뜻', '고친 번역'], [], []]);
  app.outside((s, c) => markItem(s, row.id, { star: true }, c));
  assert.deepEqual(shown(), [row.id, '고친 뜻', '고친 번역']);
  await same();
});

test('덱을 바꾸는 동안 들어온 다른 변경 위에 다시 계산한다', async () => {
  const { app, midway, isDone, same } = openMidway();
  await app.load();
  app.saveSettings({ courses: [], minutes: 20, levels: {} });
  await app.importLib(file(manyEntries(40)), 1, 'a');
  await app.changeDecks(WORD_DECK);
  const id = app.get().snapshot.decks![0]!.id;
  let renamed: Promise<boolean> | undefined;
  midway(() => { renamed = app.changeDecks((s, c) => setDeck(s, id, { name: '새 이름' }, c)); });
  await app.changeDecks((s, c) => setDeck(s, id, { targetDay: 21_900 }, c));
  await renamed;
  assert.ok(isDone());
  assert.deepEqual(app.get().snapshot.decks!.map((d) => [d.name, d.targetDay]), [['새 이름', 21_900]]);
  // 덱의 수도 그 사이의 답을 센 것이다
  const { unseen } = app.get().snapshot.status![id]!;
  app.openDay();
  midway(() => { app.move(app.get().day!.seq, { type: 'check', known: true }); });
  await app.changeDecks((s, c) => setDeck(s, id, { name: '다른 이름' }, c));
  assert.equal(app.get().snapshot.status![id]!.unseen, unseen - 1);
  await same();
});

test('두 언어가 든 엑셀의 저장이 도중에 실패하면 화면의 말대로 바뀐 것이 없다', async () => {
  const app = await openState();
  const bytes = new Uint8Array(workbook({
    Words: [['Word', 'POS', 'Meaning1_KO', 'Example1'], ['pebble', 'noun', '조약돌', 'He kept a smooth pebble in his pocket.']],
    Chinese: [['Traditional_CH', 'Pinyin', 'Meaning_KO', 'Example_CH'], ['雨傘', 'yǔsǎn', '우산', '外面下雨你帶雨傘了嗎？']],
  }));
  const preview = await previewOf(app.library, { name: '둘.xlsx', bytes, kind: 'table' });
  assert.ok(preview.kind === 'table' && preview.plans.length === 2);
  const restore = failAt(3, 'full');
  await assert.rejects(app.importRows(preview.plans), { code: 'full' });
  restore();
  assert.deepEqual([await app.library.known('en'), await app.library.known('zh-TW'), await app.library.uploads()], [{}, {}, []]);
});

test('덱의 하루 몫과 늦은 날은 한 수다: 덱 시트의 셈이 홈과 하루에 실리고, 하루 시간을 바꾸면 따라간다', async () => {
  const app = await openState();
  await app.importLib(file(manyEntries(400).filter((e) => e.ex.length)), 1, 'a');
  const make = (name: string, attrs: Record<string, string[]>, days?: number) => app.changeDecks((s, c) => makeDeck(s, { name, kind: 'words', on: true, query: { lang: 'en', attrs }, sort: ['file'], ...(days && { targetDay: todayIn(s, c) + days }) }, c));
  await make('앞', { priority: ['P1'] });
  app.openDay();
  for (let i = 0; i < 12; i++) app.move(app.get().day!.seq, { type: 'check', known: i % 4 !== 0 });
  app.endDay(app.get().day!.seq);
  await make('뒤', { priority: ['P2', 'P3'] }, 5);
  const same = async () => {
    const { snapshot, now } = app.get();
    const deck = wordsDeck(snapshot)!;
    const status = deckStatus(snapshot, deck, await app.members(deck), now);
    assert.deepEqual(snapshot.status, { [deck.id]: status });
    assert.equal(homeSummary(snapshot, now).words!.lateDays, status.lateDays);
    return status;
  };
  const before = await same();
  assert.ok(before.lateDays > 0);
  const shown = app.get().snapshot.status;
  app.saveSettings({ minutes: 30 });
  await until(() => app.get().snapshot.status !== shown);
  assert.ok((await same()).lateDays < before.lateDays);
});

test('단어 확인 도중에 덱을 끄면 남은 확인을 하지 않고, 다시 열어도 그대로다', async () => {
  const store = openApp(newDevice());
  let app = createApp(store);
  await app.load();
  app.saveSettings({ courses: ['zh-TW.dialogue'], minutes: 20, levels: {} });
  await app.importLib(file(manyEntries(40)), 1, 'a');
  await app.changeDecks((s, c) => makeDeck(s, { name: '덱', kind: 'words', on: true, query: { lang: 'en' }, sort: ['file'] }, c));
  app.openDay();
  app.move(app.get().day!.seq, { type: 'check', known: false });
  app.show('home');
  assert.equal(app.get().day!.phase, 'check');
  await app.changeDecks((s, c) => setDeck(s, s.decks![0]!.id, { on: false }, c));
  assert.equal(app.get().day!.phase, 'lesson');
  await store.recentLog(1, app.get().now);
  app = createApp(store);
  await app.load();
  const { day, snapshot } = app.get();
  assert.deepEqual([day!.phase, day!.check, snapshot.days[0]!.checkDone, snapshot.cards.length], ['lesson', undefined, true, 1]);
});

test('단어 덱만 켠 날에 그 덱을 지우면 그날은 완료다', async () => {
  const app = await openState();
  await app.importLib(file(manyEntries(40)), 1, 'a');
  await app.changeDecks((s, c) => makeDeck(s, { name: '덱', kind: 'words', on: true, query: { lang: 'en' }, sort: ['file'] }, c));
  app.openDay();
  app.move(app.get().day!.seq, { type: 'check', known: false });
  app.show('home');
  await app.changeDecks((s) => removeDeck(s, s.decks![0]!.id));
  const { day, snapshot } = app.get();
  assert.deepEqual([day!.phase, snapshot.days[0]!.done, isUnderway(app.get())], ['done', true, false]);
});

test('대화의 항목으로 합쳐진 단어의 기록은 옛 이름의 것까지 읽는다', async () => {
  const store = openApp(newDevice());
  const pack = builtinPacks[0]!.items[0]!;
  const row = (id: string, itemId: string) => ({ id, itemId, ts: 1, day: 21_000, ymd: 20270701, tz: 540, dir: 'listen' as const, kind: 'word' as const, src: 'review' as const, grade: 3 as const, changed: true, first: true, app: '0.3.0', params: 'x' });
  await store.loadSnapshot();
  await store.saveChanges({ ...NO_CHANGES, items: [{ id: 'zh:말:uw1', rev: 1, kind: 'word', lemma: '말', ko: '뜻', by: 'library', lang: 'zh-TW', aliasOf: pack.id }], log: [row('a', 'zh:말:uw1'), row('b', pack.id), row('c', 'zh:다른:uw1')] });
  const app = createApp(store);
  await app.load();
  assert.deepEqual((await app.itemLog(pack.id)).map((e) => e.id).sort(), ['a', 'b']);
});

// ── 소리 확인 ──────────────────────────────────────────

/** 들리는 것이 정해진 전화기에서 끝까지 답한다 */
function checkSound(...heard: SoundAsk[]) {
  const tries: SoundTry[] = [];
  for (let i = 0; i < 20; i++) {
    const step = checkStep(tries);
    if (step.is === 'over') return { asked: tries.map((t) => t.ask), way: step.way, stuck: step.stuck, tries };
    tries.push({ ask: step.ask, isHeard: heard.includes(step.ask), signals: '시작 0.1, 끝 2.4' });
  }
  throw new Error('물음이 이어지기만 함');
}

test('소리 확인의 차례: 기본, 신호음, 무음 모드를 끄고 기본, 그다음 다른 두 방식. 들리면 그 자리에서 마친다', () => {
  const over = (...heard: SoundAsk[]) => { const { asked, way, stuck } = checkSound(...heard); return [asked, way, stuck]; };
  assert.deepEqual(over('plain'), [['plain'], 'plain', null]);
  assert.deepEqual(over(), [['plain', 'tone'], null, 'output'], '신호음도 안 들리면 음량이나 블루투스');
  assert.deepEqual(over('tone', 'again'), [['plain', 'tone', 'again'], 'plain', null], '무음 모드였다');
  assert.deepEqual(over('tone', 'session', 'clip'), [['plain', 'tone', 'again', 'session'], 'session', null]);
  assert.deepEqual(over('tone', 'clip'), [['plain', 'tone', 'again', 'session', 'clip'], 'clip', null]);
  assert.deepEqual(over('tone'), [['plain', 'tone', 'again', 'session', 'clip'], null, 'voice']);
});

test('소리 확인의 글: 방식, 음성, 온 신호, iOS 버전뿐이다', () => {
  const env = { version: '0.5.1', ios: '27.2', isHomeApp: true, voices: ['Meijia', 'Samantha'] };
  assert.equal(checkText([...checkSound('tone', 'again').tries, { ask: 'record', isHeard: false, signals: '' }], env), `소리 확인 0.5.1, iOS 27.2, 홈 화면 앱
음성: 중국어 Meijia, 영어 Samantha
결과: 기본
기본: 안 들림 (시작 0.1, 끝 2.4)
신호음: 들림 (시작 0.1, 끝 2.4)
기본 다시: 들림 (시작 0.1, 끝 2.4)
녹음 후 기본: 안 들림`);
  assert.match(checkText(checkSound().tries, { ...env, ios: null, isHomeApp: false, voices: [null, 'Samantha'] }), /iOS 미확인, Safari\n음성: 중국어 없음, 영어 Samantha\n결과: 들린 방식 없음\n/);
  assert.equal(iosVersion('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1', true), '27.2');
  assert.equal(iosVersion('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', true), '26 이상');
  assert.equal(iosVersion('Mozilla/5.0 (X11; Linux x86_64)', true), null);
});

// ── 병음: 음절로 나누고, 성조만 바꾸고, 글자를 고친다 ──────────────

const tones = (read: string, text = '') => syllables(read, text)?.map((x) => `${x.plain}${x.tone}`).join(' ') ?? null;

test('병음을 음절로 나눈다: 글자 수와 성조 부호, 아포스트로피, 붙은 兒, 대문자와 빈칸', () => {
  assert.equal(tones('wéixiǎn', '危險'), 'wei2 xian3');
  assert.equal(tones('zhuāngshàngqù', '裝上去'), 'zhuang1 shang4 qu4');
  assert.equal(tones('xī’ān', '西安'), 'xi1 an1');
  assert.equal(tones("nǚ'ér", '女兒'), 'nü3 er2');
  assert.equal(tones('xiān', '先'), 'xian1');
  assert.deepEqual([tones("fāng'àn", '方案'), tones('jīngē', '金哥'), tones('língǎn', '靈感')], ['fang1 an4', 'jin1 ge1', 'lin2 gan3']);
  assert.deepEqual([tones('piao', '皮襖'), tones('piao', '票')], ['pi5 ao5', 'piao5'], '글자 수와 맞는 나누기');
  assert.equal(tones('nǎr', '哪兒'), 'nar3', '兒이 붙은 말은 한 음절');
  assert.equal(tones('yìbǎi wǔshí', '一百五十'), 'yi4 bai3 wu3 shi2');
  assert.equal(tones('Zhōngguó', '中國'), 'zhong1 guo2');
  assert.equal(tones('xiānsheng', '先生'), 'xian1 sheng5');
  assert.equal(tones('dào … yào duōjiǔ', '到…要多久'), 'dao4 yao4 duo1 jiu3');
  assert.equal(tones('lǜsè', '綠色'), 'lü4 se4');
  assert.equal(tones('xuányái', '懸崖'), 'xuan2 yai2', '대만의 옛 독음');
  assert.equal(tones('', ''), null);
  assert.equal(tones('wexq', '危'), null, '병음이 아닌 글자');
  assert.equal(tones('shéi/shuí', '誰'), 'shei2 shui2');
});

test('성조만 바꾼다: 다른 글자, 대문자, 빈칸은 그대로다', () => {
  const at = (read: string, text: string, i: number, tone: Tone) => withTone(read, syllables(read, text)!, i, tone);
  assert.equal(at('wēixiǎn', '危險', 0, 2), 'wéixiǎn');
  assert.equal(at('wéixiǎn', '危險', 1, 5), 'wéixian');
  assert.equal(at('xiānsheng', '先生', 1, 1), 'xiānshēng');
  assert.equal(at('Zhōngguó', '中國', 0, 4), 'Zhòngguó');
  assert.equal(at('yìbǎi wǔshí', '一百五十', 0, 1), 'yībǎi wǔshí');
  // 부호의 자리: a, e가 먼저, ou는 o, 나머지는 마지막 모음
  assert.deepEqual([1, 2, 3, 4, 5].map((t) => at('liu', '六', 0, t as Tone)), ['liū', 'liú', 'liǔ', 'liù', 'liu']);
  assert.deepEqual([at('gui', '貴', 0, 4), at('dou', '都', 0, 1), at('lüe', '略', 0, 4), at('xue', '學', 0, 2), at('nar', '哪兒', 0, 3)], ['guì', 'dōu', 'lüè', 'xué', 'nǎr']);
  assert.equal(at('Ān', '安', 0, 4), 'Àn');
});

test('글자를 고치면 성조는 음절의 차례대로 남는다. 숫자로도 성조를 적을 수 있고 v는 ü다', () => {
  assert.equal(plainOf('lājī'), 'laji');
  assert.equal(plainOf('lǜsè'), 'lüse');
  assert.equal(retyped('lese', 'lājī', '垃圾'), 'lēsē', '성조는 단추로 이어서 고친다');
  assert.equal(retyped('le4se4', 'lājī', '垃圾'), 'lèsè');
  assert.equal(retyped('shuifu', 'shuōfú', '說服'), 'shuīfú');
  assert.equal(retyped('lvse', 'lùsè', '綠色'), 'lǜsè');
  assert.equal(retyped('  Taibei ', 'táiběi', '台北'), 'Táiběi');
  assert.equal(retyped('hàn', 'hé', '和'), 'hàn', '부호를 직접 적은 것은 그대로');
  assert.equal(retyped('hao3jiu3', 'hǎo', '好久'), 'hǎojiǔ');
  for (const wrong of ['', 'lesq', '垃圾', 'le se 9x', 'he6']) assert.equal(retyped(wrong, 'lājī', '垃圾'), null, wrong);
});

// ── 고치기: 한 화면에서 고친 것을 한 번의 변경으로 ──────────────────

const fixClock: Clock = { ms: Date.parse('2026-12-25T09:00:00+09:00'), tz: 540 };
/** 대화 하나(危險이 세 줄에), 자료실에서 올라온 危險과 그 예문 둘, 영어의 예문 하나 */
function fixWorld(): Snapshot {
  const lines: [string, string[], string[]][] = [['l1', ['後院', '很', '危險', '。'], ['hòuyuàn', 'hěn', 'wéixiǎn', '']], ['l2', ['不', '危險', '。'], ['bù', 'wéixiǎn', '']], ['l3', ['那個', '人', '很', '危險', '嗎', '？'], ['nàge', 'rén', 'hěn', 'wēixiǎn', 'ma', '']]];
  const pack = {
    ...builtinPacks[0]!, id: 'zh.d.t1', rev: 1, items: [{ id: 'zh:很:o1', rev: 1, kind: 'word', lemma: '很', read: 'hěn', ko: '매우' }], questions: [], tryouts: [],
    lines: lines.map(([id, seg, read]) => { const text = seg.join(''); const at = text.indexOf('很'); return { id, text, seg, read, ko: `${id} 번역`, spans: at < 0 ? [] : [{ item: 'zh:很:o1', r: [[at, at + 1]] }] }; }),
  } as unknown as Pack;
  const danger = { id: 'zh:危險:uw1', rev: 1, kind: 'word', lemma: '危險', read: 'wéixiǎn', ko: '위험하다', by: 'library', lang: 'zh-TW' } as Item;
  const give = { id: 'en:give up:up1', rev: 1, kind: 'expr', lemma: 'give up', ko: '포기하다', by: 'library', lang: 'en' } as Item;
  const example = (n: number, seg: string[], read: string[]): Variant => ({ id: `v:zh:危險:uw1:${n}`, item: danger.id, text: seg.join(''), seg, read, ko: `예문 ${n}`, r: [[seg.join('').indexOf('危險'), seg.join('').indexOf('危險') + 2]] });
  return {
    packs: [pack], items: [danger, give], cards: [], progress: [], days: [], flags: [], marks: [], decks: [], uploads: [], settings: { courses: ['zh-TW.dialogue'], minutes: 20, levels: {} },
    variants: [example(1, ['路', '上', '很', '危險', '。'], ['lù', 'shàng', 'hěn', 'wéixiǎn', '']), example(2, ['太', '危險', '了', '。'], ['tài', 'wéixiǎn', 'le', '']), { id: 'v:en:give up:up1:1', item: give.id, text: 'We will not give up now.', ko: '우리는 포기하지 않는다.', r: [[12, 19]] }],
  } as unknown as Snapshot;
}
const fixedTo = (s: Snapshot, d: Draft) => { const made = fixChanges(s, d, fixClock); assert.ok(typeof made !== 'string', '고칠 수 있다'); return applyChanges(s, made); };
const lineAt = (s: Snapshot, ref: string) => sentenceAt(s, ref)!;

test('문장의 한 단어를 고치면 같은 읽기의 표현이 따라오고, 같은 말의 다른 문장도 함께 고칠 수 있다', () => {
  const s = fixWorld();
  assert.equal(sentenceAt(s, 'v:zh:없는:uw1:1'), null);
  assert.deepEqual([lineAt(s, 'zh.d.t1/l1').isLine, lineAt(s, 'v:zh:危險:uw1:1').isLine], [true, false]);
  const ref = 'v:zh:危險:uw1:1';
  let d = withPiece(s, { ref, items: {} }, 3, 'wēixiǎn');
  assert.deepEqual([d.read, d.items], [['lù', 'shàng', 'hěn', 'wēixiǎn', ''], { 'zh:危險:uw1': { read: 'wēixiǎn' } }]);
  assert.deepEqual(placesOf(s, d).map((p) => [p.text, p.refs.length, p.isOn]), [['危險', 3, true]], '예문 하나와 대화의 두 줄. 이미 wēixiǎn인 줄은 아니다');
  const all = fixedTo(s, d);
  assert.deepEqual([lineAt(all, ref).read![3], lineAt(all, 'v:zh:危險:uw1:2').read![1], lineAt(all, 'zh.d.t1/l1').read![2], lineAt(all, 'zh.d.t1/l2').read![1]], Array(4).fill('wēixiǎn'));
  assert.equal(all.items[0]!.read, 'wēixiǎn');
  assert.equal(fixRows(all).length, 5, '문장 넷과 표현 하나. 하나씩 버릴 수 있다');
  // 이 문장만
  d = { ...d, also: { 危險: false } };
  const one = fixedTo(s, d);
  assert.deepEqual([lineAt(one, ref).read![3], lineAt(one, 'v:zh:危險:uw1:2').read![1], one.items[0]!.read], ['wēixiǎn', 'wéixiǎn', 'wēixiǎn']);
  // 한 글자는 문장마다 읽기가 달라 처음에는 이 문장만이다
  const hen = withPiece(s, { ref, items: {} }, 2, 'hén');
  assert.deepEqual(placesOf(s, hen).map((p) => [p.text, p.refs.length, p.isOn]), [['很', 2, false]]);
  // 같은 글자의 표현은 뜻마다 읽기가 달라(還, 得, 長) 켜야 바뀌고, 이 문장에 걸린 것만이다
  assert.deepEqual([hen.items, wordOf(s, hen, 2)], [{}, null], '이 문장에 걸린 표현이 아니면 묻지도 않는다');
  const line = withPiece(s, { ref: 'zh.d.t1/l1', items: {} }, 1, 'hén');
  assert.deepEqual([line.items, wordOf(s, line, 1)], [{}, { ids: ['zh:很:o1'], isOn: false }]);
  const both = withWord(s, line, 1, true);
  assert.deepEqual([both.items, wordOf(s, both, 1)], [{ 'zh:很:o1': { read: 'hén' } }, { ids: ['zh:很:o1'], isOn: true }]);
  assert.deepEqual(withPiece(s, both, 1, 'hēn').items, { 'zh:很:o1': { read: 'hēn' } }, '켠 후에는 함께 따라간다');
  assert.deepEqual([withWord(s, both, 1, false).items, withPiece(s, both, 1, 'hěn').items], [{}, {}]);
  assert.equal(wordOf(s, d, 3), null, '두 글자부터는 묻지 않는다');
  assert.equal(lineAt(fixedTo(s, hen), 'zh.d.t1/l1').read![1], 'hěn');
  // 처음 값으로 되돌리면 고친 것이 없다
  assert.equal(fixChanges(s, withPiece(s, withPiece(s, { ref, items: {} }, 3, 'wēixiǎn'), 3, 'wéixiǎn'), fixClock), NO_CHANGES);
});

test('아직 만나지 않은 단어: 예문을 고쳐도 만난 것이 되지 않고, 고친 값은 그 행에 입혀진다', () => {
  const s = fixWorld();
  const row = { ...entry('lantern', { ko: '등', ex: [{ text: 'A lantern hung over the door.', ko: '문 위에 등이 걸려 있었다.' }] }), upload: 'u' } as unknown as LibEntry;
  const ref = `v:${row.id}:1`;
  assert.equal(sentenceAt(s, ref), null);
  const next = fixedTo(s, { ref, entry: row, text: 'Two lanterns hung over the door.', ko: '문 위에 등이 둘 걸려 있었다.', items: { [row.id]: { ko: '등불' } } });
  assert.deepEqual([next.items.length, next.variants.length], [s.items.length, s.variants.length]);
  const shown = fixEntry(row, { mark: next.marks.find((m) => m.itemId === row.id), flags: next.flags });
  assert.deepEqual([shown.ko, shown.ex[0]!.text, shown.ex[0]!.ko], ['등불', 'Two lanterns hung over the door.', '문 위에 등이 둘 걸려 있었다.']);
  assert.equal(fixChanges(s, { ref, entry: row, text: 'Nothing hung there.', items: {} }, fixClock), 'word');
});

test('표현의 읽기를 고치면 보고 있는 문장의 그 단어도 따라온다', () => {
  const s = fixWorld();
  const d = withItemRead(s, { ref: 'zh.d.t1/l1', items: {} }, 'zh:危險:uw1', 'wēixiǎn');
  assert.deepEqual([d.read, d.items], [['hòuyuàn', 'hěn', 'wēixiǎn', ''], { 'zh:危險:uw1': { read: 'wēixiǎn' } }]);
  const next = fixedTo(s, { ...withItemRead(s, { items: {} }, 'zh:危險:uw1', 'wēixiǎn'), also: { 危險: false } });
  assert.deepEqual([next.items[0]!.read, lineAt(next, 'zh.d.t1/l1').read![2]], ['wēixiǎn', 'wéixiǎn'], '문장 없이 자세히에서 고칠 때');
});

test('뜻, 번역, 글, 대만에서 쓰지 않는 말을 한 번에. 그 말이 없는 글은 받지 않는다', () => {
  const s = fixWorld();
  const ref = 'v:en:give up:up1:1';
  const next = fixedTo(s, { ref, text: 'They gave up at last.', ko: '그들은 마침내 포기했다.', items: { 'en:give up:up1': { ko: '그만두다' }, 'zh:危險:uw1': { tw: true } } });
  assert.deepEqual([lineAt(next, ref).text, lineAt(next, ref).ko, next.variants[2]!.r, next.items[1]!.ko], ['They gave up at last.', '그들은 마침내 포기했다.', [[5, 12]], '그만두다']);
  assert.equal(next.marks.find((m) => m.itemId === 'zh:危險:uw1')?.attrs?.tw?.v, 'other');
  assert.equal(fixChanges(s, { ref, text: 'They went home.', ko: '집에 갔다.', items: {} }, fixClock), 'word', '하나도 저장하지 않는다');
  // 켰다가 다시 끈 것은 고친 것이 아니다. 이미 적어 둔 것을 끄는 것은 고친 것이다
  const off: Draft = { items: { 'zh:危險:uw1': { tw: false } } };
  assert.deepEqual([hasFix(s, off), fixChanges(s, off, fixClock), hasFix(next, off), hasFix(next, { items: { 'zh:危險:uw1': { tw: true } } })], [false, NO_CHANGES, true, false]);
  assert.equal(fixChanges(s, { ref, text: ' We will not give up now. ', ko: '우리는 포기하지 않는다.', items: { 'en:give up:up1': { ko: '포기하다' } } }, fixClock), NO_CHANGES);
});

// ── 단어 넣기: 무엇이 저절로 선택되고, 무엇을 물어야 하는지 ──────────────

const hitOf = (word: string, choices: WordChoice[], ko?: string): WordHit => ({ line: { lang: /\p{Script=Han}/u.test(word) ? 'zh-TW' : 'en', word, ...(ko && { ko }) }, choices, places: [] });
const inLib = (id: string, ko: string, usable = true): WordChoice => ({ from: 'library', entry: { id, ko, lemma: id } as LibEntry, usable });
const inDict = (ko: string, lemma = 'x'): WordChoice => ({ from: 'dict', newId: `en:x:${ko}`, lemma, ko });
const inMine = (card: boolean, ko = '내 뜻'): WordChoice => ({ from: 'mine', item: { id: 'en:mine:uw1', lemma: 'mine', ko } as Item, card });

test('물을 것이 없는 줄은 저절로 선택된다: 쓸 예문이 있는 뜻 하나, 사전의 뜻 하나, 적어 온 뜻', () => {
  const of = (...choices: WordChoice[]) => { const h = hitOf('x', choices); return [groupOf(h), clearChoice(h)]; };
  assert.deepEqual(of(inLib('a', '사다리')), ['ready', 0]);
  assert.deepEqual(of(inLib('a', '항구', false), inLib('b', '마음에 품다'), inDict('항만')), ['ready', 1], '쓸 예문이 있는 것이 하나뿐');
  assert.deepEqual(of(inLib('a', '할 줄 알다'), inLib('b', '회의')), ['choose', null]);
  assert.deepEqual(of(inLib('a', '뜻', false)), ['ready', 0], '예문이 없어도 하나뿐이면 그것이다');
  assert.deepEqual(of(inDict('독감')), ['ready', 0]);
  assert.deepEqual(of(inDict('보조'), inDict('속도')), ['choose', null]);
  assert.deepEqual(of(inMine(true), inDict('다른 뜻')), ['have', null]);
  assert.deepEqual(of(inMine(false), inLib('a', '사다리')), ['ready', 0], '만났지만 복습에 없는 내 것');
  assert.deepEqual(of(), ['unknown', null]);
  // 적어 온 뜻: 낱말 파일에 같은 뜻이 있으면 예문이 있는 그 행, 없으면 적어 온 것
  const typed: WordChoice = { from: 'typed', ko: '위험하다, 위태롭다' };
  assert.deepEqual([clearChoice(hitOf('危險', [typed, inLib('a', '위험하다')], typed.ko)), clearChoice(hitOf('危險', [typed, inLib('a', '위험성')], typed.ko)), clearChoice(hitOf('危險', [typed], typed.ko))], [1, 0, 0]);
  const met = (ko: string, card: boolean): WordChoice => ({ from: 'mine', item: { id: `en:x:${ko}`, rev: 1, kind: 'word', lemma: 'x', ko }, card });
  const typedAs = (ko: string, ...rest: WordChoice[]) => { const h = hitOf('x', [{ from: 'typed', ko }, ...rest], ko); return [groupOf(h), picksOf(h, {})]; };
  // 적어 온 뜻이 이기고, 같은 뜻이 이미 있을 때만 있는 것을 쓴다
  assert.deepEqual(typedAs('용수철', met('봄', true)), ['ready', [0]], '다른 뜻으로 복습 중이어도 넣을 수 있다');
  assert.deepEqual(typedAs('용수철', met('봄', false)), ['ready', [0]]);
  assert.deepEqual(typedAs('용수철', met('봄', false), met('용수철, 스프링', false)), ['ready', [2]]);
  assert.deepEqual([typedAs('용수철', met('봄', false), met('용수철, 스프링', true)), typedAs('위험한', met('위험하다', true))], [['have', []], ['have', []]], '같은 뜻으로 복습 중');
  assert.deepEqual([typedAs('위험한', inLib('a', '위험하다')), typedAs('위험성', inLib('a', '위험하다'))], [['ready', [1]], ['ready', [0]]]);
  // 이미 복습 중인 뜻은 켤 수 없다
  const spring = hitOf('x', [{ from: 'typed', ko: '용수철' }, met('봄', true)], '용수철');
  assert.deepEqual([picksOf(spring, togglePick(spring, {}, 1)), countPicks([spring], togglePick(spring, {}, 1))], [[0], 1]);
});

test('할 일의 차례로 묶는다. 한 단어의 뜻을 둘 넣을 수 있고, 선택은 자료가 바뀌어도 그 뜻을 가리킨다', () => {
  const hits = [hitOf('ladder', [inLib('ladder', '사다리')]), hitOf('pace', [inDict('보조'), inDict('속도'), inDict('행보')]), hitOf('mine', [inMine(true)]), hitOf('zzz', []), hitOf('會', [inLib('hui1', '할 줄 알다'), inLib('hui2', '회의')])];
  const g = groupsIn(hits);
  assert.deepEqual([g.choose, g.ready, g.have, g.unknown].map((l) => l.map((h) => h.line.word)), [['pace', '會'], ['ladder'], ['mine'], ['zzz']]);
  assert.deepEqual(hits.map((h) => picksOf(h, {})), [[0], [], [], [], []], '처음에는 저절로 선택된 것만');
  let picks = togglePick(hits[1]!, {}, 1);
  picks = togglePick(hits[1]!, picks, 0);
  assert.deepEqual(picksOf(hits[1]!, picks), [0, 1]);
  picks = togglePick(hits[0]!, picks, 0);
  assert.deepEqual([picksOf(hits[0]!, picks), countPicks(hits, picks)], [[], 2], '저절로 선택된 것도 끌 수 있다');
  assert.deepEqual(picksOf(hitOf('pace', [inDict('행보'), inDict('속도'), inDict('보조')]), picks), [1, 2]);
  assert.deepEqual(picksOf(hitOf('ladder', [inLib('other', '사다리꼴')]), { ladder: ['library:ladder'] }), [], '없어진 뜻은 다른 뜻으로 바뀌지 않는다');
});

test('뜻은 찾은 꼴마다 엔진이 준 차례로 묶인다. 다른 꼴로만 찾았으면 그 꼴을 단어 곁에 쓴다', () => {
  const of = (word: string, ...choices: WordChoice[]) => { const f = formsOf(hitOf(word, choices)); return [f.found, f.groups.map((g) => [g.lemma, g.at])]; };
  assert.deepEqual(of('ran', inDict('달리다', 'run'), inDict('뛰다', 'run'), inDict('란', 'ran')), [null, [['run', [0, 1]], [null, [2]]]]);
  assert.deepEqual(of('paces', inDict('보조', 'pace'), inDict('속도', 'pace')), ['pace', [[null, [0, 1]]]]);
  assert.deepEqual(of('Ladder', inLib('ladder', '사다리')), [null, [[null, [0]]]], '대문자만 다른 것은 같은 꼴이다');
  assert.deepEqual(of('ran', { from: 'typed', ko: '뛰었다' }, inDict('달리다', 'run'), inDict('뛰다', 'run')), [null, [[null, [0]], ['run', [1, 2]]]]);
  assert.deepEqual(of('會', inLib('會', '할 줄 알다'), inLib('會', '회의')), [null, [[null, [0, 1]]]]);
  assert.deepEqual(of('zzz'), [null, []]);
});

test('넣은 것 가운데 문장이 있어 복습에 나올 것과 기다리는 것을 나누어 센다', () => {
  const card = (itemId: string, srcRef?: string) => ({ itemId, dir: 'read', status: 'candidate', ...(srcRef && { srcRef }) }) as Card;
  const held = (cards: Card[], ...items: [id: string, read?: string][]) => ({ cards, items: items.map(([id, read]) => ({ id, ...(read && { read }) }) as Item) });
  assert.deepEqual(addedIn(held([card('old')]), held([card('old'), card('a', 'v:a:1'), card('b'), card('c', 'v:c:1')])), { ready: 2, bare: 1, woken: 0, read: 0 });
  assert.deepEqual(addedIn(held([card('old'), card('b'), card('d')]), held([card('old'), card('b', 'own:b:1'), card('d'), card('e', 'v:e:1')])), { ready: 1, bare: 0, woken: 1, read: 0 }, '기다리던 단어에 문장이 생김');
  assert.deepEqual(addedIn(held([card('b'), card('d')], ['b'], ['d']), held([card('b', 'own:b:1'), card('d')], ['b', 'bì'], ['d', 'dé'])), { ready: 0, bare: 0, woken: 1, read: 1 }, '문장과 읽기를 함께 받은 단어는 한 번만 센다');
});

test('남은 줄은 적은 그대로 돌아온다. 한 줄에 여럿 적힌 것은 하나만 남아도 다른 것을 다시 부르지 않는다', () => {
  const lines = parseWords('1. pace\n捷運, 公車、火車\nharbour: 항구');
  assert.deepEqual(lines.map((l) => l.word), ['pace', '捷運', '公車', '火車', 'harbour']);
  assert.equal(textOf([lines[0]!, lines[2]!, lines[4]!], lines), '1. pace\n公車\nharbour: 항구');
});

test('자료실의 행을 검색에서 넣기: 예문이 있으면 그 예문, 없으면 내 글의 줄, 그것도 없으면 문장을 기다린다', () => {
  const c = { ms: Date.parse('2026-12-24T09:00:00+09:00'), tz: 540 };
  const s: Snapshot = { ...fixWorld(), items: [], variants: [], cards: [], marks: [], flags: [] };
  s.packs = planText('Nobody had mended the trellis behind the school since the storm. By spring the trellis was covered in leaves again and the children climbed it every day.', '', s, c).packs;
  s.progress = [{ packId: s.packs[0]!.id, status: 'active', phaseDone: 0 } as unknown as Snapshot['progress'][number]];
  const row = (lemma: string, ex: LibEntry['ex']) => ({ id: `en:${lemma}:uw1`, rev: 1, lang: 'en', kind: 'word', lemma, key: lemma, ko: '뜻', attrs: {}, ex, tags: [], upload: 'u', n: 0 }) as LibEntry;
  const first = (e: LibEntry) => takeEntry(s, e, c).cards.map((k) => [k.status, k.srcRef]);
  assert.deepEqual(first(row('kettle', [{ text: 'The kettle is on.' }])), [['candidate', 'v:en:kettle:uw1:1']]);
  assert.deepEqual(first(row('trellis', [])), [['candidate', `${s.packs[0]!.id}/L1`]]);
  assert.deepEqual(first(row('gravel', [])), [['candidate', undefined]]);
});

test('가르고도 병음이나 괄호가 남은 줄은 저절로 켜지 않는다. 뜻이 없어도 모르는 단어로 넘기지 않는다', () => {
  const doubt = (h: WordHit): WordHit => ({ ...h, line: { ...h.line, doubt: true } });
  assert.deepEqual([groupOf(doubt(hitOf('危險(x1)', [{ from: 'typed', ko: '위험' }], '위험'))), groupOf(doubt(hitOf('危險(x1)', [])))], ['choose', 'choose']);
  const h = doubt(hitOf('危險(x1)', [{ from: 'typed', ko: '위험' }], '위험'));
  assert.deepEqual([picksOf(h, {}), picksOf(h, togglePick(h, {}, 0))], [[], [0]]);
});

test('제외한 문장인지는 엔진이 정한다: 지운 글에서 남긴 문장은 그 줄의 제외를 따르다가, 되돌리면 제 표시를 따른다', () => {
  const s: Snapshot = { ...fixWorld(), flags: [{ sentenceRef: 'en.r.t9/l1', at: 1, kind: 'mark', resolved: false }] };
  const kept = 'v:en.r.t9/l1:en:give up:up1';
  assert.deepEqual([isOut(s, kept), isOut(s, 'v:en:give up:up1:1')], [true, false]);
  assert.equal(isOut(applyChanges(s, unflag(s, kept)), kept), false);
});

test('저장이 밀려 있는 동안 고친 단어도 덱의 다음 단어에 고친 값으로 온다', async () => {
  const { app } = openMidway();
  await app.load();
  app.saveSettings({ courses: [], minutes: 20, levels: {} });
  await app.importLib(file(manyEntries(40)), 1, 'a');
  await app.changeDecks(WORD_DECK);
  const next = () => Object.values(app.get().snapshot.feed!)[0]!;
  const row = next()[0]!;
  for (const minutes of [10, 30, 20] as const) app.saveSettings({ minutes });
  await app.fix({ entry: row, items: { [row.id]: { ko: '고친 뜻' } } });
  await new Promise((done) => { setTimeout(done, 80); });
  assert.equal(next().find((e) => e.id === row.id)?.ko, '고친 뜻');
});

test('같은 뜻에 닿는 두 줄(ran, run)은 하나로 센다', () => {
  const run = inDict('달리다', 'run');
  const hits = [hitOf('ran', [run]), hitOf('run', [run]), hitOf('pace', [inDict('보조', 'pace')])];
  assert.equal(countPicks(hits, {}), 2);
});

test('더한 문장의 글은 두 언어 모두 고칠 수 있다. 그 말이 없는 글은 저장하지 않는다', () => {
  const cases = [
    { it: { id: 'en:qvostik:m1', lang: 'en', lemma: 'qvostik' }, was: 'The kite has a long qvostik.', next: 'My kite lost its qvostik.', none: 'My kite is lost.' },
    { it: { id: 'zh-TW:量販店:m1', lang: 'zh-TW', lemma: '量販店' }, was: '那家量販店十點半關門。', next: '那家量販店九點關門。', none: '那家店九點關門。' },
  ] as const;
  for (const { it, was, next, none } of cases) {
    const ref = `own:${it.id}:1`;
    const s: Snapshot = { ...fixWorld(), items: [{ ...it, rev: 1, kind: 'word' as const, ko: '뜻', by: 'user' as const }], variants: [{ id: ref, item: it.id, text: was, ko: '', r: [[was.indexOf(it.lemma), was.indexOf(it.lemma) + it.lemma.length]] as [number, number][] }] };
    assert.equal(sentenceAt(s, ref)!.lang, it.lang);
    assert.equal(fixedTo(s, { ref, text: next, items: {} }).variants[0]!.text, next);
    assert.equal(fixChanges(s, { ref, text: none, items: {} }, fixClock), 'word');
  }
});

test('적던 글과 답은 앱이 닫혀도 남고, 다 넣으면 없어진다. 저장이 막힌 기기에서도 멈추지 않는다', () => {
  const notes = new Map<string, string>();
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const put = (value: unknown) => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true });
  try {
    put({ getItem: (k: string) => notes.get(k) ?? null, setItem: (k: string, v: string) => { notes.set(k, v); }, removeItem: (k: string) => { notes.delete(k); } });
    assert.deepEqual(wordDraft(), { step: 'write', text: '', picks: {}, answer: '', off: [] });
    keepWordDraft({ step: 'found', text: '危險\npace', picks: { pace: ['dict:속도'] }, answer: '', off: [] });
    assert.deepEqual([wordDraft().step, wordDraft().text, wordDraft().picks], ['found', '危險\npace', { pace: ['dict:속도'] }]);
    keepWordDraft(null);
    assert.equal(notes.size, 0);
    notes.set('cems.words', '{');
    assert.equal(wordDraft().text, '');
    // 바깥 AI에 다녀오는 한 시간
    leaveForAnswer(true, 1000);
    assert.deepEqual([backForAnswer(1000 + 3_500_000), backForAnswer(1000 + 3_700_000)], [true, false]);
    leaveForAnswer(false);
    assert.equal(backForAnswer(2000), false);
    put(undefined);
    keepWordDraft({ step: 'write', text: 'a', picks: {}, answer: '', off: [] });
    leaveForAnswer(true);
    assert.deepEqual([wordDraft().text, backForAnswer()], ['', false]);
  } finally { if (real) Object.defineProperty(globalThis, 'localStorage', real); else delete (globalThis as { localStorage?: unknown }).localStorage; }
});

