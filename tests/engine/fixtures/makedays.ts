// 내보낸 0.8.0(aafd043)의 엔진과 저장 층으로 만든, 하다 만 하루 넷과 그 하루를 0.8.0이 이어 마쳤을 때의 결과. 단어, 예문, 글은 모두 지어낸 것이다(대화는 앱에 든 것).
// 쓰는 법: git archive aafd043 | tar -x -C <폴더>, 그 폴더에서 npm ci --ignore-scripts, node <이 파일> <나갈 파일.json.br>. 다시 만들지 않는다: 지금 코드가 이 기록을 이어 하는지를 본다
import { writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
const here = (file: string) => import(`${process.cwd()}/${file}`);
const [E, { newDevice, openApp, plain }, { entry, file }, { at }, { createFeeder }, { builtinPacks }] = await Promise.all(
  ['src/engine/index.ts', 'tests/store/device.ts', 'tests/store/lib.ts', 'tests/engine/helpers.ts', 'src/ui/feed.ts', 'src/content/index.ts'].map(here));
const NOTHING = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
const DAY = 24_000;

// ── 지어낸 자료 ──
const en = (lemma: string, ko: string, text: string, sheet = 'word') => entry(lemma, { ko, sheet, kind: sheet === 'word' ? 'word' : 'expr', attrs: { cefr: sheet === 'word' ? 'B1' : 'B2' }, by: { cefr: 'source' }, ex: [{ text, ko: `${ko}: 지어낸 번역` }] });
const zh = (lemma: string, read: string, ko: string, seg: [string, string][], kind = 'word') => entry(lemma, {
  lang: 'zh-TW', read, ko, kind, sheet: kind === 'word' ? 'word' : 'expression', attrs: { tocfl: 'L1' }, by: { tocfl: 'source' }, ex: [{ text: seg.map(([x]) => x).join(''), ko: `${ko}: 지어낸 번역`, seg: seg.map(([x]) => x), read: seg.map(([, r]) => r) }],
});
const LIBS = [
  file([
    en('kettle', '주전자', 'The kettle sang on the stove.'), en('ladder', '사다리', 'He carried the ladder home.'), en('basket', '바구니', 'Her basket was full of pears.'), en('candle', '양초', 'One candle lit the whole attic.'),
    en('pillow', '베개', 'The cat slept on my pillow.'), en('ribbon', '리본', 'A red ribbon held the letters.'), en('bucket', '양동이', 'The bucket had a hole in it.'), en('hammer', '망치', 'Who took the hammer again?'),
    en('hand in', '제출하다', 'They hand in the forms on Friday.', 'phrasalverb'), en('look after', '돌보다', 'We look after two old donkeys.', 'phrasalverb'), en('put off', '미루다', 'Do not put off the repair.', 'phrasalverb'),
    en('on the mend', '회복 중인', 'My uncle is on the mend now.', 'idiom'), en('out of breath', '숨이 찬', 'She was out of breath at the gate.', 'idiom'),
  ]),
  file([
    zh('雨傘', 'yǔsǎn', '우산', [['我的', 'wǒ de'], ['雨傘', 'yǔsǎn'], ['壞了', 'huài le'], ['。', '']]), zh('鑰匙', 'yàoshi', '열쇠', [['鑰匙', 'yàoshi'], ['不見了', 'bú jiàn le'], ['。', '']]),
    zh('窗戶', 'chuānghù', '창문', [['風', 'fēng'], ['把', 'bǎ'], ['窗戶', 'chuānghù'], ['吹開了', 'chuīkāi le'], ['。', '']]), zh('桌子', 'zhuōzi', '탁자', [['貓', 'māo'], ['在', 'zài'], ['桌子', 'zhuōzi'], ['下面', 'xiàmiàn'], ['。', '']]),
    zh('氣球', 'qìqiú', '풍선', [['氣球', 'qìqiú'], ['飛走了', 'fēizǒu le'], ['。', '']]), zh('地圖', 'dìtú', '지도', [['這', 'zhè'], ['張', 'zhāng'], ['地圖', 'dìtú'], ['很', 'hěn'], ['舊', 'jiù'], ['。', '']]),
    zh('沒問題', 'méi wèntí', '문제없다', [['修', 'xiū'], ['腳踏車', 'jiǎotàchē'], ['沒問題', 'méi wèntí'], ['。', '']], 'expr'),
  ], { lang: 'zh-TW', name: '시험 단어' }),
];
const TEXTS = [`The Lost Kettle

Every winter the people of the hill village met in the hall and mended things. That year nobody could find the big kettle, so they drank cold water and complained about it until the meeting ended.

A boy named Oran looked under the stage and found it full of buttons. His grandmother laughed and said that she had been looking after it since the spring.`,
`A Short Ferry Ride

The ferry leaves the island at six, although the captain often waits for the baker, who is always late. On Tuesday the baker did not come, and the bread stayed on the shore.

The passengers lit one candle, passed around an empty basket and tried not to look at the ladder. When the boat turned around, everybody cheered, because the captain had decided that breakfast mattered more than the timetable.`,
`The Attic Sale

Mrs. Pell opened her attic to the village on Sunday and put a price on everything, from the kettle without a lid to the ladder that her father had built when he was young.

Nobody bought the ladder. A captain took the basket, two sisters shared a pillow with a blue ribbon, and the last candle went to a child who had only one coin and who promised to look after it.`];
const DICT = [['winter', '겨울'], ['village', '마을'], ['stage', '무대'], ['meeting', '모임'], ['island', '섬'], ['captain', '선장'], ['shore', '물가'], ['bread', '빵'], ['timetable', '시간표']].map(([key, ko]) => ({ key, ko: [ko] }));
/** 글에서 누르는 단어. 셋째는 선택했다가 거둔다. 여럿은 덱에서 배우는 단어이다 */
const TAPS = ['village', 'kettle', 'ladder', 'stage', 'captain', 'candle', 'basket', 'pillow', 'ribbon', 'shore', 'timetable'];

// ── 한 기기의 하루를 앱이 하는 차례로 ──
type Any = any;
const load = async (app: Any) => app.loadSnapshot();
async function open(app: Any, day: number): Promise<Any> {
  let { snapshot, day: old } = await load(app);
  if (old && old.day !== day) { await app.saveChanges(NOTHING, { day: null }); ({ snapshot } = await load(app)); }
  const d = E.startDay({ ...snapshot, ...(await createFeeder(app.library).load(snapshot, at(day))) }, at(day));
  await app.saveChanges(d.changes, { day: d });
  return d;
}
/** 그 화면에서 할 일들(사건과 걸린 초). 셋에 하나는 모르고, 줄 보기에서는 둘째 줄마다 한 단어의 뜻을 연다. 글에서는 사전과 자료실의 뜻을 선택한다 */
async function moves(app: Any, d: Any, n: number, done: Set<string>): Promise<[Any, number][]> {
  const tone = E.toneOf(d);
  if (tone) return [[{ type: 'tones', tones: n % 2 ? tone.tones : tone.tones.map(() => 1) }, 5]];
  if (d.phase === 'check') return [[{ type: 'check', known: n % 3 === 0 }, 6]];
  const r = E.readOf(d);
  if (r?.kind === 'chunk') return [[{ type: 'next' }, 18]];
  if (r) return [...(r.again ? [] : await picks(app, r.pack, done)), [{ type: 'read', activeMs: r.words * 420 }, r.words * 0.5]];
  const step = E.stepOf(d);
  if (step.kind === 'done') return [];
  if (step.kind === 'review') {
    const ids = step.screen.targets.map((t: Any) => t.item.id);
    return [[step.screen.dir === 'produce' ? { type: 'produce', result: n % 3 ? 'known' : 'missed' } : { type: 'review', missed: n % 3 ? [] : ids.slice(0, 1), replayed: false }, 26]];
  }
  if (step.kind === 'questions') return [[{ type: 'answers', picked: (step.pack.questions ?? []).map((q: Any) => q.answer) }, 20]];
  if (step.kind === 'role') return [[{ type: 'role', ok: n % 4 !== 0 }, 9]];
  if (step.kind === 'tryout') return [[{ type: 'tryout', result: n % 2 ? 'ok' : 'stuck' }, 20]];
  const word = step.kind === 'lines' && n % 2 === 0 ? step.pack.lines[step.line].spans.find((sp: Any) => d.items[sp.item]?.kind === 'word' && !d.looked.includes(sp.item)) : undefined;
  return [...(word ? [[{ type: 'lookup', itemId: word.item, line: step.line, pos: word.r[0][0] }, 3] as [Any, number]] : []), [{ type: 'next' }, 14]];
}
/** 글에서 단어 넷의 뜻을 선택하고, 셋째는 거둔다. done: 이미 누른 단어 */
async function picks(app: Any, pack: Any, done: Set<string>): Promise<[Any, number][]> {
  const { snapshot } = await load(app);
  const out: [Any, number][] = [];
  for (const word of TAPS) {
    const line = pack.lines.findIndex((l: Any) => new RegExp(`\\b${word}\\b`).test(l.text));
    if (line < 0) continue;
    const from = pack.lines[line].text.search(new RegExp(`\\b${word}\\b`));
    const sense = E.lookup(pack, line, from, snapshot, await app.library.lookup('en', [word]), DICT).senses[0];
    if (done.has(`${line}:${sense.lemma}`)) continue;
    out.push([{ type: 'pick', line, sense, rank: 0 }, 4]);
    if (done.size + out.length === 3) out.push([{ type: 'unpick', line, word: [from, from + word.length] }, 2]);
  }
  return out;
}
const dayOf = (d: Any) => d.phase === 'done' && !E.toneOf(d);
/** 멈출 곳에 닿거나 마칠 때까지. 보낸 사건과 때를 적는다 */
async function go(app: Any, d: Any, until: (d: Any) => boolean, sent: [Any, number][] = [], queue: [Any, number][] = [], done = new Set<string>()): Promise<Any> {
  let ms = d.lastMs;
  while (!until(d)) {
    if (!queue.length) queue.push(...await moves(app, d, sent.length, done));
    if (!queue.length) throw new Error(`할 일 없음 ${d.phase}`);
    const [e, secs] = queue.shift()!;
    ms += secs * 1000;
    const next = E.dispatch(d, { ...e, at: d.seq }, { ms, tz: 540 });
    if (next === d) throw new Error(`받지 않은 사건 ${JSON.stringify(e).slice(0, 120)}`);
    d = next;
    sent.push([e, ms]);
    if (e.type === 'pick') done.add(`${e.line}:${e.sense.lemma}`);
    await app.saveChanges(d.changes, { day: d });
  }
  return d;
}

// ── 엿새 동안의 기록 ──
const base = openApp(newDevice(), { builtins: [] });
await load(base);
await base.importPacks(JSON.stringify({ format: 'cems-bundle-1', packs: builtinPacks.slice(0, 3) }));
for (const [i, lib] of LIBS.entries()) await base.library.saveLibFile(lib, 1, `s${i}`, i + 1);
await base.saveSettings({ courses: ['zh-TW.dialogue', 'en.reading'], minutes: 10 });
for (const [i, text] of TEXTS.entries()) {
  const { snapshot } = await load(base);
  const [pack] = E.planText(text, '', snapshot, at(DAY - 1, i)).packs;
  await base.saveChanges({ ...NOTHING, packs: [E.applyFound(pack, E.findInText(pack, snapshot, await base.library.lookup('en', E.phraseKeysOf(pack))), snapshot)] });
}
for (const [i, lang] of ['en', 'zh-TW'].entries()) await base.saveChanges(E.makeDeck((await load(base)).snapshot, { name: lang === 'en' ? '영어 단어' : '중국어 단어', kind: 'words', on: true, query: { lang } }, at(DAY - 1, 10 + i)));

const isReading = (d: Any) => d.phase === 'lesson' && E.readOf(d)?.kind === 'read';
/** 지금 복습 화면에서, 묻지 않는 단어의 뜻을 하나 연다(되돌릴 것이 생긴다) */
function tap(d: Any): [Any, number][] {
  const { screen } = E.stepOf(d);
  const asked = screen.targets.map((t: Any) => t.item.id);
  const other = screen.sentence.spans.find((sp: Any) => d.items[sp.item]?.kind === 'word' && !asked.includes(sp.item));
  return other ? [[{ type: 'lookup', itemId: other.item, line: 0 }, 3]] : [];
}
type Sent = [Any, number][];
/** 멈출 곳: 이름 → 거기 닿았는가 */
const STOPS: Record<string, (d: Any, sent: Sent) => boolean> = {
  복습: (d) => d.phase === 'review' && d.screenAt >= 3 && d.screenAt < d.screens.length - 2 && d.acts?.length > 0,
  대화: (d) => d.phase === 'lesson' && d.course === 'zh-TW.dialogue' && !isReading(d) && E.stepOf(d).kind === 'lines' && d.pos > 1 && d.acts?.length > 0,
  글: (d, sent) => isReading(d) && sent.some(([e]) => e.type === 'unpick'),
  '더 하기': (d, sent) => d.more && d.phase === 'review' && d.acts?.length > 0 && sent.at(-1)![0].type === 'review',
};
const out: Record<string, Any> = {};
// 엿새 이어서, 그 뒤로는 나흘을 쉬고 다시: 기한이 밀려 복습의 한도를 넘는 날에 '더 하기'가 있다
for (const day of [0, 1, 2, 3, 4, 5, 6, 11, 16].map((n) => DAY + n)) {
  const { text } = await base.exportBackup();
  for (const [name, stop] of Object.entries(STOPS)) {
    if (out[name] || day < DAY + (name === '글' ? 5 : 3)) continue; // 복습한 카드와 되돌린 기록이 생긴 뒤
    const idb = newDevice();
    const app = openApp(idb, { builtins: [] });
    await app.restoreBackup(text);
    await load(app);
    let d = await open(app, day);
    const [sent, queue, done]: [Sent, Sent, Set<string>] = [[], [], new Set()];
    const until = (x: Any) => {
      if ((name === '복습' || name === '더 하기') && x.phase === 'review' && !x.acts?.length && !queue.length) queue.push(...tap(x));
      return stop(x, sent) || dayOf(x);
    };
    d = await go(app, d, until, sent, queue, done);
    if (name === '더 하기' && dayOf(d) && E.stepOf(d).summary.canMore) {
      d = await go(app, d, (x) => x.more && until(x), sent, [[{ type: 'more' }, 5]], done);
    }
    if (!stop(d, sent)) continue;
    // 앱을 닫았다 다시 연 모습. 그대로 이어 한다
    const left = await load(openApp(idb, { builtins: [] }));
    const log = await app.logSince(0);
    const events: Sent = [];
    await go(app, left.day, dayOf, events, [], done);
    const end = await load(openApp(idb, { builtins: [] }));
    out[name] = plain({ s: left.snapshot, log, day: left.day, events, end: { s: end.snapshot, log: await app.logSince(0), day: end.day } });
    console.log(name, day - DAY, left.day.phase, left.day.course, '화면', left.day.screenAt, '/', left.day.screens.length, '되돌릴 것', Object.keys(left.day.undo ?? {}).length, '선택', left.day.acts?.length ?? 0,
      '복습한 카드', left.snapshot.cards.filter((c: Any) => c.reps).length, '/', left.snapshot.cards.length, '되돌린 기록', log.filter((e: Any) => e.src === 'undo').length, '이어 한 사건', events.length, '기록', log.length, '→', out[name].end.log.length);
  }
  await go(base, await open(base, day), dayOf);
}
const missing = Object.keys(STOPS).filter((name) => !out[name]);
if (missing.length) throw new Error(`닿지 못함: ${missing}`);
const json = JSON.stringify({ note: '내보낸 0.8.0으로 만든, 하다 만 하루 넷. s와 log는 그때 저장되어 있던 것 모두, day는 하던 하루. events(사건과 그 때)를 차례로 보내면 end가 된다. libs는 낱말 파일 둘. 만드는 법은 makedays.ts', version: '0.8.0', libs: LIBS, days: out });
const packed = brotliCompressSync(json, { params: { [constants.BROTLI_PARAM_LGWIN]: 24 } }); // 넷이 같은 것을 많이 담고 있어 gzip의 절반이다
writeFileSync(process.argv[2]!, packed);
console.log('크기', json.length, '→', packed.length);
