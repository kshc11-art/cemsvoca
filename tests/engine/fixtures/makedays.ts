// 내보낸 버전의 엔진과 저장 층으로 만든 기록과, 그 버전이 이어 마쳤을 때의 결과. 단어, 예문, 글은 모두 지어낸 것이다(대화는 앱에 든 것).
// 0.8.0(aafd043): 하다 만 하루 넷. 0.9.0(a747c0c): 모든 방향의 카드와 연습의 기록이 있고, 복습하다 만 하루와 넘기다 만 플래시카드가 함께 있는 기기 하나.
// 0.10.0(d4e29ad): 같은 기기에 등급 넷, 고친 뜻·읽기·예문·대화의 줄, 대만에서 안 쓰는 말, 직접 만든 단어, 두 행이 모두 복습 중인 같은 단어, 대화의 말로 합쳐진 단어, 내 조합이 더 있다
// 0.11.0(27f2e46): 여섯 주. 태그(엑셀에 적힌 것도), 숨긴 말, 손으로 합친 말, 새로 시작한 말, 고친 품사·풀이·분류, 이름 붙인 조건, 바꾼 설정이 더 있고, 성조 연습을 하다 만 갈래(tone)가 함께 있다
// 0.12.0(58ad93a): 거기에 새 종류의 연습, 넷째 주에 받은 더 큰 낱말 파일이 더 있고, 갈래는 하다 만 낱말 확인 둘(words: 영어, 중국어)과 섞어서 푸는 판(quiz)이다
// 0.13.0(fc423d0): 거기에 단추 넷으로 답한 낱말 확인, 예문의 판정(밋밋함, 다른 뜻), 목록에서 먼저 배우기로 한 말이 더 있고, 갈래에 화자가 셋인 대화의 역할 말하기를 하다 만 하루(role)가 더 있다
// 쓰는 법: git archive <커밋> | tar -x -C <폴더>, 그 폴더에서 npm ci --ignore-scripts, node <이 파일> <나갈 파일.json.br>. 다시 만들지 않는다: 지금 코드가 이 기록을 이어 하는지를 본다
import { writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
const here = (file: string) => import(`${process.cwd()}/${file}`);
const [E, { newDevice, openApp, plain }, { entry, file }, { at }, { createFeeder }, { builtinPacks }] = await Promise.all(
  ['src/engine/index.ts', 'tests/store/device.ts', 'tests/store/lib.ts', 'tests/engine/helpers.ts', 'src/ui/feed.ts', 'src/content/index.ts'].map(here));
const NOTHING = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
const { APP } = await here('src/engine/constants.ts');
/** 등급 넷이 있는 버전(0.10.0부터) */
const HAS_FOUR = !['0.8.0', '0.9.0'].includes(APP);
/** 말을 고치는 일과 설정의 묶음이 있는 버전(0.11.0부터) */
const HAS_ALL = HAS_FOUR && APP !== '0.10.0';
/** 고르기와 쳐 넣기가 있는 버전(0.12.0부터) */
const HAS_QUIZ = HAS_ALL && APP !== '0.11.0';
/** 낱말 확인의 단추 넷과 예문의 판정이 있는 버전(0.13.0부터) */
const HAS_FIRST = HAS_QUIZ && APP !== '0.12.0';
/** 낱말 확인의 답. 0.13.0부터는 등급 넷이고, 끝에 서면 [다음]을 누른다 */
const checked = (d: Any, known: boolean, n: number) => (d.check.hold ? { type: 'next' } : { type: 'check', known, ...(HAS_FIRST && { g: (known ? 3 : 1) + (n % 2) }) });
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
if (HAS_FOUR) {
  LIBS[0].entries.push(entry('ladder', { sense: 2, ko: '승진의 단계', extra: { colloc: 'career ladder', syn: 'rank' }, attrs: { cefr: 'C1' }, by: { cefr: 'source' }, ex: [{ text: 'She climbed the company ladder slowly.', ko: '지어낸 번역' }] }));
  LIBS[1].entries.push(zh('名片', 'míngpiàn', '명함', [['風', 'fēng'], ['把', 'bǎ'], ['名片', 'míngpiàn'], ['吹走了', 'chuīzǒu le'], ['。', '']]));
}
if (HAS_ALL) {
  // 품사, 빈도 값, 연어, 비슷한 말, 양사, 엑셀에 적은 태그
  const more: Record<string, object> = {
    kettle: { extra: { colloc: 'boil the kettle, kettle', syn: 'pot', tags: '부엌' } }, ladder: { extra: { colloc: 'climb a ladder' } }, basket: { extra: { colloc: 'a basket of fruit', tags: '부엌, 집' } }, hammer: { extra: { ant: 'pillow' } },
    'look after': { extra: { formal: 'care for', separable: '불가' } }, 雨傘: { extra: { measure: '把', simp: '雨伞' } }, 地圖: { extra: { measure: '張', simp: '地图', tags: '여행' } }, 桌子: { extra: { measure: '張' } }, 窗戶: { extra: { measure: '扇', simp: '窗户' } },
  };
  for (const lib of LIBS) lib.entries = lib.entries.map((e: Any, i: number) => ({ ...e, pos: e.kind === 'word' ? '명사' : '표현', z: lib.lang === 'en' ? 3 + (i % 5) * 0.4 : 2 + (i % 5) * 12, ...(more[e.lemma] ?? {}), ...(e.extra && { extra: { ...e.extra, ...(more[e.lemma] as Any)?.extra } }) }));
}
/** 넷째 주에 받는 파일의 새 행(0.12.0의 기록에만). 덱에 아직 만나지 않은 단어가 남게 한다 */
const NEW_EN = 'anchor 닻,apron 앞치마,arrow 화살,barrel 통,beacon 등대 불,blanket 담요,bracelet 팔찌,broom 빗자루,button 단추,cabin 오두막,carpet 양탄자,chimney 굴뚝,compass 나침반,cradle 요람,curtain 커튼,drawer 서랍,feather 깃털,fence 울타리,flute 피리,funnel 깔때기,garlic 마늘,goblet 술잔,helmet 투구,jacket 재킷,jar 단지,lever 지렛대,magnet 자석,marble 구슬,needle 바늘,oar 노,paddle 물갈퀴,pebble 조약돌,quilt 누비이불,rake 갈퀴,saddle 안장,scarf 목도리,shovel 삽,thimble 골무,tunnel 굴,whistle 호루라기'.split(',').map((x) => x.split(/ (.+)/));
const NEW_ZH = '椅子 yǐzi 의자,書包 shūbāo 책가방,手套 shǒutào 장갑,帽子 màozi 모자,盒子 hézi 상자,杯子 bēizi 컵,毛巾 máojīn 수건,枕頭 zhěntóu 베개,梯子 tīzi 사다리,籃子 lánzi 바구니,蠟燭 làzhú 양초,鏡子 jìngzi 거울,剪刀 jiǎndāo 가위,雨鞋 yǔxié 장화,信封 xìnfēng 봉투,水壺 shuǐhú 물통,抽屜 chōutì 서랍,掃把 sàobǎ 빗자루,釘子 dīngzi 못,被子 bèizi 이불'.split(',').map((x) => x.split(/ (.+?) (.+)/));
/** 문장의 수가 하나에서 셋이다 */
const grown = (lib: Any): Any => ({
  ...lib, madeAt: '2027-02-02', entries: [...lib.entries, ...(lib.lang === 'en'
    ? NEW_EN.map(([w, ko], i) => ({ ...entry(w!, { ko, pos: '명사', z: 2.6 + (i % 7) * 0.4, attrs: { cefr: ['A2', 'B1', 'B2'][i % 3]! }, by: { cefr: 'source' }, extra: { colloc: `an old ${w}`, en: `made-up gloss of ${w}` },
      ex: [`The ${w} was still where we had left it.`, `Nobody wanted to carry the ${w} up the hill.`, `Is that ${w} yours or mine?`].slice(0, 1 + (i % 3)).map((text, j) => ({ text, ko: '지어낸 번역', ...(HAS_FIRST && i % 5 === 1 && j === 0 && { dull: true }), ...(HAS_FIRST && i % 5 === 2 && j === 1 && { bad: true, other: true, otherKo: '동사: 지어낸 뜻' }) })) }) }))
    : NEW_ZH.map(([w, read, ko], i) => ({ ...zh(w!, read!, ko!, [['那個', 'nàge'], [w!, read!], ['是', 'shì'], ['誰的', 'shéi de'], ['？', '']]), pos: '명사', z: 3 + (i % 6) * 9, extra: { measure: '個' } })))],
});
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
/** 언제나 모르는 단어: 이어서 네 번 틀려 쉬게 된다 */
const BAD = APP === '0.8.0' ? [] : ['en:put off:up1', 'zh:鑰匙:uw1'];
/** 그 화면에서 할 일들(사건과 걸린 초). 셋에 하나는 모르고, 줄 보기에서는 둘째 줄마다 한 단어의 뜻을 연다. 글에서는 사전과 자료실의 뜻을 선택한다 */
async function moves(app: Any, d: Any, n: number, done: Set<string>): Promise<[Any, number][]> {
  const tone = E.toneOf(d);
  if (tone) return [[{ type: 'tones', tones: n % 2 ? tone.tones : tone.tones.map(() => 1) }, 5]];
  if (d.phase === 'check') return [[checked(d, n % 3 === 0, Math.floor(n / 3)), 6]];
  const r = E.readOf(d);
  if (r?.kind === 'chunk') return [[{ type: 'next' }, 18]];
  if (r) return [...(r.again ? [] : await picks(app, r.pack, done)), [{ type: 'read', activeMs: r.words * 420 }, r.words * 0.5]];
  const step = E.stepOf(d);
  if (step.kind === 'done') return [];
  if (step.kind === 'review') {
    const ids = step.screen.targets.map((t: Any) => t.item.id);
    const bad = ids.filter((id: string) => BAD.includes(id));
    // 0.9.0의 기록에는 '겨우'(다시 듣기)와 '다른 말로 함'도 넣는다
    const rich = APP !== '0.8.0' && !bad.length;
    const said = rich && n % 7 === 5 ? 'other' : rich && n % 5 === 4 ? 'partly' : n % 3 && !bad.length ? 'known' : 'missed';
    const missed = bad.length ? bad : n % 3 ? [] : ids.slice(0, 1);
    const more = !HAS_FOUR || missed.length ? {} : n % 7 === 1 ? { hard: ids.slice(-1) } : n % 4 === 1 && ids.length === 1 ? { easy: true } : {};
    return [[step.screen.dir === 'produce' ? { type: 'produce', result: HAS_FOUR && said === 'known' && n % 4 === 1 ? 'easy' : said } : { type: 'review', missed, replayed: rich && n % 5 === 4, ...more }, 26]];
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
if (process.argv[3] === 'received') await received();
else if (APP === '0.8.0') await fourDays();
else await oneRecord();

/**
 * 배우던 말의 첫 문장이 갈리거나 틀림으로 판정된 낱말 파일을 받은 기기의 백업(0.12.0의 규칙은 옛 문장을 `kept-<n>`으로 남긴다). 복습을 하나 하다 만 채다.
 * 쓰는 법: node <이 파일> <나갈 파일.json.br> received
 */
async function received(): Promise<void> {
  const line = (text: string, o: object = {}) => ({ text, ...o });
  const word = (w: string, ko: string, ex: object[]) => entry(w, { ko, ex });
  const umbrella = (seg: [string, string][], ko?: string) => ({ ...zh('雨傘', 'yǔsǎn', '우산', seg), ex: [{ text: seg.map(([x]) => x).join(''), ...(ko && { ko, ai: true }), seg: seg.map(([x]) => x), read: seg.map(([, r]) => r) }] });
  const before = [
    file([
      word('ladder', '사다리', [line('The ladder it was broken of.'), line('Nobody saw the ladder fall.')]), word('kettle', '주전자', [line('Kettle is kettle a thing.'), line('A kettle here.'), line('She filled the kettle twice.')]),
      word('basket', '바구니', [line('The basket it was full of.'), line('Her basket was empty.')]), word('candle', '양초', [line('The candle it was lit of.'), line('This is a candle.')]),
      word('pillow', '베개', [line('An old pillow lay there.'), line('He threw a pillow at me.')]), word('ribbon', '리본', [line('A ribbon held the letters.')]),
    ]),
    file([umbrella([['雨傘', 'yǔsǎn'], ['是', 'shì'], ['雨傘', 'yǔsǎn'], ['。', '']])], { lang: 'zh-TW', name: '시험 단어' }),
  ];
  const ko = (text: string) => ({ ko: text, ai: true });
  const after = [
    file([
      word('ladder', '사다리', [line('A new ladder stood in the hall.', ko('새 사다리가 복도에 서 있었다.')), line('Nobody saw the ladder fall.', ko('아무도 못 보았다.'))]),
      word('kettle', '주전자', [line('Kettle is kettle a thing.', { bad: true }), line('A kettle here.', { ...ko('주전자.'), dull: true }), line('She filled the kettle twice.', ko('두 번 채웠다.'))]),
      word('basket', '바구니', [line('A new basket hung on the wall.', ko('새 바구니가 걸려 있었다.')), line('Her basket was empty.', ko('비어 있었다.'))]),
      word('candle', '양초', [line('A new candle burned all night.', ko('밤새 탔다.')), line('This is a candle.', { ...ko('이것은 양초다.'), dull: true })]),
      word('pillow', '베개', [line('He threw a pillow at me.', ko('나에게 던졌다.'))]), word('ribbon', '리본', [line('A ribbon held the letters.', ko('편지를 묶고 있었다.'))]),
    ], { madeAt: '2027-02-02' }),
    file([umbrella([['她', 'tā'], ['買了', 'mǎi le'], ['雨傘', 'yǔsǎn'], ['。', '']], '그녀는 우산을 샀다.')], { lang: 'zh-TW', name: '시험 단어', madeAt: '2027-02-02' }),
  ];
  const app = openApp(newDevice(), { builtins: [] });
  await load(app);
  for (const [i, lib] of before.entries()) await app.library.saveLibFile(lib, 1, `a${i}`, i + 1);
  const now = async () => (await load(app)).snapshot;
  for (const lib of before) for (const e of lib.entries) await app.saveChanges(E.adopt(await now(), (await app.library.entries([e.id]))[0], at(DAY)));
  // 베개는 둘째 문장으로 배운다: 새 파일에서는 그 문장이 첫째로 온다(자리만 밀림)
  await app.saveChanges({ ...NOTHING, cards: (await now()).cards.map((k: Any) => ({ ...k, status: 'active', s: 6, d: 5, reps: 1, lapses: 0, lastDay: DAY, dueDay: DAY + 3, lastGrade: 3, ...(k.itemId === 'en:pillow:uw1' && { srcRef: 'v:en:pillow:uw1:2' }) })), settings: { minutes: 20, courses: [], levels: {} } });
  await app.saveChanges(E.fixLine(await now(), 'v:en:basket:uw1:1', { text: 'My basket is full of plums.', ko: '내 바구니에는 자두가 가득하다.' }, at(DAY)));
  let d = E.startDay(await now(), at(DAY + 3));
  await app.saveChanges(d.changes, { day: d });
  d = E.dispatch(d, { type: 'review', missed: [], replayed: false, at: d.seq }, at(DAY + 3, 1));
  await app.saveChanges(d.changes, { day: d });
  const past = await now();
  for (const [i, lib] of after.entries()) await app.library.saveLibFile(lib, 1, `b${i}`, i + 10);
  // 화면이 하는 대로 하던 하루에 접는다
  const { changedSince } = await here('src/store/store.ts');
  d = E.applyToDay(d, changedSince(past, await now()));
  await app.saveChanges(NOTHING, { day: d });
  const s = await now();
  console.log(s.cards.map((k: Any) => `${k.itemId} ${k.srcRef} ${s.variants.find((v: Any) => v.id === k.srcRef)?.text}`).join('\n'), '\n하던 하루', d.phase, d.screenAt, d.screens.map((x: Any) => x.sentence.text));
  write({ note: '내보낸 0.12.0이, 배우던 말의 첫 문장이 갈린 낱말 파일을 받은 뒤의 백업. backup을 그대로 되살린다. 만드는 법은 makedays.ts의 received', version: APP, day: DAY + 3, backup: JSON.parse((await app.exportBackup()).text) });
}

/** 0.8.0: 하다 만 하루 넷 */
async function fourDays(): Promise<void> {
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
  write({ note: '내보낸 0.8.0으로 만든, 하다 만 하루 넷. s와 log는 그때 저장되어 있던 것 모두, day는 하던 하루. events(사건과 그 때)를 차례로 보내면 end가 된다. libs는 낱말 파일 둘. 만드는 법은 makedays.ts', version: '0.8.0', libs: LIBS, days: out });
}

/** 0.9.0: 기기 하나. 날마다 하루를 마치고 연습의 종류를 돌아가며 한 판씩 한 뒤, 밀린 날에 복습을 넷만 하고 플래시카드를 셋만 넘긴다 */
async function oneRecord(): Promise<void> {
  const clock = (day: number, ms: number) => ({ ms: at(day, 7200).ms + ms, tz: 540 });
  const now = async () => { const { snapshot } = await load(base); return { ...snapshot, ...(await createFeeder(base.library).load(snapshot, at(DAY))) }; };
  /** 플래시카드의 n번째 답: 알았음과 몰랐음, 0.10.0부터는 등급 넷 */
  const mark = (n: number): { known: boolean; g?: number } => { const g = [2, 3, 1, 4, 3][n % 5]!; return HAS_FOUR ? { known: g > 1, g } : { known: n % 3 !== 1 }; };
  const answered = (p: Any, m: { known: boolean; g?: number }, c: Any) => E.answerFlash(p, m.g ?? m.known, c);
  /** 0.10.0의 기록에만: 고치기, 직접 만든 단어, 같은 단어 둘, 대화의 말로 합쳐질 단어, 설정 */
  const edit = async (day: number): Promise<void> => {
    let n = 0;
    const c = () => clock(day, 2e6 + (n += 1) * 1000);
    const change = async (make: (s: Any, c: Any) => Any) => base.saveChanges(make((await load(base)).snapshot, c()));
    const row = async (id: string) => (await base.library.entries([id]))[0];
    if (day === DAY) {
      for (const id of ['zh:名片:uw1', 'en:ladder:uw1', 'en:ladder:uw2', 'zh:雨傘:uw1', 'en:kettle:uw1', 'zh:窗戶:uw1', 'en:basket:uw1']) { const e = await row(id); await change((s, at1) => E.adopt(s, e, at1)); }
      for (const [text, sentence] of [['lantern: 등불', { text: 'The lantern swung in the wind.', ko: '등불이 바람에 흔들렸다.' }], ['雨傘: 양산', { text: '這把雨傘是紅的。', ko: '이 양산은 빨갛다.' }]] as const) {
        const lines = E.parseWords(text);
        await change((s, at1) => E.takeWord(s, E.findWords(lines, s, [], [])[0], 0, at1, sentence));
      }
    }
    if (day === DAY + 6) {
      await change((s, at1) => E.fixItem(s, 'en:kettle:uw1', { ko: '물 끓이는 주전자' }, at1));
      await change((s, at1) => E.fixItem(s, 'zh:窗戶:uw1', { read: 'chuānghu' }, at1));
      const balloon = await row('zh:氣球:uw1');
      await change((s, at1) => E.fixItem(s, 'zh:氣球:uw1', { tw: true }, at1, balloon));
      await change((s, at1) => E.fixLine(s, 'v:en:basket:uw1:1', { text: 'Her basket was full of plums.', ko: '바구니에 자두가 가득했다.' }, at1));
      await change((s, at1) => E.fixLine(s, 'zh.d.orig-0001/L1', { ko: '고친 번역' }, at1));
      await change((s, at1) => E.markItem(s, 'en:candle:uw1', { star: true, note: '지어낸 메모' }, at1));
      await base.saveChanges({ ...NOTHING, flags: [{ sentenceRef: 'v:zh:桌子:uw1:1', at: c().ms, kind: 'odd', resolved: false }] });
      await base.saveSettings({ mix: { weekday: ['review', 'words:en'], weekend: ['review', 'text:en.reading'] }, groups: { en: ['word', 'phrasal'] }, practice: { kind: 'flash', select: { lang: 'en' }, size: 20, dir: 'toKo' } });
    }
  };
  /** 0.11.0의 기록에만: 태그, 숨김, 합치기, 새로, 새 칸의 고침, 설정, 이름 붙인 조건, 뽑아 둔 덱 */
  const editAll = async (day: number): Promise<void> => {
    if (day !== DAY + 16) return;
    let n = 0;
    const change = async (make: (s: Any, c: Any) => Any) => { const ch = make((await load(base)).snapshot, clock(day, 4e6 + (n += 1) * 1000)); if (!('cards' in ch)) throw new Error(JSON.stringify(ch)); await base.saveChanges(ch); };
    await change((s, c) => E.tagItems(s, ['en:candle:uw1', 'en:kettle:uw1', 'zh:雨傘:uw1'], ['시험전', '지어낸 태그'], [], c));
    await change((s, c) => E.hideWord(s, 'en:pillow:uw1', c));
    await change((s, c) => E.mergeWords(s, 'zh-TW:雨傘:mqglpdtpk', 'zh:雨傘:uw1', c));
    await change((s, c) => E.restartWord(s, 'zh:窗戶:uw1', c));
    await change((s, c) => E.fixItem(s, 'en:hammer:uw1', { pos: '동사', extra: { syn: 'mallet', ant: '' }, attrs: { cefr: 'A2', freq: '1' } }, c));
    await change((s, c) => E.setPrefs(s, { newPerDay: 12, order: { practice: 'weak' }, look: { pinyin: 'after' }, sound: { en: 'GB' } }, c));
    await change((s, c) => E.saveFilter(s, '내 선택', { tags: ['시험전'], not: { star: true } }, c, 'en'));
    const picked = (await base.library.members({ query: { lang: 'en' }, sort: ['random'], seed: 7, pick: 5 })).ids;
    await change((s, c) => E.makeDeck(s, { name: '뽑은 다섯', kind: 'words', on: false, query: { lang: 'en' }, sort: ['random'], seed: 7, pick: 5, picked }, c));
  };
  /** 한 판을 시작해 끝까지. answer는 답한 뒤의 판(그대로이면 끝) */
  const round = async (p: Any, answer: (p: Any, n: number) => Any): Promise<Any> => {
    if (!p) return null;
    await base.saveChanges(p.changes, { practice: p });
    for (let n = 0; n < 60; n += 1) {
      const next = answer(p, n);
      if (next === p) break;
      p = next;
      await base.saveChanges(p.changes, { practice: p });
    }
    await base.saveChanges(NOTHING, { practice: null });
    return p;
  };
  /** 셋에 하나는 틀린다. 쳐 넣는 답의 다섯에 하나는 힌트를 본다 */
  const quizAnswer = (q: Any, n: number): Any => (q.form === 'choice' ? { form: 'choice', pick: n % 3 ? q.right[0] : q.options.findIndex((_: Any, i: number) => !q.right.includes(i)), ms: 3000 } : { form: 'typed', text: n % 3 ? q.answer : 'zz', ...(n % 5 === 4 && { hinted: true }), ms: 5000 });
  const practise = async (day: number): Promise<string> => {
    const [s, recent, c] = [await now(), await base.recentLog(7, clock(day, 0)), (n: number) => clock(day, (n + 1) * 7000)];
    const kind = ['tone', 'flash:en', 'order', 'recall', 'cloze', 'flash:zh-TW', 'fresh', ...(HAS_QUIZ ? ['quiz:en:pickKo', 'quiz:zh-TW:pinyin', 'quiz:en:spell', 'quiz:zh-TW:pickHear', 'quiz:en:mix', 'quiz:zh-TW:mix', 'quiz:en:pickBlank'] : [])][(day - DAY) % (HAS_QUIZ ? 14 : 7)]!;
    if (kind.startsWith('flash:')) {
      const p = await round(E.startFlash(s, recent, { lang: kind.slice(6) }, { size: 10, dir: kind === 'flash:en' ? 'toKo' : 'fromKo' }, [], c(0)), (x, n) => (n === 4 ? E.backFlash(x, c(n)) : HAS_FOUR ? answered(x, mark(n), c(n)) : E.answerFlash(x, n % 3 !== 0, c(n))));
      return `${kind} ${p?.known.length ?? 0}`;
    }
    if (kind === 'fresh') {
      const sel = { lang: 'en', fresh: true };
      const p = await round(E.startFlash(s, recent, sel, { size: 10, dir: 'toKo' }, await base.library.flashRows(s, E.flashWant(s, sel, 10)), c(0)), (x, n) => (E.flashOf(x) ? E.answerFlash(x, n % 2 === 0, c(n)) : E.flashAdd(x, E.flashMissed(x).slice(0, 1).map((m: Any) => m.itemId), c(n))));
      return `${kind} ${p?.known.length ?? 0}, 넣음 ${p?.added.length ?? 0}`;
    }
    if (kind === 'recall') {
      const p = await round(E.startPractice(s, recent, {}, c(0)), (x, n) => {
        const step = E.practiceStep(x);
        if (step.kind === 'done') return x;
        return E.practiceDispatch(x, step.screen.dir === 'produce' ? { type: 'produce', result: n % 2 ? 'known' : 'missed', at: x.seq } : { type: 'review', missed: n % 2 ? [] : [step.screen.targets[0].item.id], replayed: false, at: x.seq }, c(n));
      });
      return `${kind} ${p?.at ?? 0}`;
    }
    if (kind.startsWith('quiz:')) {
      const [, lang, mode] = kind.split(':');
      const sel = { lang };
      const pool = await base.library.quizRows(s, E.quizWant(s, recent, sel, mode, 10, c(0)), day);
      const p = await round(E.startQuiz(s, recent, sel, mode, { size: 10 }, pool, c(0)), (x, n) => { const q = E.quizOf(x); return q ? E.answerQuiz(x, quizAnswer(q, n), c(n)) : x; });
      return `${kind} ${p?.results.length ?? 0}`;
    }
    const p = await round(E.startDrill(s, recent, {}, kind, c(0)), (x, n) => {
      const d = E.drillOf(x);
      if (!d) return x;
      const isRight = n % 3 !== 0;
      return E.answerDrill(x, d.kind === 'tone' ? { kind: 'tone', tones: isRight ? d.tones : d.tones.map((t: number) => (t % 4) + 1) } : d.kind === 'order' ? { kind: 'order', order: d.pieces.map((_: string, i: number) => i) } : { kind: 'cloze', text: isRight ? d.right[0] : 'x' }, c(n));
    });
    return `${kind} ${p?.results.length ?? 0}`;
  };
  // 0.11.0은 여섯 주다. 쉰 날이 넷 있다(연속일이 끊긴다)
  const LAST = DAY + (HAS_ALL ? 46 : 19);
  const words: Any = {};
  for (const day of [...Array(HAS_ALL ? 41 : 14).keys()].filter((n) => ![19, 20, 27, 34].includes(n)).map((n) => DAY + n)) {
    // 그 언어의 덱이 차례인 날에 갈래를 낸다: 기다리는 새 말이 복습에 서야 낱말 확인이 열린다
    for (const lang of HAS_QUIZ ? ['en', 'zh-TW'] : []) if (day >= DAY + 35 && !words[lang]) words[lang] = await wordsLeft(lang, day);
    await go(base, await open(base, day), dayOf);
    console.log(day - DAY, await practise(day));
    if (HAS_FOUR) await edit(day);
    if (HAS_ALL) await editAll(day);
    if (HAS_QUIZ && day === DAY + 24) {
      for (const [i, lib] of LIBS.entries()) { LIBS[i] = grown(lib); await base.library.saveLibFile(LIBS[i]!, 1, `n${i}`, 10 + i); }
      await base.saveChanges(E.setPrefs((await load(base)).snapshot, { practice: { again: 2, options: 4 }, goal: { on: true, n: { word: 6 } } }, clock(day, 5e6)));
      await base.saveSettings({ minutes: 45 }); // 하루 10분은 복습으로 다 차 새 단어가 거의 들어오지 않는다
    }
    if (HAS_FIRST && day === DAY + 30) {
      const fed = await now();
      const deck = fed.decks.find((x: Any) => x.name === '영어 단어');
      const page = E.sortPage(fed, deck.id, 6).map((e: Any) => e.id);
      await base.saveChanges(E.sortWords(fed, deck.id, page, page.filter((_: string, i: number) => i % 3 === 1), clock(day, 6e6), 40));
    }
    if (day === DAY + 9) await base.saveChanges(E.holdItem((await load(base)).snapshot, 'en:ladder:uw1', clock(day, 3e6)));
  }
  // 닷새를 쉰 날: 복습만 열어 넷을 답하고, 영어 플래시카드를 셋 넘긴다. 둘 다 하다 만 채로 앱을 닫는다
  await base.saveChanges(NOTHING, { day: null });
  let day = E.startPart({ ...(await now()), ...(await createFeeder(base.library).load((await load(base)).snapshot, at(LAST))) }, null, 'review', at(LAST));
  await base.saveChanges(day.changes, { day });
  let left4 = 4;
  day = await go(base, day, () => left4-- === 0);
  let ms = day.lastMs + 20_000;
  const tone = HAS_ALL && !HAS_QUIZ ? await aside(ms, 'tone') : undefined;
  const quiz = HAS_QUIZ ? await aside(ms, 'quiz') : undefined;
  const role = HAS_FIRST ? await roleLeft(LAST + 1) : undefined;
  let flash = E.startFlash((await load(base)).snapshot, await base.recentLog(7, { ms, tz: 540 }), { lang: 'en' }, { size: 20, dir: 'toKo' }, [], { ms, tz: 540 });
  await base.saveChanges(flash.changes, { practice: flash });
  type Event = ['flash', { known: boolean; g?: number } | { back: true }, number] | ['day', Any, number];
  /** 앱이 하는 대로: 연습의 변경은 하루에, 하루의 변경은 연습에 접어 함께 저장한다 */
  const send = async ([to, e, when]: Event): Promise<void> => {
    const c = { ms: when, tz: 540 };
    if (to === 'flash') {
      flash = 'back' in e ? E.backFlash(flash, c) : answered(flash, e, c);
      day = E.applyToDay(day, flash.changes);
      await base.saveChanges(flash.changes, { practice: flash, day });
    } else {
      day = E.dispatch(day, { ...e, at: day.seq }, c);
      flash = E.applyToPractice(flash, day.changes);
      await base.saveChanges(day.changes, { day, practice: flash });
    }
  };
  for (const m of HAS_FOUR ? [3, 1, 2].map((g) => ({ known: g > 1, g })) : [true, false, true].map((known) => ({ known }))) await send(['flash', m, ms += 6000]);
  const left = await load(base);
  const log = await base.logSince(0);
  ({ day, practice: flash } = left);
  // 그때 그 버전이 보이던 것
  const c = { ms: ms + 60_000, tz: 540 };
  const recent = await base.recentLog(7, c);
  const s = { ...left.snapshot, ...(await createFeeder(base.library).load(left.snapshot, c)) };
  const views = {
    ms: c.ms,
    curves: Object.fromEntries(s.cards.map((k: Any) => { const m = E.memoryOf(k.itemId, s, log, c, k.dir); return [`${k.itemId}|${k.dir}`, m && { status: m.status, dueDay: m.dueDay, s: m.s, intervals: m.intervals, reviews: m.reviews, points: m.curve.length }]; })),
    missed: E.notebook(s, recent, { recent: 'missed' }, 'due', c).rows.map((r: Any) => r.item.id).sort(),
    status: Object.fromEntries(E.notebook(s, recent, {}, 'due', c).rows.map((r: Any) => [r.item.id, r.status])),
    decks: s.status, home: E.home(s, day, recent, c).rows,
  };
  // 플래시카드를 마저 넘기고(하나는 거두고 다시 답한다), 그다음 복습을 마친다
  const events: Event[] = [];
  const next = async (e: Event) => { events.push(e); await send(e); };
  for (let n = 0; E.flashOf(flash); n += 1) await next(['flash', n === 3 ? { back: true } : mark(n), ms += 6000]);
  for (let n = 0; !dayOf(day); n += 1) for (const [e, secs] of await moves(base, day, n, new Set())) await next(['day', e, ms += secs * 1000]);
  const end = await load(base);
  const all = await base.logSince(0);
  /** 그날 낱말 확인만 열어 셋을 답하고 만 갈래. events를 보내면(하루에) end가 된다. 앞에는 알았음, 몰랐음이 모두 있다 */
  async function wordsLeft(lang: string, today: number): Promise<Any> {
    const app = openApp(newDevice(), { builtins: [] });
    await app.restoreBackup((await base.exportBackup()).text);
    await load(app);
    await app.saveChanges(NOTHING, { day: null });
    const fed = async (c: Any) => { const { snapshot } = await load(app); return { ...snapshot, ...(await createFeeder(app.library).load(snapshot, c)) }; };
    // 복습을 먼저 마친다: 기다리는 새 말이 복습에 서야 낱말 확인이 열린다
    let d = E.startPart(await fed(at(today)), null, 'review', at(today));
    await app.saveChanges(d.changes, { day: d });
    d = await go(app, d, dayOf);
    const start = d.lastMs + 60_000;
    const when = (n: number) => ({ ms: start + n * 7000, tz: 540 });
    d = E.startPart(await fed(when(0)), d, `words:${lang}`, when(0));
    if (d?.phase !== 'check' || d.check.feed.length < 6 || d.check.pending) return undefined;
    await app.saveChanges(d.changes, { day: d });
    const events: Any[] = [];
    const say = async (known: boolean, n: number) => { d = E.dispatch(d, { ...checked(d, known, n), at: d.seq }, when(n)); await app.saveChanges(d.changes, { day: d }); };
    for (let n = 1; n <= 3; n += 1) await say(n !== 1, n); // 몰랐음, 알았음, 알았음
    const kept = await load(app);
    const lines = await app.logSince(0);
    d = kept.day;
    for (let n = 4; d.phase === 'check'; n += 1) { const known = n !== 6 && n < 9; events.push(['day', checked(d, known, n), when(n).ms]); await say(known, n); }
    const done = await load(app);
    console.log('낱말 확인', lang, `${kept.day.check.at}/${kept.day.check.feed.length}`, '사건', events.length, done.day?.phase, JSON.stringify(done.day?.record.byDeck));
    return { s: kept.snapshot, log: lines, day: kept.day, events, end: { s: done.snapshot, log: await app.logSince(0), day: done.day } };
  }
  /** 화자가 셋인 대화의 첫날, 역할 말하기의 한 줄을 말하고 만 하루(둘째 화자의 줄은 둘이다). 대화는 앱에 든 것의 화자만 바꾼 것이다 */
  async function roleLeft(today: number): Promise<Any> {
    const app = openApp(newDevice(), { builtins: [] });
    await app.restoreBackup((await base.exportBackup()).text);
    await load(app);
    const two = builtinPacks[3];
    const three = { ...two, speakers: [...two.speakers, { id: 'C', name: '同學', roleKo: '친구' }], lines: two.lines.map((l: Any, i: number) => ({ ...l, sp: 'ABACABC'[i] })) };
    await app.importPacks(JSON.stringify({ format: 'cems-bundle-1', packs: [three] }));
    let d: Any;
    // 하던 대화가 끝나야 이 대화의 차례가 온다
    for (let n = 0; n < 9 && !(d && !dayOf(d)); n += 1) {
      await app.saveChanges(NOTHING, { day: null });
      const { snapshot } = await load(app);
      const c = at(today + n);
      d = E.startPart({ ...snapshot, ...(await createFeeder(app.library).load(snapshot, c)) }, null, 'text:zh-TW.dialogue', c);
      await app.saveChanges(d.changes, { day: d });
      d = await go(app, d, (x) => (x.phase === 'lesson' && E.stepOf(x).kind === 'role' && x.pos === 1 && E.stepOf(x).pack.speakers.length === 3) || dayOf(x));
    }
    const kept = await load(app);
    const step = E.stepOf(kept.day);
    console.log('역할', step.kind, step.pack?.id, step.speaker, step.line);
    return { s: kept.snapshot, log: await app.logSince(0), day: kept.day };
  }
  /** 같은 자리에서 플래시카드 대신 성조 연습(0.11.0)이나 섞어서 푸는 판(0.12.0)을 넷 하다 만 갈래. events를 보내면 end가 된다 */
  async function aside(from: number, what: 'tone' | 'quiz'): Promise<Any> {
    const app = openApp(newDevice(), { builtins: [] });
    await app.restoreBackup((await base.exportBackup()).text);
    let { snapshot, day: d } = await load(app);
    let at1 = from;
    const c = () => ({ ms: at1 += 6000, tz: 540 });
    const near = await app.recentLog(7, { ms: from, tz: 540 });
    const sel = { lang: 'en' };
    let p = what === 'tone' ? E.startDrill(snapshot, near, {}, 'tone', c()) : E.startQuiz(snapshot, near, sel, 'mix', { size: 10 }, await app.library.quizRows(snapshot, E.quizWant(snapshot, near, sel, 'mix', 10, { ms: from, tz: 540 }), 1), c());
    const now1 = () => (what === 'tone' ? E.drillOf(p) : E.quizOf(p));
    await app.saveChanges(p.changes, { practice: p });
    const answer = (n: number) => { const x = now1(); return what === 'quiz' ? quizAnswer(x, n) : { kind: 'tone', tones: n % 3 ? x.tones : x.tones.map((t: number) => (t % 4) + 1) }; };
    const events: Any[] = [];
    const say = async (to: 'drill' | 'day', e: Any, when: Any) => {
      if (to === 'drill') { p = what === 'tone' ? E.answerDrill(p, e, when) : E.answerQuiz(p, e, when); d = E.applyToDay(d, p.changes); await app.saveChanges(p.changes, { practice: p, day: d }); }
      else { d = E.dispatch(d, { ...e, at: d.seq }, when); p = E.applyToPractice(p, d.changes); await app.saveChanges(d.changes, { day: d, practice: p }); }
    };
    for (let n = 0; n < 4; n += 1) await say('drill', answer(n), c());
    const kept = await load(app);
    const lines = await app.logSince(0);
    ({ day: d, practice: p } = kept);
    for (let n = 4; now1(); n += 1) { const [e, when] = [answer(n), c()]; events.push(['drill', e, when.ms]); await say('drill', e, when); }
    for (let n = 0; !dayOf(d); n += 1) for (const [e, secs] of await moves(app, d, n, new Set())) { at1 += secs * 1000; events.push(['day', e, at1]); await say('day', e, { ms: at1, tz: 540 }); }
    const done = await load(app);
    console.log(what, `${kept.practice.at}/${(kept.practice.drills ?? kept.practice.quiz).length}`, '사건', events.length);
    return { s: kept.snapshot, log: lines, day: kept.day, practice: kept.practice, events, end: { s: done.snapshot, log: await app.logSince(0), day: done.day, practice: done.practice } };
  }
  const record = plain({ s: left.snapshot, log, day: left.day, flash: left.practice, views, events, end: { s: end.snapshot, log: all, day: end.day, flash: end.practice }, ...(tone && { tone }), ...(quiz && { quiz, words }), ...(role && { role }) });
  if (HAS_QUIZ && !(words.en && words['zh-TW'])) throw new Error('낱말 확인의 갈래가 없음');
  const count = <T>(list: T[], of: (x: T) => string) => JSON.stringify(list.reduce<Record<string, number>>((o, x) => ({ ...o, [of(x)]: (o[of(x)] ?? 0) + 1 }), {}));
  console.log('카드', count(left.snapshot.cards, (k: Any) => `${k.dir} ${k.status}${k.heldBy ? `(${k.heldBy})` : ''}`), '기한', left.snapshot.cards.filter((k: Any) => k.status === 'active' && k.dueDay <= LAST).length, '기한 전', left.snapshot.cards.filter((k: Any) => k.status === 'active' && k.dueDay > LAST).length);
  console.log('합쳐진 단어', left.snapshot.items.filter((it: Any) => it.aliasOf).map((it: Any) => `${it.id} → ${it.aliasOf}`).join(', ') || '없음', '| 두 행이 복습 중', ['ladder', '雨傘'].map((w) => left.snapshot.items.filter((it: Any) => it.lemma === w && left.snapshot.cards.some((k: Any) => k.itemId === it.id && k.reps)).map((it: Any) => it.id).join(' + ')).join(', '), '| 고침', left.snapshot.marks.length, left.snapshot.flags.length);
  if (HAS_ALL) {
    const lapses = left.snapshot.cards.flatMap((k: Any) => { const own = log.filter((e: Any) => e.itemId === k.itemId && e.dir === k.dir && e.changed && e.grade); return own.filter((e: Any, i: number) => i && e.grade === 1 && (own[i - 1].dueDayAfter - own[i - 1].day) > 7).map(() => k.itemId); });
    console.log('간격이 7일을 넘었다가 틀린 말', [...new Set(lapses)].join(', '), '| 등급', count(log.filter((e: Any) => e.changed && e.grade), (e: Any) => `${e.dir}${e.grade}`), '| 날', new Set(log.map((e: Any) => e.day)).size, '| 태그', left.snapshot.marks.filter((m: Any) => m.tags).length, '숨김', left.snapshot.marks.filter((m: Any) => m.off).length, '합침', left.snapshot.marks.filter((m: Any) => m.merged).length, '새로', log.filter((e: Any) => e.src === 'reset').length);
  }
  console.log('기록', count(log, (e: Any) => `${e.src}${e.drill ? `:${e.drill.kind}` : ''}`), '하루', left.day.phase, `${left.day.screenAt}/${left.day.screens.length}`, '플래시카드', `${left.practice.at}/${left.practice.flash.length}`, '사건', events.length, '→', all.length);
  write({ note: `내보낸 ${APP}으로 만든 기기 하나. s와 log는 그때 저장되어 있던 것 모두, day는 복습하다 만 하루, flash는 넘기다 만 플래시카드, views는 그때 그 버전이 보이던 것. events를 차례로 보내면(연습의 변경은 하루에, 하루의 변경은 연습에 접으며) end가 된다. libs는 낱말 파일 둘. 만드는 법은 makedays.ts`, version: APP, libs: LIBS, ...record });
}

/** 같은 것을 많이 담고 있어 gzip의 절반이다 */
function write(value: object): void {
  const json = JSON.stringify(value);
  const packed = brotliCompressSync(json, { params: { [constants.BROTLI_PARAM_LGWIN]: 24 } });
  writeFileSync(process.argv[2]!, packed);
  console.log('크기', json.length, '→', packed.length);
}
