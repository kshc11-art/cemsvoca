// 고치기(0.6.0)의 저장: 자료실의 행은 언제나 자료 그대로이고, 고침은 읽을 때와 새 자료가 올 때 입힌다. 규칙은 엔진(src/engine/fixes.ts)의 것이다
import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { githubFeed } from '../../src/device/feed.ts';
import { adopt, fixItem, fixLine, markItem, unfix } from '../../src/engine/index.ts';
import type { Changes, FixPatch, LibEntry, LinePatch, Snapshot } from '../../src/engine/index.ts';
import { createFeed } from '../../src/store/feed.ts';
import type { Store } from '../../src/store/store.ts';
import { at } from '../engine/helpers.ts';
import { dump, newDevice, openApp } from './device.ts';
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

test('제외한 문장은 그 문장이 저장되어 있는 한 제외된 채다: 자료를 지워도, 행이 빠져도, 자료에서 문장이 없어져 남긴 때에도', { todo: '엔진의 keepSentences와 refix' }, async () => {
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

test('새 판에 제외한 문장만 남으면 전의 문장을 남긴다. 제외한 것을 되살리지는 않는다', { todo: '엔진의 keepSentences와 refix' }, async () => {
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

test('합쳐진 말의 카드도 처음 문장을 따라간다. 이름에 빗금이 든 말(24/7)도 같다', { todo: '엔진의 keepSentences와 refix' }, async () => {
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
