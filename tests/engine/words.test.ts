// 단어(0.7.0): 단어 넣기, 모르는 단어와 문장을 기다리는 단어, 말하기로 넘어가기, 급수의 표. 단어와 문장은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, Deck, DictEntry, LibEntry, WordsEngine } from '../../src/engine/index.ts';
import {
  addSentence, applyToDay, askFor, askLater, dispatch, findWords, fixLine, fixRows, levelTable, notebook, parseWords, planText, promote, readAnswer, readOf, removeSentence, sentenceId, startDay,
  stepOf, syllables, tagsOf, takeAnswers, takeWord, takeWords, toSpeak, unknownWords, wordKeys,
} from '../../src/engine/index.ts';
import { emptyChanges } from '../../src/engine/plan.ts';
import { ace, at, builtin, runDay, save, world } from './helpers.ts';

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
  assert.deepEqual([quay.by, quay.ko, own.id, sentenceId(own.id), own.text.slice(own.r[0]![0], own.r[0]![1])], ['user', '선창', `v:${quay.id}:own-1`, { kind: 'own', item: quay.id }, 'quay']);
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
  const ref = `v:${item.id}:own-1`;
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
  const got = readAnswer(answer, lines);
  assert.deepEqual(got.map((a) => [a.word, a.ko, a.read, a.ex?.text, a.dropped, a.itemId !== undefined]), [
    ['zebrafish', '제브라피시', undefined, 'Zebrafish are small.', [], false],
    ['垃圾', '쓰레기', 'lèsè', '請把垃圾拿出去。', [], false],
    ['一百塊', '백 원', undefined, undefined, ['read: 음절 수', 'ex: 그 말 없음'], false],
    ['lantern', '등불', undefined, 'He lit the lantern.', [], true],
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
  const w = world(builtin().slice(0, 1));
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
  const api: WordsEngine = { parseWords, wordKeys, findWords, takeWord, takeWords, addSentence, removeSentence, askLater, unknownWords, askFor, readAnswer, takeAnswers, toSpeak, levelTable, syllables };
  assert.equal(Object.keys(api).length, 15);
});
