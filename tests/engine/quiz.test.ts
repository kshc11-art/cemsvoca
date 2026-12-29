// 0.12.0 연습의 새 종류: 문제 만들기와 오답 보기, 친 답 보기. 낱말은 모두 지어낸 것이다(ROADMAP 0.12.0의 '먼저 쓸 시험')
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChoiceQuiz, LibEntry, Quiz, QuizKind, TypedQuiz } from '../../src/engine/index.ts';
import { QUIZ_KINDS, markQuiz, promote, quizCount, quizWant, startQuiz } from '../../src/engine/index.ts';
import { sameMeaning } from '../../src/engine/decks.ts';
import { at, save, world, type World } from './helpers.ts';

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
