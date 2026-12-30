// 고치기(0.6.0)의 저장: 자료실의 행은 언제나 자료 그대로이고, 고침은 읽을 때와 새 자료가 올 때 입힌다. 규칙은 엔진(src/engine/fixes.ts)의 것이다
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { builtinPacks } from '../../src/content/index.ts';
import { githubFeed } from '../../src/device/feed.ts';
import { addSentence, adopt, applyToDay, checkOf, dispatch, findWords, fixItem, fixLine, flagQuiz, makeDeck, markItem, parseWords, planText, practiceDispatch, promote, quizOf, quizWant, readJoin, removeSentence, sentenceBank, sentenceId, starSentence, startDay, startPractice, startQuiz, takeWord, unfix, unflag } from '../../src/engine/index.ts';
import { buildIndex, hasSentence } from '../../src/engine/sentences.ts';
import type { Changes, DayEvent, DayState, FixPatch, LibEntry, LinePatch, Pack, Snapshot } from '../../src/engine/index.ts';
import { applyChanges, chain, mergeChanges } from '../../src/ui/changes.ts';
import { createFeed } from '../../src/store/feed.ts';
import { changedSince, type Store } from '../../src/store/store.ts';
import { at, rng } from '../engine/helpers.ts';
import { asWas, dump, failAt, fill, newDevice, openApp, plain, recorded } from './device.ts';
import { DIR, KEY, REPO, startGithub } from './github.ts';
import { entry, file } from './lib.ts';

const DAY = 21_000;
const NOTHING: Changes = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
type Entry = ReturnType<typeof entry>;

const LADDER = 'en:ladder:uw1';
const RUBBISH = 'zh:垃圾:uw1';
const EX = ['He climbed the ladder twice.', 'The ladder leaned on the wall.', 'A ladder is not a toy.'];
const ladder = (o: Partial<Entry> = {}) => entry('ladder', { ko: '사다리차', ex: EX.map((text, i) => ({ text, ko: `번역 ${i + 1}` })), ...o });
const rubbish = (o: Partial<Entry> = {}) => entry('垃圾', { lang: 'zh-TW', read: 'lājī', ko: '쓰레기', ex: [{ text: '這是垃圾嗎？', ko: '이것은 쓰레기인가요?', seg: ['這', '是', '垃圾', '嗎', '？'], read: ['zhè', 'shì', 'lājī', 'ma', ''] }], ...o });
const books = (a: Entry[], b: Entry[]) => [file(a), file(b, { lang: 'zh-TW', name: '시험 단어' })];

let clock = 0;
/** 파일로 가져오기와 바로 받기. 받은 뒤의 저장소는 같다 */
const ways: Record<string, (app: Store, ...files: ReturnType<typeof file>[]) => Promise<void>> = {
  파일: async (app, ...files) => { for (const f of files) await app.library.saveLibFile(f, 1, `s${++clock}`, clock); },
  받기: async (app, ...files) => {
    const github = await startGithub(Object.fromEntries(files.map((f) => [`${f.lang.toLowerCase()}.cemslib`, new Uint8Array(gzipSync(JSON.stringify(f)))])));
    try {
      await app.secrets.set('github', KEY);
      const feed = createFeed({ source: githubFeed({ api: github.api }), store: app });
      const list = await feed.look({ repo: REPO, dir: DIR });
      assert.ok(list.ok);
      for (const f of list.feed.files!) assert.ok((await feed.receive({ repo: REPO, dir: DIR }, f)).ok);
    } finally { await github.close(); }
  },
};
const snap = async (app: Store) => (await app.loadSnapshot()).snapshot;
const change = async (app: Store, make: (s: Snapshot) => Changes) => { const ch = make(await snap(app)); await app.saveChanges(ch); return ch; };
const row = async (app: Store, id: string) => (await app.library.entries([id]))[0];
/** 한 말에 대해 저장된 것 모두 */
async function told(app: Store, id: string) {
  const s = await snap(app);
  const item = s.items.find((i) => i.id === id);
  return {
    item: item && [item.ko, item.read ?? ''], ex: s.variants.filter((v) => v.item === id).sort((a, b) => (a.id < b.id ? -1 : 1)).map((v) => [v.id.slice(v.id.lastIndexOf(':') + 1), v.text, v.ko, (v.read ?? []).join(' ').trim()]),
    fix: s.marks.find((m) => m.itemId === id)?.fix, flags: s.flags.filter((f) => f.sentenceRef.startsWith(`v:${id}:`)).map(({ sentenceRef, resolved, fix, of }) => ({ ref: sentenceRef.slice(`v:${id}:`.length), resolved, ...(fix && { fix }), of })),
  };
}
/** 자료 둘을 넣고 두 말을 복습에 넣은 기기 */
async function device(): Promise<{ idb: IDBFactory; app: Store }> {
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  await ways.파일!(app, ...books([ladder(), entry('badoki')], [rubbish()]));
  for (const id of [LADDER, RUBBISH]) { const e = (await row(app, id))!; await change(app, (s) => adopt(s, e, at(DAY))); }
  return { idb, app };
}
const fixing = (app: Store, id: string, patch: FixPatch, entry?: LibEntry) => change(app, (s) => fixItem(s, id, patch, at(DAY, 9), entry));
const fixingLine = (app: Store, ref: string, patch: LinePatch) => change(app, (s) => fixLine(s, ref, patch, at(DAY, 9)));
const ref = (id: string, n: number) => `v:${id}:${n}`;
const f = (v: string, old: string, more: object = {}) => ({ v, old, at: at(DAY, 9).ms, ...more });

for (const [way, bring] of Object.entries(ways)) {
  test(`고친 뜻과 읽기는 새 자료를 받아도 남고, 원본이 같아지면 고침이 지워진다(${way})`, async () => {
    const { app } = await device();
    await fixing(app, LADDER, { ko: '사다리' });
    await fixing(app, RUBBISH, { read: 'lèsè' });
    const now = async () => { const [a, b] = [await told(app, LADDER), await told(app, RUBBISH)]; return [a.item, a.fix, b.item, b.fix]; };
    assert.deepEqual(await now(), [['사다리', ''], { ko: f('사다리', '사다리차') }, ['쓰레기', 'lèsè'], { read: f('lèsè', 'lājī') }]);
    // 전의 값
    await bring(app, ...books([ladder({ extra: { en: 'x' } })], [rubbish({ extra: { simp: '垃' } })]));
    assert.deepEqual(await now(), [['사다리', ''], { ko: f('사다리', '사다리차') }, ['쓰레기', 'lèsè'], { read: f('lèsè', 'lājī') }]);
    // 셋째 값: 사용자의 고침이 이기고 원본의 값은 고침에 남는다
    await bring(app, ...books([ladder({ ko: '발판' })], [rubbish({ read: 'lā jī' })]));
    assert.deepEqual(await now(), [['사다리', ''], { ko: f('사다리', '발판', { changed: true }) }, ['쓰레기', 'lèsè'], { read: f('lèsè', 'lā jī', { changed: true }) }]);
    // 없어짐: 만난 말은 그대로 있다
    await bring(app, ...books([entry('badoki')], [entry('車', { lang: 'zh-TW', read: 'chē', ex: [] })]));
    assert.deepEqual(await now(), [['사다리', ''], { ko: f('사다리', '발판', { changed: true, gone: true }) }, ['쓰레기', 'lèsè'], { read: f('lèsè', 'lā jī', { changed: true, gone: true }) }]);
    // 돌아옴, 그리고 고친 값과 같아짐
    await bring(app, ...books([ladder({ ko: '발판' })], [rubbish({ read: 'lā jī' })]));
    assert.deepEqual((await now())[1], { ko: f('사다리', '발판', { changed: true }) });
    await bring(app, ...books([ladder({ ko: '사다리' })], [rubbish({ read: 'lèsè' })]));
    assert.deepEqual(await now(), [['사다리', ''], undefined, ['쓰레기', 'lèsè'], undefined]);
    assert.ok(!(await snap(app)).marks.length, '남은 말이 없는 표시는 줄도 남기지 않는다');
    // 고침이 없어졌으므로 이제 자료를 따라간다
    await bring(app, ...books([ladder({ ko: '접사다리' })], [rubbish()]));
    assert.deepEqual([(await now())[0], (await now())[2]], [['접사다리', ''], ['쓰레기', 'lājī']]);
  });

  test(`고친 예문도 그렇다. 예문의 자리가 바뀌어도 그 문장을 따라간다(${way})`, async () => {
    const { app } = await device();
    await fixingLine(app, ref(LADDER, 2), { ko: '사다리가 벽에 기대어 있었다.' });
    await fixingLine(app, ref(LADDER, 3), { text: 'Ladders are not toys.' });
    await fixingLine(app, ref(RUBBISH, 1), { read: ['zhè', 'shì', 'lèsè', 'ma', ''] });
    const zh = rubbish();
    const [x1, x2, x3] = ladder().ex;
    // 첫 예문이 빠져 자리가 하나씩 당겨진다
    await bring(app, ...books([ladder({ ex: [x2!, x3!] })], [zh]));
    const a = await told(app, LADDER);
    // 빠진 첫 예문은 카드가 처음 만난 문장이라 남는다
    assert.deepEqual(a.ex, [['1', EX[1], '사다리가 벽에 기대어 있었다.', ''], ['2', 'Ladders are not toys.', '번역 3', ''], ['kept-1', EX[0], '번역 1', '']]);
    assert.deepEqual(a.flags, [{ ref: '1', resolved: true, fix: { ko: f('사다리가 벽에 기대어 있었다.', '번역 2') }, of: EX[1] }, { ref: '2', resolved: true, fix: { text: f('Ladders are not toys.', EX[2]!) }, of: EX[2] }]);
    assert.equal((await told(app, RUBBISH)).ex[0]![3], 'zhè shì lèsè ma');
    // 원본이 고쳐졌다
    await bring(app, ...books([ladder({ ex: [{ text: 'Ladders are not toys.', ko: '번역 3', at: [0, 7] }, x1!, { ...x2!, ko: '사다리가 벽에 기대어 있었다.' }] })], [rubbish({ ex: [{ ...zh.ex[0]!, read: ['zhè', 'shì', 'lèsè', 'ma', ''] }] })]));
    const b = await told(app, LADDER);
    assert.deepEqual(b.ex.map((x) => x.slice(0, 3)), [['1', 'Ladders are not toys.', '번역 3'], ['2', EX[0], '번역 1'], ['3', EX[1], '사다리가 벽에 기대어 있었다.']]);
    assert.ok([...b.flags, ...(await told(app, RUBBISH)).flags].every((x) => !('fix' in x)), '고침이 모두 지워진다');
  });
}

test('자료실의 행은 고친 뒤에도 자료 그대로이고, 읽는 쪽은 모두 고친 값을 본다: 행, 뜻 찾기, 검색, 덱의 다음 낱말', async () => {
  const { idb, app } = await device();
  const before = (await dump(idb)).stores.library!.rows;
  // 만난 적 없는 행도 고친다
  const badoki = (await row(app, 'en:badoki:uw1'))!;
  await fixing(app, badoki.id, { ko: '물레방아' }, badoki);
  await fixing(app, LADDER, { ko: '사다리' });
  await fixing(app, RUBBISH, { read: 'lèsè' });
  await fixingLine(app, ref(LADDER, 1), { ko: '두 번 올라갔다.' });
  assert.deepEqual((await dump(idb)).stores.library!.rows, before);
  assert.equal((await snap(app)).items.length, 2, '고치는 것만으로는 만난 말이 되지 않는다');
  assert.deepEqual((await app.library.entries([badoki.id, LADDER])).map((e) => [e.ko, e.ex[0]!.ko]), [['물레방아', undefined], ['사다리', '두 번 올라갔다.']]);
  assert.deepEqual((await app.library.lookup('en', ['ladder', 'badoki'])).map((e) => e.ko).sort(), ['물레방아', '사다리']);
  assert.deepEqual((await app.library.lookup('zh-TW', ['垃圾'])).map((e) => e.read), ['lèsè']);
  const find = async (q: string) => (await app.library.search(null, q, 5)).map((e) => [e.id, e.ko, e.read]);
  assert.deepEqual(await find('물레'), [[badoki.id, '물레방아', undefined]]);
  assert.deepEqual(await find('lese'), [[RUBBISH, '쓰레기', 'lèsè']]);
  assert.deepEqual(await find('laji'), [], '고치기 전의 읽기로는 나오지 않는다');
  // 들고 있던 검색의 목록도 새 고침을 본다. 고침을 버리면 돌아온다
  await change(app, (s) => unfix(s, { itemId: badoki.id, field: 'ko' }, at(DAY, 20)));
  assert.deepEqual(await find('물레'), []);
  assert.deepEqual((await find('badoki'))[0]![1], badoki.ko);
});

test('만나지 않은 행의 고침도 새 자료와 견준다. 올라올 때 고친 값으로 올라온다', async () => {
  const { app } = await device();
  const badoki = (await row(app, 'en:badoki:uw1'))!;
  await fixing(app, badoki.id, { ko: '물레방아' }, badoki);
  await ways.파일!(app, file([ladder(), entry('badoki', { ko: '바람개비' })]));
  assert.deepEqual((await told(app, badoki.id)).fix, { ko: f('물레방아', '바람개비', { changed: true }) });
  await ways.파일!(app, file([ladder()]));
  assert.deepEqual((await told(app, badoki.id)).fix, { ko: f('물레방아', '바람개비', { changed: true, gone: true }) });
  await ways.파일!(app, file([ladder(), entry('badoki', { ko: '바람개비' })]));
  const e = (await row(app, badoki.id))!;
  await change(app, (s) => adopt(s, e, at(DAY)));
  assert.deepEqual((await told(app, badoki.id)).item, ['물레방아', '']);
});

/** 문장을 제외한다. of는 아직 없다: 0.5.0까지의 줄과 같은 모양 */
const exclude = (app: Store, ...refs: string[]) => change(app, () => ({ ...NOTHING, flags: refs.map((sentenceRef) => ({ sentenceRef, at: 1, kind: 'odd', resolved: false })) }));
/** 복습에 나올 수 있는 문장: 저장되어 있고 제외되지 않은 것 */
const usable = async (app: Store, id: string) => {
  const s = await snap(app);
  const out = new Set(s.flags.filter((x) => !x.resolved).map((x) => x.sentenceRef));
  return s.variants.filter((v) => v.item === id && !out.has(v.id)).map((v) => v.text).sort();
};

test('제외한 문장은 그 문장이 저장되어 있는 한 제외된 채다: 자료를 지워도, 행이 빠져도, 자료에서 문장이 없어져 남긴 때에도', async () => {
  const cases: [string, (app: Store) => Promise<unknown>][] = [
    ['자료를 지움', (app) => app.library.removeUpload('lib:en:시험 자료')],
    ['행이 빠짐', (app) => ways.파일!(app, file([entry('badoki')]))],
    ['그 문장만 빠짐. 카드가 처음 만난 문장이라 남는다', (app) => ways.파일!(app, file([ladder({ ex: ladder().ex.slice(1) })]))],
    ['예문이 모두 다른 글로 바뀜', (app) => ways.파일!(app, file([ladder({ ex: [{ text: 'My ladder is broken.' }, { text: 'Hold the ladder, please.' }] })]))],
  ];
  for (const [name, work] of cases) {
    const { app } = await device();
    await exclude(app, ref(LADDER, 1));
    await change(app, (s) => markItem(s, LADDER, { star: true }, at(DAY)));
    await work(app);
    assert.ok(!(await usable(app, LADDER)).includes(EX[0]!), name);
    assert.ok((await usable(app, LADDER)).length > 0, name);
    // 자료가 돌아와도 그 문장은 제외된 채이고 나머지는 나온다
    await ways.파일!(app, file([ladder()]));
    assert.deepEqual(await usable(app, LADDER), EX.slice(1).sort(), `${name} 뒤에 돌아옴`);
  }
});

test('새 판에 제외한 문장만 남으면 전의 문장을 남긴다. 제외한 것을 되살리지는 않는다', async () => {
  const { app } = await device();
  await exclude(app, ref(LADDER, 1), ref(LADDER, 2));
  await ways.파일!(app, file([ladder({ ex: [ladder().ex[1]!] })]));
  assert.deepEqual(await usable(app, LADDER), [EX[2]]);
});

test('고친 문장이 자료에서 없어지면 고침은 적혀 있고(자료에 없음), 저장된 문장은 고친 채이며, 돌아오면 다시 입힌다', async () => {
  const { app } = await device();
  await fixingLine(app, ref(LADDER, 1), { ko: '두 번 올라갔다.' });
  await ways.파일!(app, file([ladder({ ex: ladder().ex.slice(1) })]));
  const a = await told(app, LADDER);
  assert.deepEqual(a.ex.find((x) => x[1] === EX[0])?.[2], '두 번 올라갔다.', '카드가 처음 만난 문장이라 남는다');
  assert.deepEqual(a.flags.map((x) => [x.fix, x.of]), [[{ ko: f('두 번 올라갔다.', '번역 1', { gone: true }) }, EX[0]]]);
  await ways.파일!(app, file([ladder()]));
  const b = await told(app, LADDER);
  assert.deepEqual([b.ex.map((x) => x[2]), b.flags], [['두 번 올라갔다.', '번역 2', '번역 3'], [{ ref: '1', resolved: true, fix: { ko: f('두 번 올라갔다.', '번역 1') }, of: EX[0] }]]);
});

test('합쳐진 말의 카드도 처음 문장을 따라간다. 이름에 빗금이 든 말(24/7)도 같다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  const texts = ['We are open 24/7 here.', 'She works 24/7 all year.'];
  const always = (...ex: string[]) => file([entry('24/7', { ex: ex.map((text) => ({ text, at: [text.indexOf('24'), text.indexOf('24') + 4] as [number, number] })) })]);
  await ways.파일!(app, always(...texts));
  const id = 'en:24/7:uw1';
  const e = (await row(app, id))!;
  await change(app, (s) => { const ch = adopt(s, e, at(DAY)); return { ...ch, items: ch.items!.map((it) => ({ ...it, aliasOf: 'en:always:t1' })), cards: ch.cards.map((c) => ({ ...c, itemId: 'en:always:t1', srcRef: ref(id, 2) })) }; });
  await ways.파일!(app, always(texts[1]!, texts[0]!));
  const s = await snap(app);
  assert.equal(s.variants.find((v) => v.id === s.cards[0]!.srcRef)?.text, texts[1]);
  await ways.파일!(app, always(texts[0]!));
  const t = await snap(app);
  assert.equal(t.variants.find((v) => v.id === t.cards[0]!.srcRef)?.text, texts[1]);
});

// ── 대화 ──────────────────────────────────────

const p1 = builtinPacks[0]!;
const CUP = p1.items.find((it) => it.lemma === '杯')!.id;
/** 고친 대화의 새 판 */
const version = (rev: number, o: { cup?: string; line?: string; read?: string[] } = {}): Pack => {
  const p = structuredClone(p1);
  p.rev = rev;
  Object.assign(p.items.find((it) => it.id === CUP)!, { rev, ...(o.cup && { ko: o.cup }) });
  Object.assign(p.lines[0]!, { ...(o.line && { ko: o.line }), ...(o.read && { read: o.read }) });
  return p;
};
const talkWays: Record<string, (idb: IDBFactory, p: Pack) => Promise<Store>> = {
  '묶음 가져오기': async (idb, p) => { const app = openApp(idb); await app.loadSnapshot(); assert.ok((await app.importPacks(JSON.stringify(p))).ok); return app; },
  받기: async (idb, p) => {
    const app = openApp(idb);
    await app.loadSnapshot();
    const github = await startGithub({ 'talks.packs.json': JSON.stringify({ format: 'cems-bundle-1', packs: [p] }) });
    try {
      await app.secrets.set('github', KEY);
      const feed = createFeed({ source: githubFeed({ api: github.api }), store: app });
      const list = await feed.look({ repo: REPO, dir: DIR });
      assert.ok(list.ok && (await feed.receive({ repo: REPO, dir: DIR }, list.feed.files![0]!)).ok);
    } finally { await github.close(); }
    return app;
  },
  '앱에 든 대화의 새 판': async (idb, p) => { const app = openApp(idb, { builtins: [p, ...builtinPacks.slice(1)] }); await app.loadSnapshot(); return app; },
};
for (const [way, bring] of Object.entries(talkWays)) {
  test(`대화의 고친 뜻과 줄은 새 판에도 입혀지고, 원본이 같아지면 고침이 지워진다(${way})`, async () => {
    const idb = newDevice();
    let app = openApp(idb);
    await app.loadSnapshot();
    const [old, line] = [p1.items.find((it) => it.id === CUP)!.ko, p1.lines[0]!];
    const read = line.read!.map((x, i) => (i === 0 ? 'xīn' : x));
    await fixing(app, CUP, { ko: '한 잔 두 잔' });
    await fixingLine(app, `${p1.id}/${line.id}`, { ko: '고친 번역', read });
    const now = async () => {
      const s = await snap(app);
      const p = s.packs.find((x) => x.id === p1.id)!;
      return { rev: p.rev, cup: p.items.find((it) => it.id === CUP)!.ko, line: [p.lines[0]!.ko, p.lines[0]!.read![0]], fix: s.marks.find((m) => m.itemId === CUP)?.fix, flag: s.flags.find((x) => x.sentenceRef === `${p1.id}/${line.id}`)?.fix };
    };
    const [ko, tr, rd] = [f('한 잔 두 잔', old), f('고친 번역', line.ko), f(readJoin(read), readJoin(line.read))];
    assert.deepEqual(await now(), { rev: 1, cup: '한 잔 두 잔', line: ['고친 번역', 'xīn'], fix: { ko }, flag: { ko: tr, read: rd } });
    // 전의 값
    app = await bring(idb, version(2));
    assert.deepEqual(await now(), { rev: 2, cup: '한 잔 두 잔', line: ['고친 번역', 'xīn'], fix: { ko }, flag: { ko: tr, read: rd } });
    // 셋째 값
    app = await bring(idb, version(3, { cup: '컵', line: '새 번역' }));
    assert.deepEqual(await now(), { rev: 3, cup: '한 잔 두 잔', line: ['고친 번역', 'xīn'], fix: { ko: { ...ko, old: '컵', changed: true } }, flag: { ko: { ...tr, old: '새 번역', changed: true }, read: rd } });
    // 같아짐
    app = await bring(idb, version(4, { cup: '한 잔 두 잔', line: '고친 번역', read }));
    assert.deepEqual(await now(), { rev: 4, cup: '한 잔 두 잔', line: ['고친 번역', 'xīn'], fix: undefined, flag: undefined });
    const s = await snap(app);
    assert.deepEqual([s.marks, s.flags], [[], []], '남은 말이 없는 줄은 두지 않는다');
    app = await bring(idb, version(5));
    assert.deepEqual([(await now()).cup, (await now()).line[0]], [old, line.ko], '이제 자료를 따라간다');
  });
}

test('대화를 넣다가 어느 쓰기에서 실패해도 고침과 대화가 어긋나지 않는다', async () => {
  const start = async () => {
    const idb = newDevice();
    const app = openApp(idb);
    await app.loadSnapshot();
    await fixing(app, CUP, { ko: '한 잔 두 잔' });
    await fixingLine(app, `${p1.id}/L1`, { ko: '고친 번역' });
    return { idb, app };
  };
  const next = JSON.stringify(version(2, { cup: '컵', line: '새 번역' }));
  const { app } = await start();
  const writes = failAt(0, 'full');
  await app.importPacks(next);
  const total = writes();
  assert.equal(total, 3);
  for (const how of ['full', 'killed'] as const) for (let n = 1; n <= total; n += 1) {
    const { idb, app: mine } = await start();
    const before = await dump(idb);
    const stop = failAt(n, how);
    await assert.rejects(mine.importPacks(next));
    stop();
    assert.deepEqual(await dump(idb), before, `${how} ${n}`);
  }
});

test('자료를 넣다가 어느 쓰기에서 실패해도 고침, 항목, 예문, 카드가 모두 앞의 것이다', async () => {
  const start = async () => {
    const { idb, app } = await device();
    await fixing(app, LADDER, { ko: '사다리' });
    await fixingLine(app, ref(LADDER, 2), { ko: '고친 번역' });
    await exclude(app, ref(LADDER, 3));
    return { idb, app };
  };
  const next = file([ladder({ ko: '발판', ex: [ladder().ex[2]!, { ...ladder().ex[1]!, ko: '새 번역' }] })]);
  const { app } = await start();
  const writes = failAt(0, 'full');
  await ways.파일!(app, next);
  const total = writes();
  assert.ok(total > 8, `쓰기 ${total}번`);
  for (const how of ['full', 'killed'] as const) for (let n = 1; n <= total; n += 1) {
    const { idb, app: mine } = await start();
    const before = await dump(idb);
    const stop = failAt(n, how);
    await assert.rejects(ways.파일!(mine, next));
    stop();
    assert.deepEqual(await dump(idb), before, `${how} ${n}`);
  }
});

// ── 고친 것 모으기와 내보내기 ─────────────────────

test('고친 것의 목록과 내보내는 표: 만난 적 없는 말도 기본형이 있고, 표는 엑셀에서 한글이 깨지지 않으며 우리 읽기로 다시 읽힌다', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  await ways.파일!(app, ...books([ladder(), entry('badoki')], [rubbish()]));
  const badoki = (await row(app, 'en:badoki:uw1'))!;
  await fixing(app, badoki.id, { ko: '물레방아, "큰" 것' }, badoki);
  await fixing(app, CUP, { ko: '한 잔 두 잔' });
  await fixingLine(app, `${p1.id}/L1`, { ko: '고친 번역' });
  const rows = await app.fixes();
  assert.deepEqual(rows.map((r) => [r.id, r.lemma, r.field, r.now]).sort(), [[badoki.id, 'badoki', 'ko', '물레방아, "큰" 것'], [CUP, '杯', 'ko', '한 잔 두 잔'], [rows.find((r) => r.field === 'ex.ko')!.id, '', 'ex.ko', '고친 번역']].sort());
  const before = await dump(idb);
  const { name, text } = await app.exportFixes(new Date(2027, 0, 5, 12));
  assert.equal(name, 'cems-fixes-20270105.csv');
  const [table] = await app.library.readTable(new TextEncoder().encode(text), name);
  assert.deepEqual(table!.rows[0]!.slice(0, 8), ['id', 'lang', 'lemma', 'field', 'ref', 'old', 'now', 'date']);
  assert.deepEqual(table!.rows.find((r) => r[0] === badoki.id)!.slice(0, 7), [badoki.id, 'en', 'badoki', 'ko', '', badoki.ko, '물레방아, "큰" 것']);
  assert.ok(text.startsWith('\ufeff'));
  assert.deepEqual(await dump(idb), before, '내보내기는 아무것도 바꾸지 않는다');
});

test('제외한 문장이 자료에서 빠지면 고친 것의 목록에서도 빠진다: 원본이 따라왔으므로 다시 내보낼 것이 없다. 그 문장이 돌아오면 다시 제외된 채로 목록에 나온다', async () => {
  const { app } = await device();
  const lines = async () => (await app.exportFixes()).text.split('\n').length - 1;
  await exclude(app, ref(LADDER, 2));
  assert.deepEqual([(await app.fixes()).length, await lines()], [1, 1]);
  await ways.파일!(app, file([ladder({ ex: [ladder().ex[0]!, ladder().ex[2]!] })]));
  assert.deepEqual([await app.fixes(), await lines()], [[], 0]);
  await ways.파일!(app, file([ladder()]));
  assert.deepEqual((await app.fixes()).map((r) => [r.field, r.ref, r.of]), [['ex.removed', ref(LADDER, 2), EX[1]]]);
  // 자료에서 없어진 말의 고침: 목록에는 나오고 표에는 넣지 않는다
  await fixing(app, LADDER, { ko: '사다리' });
  assert.equal(await lines(), 2);
  await app.library.removeUpload('lib:en:시험 자료');
  assert.deepEqual((await app.fixes()).filter((r) => r.field === 'ko').map((r) => [r.now, r.gone]), [['사다리', true]]);
  assert.ok(!(await app.exportFixes()).text.includes(',ko,'));
});

// ── 사용자가 더한 문장(0.7.0) ───────────────────

/** 사다리의 문장 둘: 사용자가 적은 것과 받은 답의 것 */
const MINE = ['Hold the ladder for me.', 'My ladder has nine steps.'];
async function withOwn(): Promise<{ idb: IDBFactory; app: Store }> {
  const made = await device();
  await change(made.app, (s) => addSentence(s, LADDER, { text: MINE[0]!, ko: '사다리 좀 잡아 줘.' }, at(DAY)));
  await change(made.app, (s) => addSentence(s, LADDER, { text: MINE[1]! }, at(DAY), 'ai'));
  return made;
}
const own = async (app: Store) => (await snap(app)).variants.filter((v) => sentenceId(v.id).kind === 'own');

for (const [way, bring] of Object.entries(ways)) test(`더한 문장은 사용자의 것이다: 새 자료도, 예문이 없어진 자료도, 자료를 지워도 그대로다(${way})`, async () => {
  const { idb, app } = await withOwn();
  const before = await own(app);
  assert.deepEqual(before.map((v) => [v.text, v.ko, v.origin]), [[MINE[0], '사다리 좀 잡아 줘.', 'user'], [MINE[1], '', 'ai']]);
  // 카드의 처음 문장이 더한 문장이어도, 더한 문장을 제외했어도
  await change(app, (s) => ({ ...NOTHING, cards: s.cards.filter((c) => c.itemId === LADDER).map((c) => ({ ...c, srcRef: before[0]!.id })) }));
  await exclude(app, before[1]!.id);
  const same = async (where: string) => {
    const s = await snap(app);
    assert.deepEqual(await own(app), before, where);
    assert.deepEqual([s.cards.find((c) => c.itemId === LADDER)!.srcRef, s.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef)], [before[0]!.id, [before[1]!.id]], where);
  };
  await bring(app, ...books([ladder(), entry('badoki')], [rubbish()]));
  await same('같은 자료');
  await bring(app, ...books([ladder({ ko: '접사다리', ex: ladder().ex.slice(1).reverse() })], [rubbish()]));
  await same('새 자료');
  // 자료에 같은 문장이 생겨도 두 문장이다
  await bring(app, ...books([ladder({ ex: [{ text: MINE[0]!, ko: '자료의 번역' }] })], [rubbish()]));
  await same('같은 문장');
  await bring(app, ...books([ladder({ ex: [] })], [rubbish()]));
  await same('예문이 없는 새 자료');
  assert.deepEqual(await usable(app, LADDER), [MINE[0]], '더한 문장이 있으면 전의 예문을 남기지 않는다');
  await bring(app, ...books([entry('badoki')], [rubbish()]));
  await same('없어진 행');
  for (const u of await app.library.uploads()) await app.library.removeUpload(u.id);
  await same('지운 자료');
  assert.deepEqual((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot.variants.filter((v) => sentenceId(v.id).kind === 'own'), before, '앱을 다시 열어도');
});

test('더한 문장의 ID는 0.5.1이 자료를 받을 때 지우는 것에 들지 않는다: 같은 자료와 바뀐 자료', async () => {
  const { app } = await withOwn();
  // 0.5.1의 규칙: 그 행의 예문(`v:<행>:…`)을 모두 지우고 자료의 예문을 쓴다. 되돌린 앱이나 옛 앱에 넣은 백업에서 돈다
  const kept = (row: LibEntry) => async () => [...(await snap(app)).variants.filter((v) => v.item === LADDER && !v.id.startsWith(`v:${LADDER}:`)), ...promote(row, '').variants].map((v) => v.text);
  const e = (await row(app, LADDER))!;
  for (const now of [e, { ...e, ex: [e.ex[2]!] }]) assert.deepEqual((await kept(now)()).filter((text) => MINE.includes(text)), MINE);
});

for (const [name, out] of [
  ['더한 문장을 제외', async (app: Store) => {
    await change(app, (s) => addSentence(s, LADDER, { text: MINE[0]! }, at(DAY)));
    await exclude(app, (await own(app))[0]!.id);
  }],
  ['지운 글에서 남긴 문장을 제외', async (app: Store) => {
    await app.saveChanges({ ...NOTHING, variants: [{ id: `v:en.r.pasted-1/L2:${LADDER}`, item: LADDER, text: MINE[1]!, ko: '', r: [[3, 9]], origin: 'user' }] });
    await exclude(app, `v:en.r.pasted-1/L2:${LADDER}`);
  }],
  ['지운 글의 그 줄을 제외', async (app: Store) => {
    await app.saveChanges({ ...NOTHING, variants: [{ id: `v:en.r.pasted-1/L2:${LADDER}`, item: LADDER, text: MINE[1]!, ko: '', r: [[3, 9]], origin: 'user' }] });
    await exclude(app, 'en.r.pasted-1/L2');
  }],
] as const) test(`${name}한 것은 쓸 문장이 아니다: 새 자료에 예문이 없으면 전의 예문을 남긴다`, {}, async () => {
  const { app } = await device();
  await change(app, (s) => ({ ...NOTHING, cards: s.cards.filter((c) => c.itemId === LADDER).map(({ srcRef: _s, ...c }) => c) }));
  await out(app);
  await ways.파일!(app, file([ladder({ ex: [] })]));
  const s = await snap(app);
  const index = buildIndex(s.packs, s.variants, new Set(), s.flags, s.items);
  assert.ok(hasSentence(s.cards.find((c) => c.itemId === LADDER)!, index), JSON.stringify(s.variants.filter((v) => v.item === LADDER).map((v) => v.id)));
});

test('더한 문장의 고침과 제외는 고친 것의 목록과 표에 나가지 않는다. 고치면 문장이 바로 바뀌고, 지우면 없어진다. 백업에는 있다', async () => {
  const { app } = await withOwn();
  const [a, b] = (await own(app)).map((v) => v.id);
  await fixingLine(app, a!, { ko: '사다리를 잡아 주세요.' });
  await exclude(app, b!);
  assert.deepEqual([await app.fixes(), (await app.exportFixes()).text.split('\n').length], [[], 1]);
  assert.deepEqual((await own(app)).map((v) => v.ko), ['사다리를 잡아 주세요.', '']);
  const next = openApp(newDevice(), { builtins: [] });
  assert.ok((await next.restoreBackup((await app.exportBackup()).text)).ok);
  assert.deepEqual(await own(next), await own(app));
  await change(app, (s) => removeSentence(s, a!, at(DAY)));
  assert.deepEqual((await own(app)).map((v) => v.id), [b]);
});

test('제외한 문장을 지운 뒤 새로 더한 문장은 제외된 채로 시작하지 않는다', async () => {
  const { app } = await withOwn();
  const [a] = await own(app);
  await exclude(app, a!.id);
  await change(app, (s) => removeSentence(s, a!.id, at(DAY)));
  await change(app, (s) => addSentence(s, LADDER, { text: 'The ladder is red.' }, at(DAY)));
  assert.ok((await usable(app, LADDER)).includes('The ladder is red.'));
});

// ── 쓰던 기록 ─────────────────────────────────

test('0.4.0과 0.5.0의 기록: 같은 자료를 다시 받아도 아무것도 바뀌지 않고, 고친 뒤에도 고친 말 말고는 그대로다', async () => {
  for (const version of ['0.4.0', '0.5.0']) {
    const idb = newDevice();
    await fill(recorded(version), idb);
    const app = openApp(idb);
    await app.loadSnapshot();
    const old = await dump(idb);
    const rows = old.stores.library!.rows as LibEntry[];
    /** 그 기기에 든 자료를 파일로. 뜻을 바꿔 새 판을 만들 수 있다 */
    const again = async (change: (e: LibEntry) => Partial<LibEntry> = () => ({})) => {
      for (const u of old.stores.uploads!.rows as { id: string; name: string; lang: 'en' | 'zh-TW'; attrs?: ReturnType<typeof file>['attrs'] }[]) {
        const entries = rows.filter((e) => e.upload === u.id).sort((a, b) => a.n - b.n).map(({ upload: _u, n: _n, sum: _s, clean: _c, ...e }) => ({ ...e, ...change(e as LibEntry) }));
        await app.library.saveLibFile(file(entries, { lang: u.lang, name: u.name, attrs: u.attrs ?? {} }), 1, 'again', 9);
      }
    };
    const without = (d: typeof old, ...names: string[]) => Object.fromEntries(Object.entries(d.stores).filter(([n]) => !names.includes(n)).map(([n, s]) => [n, asWas(s.rows)]));
    await again();
    // 글에서 옮겨 온 항목에는 자료의 이름(src)이 비어 있었다. 받을 때 채워진다
    const named = (d: typeof old) => JSON.parse(JSON.stringify(without(d, 'uploads'), (k, v) => (k === 'src' ? undefined : v)));
    assert.deepEqual(named(await dump(idb)), named(old), version);
    // 만난 말 하나를 고치고, 모든 뜻이 바뀐 새 판을 받는다
    const mine = (await snap(app)).items.find((it) => it.by === 'library')!;
    await fixing(app, mine.id, { ko: '내가 고친 뜻' });
    await again((e) => ({ ko: `${e.ko} 새 판` }));
    const now = await dump(idb);
    assert.deepEqual(without(now, 'uploads', 'library', 'items', 'marks', 'running'), without(old, 'uploads', 'library', 'items', 'marks', 'running'), `${version} 고친 뒤`);
    const s = await snap(app);
    assert.deepEqual(s.items.map((it) => it.ko), (old.stores.items!.rows as typeof s.items).filter((it) => it.by).map((it) => (it.id === mine.id ? '내가 고친 뜻' : `${it.ko} 새 판`)), version);
    assert.deepEqual([s.marks.length, s.marks.find((m) => m.itemId === mine.id)!.fix!.ko!.old], [(old.stores.marks!.rows as { itemId: string }[]).filter((m) => m.itemId !== mine.id).length + 1, `${mine.ko} 새 판`]);
  }
});

test('고친 것은 백업과 함께 옮겨 가고, 옮긴 기기에서도 새 자료와 견준다', async () => {
  const { app } = await device();
  await fixing(app, LADDER, { ko: '사다리' });
  await fixingLine(app, ref(LADDER, 1), { ko: '고친 번역' });
  await fixing(app, 'en:badoki:uw1', { ko: '물레방아' }, (await row(app, 'en:badoki:uw1'))!);
  const other = openApp(newDevice(), { builtins: [] });
  assert.ok((await other.restoreBackup((await app.exportBackup()).text)).ok);
  assert.deepEqual([await told(other, LADDER), await other.fixes()], [await told(app, LADDER), await app.fixes()]);
  assert.equal((await row(other, 'en:badoki:uw1'))!.ko, '물레방아');
  await ways.파일!(other, file([ladder({ ko: '사다리' }), entry('badoki')]));
  assert.equal((await told(other, LADDER)).fix, undefined);
});

// ── 쓰던 글의 옮김 ───────────────────────────────

type Texts = { s: Snapshot; day: DayState; lib: LibEntry[] };
/** 0.4.0과 0.5.0의 엔진으로 만든 기록(만드는 법은 tests/engine/fixtures/maketexts.ts)이 든 기기. 글마다 항목의 사본이 있고 하루가 열려 있다 */
async function texts(version: string): Promise<{ idb: IDBFactory; old: Texts }> {
  const old: Texts = JSON.parse(readFileSync(new URL(`../engine/fixtures/texts-${version}.json`, import.meta.url), 'utf8'));
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  const { s } = old;
  for (const day of s.days) await app.saveChanges({ ...NOTHING, day });
  await app.saveChanges({ ...NOTHING, packs: s.packs, variants: s.variants, items: s.items, cards: s.cards, progress: s.progress, flags: s.flags, marks: s.marks, settings: s.settings }, { day: old.day });
  return { idb, old };
}
const pasted = (s: Snapshot) => s.packs.filter((p) => p.source.type === 'pasted');

test('앱을 열 때 글이 들던 항목의 사본을 옮긴다. 카드와 기록과 표시는 그대로이고, 하던 하루도 이어지며, 두 번째로 열 때는 아무것도 쓰지 않는다', async () => {
  for (const version of ['0.4.0', '0.5.0']) {
    const { idb, old } = await texts(version);
    const before = await dump(idb);
    assert.ok(pasted(old.s).some((p) => p.items.length), version);
    const app = openApp(idb, { builtins: [] });
    const { snapshot, day } = await app.loadSnapshot();
    assert.ok(pasted(snapshot).length === pasted(old.s).length && pasted(snapshot).every((p) => !p.items.length && !p.variants?.length), version);
    const now = await dump(idb);
    for (const name of ['cards', 'log', 'progress', 'days', 'marks', 'flags', 'decks', 'settings', 'library']) assert.deepEqual(asWas(now.stores[name]!.rows), before.stores[name]!.rows, `${version} ${name}`);
    assert.deepEqual(plain(pasted(snapshot).map((p) => p.lines)), plain(pasted(old.s).map((p) => p.lines)), '줄과 걸린 자리는 그대로다');
    assert.deepEqual(old.s.cards.filter((c) => !snapshot.items.some((it) => it.id === c.itemId)).map((c) => c.itemId), [], '카드가 있는 말은 모두 항목이 있다');
    assert.ok(Object.values(day!.packs).filter((p) => p.source.type === 'pasted').every((p) => !p.items.length), '하던 하루의 사본도 비운다');
    assert.deepEqual([day!.seq, day!.screenAt, day!.phase, plain(day!.cards)], [old.day.seq, old.day.screenAt, old.day.phase, plain(old.day.cards)]);
    const writes = failAt(0, 'full');
    await openApp(idb, { builtins: [] }).loadSnapshot();
    assert.equal(writes(), 0, '두 번째로 열 때');
    // 하루를 이어 저장할 수 있다
    await app.saveChanges(NOTHING, { day });
  }
});

test('옮기다 실패해도 앱은 열리고 앞의 것이 그대로이며, 다음에 열 때 옮긴다. 옛 백업을 복원한 뒤에도 옮긴다', async () => {
  const { idb } = await texts('0.5.0');
  const before = await dump(idb);
  const spare = await texts('0.5.0');
  const count = failAt(0, 'full');
  await openApp(spare.idb, { builtins: [] }).loadSnapshot();
  const total = count() - 1; // 마지막 쓰기는 옮긴 뒤에 처음 문장을 맞추었다고 적는 줄이다(0.13.0)
  assert.ok(total > 5);
  for (const how of ['full', 'killed'] as const) for (let n = 1; n <= total; n += 1) {
    const stop = failAt(n, how);
    const { snapshot } = await openApp(idb, { builtins: [] }).loadSnapshot();
    stop();
    assert.ok(pasted(snapshot).some((p) => p.items.length));
    assert.deepEqual(await dump(idb), before, `${how} ${n}`);
  }
  // 옮기기 전에 만든 백업
  const { text } = await (async () => { const stop = failAt(1, 'full'); const app = openApp(idb, { builtins: [] }); await app.loadSnapshot(); stop(); return app.exportBackup(); })();
  assert.ok(pasted((await openApp(idb, { builtins: [] }).loadSnapshot()).snapshot).every((p) => !p.items.length));
  const other = openApp(newDevice(), { builtins: [] });
  assert.ok((await other.restoreBackup(text)).ok);
  assert.ok(pasted((await other.loadSnapshot()).snapshot).every((p) => !p.items.length));
});

test('고침을 모르는 옛 앱이 자료를 넣어 어긋난 값은 앱을 열 때 고침대로 맞는다: 자료실의 말과 예문, 대화의 말과 줄', async () => {
  const idb = newDevice();
  const app = openApp(idb);
  await app.loadSnapshot();
  await ways.파일!(app, file([ladder()]));
  const e = (await row(app, LADDER))!;
  await change(app, (s) => adopt(s, e, at(DAY)));
  await fixing(app, LADDER, { ko: '사다리' });
  await fixingLine(app, ref(LADDER, 1), { ko: '고친 번역' });
  await fixing(app, CUP, { ko: '한 잔 두 잔' });
  await fixingLine(app, `${p1.id}/L1`, { ko: '고친 줄' });
  const good = await dump(idb);
  // 0.5.0의 앱이 새 자료를 넣으면 고침을 입히지 않고 자료의 값을 쓴다
  const { variants } = await snap(app);
  await app.saveChanges({ ...NOTHING, items: [{ ...(await snap(app)).items.find((it) => it.id === LADDER)!, ko: '사다리차' }], variants: [{ ...variants.find((v) => v.id === ref(LADDER, 1))!, ko: '번역 1' }], packs: [structuredClone(p1)] });
  assert.notDeepEqual((await dump(idb)).stores.items!.rows, good.stores.items!.rows);
  await openApp(idb).loadSnapshot();
  const now = await dump(idb);
  for (const name of ['items', 'variants', 'packs', 'marks', 'flags', 'cards']) assert.deepEqual(now.stores[name], good.stores[name], name);
  const writes = failAt(0, 'full');
  await openApp(idb).loadSnapshot();
  assert.equal(writes(), 0);
});

test('옮긴 뒤에 열려 있던 다른 창의 저장은 옛 사본을 되살리지 않는다', async () => {
  const { idb, old } = await texts('0.5.0');
  const stop = failAt(1, 'full'); // 이 창은 옮기지 못한 채로 열렸다
  const late = openApp(idb, { builtins: [] });
  await late.loadSnapshot();
  stop();
  await openApp(idb, { builtins: [] }).loadSnapshot();
  await assert.rejects(late.saveChanges({ ...NOTHING, packs: [pasted(old.s)[0]!] }), { code: 'stale' });
  assert.ok(pasted((await late.loadSnapshot()).snapshot).every((p) => !p.items.length));
});

test('하루가 열려 있는 동안 받은 자료: 바뀐 것을 하루에 접으면 옮겨 간 처음 문장과 새 뜻이 다음 저장에 덮이지 않는다', async () => {
  const { app } = await device();
  await change(app, (s) => ({ ...NOTHING, settings: { courses: ['en.reading'] }, cards: s.cards.map((c) => ({ ...c, status: 'active' as const, dir: c.itemId === LADDER ? 'read' as const : c.dir, srcRef: ref(c.itemId, c.itemId === LADDER ? 2 : 1), reps: 1, s: 3, d: 5, lastDay: DAY, dueDay: DAY + 1 })) }));
  const { snapshot } = await app.loadSnapshot();
  let day = startDay(snapshot, at(DAY + 1));
  await app.saveChanges(day.changes, { day });
  assert.ok(day.cards[`${LADDER}|read`]);
  await fixing(app, RUBBISH, { ko: '버릴 것' });
  const old = await snap(app);
  await ways.파일!(app, file([ladder({ ko: '접사다리', ex: ladder().ex.slice(1) })]));
  const now = await snap(app);
  assert.equal(now.cards.find((c) => c.itemId === LADDER)!.srcRef, ref(LADDER, 1));
  const ch = changedSince(old, now);
  assert.deepEqual([ch.cards.map((c) => c.itemId), ch.items!.map((i) => i.ko), ch.removedVariants, ch.marks], [[LADDER], ['접사다리'], [ref(LADDER, 3)], []]);
  day = applyToDay(day, ch);
  assert.equal(day.items[LADDER]!.ko, '접사다리');
  for (let i = 0; i < 30 && day.phase === 'review'; i += 1) {
    day = dispatch(day, { type: 'review', missed: [], replayed: false, at: day.seq } as DayEvent, at(DAY + 1, 10 * (i + 1)));
    await app.saveChanges(day.changes, { day });
  }
  const card = (await snap(app)).cards.find((c) => c.itemId === LADDER)!;
  assert.deepEqual([card.reps, (await snap(app)).variants.find((v) => v.id === card.srcRef)!.text], [2, EX[1]]);
  assert.deepEqual(changedSince(now, now), { ...NOTHING, items: [], removedItems: [], variants: [], removedVariants: [], packs: [], removedPacks: [] });
});

test('아직 만나지 않은 말의 예문을 고치면 고침만 적힌다: 자리가 옮겨 가도 따라가고, 표에 실리고, 올라올 때 고친 문장이 되며, 원본이 따라오면 지워진다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await ways.파일!(app, file([ladder()]));
  await app.saveChanges(fixLine(await snap(app), ref(LADDER, 2), { ko: '고친 번역' }, at(DAY), (await row(app, LADDER))!));
  const s = await snap(app);
  assert.deepEqual([s.items, s.variants, s.flags.map((x) => [x.sentenceRef, x.of])], [[], [], [[ref(LADDER, 2), EX[1]]]]);
  assert.deepEqual((await app.fixes()).map((r) => [r.id, r.lemma, r.field, r.old, r.now, r.of]), [[LADDER, 'ladder', 'ex.ko', '번역 2', '고친 번역', EX[1]]]);
  const [x1, x2, x3] = ladder().ex;
  await ways.파일!(app, file([ladder({ ex: [x2!, x3!, x1!] })]));
  assert.deepEqual((await row(app, LADDER))!.ex.map((x) => x.ko), ['고친 번역', '번역 3', '번역 1']);
  assert.deepEqual((await snap(app)).flags.map((x) => x.sentenceRef), [ref(LADDER, 1)]);
  const e = (await row(app, LADDER))!;
  await change(app, (now) => adopt(now, e, at(DAY)));
  assert.equal((await snap(app)).variants.find((v) => v.text === EX[1])!.ko, '고친 번역');
  await ways.파일!(app, file([ladder({ ex: [{ ...x2!, ko: '고친 번역' }, x3!, x1!] })]));
  assert.deepEqual([await app.fixes(), (await snap(app)).flags], [[], []]);
});

test('낱말 확인이 열려 있는 동안 원본이 고친 값을 따라오면 하루가 적어 둔 고침도 없어진다: 뒤에 북마크를 해도 옛 뜻으로 돌아가지 않는다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await ways.파일!(app, file([ladder(), entry('badoki')]));
  await change(app, (s) => makeDeck(s, { name: '영어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY)));
  await change(app, () => ({ ...NOTHING, settings: { courses: [] } }));
  await fixing(app, LADDER, { ko: '사다리' }, (await row(app, LADDER))!);
  await app.saveChanges(fixLine(await snap(app), ref(LADDER, 1), { ko: '고친 번역' }, at(DAY), (await row(app, LADDER))!));
  const old = await snap(app);
  const deck = old.decks![0]!;
  const feed = await app.library.entries([LADDER, 'en:badoki:uw1']);
  let day = startDay({ ...old, feed: { [deck.id]: feed }, counts: { [deck.id]: { total: 2, unseen: 2 } } }, at(DAY));
  const shown = () => { const e = checkOf(day)!.entry; return [e.id, e.ko, e.ex[0]!.ko]; };
  assert.deepEqual(shown(), [LADDER, '사다리', '고친 번역']);
  await ways.파일!(app, file([ladder({ ko: '사다리', ex: [{ ...ladder().ex[0]!, ko: '고친 번역' }] }), entry('badoki')]));
  const now = await snap(app);
  assert.deepEqual([now.marks, now.flags], [[], []]);
  // 화면이 하는 차례: 달라진 것을 접은 다음, 남은 단어의 행을 자료실의 새 것으로
  day = applyToDay(day, changedSince(old, now));
  const rows = await app.library.entries([LADDER, 'en:badoki:uw1']);
  day = { ...day, check: { ...day.check!, feed: rows } };
  const mark = markItem(now, LADDER, { star: true }, at(DAY, 1));
  await app.saveChanges(mark);
  day = applyToDay(day, mark);
  assert.deepEqual(shown(), [LADDER, '사다리', '고친 번역']);
});

// ── 무작위 ──────────────────────────────────────

test('무작위로 섞어도: 고친 값이 보이고, 제외한 문장은 나오지 않고, 배우던 말은 물을 문장을 잃지 않으며, 카드는 처음 만난 문장을 따라간다', async () => {
  const words = ['ladder', 'kettle', 'lantern'];
  const pool = (w: string) => [`The ${w} is old.`, `She held the ${w}.`, `Nobody saw the ${w} again.`, `A ${w} stood by the door.`, `He sold the ${w} last year.`];
  const kos = ['뜻 가', '뜻 나', '뜻 다'];
  const trs = ['번역 가', '번역 나', '번역 다'];
  let [steps, unmet] = [0, 0];
  const did: Record<string, number> = {};
  for (let seed = 1; seed <= 12; seed += 1) {
    const random = rng(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    const app = openApp(newDevice(), { builtins: [] });
    await app.loadSnapshot();
    type Row = { ko: string; ex: { text: string; ko: string }[] };
    /** 자료가 말하는 것, 사용자가 말한 것. 앱과 따로 적어 견준다 */
    let data = new Map<string, Row>(words.map((w) => [w, { ko: '뜻 가', ex: pool(w).slice(0, 3).map((text) => ({ text, ko: '번역 가' })) }]));
    const mine = new Map<string, string>(); // 말 → 고친 뜻
    const lines = new Map<string, string>(); // 자료의 문장 → 고친 번역
    const out = new Set<string>(); // 제외한 자료의 문장
    const first = new Map<string, string>(); // 말 → 카드가 처음 만난 문장
    let isThere = true;
    const idOf = (w: string) => `en:${w}:uw1`;
    const bring = async () => {
      await ways.파일!(app, file([...data].map(([w, r]) => entry(w, { ko: r.ko, ex: r.ex }))));
      isThere = true;
      for (const [w, r] of data) {
        if (mine.get(w) === r.ko) mine.delete(w);
        for (const x of r.ex) if (lines.get(x.text) === x.ko) lines.delete(x.text);
      }
    };
    await bring();
    for (const w of words.slice(0, 2)) { const e = (await row(app, idOf(w)))!; await change(app, (s) => adopt(s, e, at(DAY))); first.set(w, e.ex[0]!.text); }
    for (let n = 0; n < 60; n += 1) {
      const [w, s] = [pick(words), await snap(app)];
      const id = idOf(w);
      const examples = s.variants.filter((v) => v.item === id);
      const x = examples.length ? pick(examples) : undefined;
      const usableBefore = new Set(s.cards.map((c) => c.itemId).filter((k) => s.variants.some((v) => v.item === k && !s.flags.some((g) => g.sentenceRef === v.id && !g.resolved))));
      const op = pick(['판', '판', '판', '판', '지움', '뜻', '뜻', '번역', '번역', '번역', '제외', '되돌림', '버림', '만남']);
      did[op] = (did[op] ?? 0) + 1;
      if (op === '판') {
        data = new Map(words.filter(() => random() > 0.12).map((k) => [k, { ko: pick(kos), ex: pool(k).filter(() => random() > 0.45).sort(() => random() - 0.5).slice(0, 3).map((text) => ({ text, ko: pick(trs) })) }]));
        if (!data.size) data.set('ladder', { ko: '뜻 가', ex: [] });
        await bring();
      } else if (op === '지움') {
        if (isThere) await app.library.removeUpload('lib:en:시험 자료');
        isThere = false;
      } else if (op === '뜻') {
        const e = await row(app, id);
        if (!e && !s.items.some((it) => it.id === id)) continue;
        const ko = pick([...kos, '내 뜻']);
        const ch = fixItem(s, id, { ko }, at(DAY, n), e);
        await app.saveChanges(ch);
        const source = (await snap(app)).marks.find((m) => m.itemId === id)?.fix?.ko;
        if (source) mine.set(w, ko);
        else mine.delete(w);
      } else if (op === '번역') {
        // 아직 만나지 않은 말의 예문은 저장된 문장이 없다: 화면이 든 행을 함께 준다
        const e = x ? undefined : await row(app, id);
        const at1 = Math.floor(random() * (e?.ex.length ?? 0));
        const [key, text] = x ? [x.id, x.text] : e?.ex[at1] ? [ref(id, at1 + 1), e.ex[at1]!.text] : [];
        if (key === undefined || text === undefined) continue;
        const ko = pick([...trs, '내 번역']);
        await app.saveChanges(fixLine(s, key, { ko }, at(DAY, n), e));
        if (!x) unmet += 1;
        if ((await snap(app)).flags.find((g) => g.of === text)?.fix?.ko) lines.set(text, ko);
        else lines.delete(text);
      } else if (op === '만남' && !first.has(w)) {
        const e = await row(app, id);
        if (!e?.ex.length) continue;
        await change(app, (old) => adopt(old, e, at(DAY, n)));
        const met = await snap(app);
        first.set(w, met.variants.find((v) => v.id === met.cards.find((c) => c.itemId === id)!.srcRef)!.text);
      } else if (op === '제외' && x) {
        const old = s.flags.find((g) => g.sentenceRef === x.id);
        await app.saveChanges({ ...NOTHING, flags: [{ ...(old ?? { sentenceRef: x.id, kind: 'odd' }), at: n, resolved: false }] });
        out.add(x.text);
      } else if (op === '되돌림' && x && out.has(x.text)) {
        await app.saveChanges({ ...NOTHING, flags: [{ ...s.flags.find((g) => g.sentenceRef === x.id)!, resolved: true }] });
        out.delete(x.text);
      } else if (op === '버림' && mine.has(w)) {
        await app.saveChanges(unfix(s, { itemId: id, field: 'ko' }, at(DAY, n)));
        mine.delete(w);
      }

      const now = await snap(app);
      const where = `씨앗 ${seed}, ${n}번째 ${op} ${w}`;
      steps += 1;
      for (const k of words) {
        const kid = idOf(k);
        const item = now.items.find((it) => it.id === kid);
        const raw: Row | undefined = isThere ? data.get(k) : undefined;
        const lib = await row(app, kid);
        assert.equal(lib?.ko, raw && (mine.get(k) ?? raw.ko), `${where}: ${k}의 행`);
        assert.deepEqual(lib?.ex.map((y) => [y.text, y.ko]), raw?.ex.map((y) => [y.text, lines.get(y.text) ?? y.ko]), `${where}: ${k}의 행의 예문`);
        if (item && raw) assert.equal(item.ko, mine.get(k) ?? raw.ko, `${where}: ${k}의 항목`);
        if (item && !raw && mine.has(k)) assert.equal(item.ko, mine.get(k), `${where}: 자료에 없는 ${k}`);
        const stored = now.variants.filter((v) => v.item === kid);
        assert.equal(new Set(stored.map((v) => v.text)).size, stored.length, `${where}: 같은 문장이 둘`);
        for (const v of stored) {
          const isOut = now.flags.some((g) => g.sentenceRef === v.id && !g.resolved);
          assert.equal(isOut, out.has(v.text), `${where}: '${v.text}'의 제외`);
          const source = raw?.ex.find((y) => y.text === v.text);
          if (lines.has(v.text)) assert.equal(v.ko, lines.get(v.text), `${where}: '${v.text}'의 고친 번역`);
          else if (source) assert.equal(v.ko, source.ko, `${where}: '${v.text}'의 번역`);
        }
        if (raw && item) assert.ok(raw.ex.every((y) => stored.some((v) => v.text === y.text)), `${where}: ${k}의 새 예문`);
      }
      for (const c of now.cards) {
        const k = c.itemId.split(':')[1]!;
        const shown = now.variants.find((v) => v.id === c.srcRef)?.text;
        // 0.13.0: 처음 문장이 새 자료에서 없어지고 그 자리에 전에 없던 문장이 왔으면 카드는 그 문장을 보인다(사용자가 고친 문장은 그대로)
        if (shown !== undefined && shown !== first.get(k) && op === '판' && !data.get(k)?.ex.some((y) => y.text === first.get(k)) && !lines.has(first.get(k)!)) first.set(k, shown);
        assert.equal(shown, first.get(k), `${where}: ${k}의 처음 문장`);
        if (usableBefore.has(c.itemId) && op !== '제외') assert.ok(now.variants.some((v) => v.item === c.itemId && !out.has(v.text)), `${where}: ${k}에 물을 문장이 없음`);
      }
      assert.equal(new Set(now.flags.map((g) => g.sentenceRef)).size, now.flags.length);
      assert.deepEqual(now.flags.filter((g) => !g.resolved && g.of !== undefined && !out.has(g.of)).map((g) => g.of), [], `${where}: 풀린 제외가 남음`);
    }
  }
  assert.ok(steps > 500 && Object.keys(did).length === 8 && unmet > 10, `${unmet} ` + JSON.stringify(did));
});

// ── 문장의 줄(Flag) 하나에 고침, 제외, 별표가 함께 있다 ──
const lineOf = (s: Snapshot, id: string) => s.flags.find((x) => x.sentenceRef === id);
const known = (s: Snapshot) => s.cards.map((k) => ({ ...k, status: 'active' as const, s: 4, d: 5, reps: 2, lapses: 0, lastDay: DAY - 3, dueDay: DAY, lastGrade: 3 as const }));
/** 문장을 제외하는 길마다: 제외한 변경을 준다 */
const outs: Record<string, (app: Store) => Promise<Changes>> = {
  하루: async (app) => { const d = startDay(await snap(app), at(DAY)); assert.equal(d.phase, 'review'); return dispatch(d, { type: 'flag', why: 'vague', at: d.seq }, at(DAY, 20)).changes; },
  연습: async (app) => { const p = startPractice(await snap(app), [], {}, at(DAY))!; return practiceDispatch(p, { type: 'flag', why: 'vague', at: p.seq }, at(DAY, 20)).changes; },
  문제: async (app) => {
    const s = await snap(app);
    const sel = { lang: 'en' as const };
    const p = startQuiz(s, [], sel, 'pickBlank', { size: 5 }, await app.library.quizRows(s, quizWant(s, [], sel, 'pickBlank', 5, at(DAY)), 1), at(DAY))!;
    assert.equal(quizOf(p)!.show.ref, ref(LADDER, 1));
    return flagQuiz(p, 'vague', at(DAY, 20)).changes;
  },
};
/** 사다리 하나만 배우는 기기. 첫 예문은 고쳤고 별표가 있다 */
async function edited(): Promise<{ idb: IDBFactory; app: Store }> {
  const idb = newDevice();
  const app = openApp(idb, { builtins: [] });
  await app.loadSnapshot();
  await ways.파일!(app, file([ladder({ pos: '명사', ex: ladder().ex.slice(0, 1) }), ...['kettle', 'basket', 'candle', 'pillow'].map((w) => entry(w, { pos: '명사' }))]));
  const e = (await row(app, LADDER))!;
  await change(app, (s) => adopt(s, e, at(DAY - 9)));
  await change(app, (s) => ({ ...NOTHING, cards: known(s) }));
  await fixingLine(app, ref(LADDER, 1), { text: 'She climbed the old ladder twice.', ko: '내가 고친 번역' });
  await change(app, (s) => starSentence(s, ref(LADDER, 1), EX[0]!, true, at(DAY, 10)));
  return { idb, app };
}
for (const [way, exclude] of Object.entries(outs)) test(`고치고 별표를 붙인 문장을 제외해도 고침과 별표가 남고, 되돌리면 고친 문장이 그대로 있다: ${way}`, async () => {
  const { idb, app } = await edited();
  const before = await snap(app);
  const mine = lineOf(before, ref(LADDER, 1))!;
  assert.ok(mine.fix?.text && mine.of === EX[0] && mine.star);
  const ch = await exclude(app);
  await app.saveChanges(ch);
  const away = await snap(app);
  assert.deepEqual(lineOf(away, ref(LADDER, 1)), { ...mine, at: at(DAY, 20).ms, kind: 'vague', resolved: false });
  // 화면이 든 사본도 저장소와 같다. 여러 변경을 하나로 모아도 같다
  assert.deepEqual([applyChanges(before, ch).flags, applyChanges(before, mergeChanges([ch, ch])).flags], [away.flags, away.flags]);
  assert.deepEqual(sentenceBank(away, { lang: 'en' }).hits, [], '제외한 동안에는 보관함에 없다');
  await change(app, (s) => unflag(s, ref(LADDER, 1)));
  const back = await snap(openApp(idb, { builtins: [] }));
  assert.deepEqual(lineOf(back, ref(LADDER, 1)), { ...mine, at: at(DAY, 20).ms, kind: 'vague' });
  assert.deepEqual([back.variants, sentenceBank(back, { lang: 'en' }).hits.map((h) => [h.text, h.ko, h.star])], [before.variants, [['She climbed the old ladder twice.', '내가 고친 번역', true]]]);
});

test('낱말 확인에서 고친 예문을 제외했다가 거두어도 고침과 별표가 남는다. 하루를 연 뒤에 고치고 별표를 붙인 것도 같다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await ways.파일!(app, file([ladder()]));
  await change(app, (s) => makeDeck(s, { name: '단어', kind: 'words', on: true, query: { lang: 'en' } }, at(DAY - 1)));
  const s0 = await snap(app);
  const [deck, entryOf] = [s0.decks![0]!.id, (await row(app, LADDER))!];
  let d = startDay({ ...s0, feed: { [deck]: [entryOf] }, counts: { [deck]: { total: 1, unseen: 1 } } }, at(DAY));
  await app.saveChanges(d.changes, { day: d });
  assert.equal(d.phase, 'check');
  const send = async (e: object) => { d = dispatch(d, { ...e, at: d.seq } as Parameters<typeof dispatch>[1], at(DAY, 30)); await app.saveChanges(d.changes, { day: d }); };
  const outside = async (make: (s: Snapshot) => Changes) => { const ch = make(await snap(app)); d = applyToDay(d, ch); await app.saveChanges(ch, { day: d }); };
  await outside((s) => fixLine(s, ref(LADDER, 1), { text: 'She climbed the old ladder twice.' }, at(DAY, 9), entryOf));
  await outside((s) => starSentence(s, ref(LADDER, 1), EX[0]!, true, at(DAY, 10)));
  const mine = lineOf(await snap(app), ref(LADDER, 1))!;
  assert.ok(mine.fix?.text && mine.star && mine.of === EX[0]);
  await send({ type: 'flag', why: 'odd' });
  assert.deepEqual(lineOf(await snap(app), ref(LADDER, 1)), { ...mine, at: at(DAY, 30).ms, kind: 'odd', resolved: false });
  await send({ type: 'checkBack' });
  assert.deepEqual(lineOf(await snap(app), ref(LADDER, 1)), { ...mine, at: at(DAY, 30).ms, kind: 'odd' });
  await send({ type: 'check', known: false, g: 1 });
  assert.equal((await snap(app)).variants.find((v) => v.id === ref(LADDER, 1))!.text, 'She climbed the old ladder twice.');
});

test('고치기와 제외가 한 번에 모여도(chain) 고침이 남는다. 처음 제외하는 문장은 제외만 적힌다', async () => {
  const { app } = await device();
  const s = await snap(app);
  const day = startDay({ ...s, cards: known(s) }, at(DAY));
  const at1 = day.screens[0]!.sentence.ref;
  const out = (): Changes => dispatch(day, { type: 'flag', at: day.seq }, at(DAY, 20)).changes;
  const both = chain(s, [(x) => fixLine(x, at1, { ko: '고친 번역' }, at(DAY, 9)), out]);
  await app.saveChanges(both);
  const now = await snap(app);
  assert.deepEqual([lineOf(now, at1)!.fix?.ko?.v, lineOf(now, at1)!.resolved, applyChanges(s, both).flags], ['고친 번역', false, now.flags]);
  assert.deepEqual(Object.keys(applyChanges(s, out()).flags[0]!).sort(), ['at', 'kind', 'resolved', 'sentenceRef']);
});

for (const [way, bring] of Object.entries(ways)) test(`별표는 새 자료를 받아도 그 문장에 남는다: 자리가 옮겨 가도, 제외했거나 고쳤어도, 만나지 않은 말이어도(${way})`, async () => {
  const { idb, app } = await device();
  const star = (id: string, n: number, text: string, on = true) => change(app, (s) => starSentence(s, ref(id, n), text, on, at(DAY, 10)));
  await star(LADDER, 2, EX[1]!);
  await fixingLine(app, ref(LADDER, 3), { ko: '내 번역' });
  await star(LADDER, 3, EX[2]!);
  await star(LADDER, 1, EX[0]!);
  await app.saveChanges({ ...NOTHING, flags: [{ ...lineOf(await snap(app), ref(LADDER, 1))!, kind: 'odd', resolved: false }] });
  const other = (await row(app, 'en:badoki:uw1'))!;
  await star(other.id, 1, other.ex[0]!.text);
  const stars = async () => Object.fromEntries((await snap(app)).flags.filter((x) => x.star).map((x) => [x.of, [x.sentenceRef, x.resolved, x.fix?.ko?.v]]));
  const was = await stars();
  assert.deepEqual(was, { [EX[0]!]: [ref(LADDER, 1), false, undefined], [EX[1]!]: [ref(LADDER, 2), true, undefined], [EX[2]!]: [ref(LADDER, 3), true, '내 번역'], [other.ex[0]!.text]: [ref(other.id, 1), true, undefined] });
  // 새 예문이 앞에 하나씩 들어왔다
  const next = ladder({ ko: '사다리', ex: [{ text: 'Somebody painted the ladder green.' }, ...ladder().ex] });
  const badoki = () => entry('badoki', { ex: [{ text: 'Nobody saw a badoki today.' }, ...other.ex] });
  await bring(app, file([next, badoki()], { madeAt: '2027-02-01' }));
  const moved = { [EX[0]!]: [ref(LADDER, 2), false, undefined], [EX[1]!]: [ref(LADDER, 3), true, undefined], [EX[2]!]: [ref(LADDER, 4), true, '내 번역'], [other.ex[0]!.text]: [ref(other.id, 2), true, undefined] };
  assert.deepEqual(await stars(), moved);
  // 자료를 지웠다 다시 받아도, 백업으로 옮겨도 같다
  await app.library.removeUpload((await snap(app)).uploads!.find((u) => u.lang === 'en')!.id);
  await bring(app, file([next, badoki()], { madeAt: '2027-02-02' }));
  assert.deepEqual(await stars(), moved);
  const copy = openApp(newDevice(), { builtins: [] });
  await copy.restoreBackup((await openApp(idb, { builtins: [] }).exportBackup()).text);
  assert.deepEqual((await snap(copy)).flags, (await snap(app)).flags);
  // 보관함: 만나지 않은 말의 것은 저장 층이 찾아 준 행으로 보인다
  assert.deepEqual(sentenceBank(await snap(app), { lang: 'en', star: true }, await app.library.searchLines('en', 'badoki', 9)).hits.map((h) => [h.text, h.from]).sort(), [[EX[1], 'example'], [EX[2], 'example'], [other.ex[0]!.text, 'file']].sort());
  // 별표만의 줄은 고친 것의 표에 나가지 않고, 떼면 다음에 자료를 받을 때 줄도 없어진다
  assert.deepEqual((await app.fixes()).map((r) => r.field).sort(), ['ex.ko', 'ex.removed']);
  await change(app, (x) => starSentence(x, ref(LADDER, 3), EX[1]!, false, at(DAY, 11)));
  await bring(app, file([{ ...next, ko: '사다리(접는 것)' }, entry('badoki')], { madeAt: '2027-02-03' }));
  assert.equal((await snap(app)).flags.some((x) => x.of === EX[1]), false);
});

for (const [way, bring] of Object.entries(ways)) test(`별표를 붙인 문장이 새 자료에서 빠지면 남긴 문장(kept)이 되어 보관함에서 찾는다. 틀림으로 판정된 것은 복습에 나오지 않으며, 돌아오면 제자리로 간다. 별표를 떼면 다음 자료에서 없어진다(${way})`, async () => {
  const { app } = await device();
  await change(app, (s) => starSentence(s, ref(LADDER, 2), EX[1]!, true, at(DAY, 10)));
  await change(app, (s) => starSentence(s, ref(LADDER, 3), EX[2]!, true, at(DAY, 10)));
  const full = ladder().ex;
  // 둘째는 없어지고 그 자리에 다른 문장이 왔다. 셋째는 틀린 문장으로 판정되었다(X)
  const less = (ko: string) => file([ladder({ ko, ex: [full[0]!, { text: 'The new ladder is made of ash.', ko: '새 번역' }, { ...full[2]!, bad: true }] }), entry('badoki')], { madeAt: `2027-02-0${ko.length - 2}` });
  await bring(app, less('사다리'));
  let s = await snap(app);
  const bank = (q: string) => sentenceBank(s, { lang: 'en', q }).hits.map((h) => [h.text, h.ko, h.star, h.from]);
  assert.deepEqual([bank('leaned'), bank('toy'), bank('번역 2')], [[[EX[1], '번역 2', true, 'example']], [[EX[2], '번역 3', true, 'example']], [[EX[1], '번역 2', true, 'example']]]);
  const saved = () => s.variants.filter((v) => v.item === LADDER).map((v) => [v.text, /:kept-\d+$/.test(v.id)]).sort();
  const first = saved();
  assert.deepEqual(first, [[EX[0], false], [EX[1], true], ['The new ladder is made of ash.', false]].sort());
  // 물을 때는: 틀림으로 판정된 문장은 없다
  const asked = () => buildIndex(s.packs, s.variants, new Set(), s.flags, s.items).byItem[LADDER]!.map((x) => x.text);
  assert.equal(asked().includes(EX[2]!), false);
  assert.equal(s.cards.find((k) => k.itemId === LADDER)!.srcRef, ref(LADDER, 1));
  // 자료를 다시 받아도 늘지 않는다
  await bring(app, less('사다리!'));
  s = await snap(app);
  assert.deepEqual([saved(), asked().includes(EX[2]!)], [first, false]);
  await change(app, (x) => starSentence(x, s.flags.find((y) => y.of === EX[1])!.sentenceRef, EX[1]!, false, at(DAY, 11)));
  await bring(app, file([ladder({ ko: '사다리', ex: [{ text: 'A first ladder came.', ko: '첫 번역' }, full[0]!, full[2]!] }), entry('badoki')], { madeAt: '2027-02-08' }));
  s = await snap(app);
  assert.deepEqual([s.variants.filter((v) => v.item === LADDER).map((v) => [v.id, v.text]).sort(), s.flags.map((x) => [x.sentenceRef, x.of, x.star]), asked().includes(EX[2]!)],
    [[[ref(LADDER, 1), 'A first ladder came.'], [ref(LADDER, 2), EX[0]], [ref(LADDER, 3), EX[2]]], [[ref(LADDER, 3), EX[2], true]], true]);
});

for (const [way, bring] of Object.entries(ways)) test(`만나지 않은 말의 예문에 붙인 별표: 그 문장이나 그 행이 새 자료에서 빠져도 번역과 함께 보관함에 남고, 돌아오면 제자리로 간다(${way})`, async () => {
  const { app } = await device();
  const line = { text: '他把鑰匙忘了。', ko: '그는 열쇠를 잊었다.', seg: ['他', '把', '鑰匙', '忘', '了', '。'], read: ['tā', 'bǎ', 'yàoshi', 'wàng', 'le', ''] };
  const key = (ex: Entry['ex'], ko = '열쇠') => entry('鑰匙', { lang: 'zh-TW', read: 'yàoshi', ko, ex });
  const zh = (n: number, ...rows: Entry[]) => bring(app, file([rubbish(), ...rows], { lang: 'zh-TW', name: '시험 단어', madeAt: `2027-03-0${n}` }));
  const other = { text: '鑰匙在哪裡？', ko: '열쇠는 어디 있나요?' };
  await zh(1, key([line]));
  const id = 'zh:鑰匙:uw1';
  await change(app, (s) => starSentence(s, ref(id, 1), line.text, true, at(DAY, 10)));
  const bank = async (q: string) => sentenceBank(await snap(app), { lang: 'zh-TW', q, star: true }, await app.library.searchLines('zh-TW', q, 9)).hits.map((h) => [h.text, h.ko, h.read?.[2], h.from]);
  const found = [[line.text, line.ko, 'yàoshi', 'file']];
  assert.deepEqual(await bank('yaoshi'), found);
  await zh(2, key([other]));
  assert.deepEqual([await bank('yaoshi'), await bank('잊었다'), (await snap(app)).variants.some((v) => v.item === id)], [found, found, false]);
  await zh(3);
  assert.deepEqual(await bank('yaoshi'), found);
  await zh(4, key([other, line]));
  assert.deepEqual([await bank('yaoshi'), (await snap(app)).flags.map((x) => [x.sentenceRef, x.was])], [found, [[ref(id, 2), undefined]]]);
  await zh(5);
  assert.deepEqual(await bank('yaoshi'), found, '행째로 없어진 때에도');
});

test('보관함: 내가 넣은 영어 글의 문장은 아직 열지 않은 글이어도 영어와 한국어로 찾는다. 시작하지 않은 대화의 줄은 나오지 않는다', async () => {
  const app = openApp(newDevice(), { builtins: [] });
  await app.loadSnapshot();
  await app.importPacks(JSON.stringify({ format: 'cems-bundle-1', packs: builtinPacks.slice(0, 1) }));
  const text = 'The Slow Ferry\n\nThe ferry left the harbour late again. Nobody on the quay complained about it.\n\nThe captain sold his bicycle in the spring.';
  await change(app, (x) => ({ ...NOTHING, packs: planText(text, '', x, at(DAY)).packs }));
  let s = await snap(app);
  const mine = s.packs.find((p) => p.source.type === 'pasted')!.id;
  assert.ok(s.packs.some((p) => p.source.type === 'pasted') && !s.progress.some((p) => p.packId.startsWith('en.')));
  const find = (q: string, lang: 'en' | 'zh-TW' = 'en') => sentenceBank(s, { lang, q }).hits.map((h) => [h.text, h.from]);
  const [ferry, bicycle, nobody] = [['The ferry left the harbour late again.', 'text'], ['The captain sold his bicycle in the spring.', 'text'], ['Nobody on the quay complained about it.', 'text']];
  assert.deepEqual([find('FERRY left'), find('bicycle'), find('불평')], [[ferry], [bicycle], []]);
  assert.deepEqual([find('', 'zh-TW'), find(s.packs.find((p) => p.lang === 'zh-TW')!.lines[0]!.text, 'zh-TW')], [[], []], '시작하지 않은 대화는 앞으로 나올 것을 미리 보이지 않는다');
  // 글의 문장에도 별표가 붙고 저장된다
  const line = sentenceBank(s, { lang: 'en', q: 'bicycle' }).hits[0]!;
  await change(app, (x) => starSentence(x, line.ref, line.text, true, at(DAY, 1)));
  assert.deepEqual(sentenceBank(await snap(app), { lang: 'en', star: true }).hits.map((h) => [h.ref, h.star]), [[line.ref, true]]);
  // 글에는 문장의 번역이 없다: 한국어는 그 문장에 걸린 말(읽으며 뜻을 고른 것, 단어 넣기로 건 것)의 뜻으로 찾는다
  await app.saveChanges({ ...NOTHING, progress: [{ packId: mine, status: 'active', step: 'READ', startedDay: DAY, days: 1, tryouts: {}, roles: {}, wpm: [], marked: [], lookups: 0, relookups: 0, metTokens: 0, tokens: 0 }] });
  for (const line of ['bicycle: 자전거', 'complain: 불평하다']) await change(app, (x) => takeWord(x, findWords(parseWords(line), x, [], [])[0]!, 0, at(DAY, 2)));
  s = await snap(app);
  assert.deepEqual([find('자전거'), find('불평'), sentenceBank(s, { lang: 'en', q: '자전거' }).hits.map((h) => h.ko)], [[bicycle], [nobody], ['']]);
});
