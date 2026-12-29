// 0.12.0 연습의 새 종류: 문제 만들기와 오답 보기, 친 답 보기. 낱말은 모두 지어낸 것이다(ROADMAP 0.12.0의 '먼저 쓸 시험')
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, ChoiceQuiz, DayEvent, DayState, DrillState, FlashState, LibEntry, LogEntry, Quiz, QuizKind, QuizResult, Snapshot, TypedQuiz } from '../../src/engine/index.ts';
import { QUIZ_KINDS, answerDrill, answerFlash, answerQuiz, applyToDay, applyToPractice, backFlash, backQuiz, dispatch, flagQuiz, hideWord, isRetry, markQuiz, promote, quizAdd, quizCount, quizEnd, quizOf, quizWant, startQuiz } from '../../src/engine/index.ts';
import { sameMeaning } from '../../src/engine/decks.ts';
import { at, keptRecord, save, world, type World } from './helpers.ts';

const DAY = 24_300;
const EN_POS = ['noun', 'verb', 'adj'];
const HEAD = ['lan', 'lam', 'har', 'bas', 'ket'];
const enName = (i: number) => `${HEAD[i % 5]}tern${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`;
/** 지어낸 영어 행: 품사와 급수가 섞이고, 비슷한 말로 적힌 짝과 겹치는 뜻이 들어 있다 */
function en(i: number): LibEntry {
  const lemma = enName(i);
  return {
    id: `en:${lemma}:uw1`, rev: 1, lang: 'en', kind: 'word', lemma, key: lemma, ko: i % 30 === 7 ? '등불0번' : `등불${i}번`, pos: EN_POS[i % 3], attrs: { cefr: ['A2', 'B1', 'B2'][i % 3]! }, z: 3 + (i % 20) / 10, tags: ['sheet:word'], upload: 'u1', n: i,
    extra: { ...(i % 10 === 3 ? { syn: enName(i + 3) } : {}), colloc: `light the ${lemma}, ${lemma} oil, bright` },
    ex: [{ text: `They carried the ${lemma} down to the old harbour.`, ko: '번역' }],
  } as LibEntry;
}
const PV = ['give up', 'give in', 'give away', 'put off', 'put up', 'take off', 'take over', 'look after', 'look into', 'turn down', 'turn out', 'set up'];
const pv = (i: number): LibEntry => ({ id: `en:${PV[i]}:up1`, rev: 1, lang: 'en', kind: 'expr', lemma: PV[i]!, key: PV[i]!, ko: `구동사${i}번`, attrs: {}, tags: ['sheet:phrasalverb'], upload: 'u1', n: 500 + i, ex: [{ text: `She said they would ${PV[i]} the plan today.`, ko: '번역' }] }) as LibEntry;
const HAN = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉';
const SYL = ['jiǎ', 'yǐ', 'bǐng', 'dīng', 'wù', 'jǐ', 'gēng', 'xīn', 'rén', 'guǐ', 'zǐ', 'chǒu', 'yín', 'mǎo', 'chén', 'sì', 'wǔ', 'wèi', 'shēn', 'yǒu'];
const PLAIN = ['jia3', 'yi3', 'bing3', 'ding1', 'wu4', 'ji3', 'geng1', 'xin1', 'ren2', 'gui3', 'zi3', 'chou3', 'yin2', 'mao3', 'chen2', 'si4', 'wu3', 'wei4', 'shen1', 'you3'];
const MEASURE = ['本', '張', '條', '隻', '座', '位'];
function zh(i: number): LibEntry {
  const [a, b] = [i % 20, (i * 7 + 3) % 20];
  const lemma = `${HAN[a]}${HAN[b]}`;
  return {
    id: `zh:${lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma, key: lemma, read: `${SYL[a]}${SYL[b]}`, ko: `뜻${i}번`, pos: i % 2 ? 'N' : 'V', attrs: { tocfl: ['L1', 'L2'][i % 2]! }, z: 5 + i, tags: ['sheet:hsk'], upload: 'u2', n: i,
    extra: { ...(i % 2 ? { measure: i % 12 === 1 ? '個' : `${MEASURE[(i >> 1) % 6]}、個` } : {}), simp: `${HAN[(a + 1) % 20]}${HAN[b]}`, colloc: `大${lemma}, ${lemma}很好` },
    ex: [{ text: `這個${lemma}很好。`, ko: '번역', seg: ['這個', lemma, '很', '好', '。'], read: ['zhège', `${SYL[a]}${SYL[b]}`, 'hěn', 'hǎo', '。'] }],
  } as LibEntry;
}
const EN = Array.from({ length: 300 }, (_, i) => en(i));
const ZH = Array.from({ length: 120 }, (_, i) => zh(i)).filter((e, i, list) => list.findIndex((x) => x.lemma === e.lemma) === i);
const PVS = PV.map((_, i) => pv(i));
const NOTHING = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };

/** 만난 말 60개씩과 구동사(카드는 없다), 그리고 저장 층이 줄 나머지 행 */
function quizWorld(): { w: World; pool: Record<'en' | 'zh-TW', LibEntry[]> } {
  const w = world([]);
  w.s.settings.courses = [];
  w.s.settings.prefs = { preset: 'all' } as never;
  for (const e of [...EN.slice(0, 60), ...PVS, ...ZH.slice(0, 60)]) { const up = promote(e, 'u', DAY - 5); save(w, { ...NOTHING, items: [up.item], variants: up.variants }); }
  return { w, pool: { en: EN.slice(60), 'zh-TW': ZH.slice(60) } };
}
const round = (x: ReturnType<typeof quizWorld>, lang: 'en' | 'zh-TW', kind: QuizKind, size = 30): Quiz[] => startQuiz(x.w.s, [], { lang }, kind, { size }, x.pool[lang], at(DAY))?.quiz ?? [];
const all = new Map([...EN, ...PVS, ...ZH].map((e) => [e.id, e]));
/** 보기의 글로 그 행을 찾는다. 같은 뜻의 행이 여럿이면 품사가 같은 것(보기는 같은 품사에서 온다) */
const byText = (lang: string) => (text: string, pos: string | undefined) => { const hits = [...all.values()].filter((e) => e.lang === lang && (e.lemma === text || e.ko === text)); return hits.find((e) => e.pos === pos) ?? hits[0]; };

test('종류와 언어: 영어에는 양사·간체·병음이 없고 중국어에는 불변화사·철자가 없다. 재료가 있는 종류는 모두 문제가 만들어진다', () => {
  const x = quizWorld();
  for (const [kind, meta] of Object.entries(QUIZ_KINDS) as [QuizKind, (typeof QUIZ_KINDS)[QuizKind]][]) {
    for (const lang of ['en', 'zh-TW'] as const) {
      const made = round(x, lang, kind, 10);
      assert.equal(made.length > 0, meta.langs.includes(lang), `${kind} ${lang}: ${made.length}`);
      assert.ok(made.every((q) => q.kind === kind && q.lang === lang));
      assert.equal(quizCount(x.w.s, [], { lang }, kind, at(DAY)) > 0, meta.langs.includes(lang), `${kind} ${lang}의 수`);
    }
  }
});

test('오답 보기: 다섯이고 서로 다르며 맞는 것은 하나다. 정답도 될 수 있는 말(뜻이 겹침, 비슷한 말로 적힘, 같은 단어)은 보기에 없다. 같은 품사에서 뽑는다', () => {
  const x = quizWorld();
  for (const lang of ['en', 'zh-TW'] as const) {
    const texts = byText(lang);
    for (const kind of ['pickKo', 'pickWord', 'pickBlank', 'pickHear', 'colloc'] as const) {
      const made = (round(x, lang, kind) as ChoiceQuiz[]).filter((q) => all.get(q.itemId)!.kind === 'word');
      assert.ok(made.length >= 15, `${kind} ${lang}: ${made.length}`);
      for (const q of made) {
        const target = all.get(q.itemId)!;
        const names = q.options.map((o) => o.text);
        assert.deepEqual([q.form, names.length, new Set(names).size, q.right.length], ['choice', 5, 5, 1], `${kind} ${q.itemId}`);
        assert.equal(names[q.right[0]!], kind === 'pickKo' || kind === 'pickHear' ? target.ko : target.lemma);
        for (const [i, name] of names.entries()) {
          if (q.right.includes(i)) continue;
          const other = texts(name, target.pos)!;
          assert.ok(other, `${kind}: 보기 '${name}'가 자료에 없다`);
          assert.ok(!sameMeaning(other.ko, target.ko) && other.lemma !== target.lemma, `${q.itemId}의 보기 ${other.id}: 뜻이나 단어가 같다`);
          assert.ok(target.extra?.syn !== other.lemma && other.extra?.syn !== target.lemma, `${q.itemId}의 보기 ${other.id}: 비슷한 말`);
          assert.equal(other.pos, target.pos, `${q.itemId}의 보기 ${other.id}: 품사`);
        }
      }
    }
  }
  // 재료가 모자라면 문제를 만들지 않는다: 만난 말이 셋뿐이고 저장 층이 준 행도 없을 때
  const few = world([]);
  few.s.settings.prefs = { preset: 'all' } as never;
  for (const e of EN.slice(0, 3)) { const up = promote(e, 'u', DAY); save(few, { ...NOTHING, items: [up.item], variants: up.variants }); }
  assert.equal(startQuiz(few.s, [], { lang: 'en' }, 'pickKo', { size: 10 }, [], at(DAY)), null);
});

test('같은 때면 같은 판과 같은 보기다. 저장 층이 읽을 것은 그 언어, 품사들, 급수들이다', () => {
  const x = quizWorld();
  assert.deepEqual(round(x, 'en', 'pickBlank'), round(x, 'en', 'pickBlank'));
  const want = quizWant(x.w.s, [], { lang: 'zh-TW' }, 'pickKo', 10, at(DAY))!;
  assert.deepEqual([want.lang, [...want.pos].sort(), [...want.levels].sort(), want.group, want.n > 0], ['zh-TW', ['N', 'V'], ['tocfl:L1', 'tocfl:L2'], ['word'], true]);
  assert.deepEqual(quizWant(x.w.s, [], { lang: 'en', group: ['phrasal'] }, 'pickKo', 10, at(DAY))!.pos, [''], '품사가 없는 행은 빈 글');
  assert.equal(quizWant(x.w.s, [], { lang: 'en' }, 'spell', 10, at(DAY)), null, '쳐 넣기에는 보기가 없다');
});

test('불변화사: 동사와 빈칸을 보이고 보기는 사용자의 구동사에 쓰인 것에서 뽑는다. 양사: 적힌 것이 정답이고 個는 오답으로 나오지 않는다. 간체: 번체를 고른다', () => {
  const x = quizWorld();
  const parts = round(x, 'en', 'particle') as ChoiceQuiz[];
  assert.ok(parts.length >= 10);
  for (const q of parts) {
    const [verb, ...rest] = all.get(q.itemId)!.lemma.split(' ');
    assert.deepEqual([q.show.before, q.options[q.right[0]!]!.text, q.options.length, new Set(q.options.map((o) => o.text)).size, q.right.length], [`${verb} `, rest.join(' '), 5, 5, 1]);
  }
  const measures = round(x, 'zh-TW', 'measure') as ChoiceQuiz[];
  assert.ok(measures.length > 5);
  for (const q of measures) {
    const mine = all.get(q.itemId)!.extra!.measure!.split('、');
    assert.ok(q.right.length === 1 && mine.includes(q.options[q.right[0]!]!.text) && q.options[q.right[0]!]!.text !== '個', q.itemId);
    assert.ok(q.options.every((o, i) => q.right.includes(i) || (!mine.includes(o.text) && o.text !== '個')), `${q.itemId}: ${q.options.map((o) => o.text)}`);
  }
  const scripts = round(x, 'zh-TW', 'script') as ChoiceQuiz[];
  assert.ok(scripts.length > 5);
  for (const q of scripts) {
    const e = all.get(q.itemId)!;
    assert.deepEqual([q.show.word, q.options[q.right[0]!]!.text], [e.extra!.simp, e.lemma]);
  }
});

test('쳐 넣은 답: 영어는 대소문자·문장부호·관사를 보지 않고 한 글자 실수는 맞힘(near)이다. 병음은 부호와 숫자를 같게 보고 성조만 틀리면 틀림(tone)이며, 성조를 보지 않게 할 수 있다. 받아쓰기는 글자로 쳐도 받는다', () => {
  const x = quizWorld();
  const spell = (startQuiz(x.w.s, [], { lang: 'en', group: ['phrasal'] }, 'spell', { size: 30 }, [], at(DAY))!.quiz as TypedQuiz[]).find((q) => q.itemId === 'en:give up:up1')!;
  const typed = (q: Quiz, text: string) => { const r = markQuiz(q, { form: 'typed', text }); return [r.ok, r.near ?? false, r.tone ?? false]; };
  assert.deepEqual([spell.answer, spell.hint, spell.show.ko], ['give up', { first: 'g___ u_', length: 6 }, '구동사0번']);
  assert.deepEqual(['give up', ' Give  Up. ', 'to give up', 'gave up', 'give in', 'quit'].map((t) => typed(spell, t)), [[true, false, false], [true, false, false], [true, false, false], [true, true, false], [false, false, false], [false, false, false]]);
  const pin = (round(x, 'zh-TW', 'pinyin') as TypedQuiz[])[0]!;
  const e = all.get(pin.itemId)!;
  const [a, b] = [HAN.indexOf(e.lemma[0]!), HAN.indexOf(e.lemma[1]!)];
  const bare = (i: number) => PLAIN[i]!.slice(0, -1);
  const wrongTone = `${bare(a)}${(Number(PLAIN[a]!.at(-1)) % 4) + 1}${PLAIN[b]}`;
  assert.deepEqual([pin.show.word, pin.answer, pin.tones, pin.hint.first], [e.lemma, e.read, true, bare(a)]);
  assert.deepEqual([e.read!, `${SYL[a]} ${SYL[b]}`, `${PLAIN[a]}${PLAIN[b]}`, `${PLAIN[a]} ${PLAIN[b]}`.toUpperCase()].map((t) => typed(pin, t)), Array(4).fill([true, false, false]));
  assert.deepEqual(typed(pin, wrongTone), [false, false, true], '성조만 틀림');
  assert.deepEqual(typed(pin, `${bare(a)}${bare(b)}x`), [false, false, false]);
  assert.deepEqual([typed({ ...pin, tones: false }, `${bare(a)}${bare(b)}`), typed({ ...pin, tones: false }, wrongTone)], [[true, false, false], [true, false, false]]);
  const heard = (round(x, 'zh-TW', 'dictate') as TypedQuiz[])[0]!;
  const h = all.get(heard.itemId)!;
  assert.deepEqual([heard.show.say, heard.show.word, typed(heard, h.lemma), typed(heard, h.read!)], [h.lemma, undefined, [true, false, false], [true, false, false]]);
});

// ── 채점과 일정 ─────────────────────────────────────────

const due = (itemId: string, dir: Card['dir'], o: Partial<Card> = {}): Card => ({ itemId, dir, status: 'active', evidenceAt: [DAY - 9], srcRef: `v:${itemId}:1`, s: 4, d: 5, dueDay: DAY, lastDay: DAY - 4, lastGrade: 3, reps: 2, lapses: 0, shown: {}, ...o });
/** 만난 말마다 기한인 카드(영어 읽기, 중국어 듣기)와 중국어 말하기 카드 몇 */
function carded() {
  const x = quizWorld();
  x.w.s.cards = [...EN.slice(0, 60), ...PVS].map((e) => due(e.id, 'read')).concat(ZH.slice(0, 60).map((e) => due(e.id, 'listen')), ZH.slice(0, 30).map((e) => due(e.id, 'produce')));
  return x;
}
const cardOf = (w: World, id: string, dir: Card['dir']) => w.s.cards.find((k) => k.itemId === id && k.dir === dir);
const wrongPick = (q: ChoiceQuiz) => ({ form: 'choice' as const, pick: q.options.findIndex((_, i) => !q.right.includes(i)) });
const rightPick = (q: ChoiceQuiz) => ({ form: 'choice' as const, pick: q.right[0]! });

test('일정에 닿는 답은 넷뿐이다: 뜻·단어·듣고 고르기의 틀림은 그 카드의 몰랐음, 맞게 친 철자는 읽기 카드의 맞힘, 틀린 병음은 말하기의 막힘. 그 밖의 답은 맞혀도 틀려도 카드를 바꾸지 않는다', () => {
  const table: [QuizKind, 'en' | 'zh-TW', 'right' | 'wrong', QuizResult['counted'], Card['dir']][] = [
    ['pickKo', 'en', 'wrong', 'miss', 'read'], ['pickKo', 'en', 'right', 'none', 'read'], ['pickWord', 'zh-TW', 'wrong', 'miss', 'listen'], ['pickWord', 'zh-TW', 'right', 'none', 'listen'],
    ['pickHear', 'zh-TW', 'wrong', 'miss', 'listen'], ['pickHear', 'en', 'right', 'none', 'read'], ['pickBlank', 'en', 'wrong', 'none', 'read'], ['pickBlank', 'zh-TW', 'right', 'none', 'listen'],
    ['colloc', 'en', 'wrong', 'none', 'read'], ['colloc', 'zh-TW', 'right', 'none', 'listen'], ['particle', 'en', 'wrong', 'none', 'read'], ['measure', 'zh-TW', 'wrong', 'none', 'listen'],
    ['script', 'zh-TW', 'wrong', 'none', 'listen'], ['dictate', 'en', 'right', 'none', 'read'], ['dictate', 'zh-TW', 'wrong', 'none', 'listen'],
    ['spell', 'en', 'right', 'right', 'read'], ['spell', 'en', 'wrong', 'none', 'read'], ['pinyin', 'zh-TW', 'wrong', 'block', 'produce'], ['pinyin', 'zh-TW', 'right', 'none', 'produce'],
  ];
  for (const [kind, lang, how, counted, dir] of table) {
    const x = carded();
    let p = startQuiz(x.w.s, [], { lang }, kind, { size: 10 }, x.pool[lang], at(DAY))!;
    const q = quizOf(p)!;
    const before = structuredClone(x.w.s.cards);
    const a = q.form === 'choice' ? (how === 'right' ? rightPick(q) : wrongPick(q)) : { form: 'typed' as const, text: how === 'right' ? (q.kind === 'dictate' && lang === 'zh-TW' ? q.answer.split(' ')[0]! : q.answer) : 'zzz' };
    p = answerQuiz(p, a, at(DAY, 5));
    save(x.w, p.changes);
    const line = x.w.log.find((e) => e.drill?.kind === kind)!;
    assert.deepEqual([p.results[0]!.ok, p.results[0]!.counted, line.drill!.ok, line.itemId], [how === 'right', counted, how === 'right', q.itemId], `${kind} ${lang} ${how}`);
    const changed = x.w.s.cards.filter((k, i) => JSON.stringify(k) !== JSON.stringify(before[i]));
    if (counted === 'none') assert.deepEqual(changed, [], `${kind} ${lang} ${how}: 카드가 바뀌었다`);
    else {
      assert.deepEqual(changed.map((k) => [k.itemId, k.dir, k.lastGrade]), [[q.itemId, dir, counted === 'right' ? 3 : 1]], `${kind} ${lang} ${how}`);
      p = backQuiz(p, at(DAY, 6));
      save(x.w, p.changes);
      assert.deepEqual([x.w.s.cards, p.at, p.results, x.w.log.at(-1)!.src], [before, 0, [], 'undo'], `${kind}: 거두면 전의 모습`);
    }
  }
});

test('쳐 넣기: 한 글자 실수와 힌트를 본 맞힘은 어려움이다. 말하기 카드가 없는 말의 틀린 병음은 말해 볼 문장이 있을 때 말하기 후보가 된다', () => {
  const x = carded();
  let p = startQuiz(x.w.s, [], { lang: 'en', group: ['phrasal'] }, 'spell', { size: 10 }, [], at(DAY))!;
  const first = quizOf(p)! as TypedQuiz;
  p = answerQuiz(p, { form: 'typed', text: first.answer, hinted: true }, at(DAY, 5));
  save(x.w, p.changes);
  assert.deepEqual([p.results[0]!.counted, cardOf(x.w, first.itemId, 'read')!.lastGrade, x.w.log.at(-1)!.how], ['hard', 2, 'typed']);
  const y = carded();
  y.w.s.cards = y.w.s.cards.filter((k) => k.dir !== 'produce');
  let q = startQuiz(y.w.s, [], { lang: 'zh-TW' }, 'pinyin', { size: 10 }, [], at(DAY))!;
  const word = quizOf(q)!;
  q = answerQuiz(q, { form: 'typed', text: 'zzz' }, at(DAY, 5));
  save(y.w, q.changes);
  const made = cardOf(y.w, word.itemId, 'produce');
  assert.deepEqual([q.results[0]!.counted, made?.status, made?.srcRef !== undefined], ['block', 'candidate', true]);
  q = backQuiz(q, at(DAY, 6));
  save(y.w, q.changes);
  assert.equal(cardOf(y.w, word.itemId, 'produce'), undefined);
});

test('틀린 것 다시: 판 끝에 다시 나오고, 다시 낸 답은 맞혀도 틀려도 카드를 바꾸지 않으며 기록에 다시 낸 것으로 적힌다. 횟수는 설정이고 0이면 다시 내지 않는다', () => {
  const x = carded();
  let p = startQuiz(x.w.s, [], { lang: 'en' }, 'pickKo', { size: 3 }, x.pool.en, at(DAY))!;
  const first = quizOf(p)! as ChoiceQuiz;
  for (let t = 5; p.at < 3; t += 3) { const q = quizOf(p)! as ChoiceQuiz; p = answerQuiz(p, p.at === 0 ? wrongPick(q) : rightPick(q), at(DAY, t)); save(x.w, p.changes); }
  assert.deepEqual([p.quiz.length, p.first, isRetry(p), quizOf(p)!.itemId, p.results[0]!.again], [4, 3, true, first.itemId, true]);
  const missed = structuredClone(cardOf(x.w, first.itemId, 'read')!);
  assert.equal(missed.lastGrade, 1);
  p = answerQuiz(p, wrongPick(quizOf(p)! as ChoiceQuiz), at(DAY, 30));
  save(x.w, p.changes);
  assert.deepEqual([cardOf(x.w, first.itemId, 'read'), x.w.log.at(-1)!.retry, p.results.at(-1)!.counted, p.quiz.length, quizOf(p)], [missed, true, 'none', 4, null], '설정이 한 번이라 또 틀려도 더 내지 않는다');
  assert.deepEqual(quizEnd(p), { asked: 3, right: 2, retried: 1, secs: quizEnd(p).secs, counted: 1, missedNoCard: [] });
  // 0번
  x.w.s.settings = { ...x.w.s.settings, prefs: { preset: 'all', practice: { again: 0 } } as never };
  let q = startQuiz(x.w.s, [], { lang: 'zh-TW' }, 'pickKo', { size: 2 }, x.pool['zh-TW'], at(DAY, 40))!;
  q = answerQuiz(q, wrongPick(quizOf(q)! as ChoiceQuiz), at(DAY, 45));
  assert.deepEqual([q.quiz.length, q.results[0]!.again], [2, undefined]);
});

test('신고: 답한 문제를 모호하다고 알리면 그 답을 거두고(카드는 전의 모습) 그 문제는 판에서 빠진다. 문장이 있는 문제면 그 문장이 제외된다', () => {
  const x = carded();
  let p = startQuiz(x.w.s, [], { lang: 'en' }, 'pickKo', { size: 3 }, x.pool.en, at(DAY))!;
  const before = structuredClone(x.w.s.cards);
  const q = quizOf(p)! as ChoiceQuiz;
  p = answerQuiz(p, wrongPick(q), at(DAY, 5));
  save(x.w, p.changes);
  p = flagQuiz(p, 'vague', at(DAY, 7));
  save(x.w, p.changes);
  assert.deepEqual([x.w.s.cards, p.quiz.length, p.first, p.at, p.quiz.some((k) => k.itemId === q.itemId), x.w.s.flags], [before, 2, 2, 0, false, []]);
  let b = startQuiz(x.w.s, [], { lang: 'en' }, 'pickBlank', { size: 3 }, x.pool.en, at(DAY, 9))!;
  const ref = quizOf(b)!.show.ref!;
  b = flagQuiz(b, 'answer', at(DAY, 10));
  save(x.w, b.changes);
  assert.deepEqual([x.w.s.flags.map((f) => [f.sentenceRef, f.kind, f.resolved]), b.quiz.length], [[[ref, 'answer', false]], 2]);
});

test('카드 없이 틀린 말은 판이 끝나면 복습에 넣을 수 있다. 밖에서 지우거나 합친 말의 남은 문제는 빠진다', () => {
  const x = quizWorld();
  let p = startQuiz(x.w.s, [], { lang: 'en' }, 'pickKo', { size: 3 }, x.pool.en, at(DAY))!;
  const ids = p.quiz.map((q) => q.itemId);
  const gone = hideWord(x.w.s, ids[2]!, at(DAY, 1));
  save(x.w, gone);
  p = applyToPractice(p, gone);
  assert.deepEqual(p.quiz.map((q) => q.itemId), ids.slice(0, 2));
  while (quizOf(p)) { const q = quizOf(p)! as ChoiceQuiz; p = answerQuiz(p, p.at === 0 && !isRetry(p) ? wrongPick(q) : rightPick(q), at(DAY, 5 + p.at * 3)); save(x.w, p.changes); }
  assert.deepEqual(quizEnd(p).missedNoCard.map((m) => m.itemId), [ids[0]]);
  p = quizAdd(p, [ids[0]!], at(DAY, 60));
  save(x.w, p.changes);
  const added = cardOf(x.w, ids[0]!, 'read')!;
  assert.deepEqual([added.status, added.pinned, added.srcRef, quizEnd(p).missedNoCard], ['candidate', true, `v:${ids[0]}:1`, []]);
});

test('0.11.0에서 하다 만 플래시카드, 성조 연습, 복습을 이어 마치면 0.11.0이 마친 것과 같은 카드와 기록이 된다', () => {
  const kept = keptRecord('0.11.0');
  const core = (cards: Card[]) => JSON.parse(JSON.stringify(cards.map(({ shown: _s, lastRef: _l, lastMs: _m, ...k }) => k).sort((a, b) => (`${a.itemId}|${a.dir}` < `${b.itemId}|${b.dir}` ? -1 : 1))));
  const lines = (log: LogEntry[]) => JSON.parse(JSON.stringify(log.map(({ app: _a, ...e }) => e).sort((a, b) => (a.id < b.id ? -1 : 1))));
  const run = (from: { s: Snapshot; log: LogEntry[]; day: DayState; practice: FlashState | DrillState; events: unknown[] }) => {
    const w: World = { s: structuredClone(from.s), log: structuredClone(from.log) };
    let [day, practice] = [structuredClone(from.day), structuredClone(from.practice)];
    for (const [to, event, ms] of from.events as [string, Record<string, unknown>, number][]) {
      const c = { ms, tz: 540 };
      if (to === 'day') { day = dispatch(day, { ...event, at: day.seq } as DayEvent, c); save(w, day.changes); practice = applyToPractice(practice, day.changes); continue; }
      practice = to === 'drill' ? answerDrill(practice as DrillState, event as never, c) : 'back' in event ? backFlash(practice as FlashState, c) : answerFlash(practice as FlashState, (event as { g?: 1 | 2 | 3 | 4 }).g ?? ((event as { known?: boolean }).known ? 3 : 1), c);
      save(w, practice.changes);
      day = applyToDay(day, practice.changes);
      save(w, day.changes);
    }
    return w;
  };
  const a = run({ s: kept.s, log: kept.log, day: kept.day, practice: kept.flash, events: kept.events });
  assert.deepEqual([core(a.s.cards), lines(a.log)], [core(kept.end.s.cards), lines(kept.end.log)]);
  const t = kept.tone!;
  const b = run(t);
  assert.deepEqual([core(b.s.cards), lines(b.log)], [core(t.end.s.cards), lines(t.end.log)]);
});
