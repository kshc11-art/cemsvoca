// 0.12.0 연습의 새 종류: 문제 만들기와 오답 보기, 친 답 보기. 낱말은 모두 지어낸 것이다(ROADMAP 0.12.0의 '먼저 쓸 시험')
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Card, ChoiceQuiz, DayEvent, DayState, DrillState, FlashState, LibEntry, LogEntry, Quiz, QuizKind, QuizResult, Snapshot, TypedQuiz } from '../../src/engine/index.ts';
import { QUIZ_KINDS, quizCounts, answerDrill, answerFlash, answerQuiz, applyToDay, applyToPractice, backFlash, backQuiz, dispatch, flagQuiz, hideWord, isRetry, markQuiz, promote, typedForm, quizAdd, quizCount, quizEnd, quizOf, quizWant, startQuiz } from '../../src/engine/index.ts';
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
    extra: { ...(i % 10 === 3 ? { syn: enName(i + 3) } : {}), colloc: `${['light', 'carry', 'hang', 'trim', 'fill', 'lift', 'hold'][i % 7]} the ${lemma}, ${lemma} ${['oil', 'glass', 'hook', 'wick', 'post'][i % 5]}, bright` },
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
  const [a, b] = [i % 20, (i * 7 + 3 + Math.floor(i / 20)) % 20];
  const lemma = `${HAN[a]}${HAN[b]}`;
  return {
    id: `zh:${lemma}:uw1`, rev: 1, lang: 'zh-TW', kind: 'word', lemma, key: lemma, read: `${SYL[a]}${SYL[b]}`, ko: `뜻${i}번`, pos: i % 2 ? 'N' : 'V', attrs: { tocfl: ['L1', 'L2'][i % 2]! }, z: 5 + i, tags: ['sheet:hsk'], upload: 'u2', n: i,
    extra: { ...(i % 2 ? { measure: i % 12 === 1 ? '個' : `${MEASURE[(i >> 1) % 6]}、個` } : {}), simp: `${HAN[(a + 1) % 20]}${HAN[b]}`, colloc: `${['大', '小', '新', '舊', '好'][i % 5]}${lemma}, ${lemma}${['很好', '不錯', '太貴', '不見了'][i % 4]}` },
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

test('병음은 음절마다 견준다: 모음으로 시작하는 음절이 이어진 말에서도 틀린 성조는 틀리다. 음절의 사이는 친 대로이고, 가를 수 없는 성조는 맞은 것이 아니다', () => {
  const ask = (kind: QuizKind, han: string, read: string, tones = true): TypedQuiz => ({
    form: 'typed', kind, itemId: 'zh:x', lang: 'zh-TW', show: kind === 'pinyin' ? { word: han, ko: '' } : { ko: '' }, tones, hint: { first: '', length: 1 },
    answer: kind === 'pinyin' ? read : `${han}${kind === 'write' ? '。' : ''} ${read}`, accept: [typedForm('zh-TW', kind, read, true, han), ...(kind === 'pinyin' ? [] : [typedForm('zh-TW', kind, han, true, han)])],
  });
  const said = (q: TypedQuiz, text: string) => { const r = markQuiz(q, { form: 'typed', text }); return r.ok ? '맞음' : r.tone ? '성조' : '틀림'; };
  // [글자, 읽기, 맞는 답들, 성조만 틀린 답들, 음절이 다른 답들]
  const table: [string, string, string[], string[], string[]][] = [
    ['我還不餓', 'wǒ hái bú è', ['wo3 hai2 bu2 e4', 'wo3hai2bu2e4', 'wǒ hái bú è', 'wǒháibúè', "wo3'hai2'bu2'e4"], ['wo3 hai2 bu2 e2', 'wo3hai2bu2e2', 'wǒháibúé', 'wohaibue', "wo'hai'bu'e"], ['wo3 hai2 bu2', 'wo3 hai2 bu2 o4']],
    ['西安', "xī'ān", ["xī'ān", 'xi1an1', 'xi1 an1', 'xīān', 'xī ān'], ['xiān', 'xian1', 'xian', "xi'an", 'xi1an4'], ['xia1', 'xin1an1']],
    ['先', 'xiān', ['xiān', 'xian1'], ['xian4', 'xian', 'xīān'], ["xī'ān", 'xi1an1', 'xi an1']],
    ['天安門', "tiān'ānmén", ["tiān'ānmén", 'tian1an1men2', 'tiānānmén'], ['tian1an4men2', 'tiananmen', 'tiānánmén'], ['tia1nan1men2', "tiā'nān'mén"]],
    ['女兒', "nǚ'ér", ["nǚ'ér", 'nv3er2', 'nü3er2', 'nu:3er2', 'nǚér'], ['nv3er4', 'nver', 'nǚer'], ['nu3er2', 'nver3x']],
    ['可愛', "kě'ài", ["kě'ài", 'ke3ai4', 'kěài'], ['ke3ai1', 'keai', 'kèài'], ['ke3ei4']],
    ['然而', "rán'ér", ["rán'ér", 'ran2er2', 'ránér'], ['ran2er4', 'raner', 'ranér'], ["rá'nér", 'ra2ner2']],
    ['桌子', 'zhuōzi', ['zhuōzi', 'zhuo1zi5', 'zhuo1zi0', 'zhuo1zi'], ['zhuo1zi3', 'zhuozi'], ['zhuo1ze5']],
  ];
  for (const kind of ['pinyin', 'dictate', 'write', 'collocType'] as const) for (const [han, read, right, tone, wrong] of table) {
    const q = ask(kind, han, read);
    const tell = (list: string[], want: string) => assert.deepEqual(list.map((t) => [t, said(q, t)]), list.map((t) => [t, want]), `${kind} ${han}`);
    tell(right, '맞음'); tell(tone, '성조'); tell(wrong, '틀림');
    if (kind !== 'pinyin') assert.equal(said(q, han), '맞음', '글자로 쳐도');
    // 성조를 보지 않는 설정: 글자와 음절의 사이만 본다
    const off = ask(kind, han, read, false);
    assert.deepEqual([...right, ...tone].map((t) => said(off, t)), [...right, ...tone].map(() => '맞음'), `${kind} ${han} 성조 끔`);
    assert.deepEqual(wrong.map((t) => said(off, t)), wrong.map(() => '틀림'));
  }
  // 0.13.0까지의 하다 만 판은 받는 답(accept)이 옛 꼴로 저장되어 있다: 그 문제도 같게 본다
  assert.equal(said({ ...ask('pinyin', '西安', "xī'ān"), accept: ['xian|?'] }, 'xi1an4'), '성조');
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

test('섞어서: 말의 상태에 맞는 종류를 고른다. 카드 없는 말은 알아보기, 약한 말은 빈칸, 익히는 말은 단어 고르기와 쳐 넣기를 번갈아, 익은 말은 쳐 넣기와 짝. 다시 낼 때는 다른 종류로 묻는다', () => {
  const x = quizWorld();
  const pick = (list: LibEntry[], from: number, o: Partial<Card>, dir: Card['dir']) => list.slice(from, from + 10).map((e) => due(e.id, dir, o));
  const far = { s: 40, dueDay: DAY + 30, lastDay: DAY - 10 };
  x.w.s.cards = [
    ...pick(EN, 10, { lastGrade: 1, lapses: 1 }, 'read'), ...pick(EN, 20, {}, 'read'), ...pick(EN, 30, far, 'read'), ...PVS.map((e) => due(e.id, 'read', far)),
    ...pick(ZH, 10, { lastGrade: 1, lapses: 1 }, 'listen'), ...pick(ZH, 20, {}, 'listen'), ...pick(ZH, 30, far, 'listen'),
  ];
  const kindsOf = (lang: 'en' | 'zh-TW', from: number, list: LibEntry[]) => {
    const ids = new Set(list.slice(from, from + 10).map((e) => e.id));
    const rounds = [{}, { filter: { status: ['weak' as const] } }, { filter: { status: ['stable' as const] } }, { filter: { status: ['due' as const, 'learning' as const] } }, { filter: { status: ['none' as const] } }].map((f) => startQuiz(x.w.s, [], { lang, ...f }, 'mix', { size: 30 }, x.pool[lang], at(DAY)));
    return [...new Set(rounds.flatMap((r) => r?.quiz ?? []).filter((q) => ids.has(q.itemId)).map((q) => q.kind))].sort();
  };
  assert.deepEqual([kindsOf('en', 0, EN), kindsOf('en', 10, EN), kindsOf('en', 20, EN), kindsOf('en', 30, EN)], [['pickKo'], ['pickBlank'], ['pickWord', 'spell'], ['spell']]);
  assert.deepEqual([kindsOf('zh-TW', 0, ZH), kindsOf('zh-TW', 10, ZH), kindsOf('zh-TW', 20, ZH)], [['pickHear'], ['pickBlank'], ['pickWord', 'pinyin']]);
  assert.deepEqual(kindsOf('zh-TW', 30, ZH).every((k) => k === 'pinyin' || k === 'measure'), true);
  assert.deepEqual(kindsOf('en', 0, PVS).every((k) => k === 'spell' || k === 'particle'), true);
  // 다시 낼 때는 다른 종류
  let p = startQuiz(x.w.s, [], { lang: 'en', filter: { status: ['none'] } }, 'mix', { size: 3 }, x.pool.en, at(DAY))!;
  const first = quizOf(p)!;
  p = answerQuiz(p, wrongPick(first as ChoiceQuiz), at(DAY, 5));
  const again = p.quiz.at(-1)!;
  assert.deepEqual([first.kind, again.itemId, again.kind !== first.kind, p.mode], ['pickKo', first.itemId, true, 'mix']);
  // 켜 둔 종류에서만 고른다. 새 종류를 하나도 켜지 않았으면(간단) 섞어서는 없다
  x.w.s.settings = { ...x.w.s.settings, prefs: { preset: 'all', practice: { kinds: ['pickKo'] } } as never };
  assert.deepEqual([...new Set(startQuiz(x.w.s, [], { lang: 'en' }, 'mix', { size: 30 }, x.pool.en, at(DAY))!.quiz.map((q) => q.kind))], ['pickKo']);
  x.w.s.settings = { ...x.w.s.settings, prefs: { preset: 'simple' } as never };
  assert.deepEqual([startQuiz(x.w.s, [], { lang: 'en' }, 'mix', { size: 30 }, x.pool.en, at(DAY)), quizCount(x.w.s, [], { lang: 'en' }, 'mix', at(DAY))], [null, 0]);
});

test('화면이 쓰는 것: 보기마다 그 보기가 무엇인지(답한 뒤에 보인다), 연어는 빈칸을 함께 가진 구 셋까지, 양사는 적힌 것 둘까지가 함께 정답, 계산된 답의 다음 날, [모름]은 틀린 답이다', () => {
  const x = carded();
  const ko = (round(x, 'en', 'pickKo') as ChoiceQuiz[])[0]!;
  for (const o of ko.options) { const e = [...all.values()].find((r) => r.lang === 'en' && r.ko === o.text && r.lemma === o.other?.text); assert.ok(e, `${o.text}: ${o.other?.text}`); }
  const word = (round(x, 'zh-TW', 'pickWord') as ChoiceQuiz[])[0]!;
  assert.ok(word.options.every((o) => o.read && o.other && [...all.values()].some((r) => r.lemma === o.text && r.ko === o.other!.text)));
  const script = (round(x, 'zh-TW', 'script') as ChoiceQuiz[])[0]!;
  assert.ok(script.options.every((o) => o.read && o.other?.text));
  assert.ok((round(x, 'en', 'particle') as ChoiceQuiz[])[0]!.options.every((o) => o.other === undefined));
  // 연어: 그 말이 다른 말과 함께 든 구가 둘이므로 줄도 둘이다. 보기의 말을 넣어 자기 연어가 되는 것은 보기가 아니다
  const col = (round(x, 'en', 'colloc') as ChoiceQuiz[])[0]!;
  const lemma = all.get(col.itemId)!.lemma;
  const frames = all.get(col.itemId)!.extra!.colloc!.split(', ').filter((x) => x.includes(lemma)).map((x) => x.replace(lemma, '_')).sort();
  assert.deepEqual([[...col.show.lines!].map((l) => `${l.before}_${l.after}`).sort(), col.show.before !== undefined, frames.length], [frames, true, 2]);
  assert.ok(col.options.every((o, i) => col.right.includes(i) || !col.show.lines!.some((l) => (all.get(`en:${o.text}:uw1`)?.extra?.colloc ?? '').includes(`${l.before}${o.text}${l.after}`))), lemma);
  // 양사: 적힌 것이 둘이면 둘 다 보기에 있고 둘 다 정답이다
  const two = structuredClone(x);
  const noun = ZH.slice(0, 60).find((e) => e.extra?.measure?.includes('、個'))!;
  two.w.s.items = two.w.s.items.map((it) => (it.id === noun.id ? { ...it, extra: { ...it.extra, measure: '把、支、個' } } : it));
  const m = (startQuiz(two.w.s, [], { lang: 'zh-TW' }, 'measure', { size: 60 }, two.pool['zh-TW'], at(DAY))!.quiz as ChoiceQuiz[]).find((q) => q.itemId === noun.id)!;
  assert.deepEqual([m.right.map((i) => m.options[i]!.text).sort(), m.options.length, markQuiz(m, { form: 'choice', pick: m.right[0]! }).ok, markQuiz(m, { form: 'choice', pick: m.right[1]! }).ok], [['把', '支'], 5, true, true]);
  // 계산된 답에는 다음 날이 실린다
  let p = startQuiz(x.w.s, [], { lang: 'en' }, 'pickKo', { size: 3 }, x.pool.en, at(DAY))!;
  const q = quizOf(p)!;
  p = answerQuiz(p, { form: 'choice', pick: -1 }, at(DAY, 5));
  save(x.w, p.changes);
  assert.deepEqual([p.results[0]!.ok, p.results[0]!.counted, p.results[0]!.next], [false, 'miss', DAY + 1]);
  assert.deepEqual(x.w.log.find((e) => e.drill?.kind === 'pickKo')!.drill, { kind: 'pickKo', ok: false });
  assert.equal(cardOf(x.w, q.itemId, 'read')!.dueDay, DAY + 1);
  const typed = (startQuiz(x.w.s, [], { lang: 'en', group: ['phrasal'] }, 'spell', { size: 3 }, [], at(DAY, 9))!);
  const t2 = answerQuiz(typed, { form: 'typed', text: '' }, at(DAY, 12));
  assert.deepEqual([t2.results[0]!.ok, t2.changes.log[0]!.drill], [false, { kind: 'spell', ok: false }]);
});

test('만난 말이 적어도 파일의 행이 보기가 된다: 낼 수 있는 수는 판과 같은 재료로 센다(섞어서도)', () => {
  const x = quizWorld();
  x.w.s.items = x.w.s.items.filter((it) => it.id === EN[0]!.id || it.id === EN[1]!.id || it.lang !== 'en');
  const count = (mode: QuizKind | 'mix', pool: LibEntry[]) => quizCount(x.w.s, [], { lang: 'en' }, mode, at(DAY), pool);
  assert.deepEqual([count('pickKo', []), count('mix', []), count('pickKo', x.pool.en), count('mix', x.pool.en)], [0, 0, 2, 2]);
  assert.equal(startQuiz(x.w.s, [], { lang: 'en' }, 'pickKo', { size: 10 }, x.pool.en, at(DAY))!.quiz.length, 2);
});

test('드문 말 빼기: 빈도가 드묾인 말은 쳐 넣기와 받아쓰기에 나오지 않는다(사용자가 고친 값이 먼저). 섞어서에서는 다른 종류로 묻는다. 고르기에는 그대로 나온다', () => {
  const x = carded();
  const rare = (id: string) => x.w.s.items.find((it) => it.id === id)!.attrs?.freq?.v === '4';
  const ids = (kind: QuizKind | 'mix', lang: 'en' | 'zh-TW' = 'en') => startQuiz(x.w.s, [], { lang }, kind, { size: 200 }, x.pool[lang], at(DAY))!.quiz;
  assert.ok(ids('spell').some((q) => rare(q.itemId)) && ids('dictate').some((q) => rare(q.itemId)));
  x.w.s.settings = { ...x.w.s.settings, prefs: { preset: 'all', practice: { skipLow: true } } as never };
  const n = quizCount(x.w.s, [], { lang: 'en' }, 'pickKo', at(DAY), x.pool.en);
  assert.deepEqual([ids('spell').some((q) => rare(q.itemId)), ids('dictate').some((q) => rare(q.itemId)), ids('pickKo').some((q) => rare(q.itemId)), ids('pickKo').length], [false, false, true, n]);
  const mix = ids('mix');
  assert.deepEqual([mix.some((q) => rare(q.itemId)), mix.some((q) => rare(q.itemId) && (q.kind === 'spell' || q.kind === 'dictate')), mix.some((q) => q.kind === 'spell')], [true, false, true]);
  // 사용자가 드묾이 아니라고 고친 말은 다시 나온다
  const one = x.w.s.items.find((it) => it.lang === 'en' && it.attrs?.freq?.v === '4' && it.tags?.includes('sheet:word'))!;
  x.w.s.items = x.w.s.items.map((it) => (it.id === one.id ? { ...it, attrs: { ...it.attrs, freq: { v: '2', by: 'user' as const } } } : it));
  assert.equal(ids('spell').some((q) => q.itemId === one.id), true);
});

test('최근 틀린 것 섞기: 켜면 최근에 틀린 말이 다섯마다 하나씩 판에 선다(순서의 설정과 따로). 끄면 설정의 순서 그대로다', () => {
  const x = carded();
  const size = 20;
  const plain = startQuiz(x.w.s, [], { lang: 'en' }, 'pickKo', { size: 60 }, x.pool.en, at(DAY))!.quiz.map((q) => q.itemId);
  // 순서의 끝 쪽 넷을 최근에 틀렸다
  const missed = plain.slice(-4);
  const recent = missed.map((itemId, i): LogEntry => ({ id: `${DAY - 1}:1:${i}`, ts: at(DAY - 1, i).ms, day: DAY - 1, ymd: 0, tz: 540, itemId, dir: 'read', kind: 'word', src: 'review', grade: 1, changed: true, first: false } as never));
  const seedSame = (o: boolean) => { x.w.s.settings = { ...x.w.s.settings, prefs: { preset: 'all', order: { practice: 'added' }, practice: { mixWrong: o } } as never }; return startQuiz(x.w.s, recent, { lang: 'en' }, 'pickKo', { size }, x.pool.en, at(DAY))!.quiz.map((q) => q.itemId); };
  const [off, on] = [seedSame(false), seedSame(true)];
  assert.deepEqual([off.some((id) => missed.includes(id)), [4, 9, 14, 19].map((i) => missed.includes(on[i]!)), on.filter((id) => missed.includes(id)).length, new Set(on).size], [false, [true, true, true, true], 4, size]);
  assert.deepEqual(on.filter((id) => !missed.includes(id)), off.slice(0, size - 4));
});

test('빠른 세기: 문제를 만들지 않고 센 수가 만든 문제의 수와 같다(말 몇백 개, 두 언어, 모든 종류와 섞어서. 재료가 모자란 때도)', () => {
  const big = quizWorld();
  for (const e of [...EN.slice(60, 280), ...ZH.slice(60, 100)]) { const up = promote(e, 'u', DAY - 5); save(big.w, { ...NOTHING, items: [up.item], variants: up.variants }); }
  big.w.s.cards = [...EN.slice(0, 90), ...PVS].map((e, i) => due(e.id, 'read', i % 3 ? {} : { s: 40, dueDay: DAY + 30, lastDay: DAY - 10 })).concat(ZH.slice(0, 50).map((e, i) => due(e.id, 'listen', i % 3 ? {} : { lastGrade: 1 })));
  const few = quizWorld();
  few.w.s.items = few.w.s.items.filter((_, i) => i % 9 === 0);
  for (const [x, pools] of [[big, true], [few, false], [few, true]] as const) {
    for (const lang of ['en', 'zh-TW'] as const) {
      const pool = pools ? [...EN.slice(280), ...ZH.slice(100)].filter((e) => e.lang === lang) : [];
      const counts = quizCounts(x.w.s, [], { lang }, at(DAY), pool);
      for (const mode of [...(Object.keys(QUIZ_KINDS) as QuizKind[]), 'mix' as const]) {
        const built = startQuiz(x.w.s, [], { lang }, mode, { size: 9999 }, pool, at(DAY))?.quiz.length ?? 0;
        assert.deepEqual([counts[mode], quizCount(x.w.s, [], { lang }, mode, at(DAY), pool)], [built, built], `${lang} ${mode} ${pools}`);
      }
    }
  }
  assert.ok(quizCounts(big.w.s, [], { lang: 'en' }, at(DAY), []).pickKo > 250);
});

test('뜻의 꼴: 뜻이 보기인 문제는 정답과 같은 꼴(…다, …한·…의, 그 밖)의 뜻을 먼저 고른다. 품사가 없는 행도 꼴이 답을 알려 주지 않는다', () => {
  const KO = [(i: number) => `푸른 ${'가나다라마바사아자차카타'[i]}돌`, (i: number) => `${'가나다라마바사아자차카타'[i]}돌을 굴리다`, (i: number) => `${'가나다라마바사아자차카타'[i]}돌 같은`, (i: number) => `${'가나다라마바사아자차카타'[i]}빛의`];
  const rows = Array.from({ length: 48 }, (_, i): LibEntry => ({ id: `en:stone saying ${i}:ux1`, rev: 1, lang: 'en', kind: 'expr', lemma: `stone saying ${String.fromCharCode(97 + (i % 26))}${i}`, key: `stone saying ${i}`, ko: KO[i % 4]!(Math.floor(i / 4)), attrs: {}, tags: ['sheet:expression'], upload: 'u1', n: 900 + i, ex: [] }) as LibEntry);
  const shape = (ko: string) => (ko.endsWith('다') ? 'pred' : /(같은|의)$/.test(ko) ? 'attr' : 'noun');
  const x = quizWorld();
  for (const e of rows.slice(0, 12)) { const up = promote(e, 'u', DAY - 5); save(x.w, { ...NOTHING, items: [up.item], variants: up.variants }); }
  for (const kind of ['pickKo', 'pickHear'] as const) {
    const quiz = startQuiz(x.w.s, [], { lang: 'en', group: ['expr'] }, kind, { size: 12 }, rows.slice(12), at(DAY))!.quiz as ChoiceQuiz[];
    assert.equal(quiz.length, 12);
    for (const q of quiz) assert.deepEqual([...new Set(q.options.map((o) => shape(o.text)))], [shape(q.options[q.right[0]!]!.text)], q.options.map((o) => o.text).join(' / '));
  }
});

test('양사의 짝: 사람의 名과 位, 條와 根, 台와 輛, 間과 家는 한쪽이 적혀 있으면 다른 쪽을 오답으로 내지 않는다', () => {
  const x = quizWorld();
  const nouns = ZH.slice(0, 60).filter((e) => e.extra?.measure?.includes('、個')).slice(0, 8);
  const give = ['名', '位', '條', '根', '台', '輛', '間', '家'];
  x.w.s.items = x.w.s.items.map((it) => { const i = nouns.findIndex((e) => e.id === it.id); return i < 0 ? it : { ...it, extra: { ...it.extra, measure: give[i]! } }; });
  const pair: Record<string, string> = { 名: '位', 位: '名', 條: '根', 根: '條', 台: '輛', 輛: '台', 間: '家', 家: '間' };
  for (const seedDay of [DAY, DAY + 1, DAY + 2]) {
    const quiz = startQuiz(x.w.s, [], { lang: 'zh-TW' }, 'measure', { size: 60 }, x.pool['zh-TW'], at(seedDay))!.quiz as ChoiceQuiz[];
    const mine = quiz.filter((q) => nouns.some((e) => e.id === q.itemId));
    assert.equal(mine.length, 8);
    for (const q of mine) { const right = q.options[q.right[0]!]!.text; assert.ok(!q.options.some((o) => o.text === pair[right]), `${right}: ${q.options.map((o) => o.text).join(' ')}`); }
  }
});

test('0.14.0 한국어를 보고 쓰기: 영어는 번역을 보고 그 말의 좋은 예문을 친다(답과 낱말마다 견준 것이 온다). 중국어는 여섯 글자까지의 문장을 병음이나 글자로. 맞혀도 틀려도 기록만 남는다', () => {
  const x = carded();
  let p = startQuiz(x.w.s, [], { lang: 'en' }, 'write', { size: 5 }, [], at(DAY))!;
  const q = quizOf(p)! as TypedQuiz;
  const row = all.get(q.itemId)!;
  assert.deepEqual([q.show.ko, q.show.ref, q.answer, q.hint], ['번역', `v:${row.id}:1`, row.ex[0]!.text, { first: row.ex[0]!.text.split(' ')[0], length: row.ex[0]!.text.split(' ').length }]);
  assert.equal(markQuiz(q, { form: 'typed', text: row.ex[0]!.text.toLowerCase().replace('.', '') }).ok, true);
  const words = row.ex[0]!.text.replace('.', '').split(' ');
  const wrong = markQuiz(q, { form: 'typed', text: words.filter((_, i) => i !== 2).map((x, i) => (i === 4 ? 'zzz' : x)).join(' ') });
  assert.deepEqual([wrong.ok, wrong.diff!.filter((d) => !d.ok).map((d) => d.text), wrong.diff!.map((d) => d.text)], [false, [words[2], words[5]], words]);
  const before = structuredClone(x.w.s.cards);
  p = answerQuiz(p, { form: 'typed', text: q.answer }, at(DAY, 5));
  save(x.w, p.changes);
  assert.deepEqual([p.results[0]!.ok, p.results[0]!.counted, x.w.s.cards, x.w.log.at(-1)!.drill!.kind], [true, 'none', before, 'write']);
  // 밋밋하거나 번역이 없는 문장뿐인 말은 내지 않는다
  x.w.s.variants = x.w.s.variants.map((v) => (v.item === row.id ? { ...v, dull: true as const } : v.item === EN[1]!.id ? { ...v, ko: '' } : v));
  assert.equal(startQuiz(x.w.s, [], { lang: 'en', filter: { ids: [row.id, EN[1]!.id] } }, 'write', { size: 5 }, [], at(DAY, 9)), null);
  // 중국어
  const z = startQuiz(x.w.s, [], { lang: 'zh-TW' }, 'write', { size: 5 }, [], at(DAY))!;
  const zq = quizOf(z)! as TypedQuiz;
  const zrow = all.get(zq.itemId)!;
  assert.deepEqual([zq.show.ko, zq.show.word, zq.answer.startsWith(zrow.ex[0]!.text)], ['번역', undefined, true]);
  assert.deepEqual([markQuiz(zq, { form: 'typed', text: zrow.ex[0]!.read!.join(' ') }).ok, markQuiz(zq, { form: 'typed', text: zrow.ex[0]!.text }).ok, markQuiz(zq, { form: 'typed', text: 'zhe4ge hen3 hao3' }).ok], [true, true, false]);
});

test('0.14.0 연어 쳐 넣기: 연어의 빈칸에 들 말을 친다(영어는 철자, 중국어는 병음이나 글자). 기록만 남는다. 섞어서에는 들지 않는다', () => {
  const x = carded();
  const q = (startQuiz(x.w.s, [], { lang: 'en' }, 'collocType', { size: 5 }, [], at(DAY))!.quiz[0]) as TypedQuiz;
  const row = all.get(q.itemId)!;
  assert.deepEqual([q.show.lines!.length, q.show.lines!.every((l) => row.extra!.colloc!.includes(`${l.before}${row.lemma}${l.after}`)), q.show.ko, q.answer], [2, true, row.ko, row.lemma]);
  assert.deepEqual([markQuiz(q, { form: 'typed', text: row.lemma.toUpperCase() }).ok, markQuiz(q, { form: 'typed', text: 'zzz' }).ok], [true, false]);
  const z = (startQuiz(x.w.s, [], { lang: 'zh-TW' }, 'collocType', { size: 5 }, [], at(DAY))!.quiz[0]) as TypedQuiz;
  const zrow = all.get(z.itemId)!;
  assert.deepEqual([markQuiz(z, { form: 'typed', text: zrow.read! }).ok, markQuiz(z, { form: 'typed', text: zrow.lemma }).ok, z.show.word], [true, true, undefined]);
  let p = startQuiz(x.w.s, [], { lang: 'en' }, 'collocType', { size: 5 }, [], at(DAY))!;
  const before = structuredClone(x.w.s.cards);
  p = answerQuiz(p, { form: 'typed', text: 'zzz' }, at(DAY, 5));
  save(x.w, p.changes);
  assert.deepEqual([p.results[0]!.counted, x.w.s.cards], ['none', before]);
  assert.equal(startQuiz(x.w.s, [], { lang: 'en' }, 'mix', { size: 60 }, x.pool.en, at(DAY))!.quiz.some((k) => k.kind === 'write' || k.kind === 'collocType'), false);
});
