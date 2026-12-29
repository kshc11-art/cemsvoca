// 단어(0.7.0): 단어 넣기, 모르는 단어와 문장을 기다리는 단어, 말하기로 넘어가기, 급수의 표. 단어와 문장은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Deck, DictEntry, LibEntry, WordsEngine } from '../../src/engine/index.ts';
import {
  addSentence, answerDrill, applyToDay, applyToPractice, startDrill, askFor, askLater, drillCount, fixItem, lookup, mainlandReads, skippedWords, removeWord, guardRemovals, dispatch, findWords, fixLine, fixRows, levelTable, notebook, parseWords, planText, promote, readAnswer, readOf, removeSentence, sentenceId, startDay,
  stepOf, syllables, tagsOf, takeAnswers, takeWord, takeWords, toSpeak, unknownWords, wordKeys,
} from '../../src/engine/index.ts';
import { emptyChanges } from '../../src/engine/plan.ts';
import { ace, at, builtin, runDay, save, world, steady } from './helpers.ts';

const DAY = 24_000;
const en = (lemma: string, ko: string, o: Partial<LibEntry> = {}): LibEntry => { const e: LibEntry = { id: `en:${lemma}:u${/\s/.test(lemma) ? 'p' : 'w'}1`, rev: 1, lang: 'en', kind: /\s/.test(lemma) ? 'expr' : 'word', lemma, key: lemma, ko, attrs: {}, ex: [{ text: `Nobody saw the ${lemma} near the old bridge.` }], tags: [], upload: 'u', n: 0, ...o }; return { ...e, tags: tagsOf(e) }; };
const zh = (lemma: string, read: string, ko: string, o: Partial<LibEntry> = {}): LibEntry => { const e: LibEntry = { id: `zh:${lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma, key: lemma, read, ko, attrs: {}, ex: [{ text: `這個${lemma}很好。`, ko: `이 ${ko}은 좋다.`, seg: ['這個', lemma, '很', '好', '。'], read: ['zhège', read, 'hěn', 'hǎo', ''] }], tags: [], upload: 'u', n: 0, ...o }; return { ...e, tags: tagsOf(e) }; };
const DICT: DictEntry[] = [{ key: 'harbour', ko: ['항구', '피난처'], band: 2 }, { key: 'quay', ko: ['부두'] }, { key: 'run', ko: ['달리다'] }];
const STORY = 'The old harbour was quiet that morning, and nobody on the long grey quay had anything to say about the weather. By noon the harbour was full of boats again.';
function reading() {
  const w = world([]);
  w.s.settings.courses = ['en.reading'];
  w.s.packs.push(...planText(STORY, '', w.s, at(DAY - 3)).packs);
  runDay(w, DAY - 2, ace);
  return w;
}

test('줄 읽기: 단어, 단어: 뜻, 단어<탭>뜻. 언어는 글자로, 번호와 글머리표는 떼고, 겹친 단어는 한 번, 200줄까지', () => {
  const lines = parseWords('harbour\n- quay: 부두\n2. give up\t그만두다\n垃圾\n包裹：소포\n\nHarbour\n…\n12345\n');
  assert.deepEqual(lines.map(({ raw: _r, ...x }) => x), [{ lang: 'en', word: 'harbour' }, { lang: 'en', word: 'quay', ko: '부두' }, { lang: 'en', word: 'give up', ko: '그만두다' }, { lang: 'zh-TW', word: '垃圾' }, { lang: 'zh-TW', word: '包裹', ko: '소포' }]);
  assert.deepEqual(lines.map((x) => x.raw), ['harbour', '- quay: 부두', '2. give up\t그만두다', '垃圾', '包裹：소포']);
  assert.equal(parseWords(Array.from({ length: 300 }, (_, i) => `word${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join('\n')).length, 200);
  // 저장 층이 찾을 열쇠: 줄마다 한 묶음. 영어는 기본형도, 중국어는 그 단어
  assert.deepEqual(wordKeys(parseWords('harbours\n垃圾')), [{ lang: 'en', keys: ['harbours', 'harbour'] }, { lang: 'zh-TW', keys: ['垃圾'] }]);
});

test('찾기: 적어 온 뜻, 내 것, 낱말 파일, 사전의 순서. 어디에도 없으면 선택할 것이 없다(모르는 단어)', () => {
  const w = reading();
  const up = promote(en('quay', '부두, 선창'), '', DAY - 9);
  w.s.items.push(up.item);
  const lib = [en('harbour', '항구'), en('harbour', '은신처', { id: 'en:harbour:uw2', sense: 2, ex: [] }), en('quay', '부두, 선창')];
  const hits = findWords(parseWords('harbours: 포구\nquay\nzebrafish\n垃圾'), w.s, lib, DICT);
  assert.deepEqual(hits[0]!.choices.map((x) => [x.from, x.from === 'library' ? `${x.entry.ko}/${x.usable}` : x.from === 'dict' ? `${x.newId}/${x.ko}` : x.from === 'typed' ? x.ko : '']), [['typed', '포구'], ['library', '항구/true'], ['library', '은신처/false'], ['dict', 'en:harbour:d1/항구'], ['dict', 'en:harbour:d2/피난처']]);
  assert.deepEqual([hits[0]!.found, hits[1]!.found], ['harbour', undefined], '다른 기본형으로 찾았으면 그 꼴');
  // 내 글에서 그 단어가 든 줄: 두 줄까지
  assert.deepEqual(hits[0]!.places.map((p) => p.line), ['L1', 'L2']);
  // 이미 만난 단어: 낱말 파일의 같은 행은 다시 내지 않는다. 사전의 뜻은 낸다
  assert.deepEqual(hits[1]!.choices.map((x) => [x.from, x.from === 'mine' && x.card]), [['mine', false], ['dict', false]]);
  assert.deepEqual([hits[2]!.choices, hits[3]!.choices, hits[3]!.places], [[], [], []]);
});

test('넣기: 낱말 파일의 뜻은 그 예문과 함께, 사전의 뜻은 내 글의 줄에 걸려, 적어 온 뜻은 적은 문장과 함께 후보가 된다. 다음 날 그 문장으로 묻는다', () => {
  const w = reading();
  const lib = [en('weather', '날씨'), zh('垃圾', 'lèsè', '쓰레기')];
  const hits = findWords(parseWords('weather\nharbour\nquay: 선창\n垃圾'), w.s, lib, DICT);
  save(w, takeWord(w.s, hits[0]!, 0, at(DAY)));
  // 사전의 뜻: 문장은 내 글의 줄(자리만 걸고 문장의 사본은 만들지 않는다)
  const second = takeWord(w.s, hits[1]!, hits[1]!.choices.findIndex((x) => x.from === 'dict'), at(DAY));
  assert.deepEqual([second.variants, second.packs!.map((p) => p.lines.map((l) => l.spans.map((sp) => sp.item)))], [undefined, [[['en:harbour:d1'], ['en:harbour:d1']]]]);
  save(w, second);
  // 적어 온 뜻과 적은 문장
  save(w, takeWord(w.s, hits[2]!, 0, at(DAY), { text: 'We tied the boat to the quay at dusk.', ko: '해 질 녘에 배를 선창에 맸다.' }));
  save(w, takeWord(w.s, hits[3]!, 0, at(DAY)));
  const quay = w.s.items.find((it) => it.lemma === 'quay')!;
  const own = w.s.variants.find((v) => v.item === quay.id)!;
  assert.deepEqual([quay.by, quay.ko, own.id, sentenceId(own.id), own.text.slice(own.r[0]![0], own.r[0]![1])], ['user', '선창', `own:${quay.id}:1`, { kind: 'own', item: quay.id }, 'quay']);
  const id = w.s.packs[0]!.id;
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.dir, c.status, c.pinned, c.srcRef]), [
    ['en:weather:uw1', 'read', 'candidate', true, 'v:en:weather:uw1:1'], ['en:harbour:d1', 'read', 'candidate', true, `${id}/L1`], [quay.id, 'read', 'candidate', true, own.id], ['zh:垃圾:uw1', 'listen', 'candidate', true, 'v:zh:垃圾:uw1:1'],
  ]);
  // 이미 카드인 단어를 다시 넣어도 아무 일이 없다
  const again = findWords(parseWords('weather'), w.s, lib, DICT);
  assert.deepEqual([again[0]!.choices.map((x) => [x.from, x.from === 'mine' && x.card]), takeWord(w.s, again[0]!, 0, at(DAY))], [[['mine', true]], emptyChanges()]);
  const r = runDay(w, DAY + 1, ace);
  const asked = r.steps.flatMap((s) => (s.kind === 'review' ? [[s.screen.sentence.ref, s.screen.targets.map((t) => t.item.lemma).join()]] : []));
  assert.deepEqual(asked.sort(), [[`${id}/L1`, 'harbour'], [own.id, 'quay'], ['v:en:weather:uw1:1', 'weather'], ['v:zh:垃圾:uw1:1', '垃圾']].sort());
});

test('여럿을 한 변경으로: 같은 단어의 두 뜻, 같은 기본형으로 닿는 두 줄, 쌍둥이 행이 겹치지 않는다. 진행 중인 하루가 그 변경을 받는다', () => {
  const w = reading();
  const twin = en('run', '달리다', { id: 'en:run:uw2' });
  const lib = [en('run', '달리다'), twin, en('weather', '날씨')];
  // 200개까지: ran과 run은 줄이 둘이지만 같은 행에 닿는다
  const lines = parseWords(['ran', 'run', 'weather', 'harbour', ...Array.from({ length: 196 }, (_, i) => `mot${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}: 뜻${i}`)].join('\n'));
  const hits = findWords(lines, w.s, lib, DICT);
  const dictAt = (n: number, k: number) => hits[n]!.choices.findIndex((x) => x.from === 'dict' && x.newId.endsWith(`:d${k}`));
  const picks = [{ hit: hits[0]!, choice: 0 }, { hit: hits[1]!, choice: 0 }, { hit: hits[1]!, choice: 1 }, { hit: hits[2]!, choice: 0 }, { hit: hits[3]!, choice: dictAt(3, 1) }, { hit: hits[3]!, choice: dictAt(3, 2) }, ...hits.slice(4).map((hit) => ({ hit, choice: 0 }))];
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const ch = takeWords(w.s, picks, at(DAY, 5));
  save(w, ch);
  d = applyToDay(d, ch);
  const ids = w.s.items.map((it) => it.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(w.s.cards.map((c) => `${c.itemId}|${c.dir}`).filter((k, i, all) => all.indexOf(k) !== i), [], '카드가 겹치지 않는다');
  // run 한 행(ran과 run), 그 쌍둥이 행도 고르면 따로 들어온다, harbour는 두 뜻, 그리고 196개
  assert.deepEqual(w.s.cards.map((c) => c.itemId).filter((x) => !x.includes(':mot')).sort(), ['en:harbour:d1', 'en:harbour:d2', 'en:run:uw1', 'en:run:uw2', 'en:weather:uw1']);
  assert.equal(w.s.cards.length, 201);
  assert.deepEqual(w.s.packs[0]!.lines[0]!.spans.map((sp) => sp.item).sort(), ['en:harbour:d1', 'en:harbour:d2']);
  // 하루는 이어진다: 싣지 않은 카드의 열쇠를 알고, 끝까지 간다
  assert.ok(d.elsewhere?.includes('en:weather:uw1|read'));
  for (let guard = 0; guard < 300; guard++) {
    const r = readOf(d);
    if (!r && stepOf(d).kind === 'done') break;
    d = dispatch(d, { ...(r ? (r.kind === 'chunk' ? { type: 'next' } : { type: 'read', activeMs: 60_000 }) : ace(stepOf(d), d).e), at: d.seq } as never, at(DAY, 10 + guard));
    save(w, d.changes);
  }
  assert.equal(stepOf(d).kind, 'done');
  assert.equal(w.s.cards.length, 201);
});

test('문장이 없는 단어는 묻지 않고 빠지지도 않으며 문장을 기다리는 단어로 모인다. 문장을 더하면 그때부터 묻는다. 더한 문장은 고치면 바로 바뀌고 지울 수 있다', () => {
  const w = reading();
  const lib = [en('lantern', '등불', { ex: [] })];
  const hits = findWords(parseWords('lantern\nzebrafish: 제브라피시\n包裹: 소포'), w.s, lib, DICT);
  save(w, takeWords(w.s, hits.map((hit) => ({ hit, choice: 0 })), at(DAY)));
  assert.deepEqual(w.s.cards.map((c) => [c.itemId.split(':')[1], c.status, c.srcRef]), [['lantern', 'candidate', undefined], ['zebrafish', 'candidate', undefined], ['包裹', 'candidate', undefined]]);
  assert.equal(notebook(w.s, [], {}, 'recent', at(DAY)).rows.filter((x) => x.status === 'empty').length, 3);
  const waiting = unknownWords(w.s);
  assert.deepEqual(waiting.map((x) => [x.lang, x.word, x.ko, x.itemId === w.s.items.find((it) => it.lemma === x.word)!.id]), [['en', 'lantern', '등불', true], ['en', 'zebrafish', '제브라피시', true], ['zh-TW', '包裹', '소포', true]]);
  for (let i = 1; i <= 20; i++) assert.equal(runDay(w, DAY + i, ace).steps.filter((s) => s.kind === 'review').length, 0, `${i}일째: 문장 없는 단어는 묻지 않는다`);
  assert.equal(w.s.cards.length, 3, '20일이 지나도 빠지지 않는다');
  // 문장 더하기: 그 단어가 없으면 받지 않는다
  const item = w.s.items.find((it) => it.lemma === 'lantern')!;
  assert.deepEqual(addSentence(w.s, item.id, { text: 'The lamp was lit.' }, at(DAY + 21)), emptyChanges());
  save(w, addSentence(w.s, item.id, { text: 'She carried two lanterns down the hill.', ko: '그녀는 등불 둘을 들고 언덕을 내려갔다.' }, at(DAY + 21)));
  const ref = `own:${item.id}:1`;
  assert.deepEqual([w.s.variants.map((v) => v.id), w.s.cards.find((c) => c.itemId === item.id)!.srcRef, unknownWords(w.s).map((x) => x.word)], [[ref], ref, ['zebrafish', '包裹']]);
  assert.deepEqual(runDay(w, DAY + 22, ace).steps.flatMap((s) => (s.kind === 'review' ? [s.screen.targets[0]!.item.lemma] : [])), ['lantern']);
  // 더한 문장을 고친다: 문장이 바로 바뀌고 고침은 적지 않는다(원본이 없다). 표에도 나가지 않는다
  const fixed = fixLine(w.s, ref, { text: 'She carried a lantern down the hill.', ko: '고친 번역' }, at(DAY + 23));
  save(w, fixed);
  assert.deepEqual([w.s.variants[0]!.text, w.s.variants[0]!.ko, fixed.flags, fixRows(w.s)], ['She carried a lantern down the hill.', '고친 번역', [], []]);
  w.s.flags.push({ sentenceRef: ref, at: 1, kind: 'odd', resolved: false });
  assert.deepEqual(fixRows(w.s), [], '제외해도 표에 나가지 않는다');
  // 지우기: 문장이 없어지고 다시 문장을 기다린다. 자료실의 예문은 이 길로 지워지지 않는다
  save(w, removeSentence(w.s, ref, at(DAY + 24)));
  assert.deepEqual([w.s.variants, w.s.cards.find((c) => c.itemId === item.id)!.srcRef, unknownWords(w.s).map((x) => x.word)], [[], undefined, ['lantern', 'zebrafish', '包裹']]);
  assert.deepEqual(removeSentence({ ...w.s, variants: [{ id: 'v:en:weather:uw1:1', item: 'en:weather:uw1', text: 'x', ko: '', r: [[0, 1]] }] }, 'v:en:weather:uw1:1', at(DAY)), emptyChanges());
});

test('바깥 AI에 묻기: 단어만 보낸다. 뜻을 아는 단어는 그 뜻과 함께 보내 문장을 청한다. 답은 걸러서 미리 보이고, 넣으면 목록에서 빠진다', () => {
  const w = reading();
  save(w, askLater(w.s, parseWords('zebrafish\n垃圾\n一百塊'), true));
  const lib = [en('lantern', '등불', { ex: [] })];
  save(w, takeWord(w.s, findWords(parseWords('lantern'), w.s, lib, DICT)[0]!, 0, at(DAY)));
  // 교재(대화 묶음)의 단어는 목록에 들지 않는다: 문장이 없는 카드가 있어도 그 뜻을 밖으로 보내지 않는다
  const talk = builtin()[0]!;
  w.s.packs.push(talk);
  w.s.cards.push({ itemId: talk.items[0]!.id, dir: 'listen', status: 'candidate', evidenceAt: [DAY], reps: 0, lapses: 0, shown: {} });
  const lines = unknownWords(w.s);
  assert.deepEqual(lines.map((x) => [x.word, x.ko, x.itemId !== undefined]), [['zebrafish', undefined, false], ['垃圾', undefined, false], ['一百塊', undefined, false], ['lantern', '등불', true]]);
  const ask = askFor(lines);
  for (const part of ['zebrafish', '垃圾', 'lantern = 등불', '단어 | 읽기 | 뜻 | 예문 | 예문의 번역', '번체', '대만']) assert.ok(ask.includes(part), part);
  assert.ok(!ask.includes('harbour was quiet'), '글의 문장은 보내지 않는다');
  assert.ok(!askFor(lines.filter((x) => x.lang === 'en')).includes('번체'), '영어뿐이면 중국어의 조건은 적지 않는다');
  // 답: 표의 줄, 머리글과 빈 줄, 묻지 않은 단어, 뜻이 빈 줄, 그 단어가 없는 예문, 음절 수가 다른 읽기
  const answer = `| 단어 | 읽기 | 뜻 | 예문 | 예문의 번역 |\n|---|---|---|---|---|\n| zebrafish | | 제브라피시 | Zebrafish are small. | 제브라피시는 작다. |\n垃圾 | lèsè | 쓰레기 | 請把垃圾拿出去。 | 쓰레기를 내다 놓아 주세요.\n一百塊 | yìbǎi | 백 원 | 這個東西很貴。 | 이것은 비싸다.\nlantern | | 랜턴 | He lit the lantern. | 그는 등불을 켰다.\nunasked | | 뜻 | An unasked word. | 번역\n垃圾桶 | lèsètǒng | | |`;
  const sheet = readAnswer(answer, lines);
  const got = sheet.answers;
  assert.deepEqual([sheet.missing, sheet.extra.map((x) => [x.raw.split('|')[0]!.trim(), x.why])], [[], [['unasked', '묻지 않은 단어'], ['垃圾桶', '묻지 않은 단어']]]);
  assert.deepEqual(got.map((a) => [a.word, a.ko, a.read, a.ex?.text, a.dropped, a.itemId !== undefined]), [
    ['zebrafish', '제브라피시', undefined, 'Zebrafish are small.', [], false],
    ['垃圾', '쓰레기', 'lèsè', '請把垃圾拿出去。', [], false],
    ['一百塊', '백 원', undefined, undefined, ['read: 음절 수', 'ex: 그 말 없음'], false],
    ['lantern', '등불', undefined, 'He lit the lantern.', ['ko: 다른 뜻'], true],
  ]);
  save(w, takeAnswers(w.s, got, at(DAY)));
  const made = w.s.items.filter((it) => it.by === 'user');
  assert.deepEqual(made.map((it) => [it.lemma, it.ko, it.read, it.attrs?.from?.v, it.lang]), [['zebrafish', '제브라피시', undefined, 'answer', 'en'], ['垃圾', '쓰레기', 'lèsè', 'answer', 'zh-TW'], ['一百塊', '백 원', undefined, 'answer', 'zh-TW']]);
  assert.deepEqual(w.s.variants.map((v) => [v.text, v.ko, v.origin, sentenceId(v.id).kind, w.s.items.find((it) => it.id === v.item)!.lemma]), [['Zebrafish are small.', '제브라피시는 작다.', 'ai', 'own', 'zebrafish'], ['請把垃圾拿出去。', '쓰레기를 내다 놓아 주세요.', 'ai', 'own', '垃圾'], ['He lit the lantern.', '그는 등불을 켰다.', 'ai', 'own', 'lantern']]);
  // 뜻은 사용자의 것 그대로다. 남은 것은 문장을 받지 못한 단어 하나
  assert.equal(w.s.items.find((it) => it.lemma === 'lantern')!.ko, '등불');
  assert.deepEqual([w.s.settings.asked, unknownWords(w.s).map((x) => [x.word, x.ko])], [[], [['一百塊', '백 원']]]);
  assert.deepEqual(w.s.cards.filter((c) => c.itemId !== talk.items[0]!.id).map((c) => [c.itemId.split(':')[1], c.dir, c.status, c.srcRef !== undefined]), [['lantern', 'read', 'candidate', true], ['zebrafish', 'read', 'candidate', true], ['垃圾', 'listen', 'candidate', true], ['一百塊', 'listen', 'candidate', false]]);
});

test('말하기로 넘어가기(중국어): 익은 듣기 카드의 단어에 말하기 후보가 생긴다. 하루 2개까지, 예문의 번역이 상황 문구가 된다', () => {
  const w = steady(world(builtin().slice(0, 1)));
  w.s.settings.courses = [];
  // 순서는 가장 오래전에 물은 것부터, 같으면 ID의 순서다
  const rows = ['丙寅', '乙丑', '甲子', '丁卯'].map((x, i) => zh(x, ['bǐngyín', 'yǐchǒu', 'jiǎzǐ', 'dīngmǎo'][i]!, `뜻${i}`));
  const listen = (id: string, o: Partial<Card> = {}): Card => ({ itemId: id, dir: 'listen', status: 'active', pinned: true, evidenceAt: [DAY - 30], srcRef: `v:${id}:1`, s: 20, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, lastGrade: 3, reps: 3, lapses: 0, shown: {}, ...o });
  for (const e of rows) { const up = promote(e, '', DAY - 30); w.s.items.push(up.item); w.s.variants.push(...up.variants); }
  w.s.cards = [listen(rows[0]!.id), listen(rows[1]!.id), listen(rows[2]!.id), listen(rows[3]!.id, { reps: 2 })];
  assert.deepEqual(toSpeak(w.s, DAY, 9).map((c) => [c.itemId, c.dir, c.status, c.srcRef]), rows.slice(0, 3).map((e) => [e.id, 'produce', 'candidate', `v:${e.id}:1`]));
  // 조건: 마지막이 알았음, 간격 7일 이상, 번역 없는 예문은 쓰지 않는다
  assert.deepEqual(toSpeak({ ...w.s, cards: [listen(rows[0]!.id, { lastGrade: 1 }), listen(rows[1]!.id, { dueDay: DAY + 2 })] }, DAY, 9), []);
  assert.deepEqual(toSpeak({ ...w.s, variants: w.s.variants.map((v) => ({ ...v, ko: '' })) }, DAY, 9), []);
  save(w, startDay(w.s, at(DAY)).changes);
  assert.deepEqual(w.s.cards.filter((c) => c.dir === 'produce').map((c) => c.itemId), [rows[0]!.id, rows[1]!.id]);
  // 다음 날: 말하기로 묻는다. 앞면은 예문의 번역이다. 같은 단어를 듣기로는 그날 묻지 않는다
  const r = runDay(w, DAY + 1, ace);
  const said = r.steps.flatMap((s) => (s.kind === 'review' && s.screen.dir === 'produce' ? [[s.screen.targets[0]!.item.id, s.screen.cue]] : []));
  assert.deepEqual(said, [[rows[0]!.id, '이 뜻0은 좋다.'], [rows[1]!.id, '이 뜻1은 좋다.']]);
  const heard = r.steps.flatMap((s) => (s.kind === 'review' && s.screen.dir === 'listen' ? s.screen.targets.map((t) => t.item.id) : []));
  assert.ok(!heard.includes(rows[0]!.id) && !heard.includes(rows[1]!.id));
  assert.equal(toSpeak(w.s, DAY + 1, 9).some((c) => c.itemId === rows[0]!.id), false, '이미 말하기 카드가 있다');
});

test('급수의 표: 덱의 단어를 급수마다 익힘, 익히는 중, 기다림, 약함, 아직으로 센다', () => {
  const w = world([]);
  const rows = Array.from({ length: 7 }, (_, i) => zh(`${'甲乙丙丁戊己庚'[i]}子`, 'jiǎzǐ', `뜻${i}`));
  const deck: Deck = { id: 'k', name: '', kind: 'words', on: true, order: 1, createdDay: 1, query: { lang: 'zh-TW' } };
  const card = (i: number, o: Partial<Card>): Card => ({ itemId: rows[i]!.id, dir: 'listen', status: 'active', evidenceAt: [1], srcRef: `v:${rows[i]!.id}:1`, s: 5, d: 5, dueDay: DAY + 5, lastDay: DAY - 1, lastGrade: 3, reps: 2, lapses: 0, shown: {}, ...o });
  for (const e of rows.slice(0, 6)) { const up = promote(e, '', DAY - 30); w.s.items.push(up.item); w.s.variants.push(...up.variants); }
  // 0: 알았음(카드 없음), 1: 익힘, 2: 익히는 중, 3: 약함, 4: 후보, 5: 익히는 중(다른 급수), 6: 아직
  w.s.cards = [card(1, { s: 30 }), card(2, {}), card(3, { lastGrade: 1 }), card(4, { status: 'candidate', s: undefined }), card(5, {})];
  const m = { ids: rows.map((e) => e.id), keys: rows.map((e) => e.key), levels: ['hsk:1', 'hsk:1', 'hsk:1', 'hsk:1', 'hsk:1', 'hsk:2', ''] };
  assert.deepEqual(levelTable(w.s, deck, m, at(DAY)), [
    { level: 'hsk:1', total: 5, stable: 2, learning: 1, waiting: 1, weak: 1, unseen: 0 },
    { level: 'hsk:2', total: 1, stable: 0, learning: 1, waiting: 0, weak: 0, unseen: 0 },
    { level: '', total: 1, stable: 0, learning: 0, waiting: 0, weak: 0, unseen: 1 },
  ]);
});

test('병음을 글자마다의 음절로 나눈다. 나눌 수 없으면 null', () => {
  assert.deepEqual([syllables('愛好', 'àihào'), syllables('半天', 'bàntiān'), syllables('西安', "Xī'ān"), syllables('女兒', 'nǚ’ér'), syllables('一百塊', 'yìbǎi kuài'), syllables('垃圾', 'lèsè')], [['ài', 'hào'], ['bàn', 'tiān'], ['Xī', 'ān'], ['nǚ', 'ér'], ['yì', 'bǎi', 'kuài'], ['lè', 'sè']]);
  assert.deepEqual([syllables('這兒', 'zhèr'), syllables('一百塊', 'yìbǎi'), syllables('誰', 'shéi/shuí'), syllables('好', 'hǎo')], [null, null, null, ['hǎo']]);
});

test('창구의 형(WordsEngine)과 내보낸 함수가 맞는다', () => {
  const api: WordsEngine = { parseWords, wordKeys, findWords, takeWord, takeWords, addSentence, removeSentence, removeWord, askLater, unknownWords, askFor, readAnswer, mainlandReads, takeAnswers, toSpeak, levelTable, syllables };
  assert.equal(Object.keys(api).length, 17);
});

test('찾기: 사전이 바탕말로 알려 준 단어, 활용된 표현', () => {
  const w = reading();
  // 저장 층이 주는 모양: 그 단어의 줄에는 뜻이 없고 바탕말이 적혀 있으며, 바탕말의 줄이 함께 온다
  const dict: DictEntry[] = [{ key: 'organisational', ko: [], base: 'organization' }, { key: 'organization', ko: ['조직', '단체'] }, ...DICT];
  const lib = [en('give up', '그만두다'), en('come up with', '생각해 내다')];
  const lines = parseWords('organisational\nharbours\ngave up\ncame up with');
  assert.deepEqual(wordKeys(lines).map((x) => x.keys), [['organisational'], ['harbours', 'harbour'], ['gave up', 'give up'], ['came up with', 'come up with']]);
  const hits = findWords(lines, w.s, lib, dict);
  assert.deepEqual(hits.map((h) => [h.found, h.choices.map((x) => (x.from === 'dict' ? `${x.newId}=${x.ko}` : x.from === 'library' ? x.entry.id : x.from))]), [
    ['organization', ['en:organization:d1=조직', 'en:organization:d2=단체']],
    ['harbour', ['en:harbour:d1=항구', 'en:harbour:d2=피난처']],
    ['give up', ['en:give up:up1']],
    ['come up with', ['en:come up with:up1']],
  ]);
});

test('더한 문장을 제외한 뒤 지워도, 다음에 더한 문장은 그 번호를 다시 쓰지 않는다(옛 제외가 새 문장을 가리지 않는다)', () => {
  const w = reading();
  save(w, takeWord(w.s, findWords(parseWords('lantern: 등불'), w.s, [], [])[0]!, 0, at(DAY)));
  const item = w.s.items.find((it) => it.lemma === 'lantern')!;
  save(w, addSentence(w.s, item.id, { text: 'The lantern went out.' }, at(DAY)));
  w.s.flags.push({ sentenceRef: `own:${item.id}:1`, at: 1, kind: 'odd', resolved: false });
  save(w, removeSentence(w.s, `own:${item.id}:1`, at(DAY)));
  save(w, addSentence(w.s, item.id, { text: 'A lantern hung by the door.' }, at(DAY)));
  assert.deepEqual([w.s.variants.map((v) => v.id), unknownWords(w.s)], [[`own:${item.id}:2`], []]);
});

test('답 읽기: 바깥 AI가 실제로 주는 모양들을 읽는다(굵은 글씨, 글머리표와 번호, 전각 세로줄, 탭, 읽기 칸이 빠진 줄, 숫자 성조)', () => {
  const zhw = (word: string, o = {}) => ({ lang: 'zh-TW' as const, word, ...o });
  const enw = (word: string, o = {}) => ({ lang: 'en' as const, word, ...o });
  const one = (text: string, asked: Parameters<typeof readAnswer>[1]) => readAnswer(text, asked).answers.map((a) => [a.word, a.read, a.ko, a.ex?.text, a.ex?.ko, a.dropped]);
  const want = [['捷運', 'jiéyùn', '지하철', '我坐捷運。', '지하철을 탄다.', []]];
  for (const text of [
    '| **捷運** | jiéyùn | 지하철 | 我坐**捷運**。 | 지하철을 탄다. |',
    '- 捷運 | jiéyùn | 지하철 | 我坐捷運。 | 지하철을 탄다.',
    '3) `捷運` ｜ jiéyùn ｜ 지하철 ｜ 我坐捷運。 ｜ 지하철을 탄다.',
    '捷運\tjiéyùn\t지하철\t我坐捷運。\t지하철을 탄다.',
    '捷運 | jie2yun4 | 지하철 | 我坐捷運。 | 지하철을 탄다.',
  ]) assert.deepEqual(one(text, [zhw('捷運')]), want, text);
  // 영어: 읽기 칸이 빠졌거나 줄표만 있는 줄. 영어 문장을 뜻으로 받지 않는다
  const ladder = [['ladder', undefined, '사다리', 'He climbed the ladder.', '그는 사다리를 올랐다.', []]];
  for (const text of ['1. ladder | 사다리 | He climbed the ladder. | 그는 사다리를 올랐다.', 'ladder | - | 사다리 | He climbed the ladder. | 그는 사다리를 올랐다.', '**ladder** |  | 사다리 | He climbed the **ladder**. | 그는 사다리를 올랐다.']) assert.deepEqual(one(text, [enw('ladder')]), ladder, text);
  // 성조가 없는 읽기는 받지 않고 그 이유를 적는다. 경성뿐인 한 글자는 받는다
  assert.deepEqual(one('捷運 | jieyun | 지하철 | 我坐捷運。 | 탄다', [zhw('捷運')]), [['捷運', undefined, '지하철', '我坐捷運。', '탄다', ['read: 성조 없음']]]);
  assert.deepEqual(one('嗎 | ma | 의문을 나타냄 | 你好嗎？ | 안녕하세요?', [zhw('嗎')])[0]!.slice(0, 2), ['嗎', 'ma']);
});

test('답 읽기: 같은 단어의 두 뜻은 뜻으로 가르고, 가르지 못하면 넣지 않고 이유를 낸다. 간체는 표시한다. 답이 없는 단어와 어디에도 속하지 않는 줄을 함께 돌려준다', () => {
  const a = { lang: 'en' as const, word: 'pace', ko: '보조', itemId: 'A' };
  const b = { lang: 'en' as const, word: 'pace', ko: '속도', itemId: 'B' };
  // 물은 순서와 다르게 온 답, 둘째 뜻에만 온 답: 뜻으로 제 항목에 간다
  const swapped = readAnswer('pace | | 속도 | He kept a good pace. | 좋은 속도를 유지했다.\npace | | 보조 | She fell out of pace. | 보조가 어긋났다.', [a, b]);
  assert.deepEqual(swapped.answers.map((x) => [x.itemId, x.ko, x.ex?.text]), [['B', '속도', 'He kept a good pace.'], ['A', '보조', 'She fell out of pace.']]);
  const second = readAnswer('pace | | 속도 | He kept a good pace. | 번역', [a, b]);
  assert.deepEqual([second.answers.map((x) => x.itemId), second.missing.map((x) => x.itemId)], [['B'], ['A']]);
  // 뜻 칸이 비었거나 어느 뜻과도 맞지 않으면: 틀린 문장을 붙이느니 넣지 않는다
  const unclear = readAnswer('pace | | | He kept a good pace. | 번역\npace | | 걸음걸이의 폭 | A short pace. | 번역', [a, b]);
  assert.deepEqual([unclear.answers, unclear.extra.map((x) => x.why), unclear.missing.map((x) => x.itemId)], [[], ['어느 뜻인지 모름', '어느 뜻인지 모름'], ['A', 'B']]);
  // 그 단어로 물은 것이 하나뿐이면 뜻이 달라도 그 단어의 것이다
  assert.deepEqual(readAnswer('pace | | 빠르기 | He kept a good pace. | 번역', [b]).answers.map((x) => [x.itemId, x.ko]), [['B', '속도']]);
  // 간체: 단어가 간체로 돌아오면 번체의 그 단어로 받고, 간체가 든 예문은 받지 않고 적는다
  const simp = readAnswer('捷运 | jiéyùn | 지하철 | 我坐捷运。 | 탄다\n垃圾 | lèsè | 쓰레기 | 这是垃圾。 | 쓰레기다', [{ lang: 'zh-TW', word: '捷運' }, { lang: 'zh-TW', word: '垃圾' }, { lang: 'zh-TW', word: '公車' }]);
  assert.deepEqual(simp.answers.map((x) => [x.word, x.read, x.ex, x.dropped]), [['捷運', 'jiéyùn', undefined, ['ex: 간체']], ['垃圾', 'lèsè', undefined, ['ex: 간체']]]);
  assert.deepEqual([simp.missing.map((x) => x.word), simp.extra], [['公車'], []]);
  // 번체에서도 쓰는 글자(后, 几, 据)는 간체로 보지 않는다
  assert.deepEqual(readAnswer('皇后 | huánghòu | 황후 | 皇后在茶几旁邊。 | 번역', [{ lang: 'zh-TW', word: '皇后' }]).answers.map((x) => [x.ex?.text, x.dropped]), [['皇后在茶几旁邊。', []]]);
  // 칸이 나뉜 줄은 읽지 못해도 돌려준다. 칸이 없는 줄(머리말)은 답이 아니다
  assert.deepEqual(readAnswer('다음은 답입니다.\n公車 |', [{ lang: 'zh-TW', word: '公車' }]).extra, [{ raw: '公車 |', why: '뜻 없음' }]);
});

test('줄 읽기: 공책에 적은 모양들. 한글로 끝나면 그것이 뜻이고, 병음은 뗀다. 쉼표로 이은 단어들은 나눈다. 모르겠으면 줄을 그대로 둔다', () => {
  const got = (text: string) => parseWords(text).map((x) => [x.lang, x.word, x.ko]);
  assert.deepEqual(got('危險 wéixiǎn 위험하다\n捷運(지하철)\n公車 gōngchē\nladder 사다리\nlook after (돌보다)'), [['zh-TW', '危險', '위험하다'], ['zh-TW', '捷運', '지하철'], ['zh-TW', '公車', undefined], ['en', 'ladder', '사다리'], ['en', 'look after', '돌보다']]);
  assert.deepEqual(got('捷運, 公車、火車\nladder, give up; quay'), [['zh-TW', '捷運', undefined], ['zh-TW', '公車', undefined], ['zh-TW', '火車', undefined], ['en', 'ladder', undefined], ['en', 'give up', undefined], ['en', 'quay', undefined]]);
  assert.deepEqual(parseWords('捷運, 公車').map((x) => x.raw), ['捷運, 公車', '捷運, 公車'], '적은 줄은 그대로 남는다');
  // 나누지 않는 것: 뜻이 붙은 줄, 두 언어가 섞인 줄
  assert.deepEqual(got('however, 그러나\n捷運, ladder'), [['en', 'however', '그러나'], ['zh-TW', '捷運, ladder', undefined]]);
});

test('글에서 뜻 없이 표시만 한 단어: 답을 넣으면 목록에서 빠지고 그 자리가 그 뜻으로 걸려 그 줄로 묻는다. 빼면 물음만 빠지고 글의 표시는 남는다', () => {
  const w = reading();
  const id = w.s.packs[0]!.id;
  const text = w.s.packs[0]!.lines[0]!.text;
  const mark = (word: string) => ({ line: 'L1', r: [text.indexOf(word), text.indexOf(word) + word.length] as [number, number], word });
  w.s.progress[0]!.unknown = [mark('grey'), mark('weather')];
  assert.deepEqual(unknownWords(w.s).map((x) => x.word), ['grey', 'weather']);
  // 빼기: 물음만 빠진다. 다시 넣을 수 있다
  save(w, askLater(w.s, [{ lang: 'en', word: 'weather' }], false));
  assert.deepEqual([unknownWords(w.s).map((x) => x.word), w.s.progress[0]!.unknown!.map((u) => u.word)], [['grey'], ['grey', 'weather']]);
  save(w, askLater(w.s, [{ lang: 'en', word: 'weather' }], true));
  assert.deepEqual(unknownWords(w.s).map((x) => x.word), ['weather', 'grey']);
  save(w, askLater(w.s, [{ lang: 'en', word: 'weather' }], false));
  // 답을 넣음: 카드는 사용자가 그 단어를 만난 글의 줄에서 시작한다(글에서 찾아본 단어와 같은 카드). 받은 예문은 나중에 바뀌어 나올 문장이다
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const ch = takeAnswers(w.s, readAnswer('grey | | 회색의 | The sky was grey all day. | 하늘은 종일 잿빛이었다.', unknownWords(w.s)).answers, at(DAY, 3));
  save(w, ch);
  d = applyToDay(d, ch);
  const item = w.s.items.find((it) => it.lemma === 'grey')!;
  assert.deepEqual([unknownWords(w.s), w.s.progress[0]!.unknown!.map((u) => u.word), w.s.packs[0]!.lines[0]!.spans.map((sp) => sp.item), w.s.cards.map((c) => [c.itemId, c.srcRef, c.pinned, c.priority]), w.s.variants.map((v) => [v.id, v.origin])], [[], ['weather'], [item.id], [[item.id, `${id}/L1`, undefined, 3]], [[`own:${item.id}:1`, 'ai']]]);
  const asked = runDay({ s: structuredClone(w.s), log: [] }, DAY + 1, ace).steps.flatMap((x) => (x.kind === 'review' ? [x.screen.sentence.ref] : []));
  assert.deepEqual(asked, [`${id}/L1`], '처음 묻는 문장은 글의 그 줄이다');
  // 하루가 그 글을 들고 있어도 표시가 되살아나지 않는다
  if (d.packs[id]) assert.deepEqual([d.progress[id]?.unknown?.map((u) => u.word), d.packs[id]!.lines[0]!.spans.map((sp) => sp.item)], [['weather'], [item.id]]);
  // 그 열쇠의 항목이 생기면(다른 길로 뜻이 생겨도) 물을 목록에 다시 나오지 않는다
  w.s.progress[0]!.unknown = [mark('grey')];
  assert.deepEqual(unknownWords(w.s), []);
});

test('찾기: 꼬리를 떼어 어림한 기본형은 적은 단어가 어디에도 없을 때만 쓴다. 확실한 불규칙 꼴(ran → run)은 그 뜻이 먼저 나온다', () => {
  const w = reading();
  const dict: DictEntry[] = [{ key: 'ladder', ko: ['사다리'] }, { key: 'lad', ko: ['소년'] }, { key: 'ran', ko: ['란'] }, { key: 'run', ko: ['달리다', '운영하다'] }, { key: 'harbour', ko: ['항구'] }];
  const hits = findWords(parseWords('ladder\nran\nharbours'), w.s, [en('run', '뛰다')], dict);
  const shown = (i: number) => hits[i]!.choices.map((x) => (x.from === 'dict' ? `${x.lemma}=${x.ko}` : x.from === 'library' ? `${x.entry.lemma}=${x.entry.ko}` : x.from));
  assert.deepEqual([hits[0]!.found, shown(0)], [undefined, ['ladder=사다리']]);
  assert.deepEqual([hits[1]!.found, shown(1)], ['run', ['run=뛰다', 'run=달리다', 'run=운영하다', 'ran=란']]);
  assert.deepEqual([hits[2]!.found, shown(2)], ['harbour', ['harbour=항구']]);
});

test('대륙의 읽기로 돌아온 답은 받되 표시한다: 낱말 파일이 그 글자의 대륙 읽기를 알고 있고, 그 읽기가 파일에서 드물 때', () => {
  const row = (lemma: string, read: string, readCN?: string) => ({ lemma, read, ...(readCN ? { extra: { readCN } } : {}) });
  // 지어낸 파일의 줄: 垃圾과 期는 대만 읽기와 다른 대륙 읽기가 적혀 있다. 說은 한 단어에서만 다르고 그 읽기(shuō)는 다른 단어에서 흔하다. 地方은 경성만 다르다
  const rows = [row('垃圾', 'lèsè', 'lājī'), row('星期', 'xīngqí', 'xīngqī'), row('日期', 'rìqí', 'rìqī'), row('學期', 'xuéqí'), row('期末', 'qīmò'), row('說服', 'shuìfú', 'shuōfú'), row('說', 'shuō'), row('說話', 'shuōhuà'), row('小說', 'xiǎoshuō'), row('地方', 'dìfāng', 'dìfang'), row('不對', 'búduì', 'bùduì')];
  const table = mainlandReads(rows);
  assert.deepEqual(table, { 垃: ['la1'], 圾: ['ji1'], 期: ['qi1'] });
  const asked = [{ lang: 'zh-TW' as const, word: '垃圾' }, { lang: 'zh-TW' as const, word: '期待' }, { lang: 'zh-TW' as const, word: '說明' }, { lang: 'zh-TW' as const, word: '捷運' }];
  const got = readAnswer('垃圾 | lājī | 쓰레기 | |\n期待 | qídài | 기대하다 | |\n說明 | shuōmíng | 설명하다 | |\n捷運 | jiéyùn | 지하철 | |', asked, table).answers;
  assert.deepEqual(got.map((a) => [a.word, a.read, a.twCheck, a.dropped]), [['垃圾', 'lājī', '垃圾', []], ['期待', 'qídài', undefined, []], ['說明', 'shuōmíng', undefined, []], ['捷運', 'jiéyùn', undefined, []]]);
  // 표가 없으면 전과 같다
  assert.equal(readAnswer('垃圾 | lājī | 쓰레기 | |', asked).answers[0]!.twCheck, undefined);
});

test('이미 있던 글이 변경에 실려 와도 오늘의 새 글이 되지 않는다(단어 넣기, 앱을 열 때의 손질). 다 읽은 글의 진행은 그대로다', () => {
  for (const when of ['복습 중', '다시 읽기 앞', '하루를 마친 뒤'] as const) {
    const w = reading();
    const id = w.s.packs[0]!.id;
    // 덱에서 배운 단어 하나가 오늘 기한이다(복습이 있다)
    const up = promote(en('quay', '부두'), '', DAY - 9);
    w.s.items.push(up.item);
    w.s.variants.push(...up.variants);
    w.s.cards.push({ itemId: up.item.id, dir: 'read', status: 'active', pinned: true, evidenceAt: [DAY - 9], srcRef: up.variants[0]!.id, s: 3, d: 5, dueDay: DAY, lastDay: DAY - 3, reps: 2, lapses: 0, shown: {} });
    runDay(w, DAY - 1, ace);
    const before = structuredClone(w.s.progress.find((p) => p.packId === id)!);
    assert.equal(before.status, 'done');
    let d = startDay(w.s, at(DAY));
    save(w, d.changes);
    const send = (e: object) => { d = dispatch(d, { ...e, at: d.seq } as never, at(DAY, d.seq * 9 + 9)); save(w, d.changes); };
    if (when !== '복습 중') while (d.phase === 'review') send(ace(stepOf(d), d).e);
    if (when === '하루를 마친 뒤') for (let guard = 0; guard < 50 && !(readOf(d) === null && stepOf(d).kind === 'done'); guard++) { const r = readOf(d); send(r ? (r.kind === 'chunk' ? { type: 'next' } : { type: 'read', activeMs: 60_000 }) : ace(stepOf(d), d).e); }
    const mine = structuredClone(w.s.progress.find((p) => p.packId === id)!);
    const state = () => [d.phase, d.record.done, d.nextPack, d.unread, d.packLeft, Object.keys(d.packs).sort()];
    const was = state();
    // 그 글의 줄에 단어를 건 변경(단어 넣기)과, 글을 그대로 실은 변경(앱을 열 때의 손질)
    const hits = findWords(parseWords('harbour'), w.s, [], DICT);
    for (const ch of [takeWord(w.s, hits[0]!, hits[0]!.choices.findIndex((x) => x.from === 'dict'), at(DAY, 500)), { ...emptyChanges(), packs: [structuredClone(w.s.packs[0]!)] }]) {
      assert.ok(ch.packs?.some((p) => p.id === id), when);
      save(w, ch);
      d = applyToDay(d, ch);
    }
    assert.deepEqual(state(), was, when);
    // 하루를 끝까지 가도 그 글의 진행은 다시 읽은 것만 달라진다
    for (let guard = 0; guard < 60 && !(readOf(d) === null && d.phase === 'done'); guard++) { const r = readOf(d); send(r ? (r.kind === 'chunk' ? { type: 'next' } : { type: 'read', activeMs: 60_000 }) : ace(stepOf(d), d).e); }
    const after = w.s.progress.find((p) => p.packId === id)!;
    assert.deepEqual([after.status, after.startedDay, after.endedDay, after.lookups, after.wpm.slice(0, before.wpm.length)], [before.status, before.startedDay, before.endedDay, mine.lookups, before.wpm], when);
  }
  // 정말 새 글은 전처럼 오늘의 글이 된다. 옛 버전에서 시작한 하루(가진 글의 목록이 없다)는 새 글을 다음 학습일로 둔다
  const w = reading();
  runDay(w, DAY - 1, ace);
  let d = startDay(w.s, at(DAY));
  const fresh = planText(STORY.replace('harbour', 'market'), '', w.s, at(DAY, 1)).packs;
  const reads = (x: typeof d) => x.stages.filter((st) => st.kind === 'READ').map((st) => st.pack);
  assert.deepEqual(reads(applyToDay(d, { ...emptyChanges(), packs: fresh })), [fresh[0]!.id]);
  const { had: _h, ...old } = d;
  d = applyToDay(old, { ...emptyChanges(), packs: fresh });
  assert.deepEqual([reads(d), d.unread ?? [], d.packLeft], [[], [], old.packLeft]);
});

test('손으로 넣은 중국어 단어의 읽기: 줄에 적은 병음을 받고, 문장을 기다리던 단어는 답의 읽기를 받는다(있던 읽기는 사용자의 것이다). 읽기가 없는 단어에 읽기를 넣을 수 있다', () => {
  const w = world([]);
  const lines = parseWords('危險 wéixiǎn 위험하다\n公車 gōngchē\n包裹: 소포\n垃圾 lese 쓰레기');
  assert.deepEqual(lines.map((x) => [x.word, x.read, x.ko]), [['危險', 'wéixiǎn', '위험하다'], ['公車', 'gōngchē', undefined], ['包裹', undefined, '소포'], ['垃圾', undefined, '쓰레기']]);
  save(w, takeWords(w.s, findWords(lines, w.s, [], []).filter((h) => h.choices.length).map((hit) => ({ hit, choice: 0 })), at(DAY)));
  assert.deepEqual(w.s.items.map((it) => [it.lemma, it.read, it.ko]), [['危險', 'wéixiǎn', '위험하다'], ['包裹', undefined, '소포'], ['垃圾', undefined, '쓰레기']]);
  // 답: 읽기가 없던 단어는 받고, 있던 단어의 읽기는 그대로다
  const asked = unknownWords(w.s);
  const sheet = readAnswer('包裹 | bāoguǒ | 소포 | 我收到包裹了。 | 소포를 받았다.\n危險 | wēixiǎn | 위험하다 | 這裡很危險。 | 여기는 위험하다.', asked);
  save(w, takeAnswers(w.s, sheet.answers, at(DAY, 5)));
  assert.deepEqual(w.s.items.map((it) => [it.lemma, it.read]), [['危險', 'wéixiǎn'], ['包裹', 'bāoguǒ'], ['垃圾', undefined]]);
  // 읽기가 없는 단어에 읽기를 넣는다(고치기의 길). 그 뒤로 성조를 물을 수 있다
  const item = w.s.items.find((it) => it.lemma === '垃圾')!;
  save(w, fixItem(w.s, item.id, { read: 'lèsè' }, at(DAY, 9)));
  assert.equal(w.s.items.find((it) => it.id === item.id)!.read, 'lèsè');
  assert.equal(drillCount(w.s, [], {}, 'tone', at(DAY, 10)), 3);
});

// ── 0.8.0의 검토에서 나온 것 ──────────────────────────────

test('손으로 넣은 단어가 걸린 글의 자리에서 다른 뜻을 선택하거나 선택을 거두어도 그 단어와 카드는 남는다: 자리만 빠지고 처음 문장이 옮겨 간다', () => {
  const w = reading();
  const id = w.s.packs[0]!.id;
  save(w, takeWord(w.s, findWords(parseWords('harbour: 포구'), w.s, [], DICT)[0]!, 0, at(DAY)));
  const item = w.s.items.find((it) => it.ko === '포구')!;
  assert.deepEqual(w.s.cards.map((c) => [c.itemId, c.pinned, c.srcRef]), [[item.id, true, `${id}/L1`]]);
  let d = startDay(w.s, at(DAY + 1));
  save(w, d.changes);
  const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as never, at(DAY + 1, d.seq * 7 + 7)); const moved = next !== d; if (moved) save(w, next.changes); d = next; return moved; };
  while (d.phase === 'review') send({ type: 'flag' });
  const r = readOf(d)!;
  const a = r.pack.lines[0]!.text.indexOf('harbour');
  // 그 자리에서 사전의 다른 뜻을 선택
  assert.ok(send({ type: 'pick', line: 0, rank: 0, sense: { from: 'dict', lemma: 'harbour', ko: '항구', kind: 'word', r: [[a, a + 7]], newId: 'en:harbour:d1' } }));
  const card = () => w.s.cards.find((c) => c.itemId === item.id);
  assert.deepEqual([w.s.items.some((it) => it.id === item.id), card()?.pinned, card()?.srcRef, w.s.packs[0]!.lines[0]!.spans.map((sp) => sp.item)], [true, true, `${id}/L2`, ['en:harbour:d1']]);
  // 남은 자리에서 선택을 거둠: 자리만 빠진다
  const b = r.pack.lines[1]!.text.indexOf('harbour');
  assert.ok(send({ type: 'unpick', line: 1, word: [b, b + 7] }));
  assert.deepEqual([w.s.items.some((it) => it.id === item.id), card()?.status, card()?.pinned, card()?.srcRef, w.s.packs[0]!.lines[1]!.spans], [true, 'candidate', true, undefined, []]);
  assert.deepEqual(d.struck ?? [], []);
});

test('거둘 때 지우는 항목은 오늘 그 선택으로 생긴 것뿐이다: 전에 놓친 표현을 다시 선택했다 거두어도 표현장에 남는다', () => {
  const w = reading();
  w.s.items.push({ id: 'en:quay:d1', rev: 1, kind: 'word', lemma: 'quay', ko: '부두', by: 'dict', lang: 'en', met: DAY - 30 });
  w.s.marks.push({ itemId: 'en:quay:d1', at: 1, lost: [{ day: DAY - 10, dir: 'read' }] });
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as never, at(DAY, d.seq * 7 + 7)); const moved = next !== d; if (moved) save(w, next.changes); d = next; return moved; };
  const r = readOf(d)!;
  const a = r.pack.lines[0]!.text.indexOf('quay');
  const mine = lookup(d.packs[r.pack.id]!, 0, a, w.s, [], DICT).senses.find((x) => x.itemId === 'en:quay:d1')!;
  assert.ok(send({ type: 'pick', line: 0, rank: 0, sense: mine }));
  assert.equal(w.s.cards.length, 1);
  assert.ok(send({ type: 'unpick', line: 0, word: [a, a + 4] }));
  assert.deepEqual([w.s.cards, w.s.items.map((it) => it.id), w.s.marks[0]!.lost!.length], [[], ['en:quay:d1'], 1]);
  // 오늘 이 선택으로 생긴 항목은 거두면 없어진다
  const h = r.pack.lines[0]!.text.indexOf('harbour');
  send({ type: 'pick', line: 0, rank: 0, sense: { from: 'dict', lemma: 'harbour', ko: '항구', kind: 'word', r: [[h, h + 7]], newId: 'en:harbour:d1' } });
  send({ type: 'unpick', line: 0, word: [h, h + 7] });
  assert.deepEqual(w.s.items.map((it) => it.id), ['en:quay:d1']);
});

test('옛 버전에서 시작한 하루: 복습 문장 속의 누르지 않은 밑줄 표현의 뜻을 열면 카드와 함께 항목도 저장된다', () => {
  const w = reading();
  const id = w.s.packs[0]!.id;
  const text = w.s.packs[0]!.lines[0]!.text;
  // 그 줄에 밑줄만 그어진 낱말 파일의 표현(항목이 아니다)과, 그 줄로 묻는 다른 단어의 카드
  const expr = en('long grey', '길고 잿빛인');
  w.s.packs[0]!.lines[0]!.spans.push({ item: expr.id, r: [[text.indexOf('long grey'), text.indexOf('long grey') + 9]] });
  w.s.items.push({ id: 'en:quay:d1', rev: 1, kind: 'word', lemma: 'quay', ko: '부두', by: 'dict', lang: 'en', met: DAY - 9 });
  w.s.packs[0]!.lines[0]!.spans.push({ item: 'en:quay:d1', r: [[text.indexOf('quay'), text.indexOf('quay') + 4]] });
  w.s.cards.push({ itemId: 'en:quay:d1', dir: 'read', status: 'active', evidenceAt: [DAY - 9], srcRef: `${id}/L1`, s: 3, d: 5, dueDay: DAY, lastDay: DAY - 3, reps: 2, lapses: 0, shown: {} });
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  // 0.5.1의 하루는 글이 들고 있던 사본을 하루에 싣고 있었다
  d = { ...d, items: { ...d.items, [expr.id]: promote(expr, '').item } };
  const step = stepOf(d);
  assert.ok(step.kind === 'review' && step.screen.sentence.ref === `${id}/L1`);
  d = dispatch(d, { type: 'lookup', itemId: expr.id, pos: text.indexOf('long grey'), line: 0, at: d.seq }, at(DAY, 5));
  save(w, d.changes);
  assert.deepEqual([w.s.cards.some((c) => c.itemId === expr.id), w.s.items.some((it) => it.id === expr.id && it.by === 'library' && it.lang === 'en'), notebook(w.s, [], {}, 'recent', at(DAY)).rows.some((x) => x.item.id === expr.id)], [true, true, true]);
});

test('공책과 표에서 온 줄: 병음이 칸이나 괄호에 있어도 단어와 뜻이 깨끗하다. 깨끗하지 않은 줄은 표시한다(화면이 미리 고르지 않는다)', () => {
  const got = (text: string) => parseWords(text).map((x) => [x.word, x.read, x.ko, x.doubt]);
  assert.deepEqual(got('危險\twéixiǎn\t위험하다\n捷運(jiéyùn) 지하철\n公車 [gōngchē] 버스\n① 垃圾 쓰레기\n※ 包裹: 소포\n– 「火車」 기차。\n危險 ㄨㄟˊ ㄒㄧㄢˇ 위험하다\n위험 (형용사)'), [
    ['危險', 'wéixiǎn', '위험하다', undefined], ['捷運', 'jiéyùn', '지하철', undefined], ['公車', 'gōngchē', '버스', undefined], ['垃圾', undefined, '쓰레기', undefined], ['包裹', undefined, '소포', undefined], ['火車', undefined, '기차', undefined],
  ]);
  assert.deepEqual(got('ladder\t사다리\nlook after (phrasal) 돌보다\nharbour: 항구 (명사)'), [['ladder', undefined, '사다리', undefined], ['look after', undefined, '돌보다', undefined], ['harbour', undefined, '항구 (명사)', undefined]]);
  // 가르지 못한 것: 단어나 뜻에 병음이나 괄호가 남았다
  assert.deepEqual(got('垃圾 abc 쓰레기\n公車{gōngchē}: 버스').map((x) => x[3]), [true, true]);
});

test('뜻이 생긴 단어는 물을 목록에서 빠진다(어느 길로 생겼든). 적어 온 뜻은 이미 만난 단어에도 맨 위의 선택으로 남는다', () => {
  const w = reading();
  save(w, askLater(w.s, parseWords('harbour\nzebrafish\nquay'), true));
  // 목록으로: 적어 온 뜻. 검색으로: 사전의 뜻. 글에서: 다른 길로 생긴 항목
  const hits = findWords(parseWords('zebrafish: 제브라피시\nharbour'), w.s, [], DICT);
  save(w, takeWords(w.s, [{ hit: hits[0]!, choice: 0 }, { hit: hits[1]!, choice: 0 }], at(DAY)));
  assert.deepEqual(w.s.settings.asked, [{ lang: 'en', word: 'quay' }]);
  w.s.items.push({ id: 'en:quay:d1', rev: 1, kind: 'word', lemma: 'quay', ko: '부두', by: 'dict', lang: 'en', met: DAY });
  assert.deepEqual(unknownWords(w.s).filter((x) => !x.itemId), []);
  // 이미 만난 단어(카드가 있다)에 다른 뜻을 적어 옴: 그 뜻이 맨 위이고, 넣으면 항목과 카드가 따로 생긴다
  const again = findWords(parseWords('harbour: 은신처'), w.s, [], DICT)[0]!;
  assert.deepEqual(again.choices.map((x) => x.from).slice(0, 2), ['typed', 'mine']);
  save(w, takeWord(w.s, again, 0, at(DAY, 9)));
  assert.deepEqual(w.s.items.filter((it) => it.lemma === 'harbour').map((it) => it.ko).sort(), ['은신처', '항구']);
  assert.equal(w.s.cards.filter((c) => w.s.items.find((it) => it.id === c.itemId)?.lemma === 'harbour').length, 2);
});

test('읽지 못한 줄을 돌려준다(화면이 이름을 댈 수 있게): 200줄 뒤, 너무 긴 줄, 글자가 없는 줄, 같은 단어의 둘째 줄. 뜻이 앞에 온 줄(위험: 危險)은 읽는다', () => {
  assert.deepEqual(parseWords('위험: 危險\n지하철\t捷運').map((x) => [x.lang, x.word, x.ko]), [['zh-TW', '危險', '위험'], ['zh-TW', '捷運', '지하철']]);
  const text = ['harbour: 항구', 'harbour: 피난처', '24/7', '…', `${'long '.repeat(20)}word`, ...Array.from({ length: 200 }, (_, i) => `mot${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`)].join('\n');
  assert.equal(parseWords(text).length, 200);
  const skipped = skippedWords(text);
  assert.deepEqual(skipped.slice(0, 4), [{ raw: 'harbour: 피난처', why: '같은 단어가 위에 있음' }, { raw: '24/7', why: '글자 없음' }, { raw: '…', why: '글자 없음' }, { raw: `${'long '.repeat(20)}word`, why: '너무 긺' }]);
  assert.deepEqual([skipped.length, skipped[4]!.why, skippedWords('harbour\nquay')], [5, '200줄을 넘음', []]);
});

test('사전의 뜻을 고친 뒤 선택을 거두고 다시 선택해도 고친 뜻이다. 손으로 넣은 단어를 고치면 그대로 바뀌고 고친 것으로 적지 않는다(원본이 없다)', () => {
  const w = reading();
  let d = startDay(w.s, at(DAY));
  save(w, d.changes);
  const send = (e: object) => { const next = dispatch(d, { ...e, at: d.seq } as never, at(DAY, d.seq * 7 + 7)); if (next !== d) save(w, next.changes); d = next; };
  const r = readOf(d)!;
  const a = r.pack.lines[0]!.text.indexOf('harbour');
  const look = () => lookup(d.packs[r.pack.id]!, 0, a, w.s, [], DICT).senses.find((x) => x.newId === 'en:harbour:d1' || x.itemId === 'en:harbour:d1')!;
  send({ type: 'pick', line: 0, rank: 0, sense: look() });
  const fix = fixItem(w.s, 'en:harbour:d1', { ko: '항구, 포구' }, at(DAY, 50));
  save(w, fix);
  d = applyToDay(d, fix);
  send({ type: 'unpick', line: 0, word: [a, a + 7] });
  assert.deepEqual([w.s.items, look().ko], [[], '항구, 포구']);
  send({ type: 'pick', line: 0, rank: 0, sense: look() });
  assert.equal(w.s.items[0]!.ko, '항구, 포구');
  assert.equal(findWords(parseWords('zebra'), { ...w.s, items: [] }, [], [{ key: 'zebra', ko: ['얼룩말'] }])[0]!.choices.length, 1);
  // 손으로 넣은 단어
  save(w, takeWord(w.s, findWords(parseWords('quay: 선창'), w.s, [], [])[0]!, 0, at(DAY, 60)));
  const own = w.s.items.find((it) => it.by === 'user')!;
  const ch = fixItem(w.s, own.id, { ko: '부두, 선창' }, at(DAY, 61));
  save(w, ch);
  assert.deepEqual([w.s.items.find((it) => it.id === own.id)!.ko, ch.marks, fixRows(w.s).filter((x) => x.id === own.id)], ['부두, 선창', [], []]);
});

test('답 읽기의 작은 것들: 뜻이 글자 그대로 같은 쪽이 먼저다. 숫자 성조의 ü(lve4 → lüè)', () => {
  const a = { lang: 'en' as const, word: 'smoke', ko: '연기', itemId: 'A' };
  const b = { lang: 'en' as const, word: 'smoke', ko: '고기를 그을리다; 연기를 쐬다', itemId: 'B' };
  assert.deepEqual(readAnswer('smoke | | 연기 | Smoke rose. | 번역\nsmoke | | 고기를 그을리다; 연기를 쐬다 | They smoke fish. | 번역', [a, b]).answers.map((x) => x.itemId), ['A', 'B']);
  assert.deepEqual(readAnswer('侵略 | qin1lve4 | 침략 | |\n女 | nv3 | 여자 | |', [{ lang: 'zh-TW', word: '侵略' }, { lang: 'zh-TW', word: '女' }]).answers.map((x) => x.read), ['qīnlüè', 'nǚ']);
});

test('말하기로 넘어갈 때의 문장은 쓸 수 있는 첫 예문이다(첫 예문을 제외했어도 둘째가 있으면 넘어간다)', () => {
  const w = world([]);
  const e = zh('甲子', 'jiǎzǐ', '뜻');
  const up = promote({ ...e, ex: [e.ex[0]!, { ...e.ex[0]!, text: '那個甲子很好。', seg: ['那個', '甲子', '很', '好', '。'] }] }, '', DAY - 30);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  w.s.cards.push({ itemId: e.id, dir: 'listen', status: 'active', pinned: true, evidenceAt: [DAY - 30], srcRef: `v:${e.id}:1`, s: 20, d: 5, dueDay: DAY + 9, lastDay: DAY - 3, lastGrade: 3, reps: 3, lapses: 0, shown: {} });
  w.s.flags.push({ sentenceRef: `v:${e.id}:1`, at: 1, kind: 'odd', resolved: false });
  assert.deepEqual(toSpeak(w.s, DAY, 2).map((c) => c.srcRef), [`v:${e.id}:2`]);
});

test('문장을 기다리던 단어의 답이 다른 뜻으로 왔으면 표시한다: 미리 보기는 AI의 뜻을 보이고 그 줄은 꺼져 있다', () => {
  const asked = [{ lang: 'en' as const, word: 'bank', ko: '강둑', itemId: 'A' }, { lang: 'en' as const, word: 'spring', ko: '용수철, 스프링', itemId: 'B' }];
  const got = readAnswer('bank | | 은행 | I went to the bank. | 번역\nspring | | 스프링 | The spring broke. | 번역', asked).answers;
  assert.deepEqual(got.map((a) => [a.itemId, a.ko, a.said, a.dropped]), [['A', '강둑', '은행', ['ko: 다른 뜻']], ['B', '용수철, 스프링', undefined, []]]);
});

test('손으로 넣은 단어 지우기: 단어, 더한 문장, 카드(복습한 것도), 표시, 글의 자리가 한 변경으로 없어진다. 기록은 남는다. 파일과 사전의 단어는 지우지 않는다', () => {
  const w = reading();
  save(w, takeWord(w.s, findWords(parseWords('harbour: 포구'), w.s, [], DICT)[0]!, 0, at(DAY)));
  const item = w.s.items.find((it) => it.ko === '포구')!;
  save(w, addSentence(w.s, item.id, { text: 'The harbour is small.', ko: '' }, at(DAY, 1)));
  w.s.cards = w.s.cards.map((c) => ({ ...c, status: 'active' as const, s: 4, d: 5, dueDay: DAY + 1, lastDay: DAY, reps: 2 }));
  w.s.marks.push({ itemId: item.id, at: 1, star: true, note: '적어 둔 것' });
  w.s.items.push({ id: 'en:quay:d1', rev: 1, kind: 'word', lemma: 'quay', ko: '부두', by: 'dict', lang: 'en', met: DAY });
  assert.deepEqual(removeWord(w.s, 'en:quay:d1', at(DAY, 2)), emptyChanges());
  let d = startDay(w.s, at(DAY + 1));
  save(w, d.changes);
  assert.ok(d.screens.some((sc) => sc.targets.some((k) => k.startsWith(item.id))));
  const ch = removeWord(w.s, item.id, at(DAY + 1, 2));
  assert.deepEqual(ch.erased, [item.id]);
  save(w, ch);
  d = applyToDay(d, ch);
  assert.deepEqual([w.s.items.map((it) => it.id), w.s.cards, w.s.variants, w.s.marks.filter((m) => m.star || m.note), w.s.packs.flatMap((p) => p.lines.flatMap((l) => l.spans.filter((sp) => sp.item === item.id))), ch.log], [['en:quay:d1'], [], [], [], [], []]);
  // 지금 떠 있는 화면은 그대로다(화면 순서는 바뀌지 않는다). 그 뒤의 화면에서는 빠지고, 떠 있는 화면에 답해도 카드가 돌아오지 않는다
  assert.deepEqual([d.screens.slice(1).some((sc) => sc.targets.some((k) => k.startsWith(item.id))), Object.keys(d.cards).some((k) => k.startsWith(item.id)), d.items[item.id]], [false, false, undefined]);
  d = dispatch(d, { type: 'review', missed: [], replayed: false, at: d.seq }, at(DAY + 1, 9));
  save(w, d.changes);
  assert.deepEqual([w.s.cards, w.s.items.map((it) => it.id), d.struck ?? []], [[], ['en:quay:d1'], []]);
  // 이 표시가 있어도 사람이 만든 단어의 카드가 아니면 복습한 카드는 지워지지 않는다
  const card: Card = { itemId: 'en:quay:d1', dir: 'read', status: 'active', evidenceAt: [1], s: 4, d: 5, dueDay: DAY, lastDay: DAY - 1, reps: 2, lapses: 0, shown: {} };
  const bad = { ...emptyChanges(), removedCards: [{ itemId: card.itemId, dir: card.dir }], removedItems: [card.itemId], erased: [card.itemId] };
  assert.deepEqual(guardRemovals(() => card, bad), ['en:quay:d1|read']);
  const noItem = { ...emptyChanges(), removedCards: [{ itemId: item.id, dir: 'read' as const }], erased: [item.id] };
  assert.equal(guardRemovals(() => ({ ...card, itemId: item.id }), noItem).length, 1);
});

test('성조 연습 도중에 그 단어를 지우면 열린 문제에서 빠지고, 틀린 답이 없는 단어의 카드를 만들지 않는다', () => {
  const w = world([]);
  for (const line of ['奶茶 nǎichá 밀크티', '雨鞋 yǔxié 장화']) save(w, takeWord(w.s, findWords(parseWords(line), w.s, [], [])[0]!, 0, at(DAY)));
  const [tea, shoes] = ['奶茶', '雨鞋'].map((x) => w.s.items.find((it) => it.lemma === x)!);
  save(w, addSentence(w.s, tea!.id, { text: '我喝奶茶。', ko: '나는 밀크티를 마신다.' }, at(DAY, 1)));
  let p = startDrill(w.s, w.log, {}, 'tone', at(DAY, 2))!;
  assert.deepEqual(p.drills.map((d) => d.itemId).sort(), [tea!.id, shoes!.id].sort());
  const ch = removeWord(w.s, tea!.id, at(DAY, 3));
  save(w, ch);
  p = applyToPractice(p, ch) as typeof p;
  assert.deepEqual([p.drills.map((d) => d.itemId), p.speak[tea!.id], p.items[tea!.id]], [[shoes!.id], undefined, undefined]);
  p = answerDrill(p, { kind: 'tone', tones: [1, 1] }, at(DAY, 4));
  save(w, p.changes);
  const ids = new Set(w.s.items.map((it) => it.id));
  assert.ok(w.s.cards.every((k) => ids.has(k.itemId)), '모든 카드에 단어가 있다');
});
