// 통계(0.12.0): 화면의 수가 기록에서 센 것과 같고, 누르면 그 단어들이 열리고, 그 단어들로 연습한다. 홈의 연속일과 목표도.
import assert from 'node:assert/strict';
import test from 'node:test';
import { statsOf } from '../../src/engine/index.ts';
import { newDevice, openApp } from '../store/device.ts';
import { audit } from './lib/audit.mjs';
import { LIMIT, use } from './lib/day.mjs';
import { overflowX, rowsIn, setTextSize, soon } from './lib/harness.mjs';
import { press, settled } from './lib/learner.mjs';
import { sheet, sheetGone } from './lib/notebook.mjs';
import { history, restore } from './lib/seed.mjs';

const kit = use();
const NOW = { ms: Date.parse('2026-12-24T09:00:00+09:00'), tz: 540 };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false }); };
const pct = (v) => Math.round(v * 100);
const DIR = { read: '읽기', listen: '듣기', produce: '말하기' };
/** 같은 백업을 저장소에 넣어 엔진으로 센 것 */
async function counted(text) {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const done = await app.restoreBackup(text);
  assert.ok(done.ok);
  const { snapshot } = await app.loadSnapshot();
  const log = await app.openLog().since(0);
  return (span, lang) => statsOf(snapshot, log, span, NOW, lang);
}
/** 연습 세 판을 한 기록: 종류마다 맞힌 비율이 다르다 */
function drilled(w) {
  const ids = [...new Set(w.log.map((e) => e.itemId))];
  const day = Math.max(...w.log.map((e) => e.day));
  const { app, params } = w.log.at(-1);
  for (const [r, [kind, n, right]] of [['pickKo', 20, 18], ['pickHear', 10, 8], ['pinyin', 12, 6]].entries()) {
    const start = NOW.ms - (20 - r) * 3_600_000;
    for (let i = 0; i < n; i++) w.log.push({ id: `${day}:${start}:${i + 1}`, ts: start + i * 6000, day, ymd: 20261223, tz: 540, itemId: ids[i % ids.length], dir: 'listen', kind: 'word', src: 'drill', drill: { kind, ok: i < right }, changed: false, first: false, totalMs: 5000, app, params });
  }
}
const card = (page, name) => page.locator('.st-card').filter({ has: page.getByRole('heading', { name: new RegExp(`^${name}`) }) });
const loaded = (page) => page.locator('.st[aria-busy="false"] .st-card').first().waitFor();
async function open(page) {
  await page.getByRole('button', { name: /^연습/ }).tap(); await settled(page);
  await press(page, '통계'); await settled(page);
  await loaded(page);
}

for (const [look, options, size] of [['', {}, null], ['어두운 화면과 가장 큰 글자에서 ', { colorScheme: 'dark' }, 53]]) test(`${look}통계: 기록에서 센 수와 같고, 수를 누르면 그 단어들이 열리고, 그 단어들로 연습한다`, { timeout: 120_000 }, async () => {
  const phone = await kit.phone(options);
  if (size) await setTextSize(phone, size);
  const page = await phone.open();
  const text = await history({ days: 45, miss: 0.3, edit: (s, w) => { s.settings.prefs = { preset: 'all' }; drilled(w); } });
  const of = await counted(text);
  await restore(page, text);
  await open(page);
  const id = size ? 'big' : 'base';
  const st = of(30);
  const kept = card(page, '복습에서 기억한 비율');
  for (const k of st.kept.filter((x) => x.n >= 20)) await soon(async () => assert.match(await kept.getByRole('button', { name: new RegExp(`^${DIR[k.dir]}`) }).getAttribute('aria-label'), new RegExp(`^${DIR[k.dir]} ${pct(k.right / k.n)}% · 목표 90%.* · 답 ${k.n}$`)));
  assert.equal(await kept.locator('.meter[data-low]').count(), st.kept.filter((k) => k.n >= 50 && k.right / k.n < k.want - 0.05).length, '빨강은 답 50부터, 5% 넘게 아래일 때만');
  assert.equal(await page.locator('.st-row .xs').count(), Math.min(5, st.hard.length));
  assert.equal(await overflowX(page), 0);
  await audit(page, '통계의 위'); await shot(page, `${id}-통계-1`);
  // 등급의 나뉨
  await kept.locator('.meter').first().tap();
  assert.equal(await kept.locator('.meter').first().getAttribute('aria-expanded'), 'true');
  const [first] = st.kept.filter((x) => x.n >= 20);
  assert.match(await kept.locator('.st-grades').innerText(), new RegExp(`몰랐음 ${first.grades[0]}`));
  // 앞으로 30일: 막대를 누르면 그날의 수, 그 줄을 누르면 그 단어들
  const ahead = card(page, '앞으로 30일');
  const plot = ahead.locator('.st-plot');
  await plot.scrollIntoViewIfNeeded();
  const box = await plot.boundingBox();
  const i = st.ahead.findIndex((d) => d.n > 0 && d.ids.length > 1);
  await page.touchscreen.tap(box.x + ((i + 1.5) / 31) * box.width, box.y + box.height / 2);
  const said = ahead.locator('.st-said');
  await soon(async () => assert.match(await said.innerText(), new RegExp(` ${st.ahead[i].n}개`)));
  await audit(page, '통계의 앞으로 30일'); await shot(page, `${id}-통계-2`);
  await said.tap();
  await settled(page);
  await soon(async () => assert.equal(await sheet(page).locator('.nb-row').count(), st.ahead[i].ids.length));
  await audit(page, '통계의 단어들'); await shot(page, `${id}-통계-3`);
  await sheet(page).getByRole('button', { name: '닫기' }).tap();
  await sheetGone(page);
  // 아래의 것
  const kinds = card(page, '연습의 종류');
  assert.deepEqual(await kinds.getByRole('button').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label'))), ['뜻 고르기 맞힘 90% · 20개', '병음 맞힘 50% · 12개', '듣고 고르기 맞힘 80% · 10개']);
  assert.match(await card(page, '최근 판').locator('.st-round').first().innerText(), /12\.23\.[\s\S]*병음[\s\S]*6 \/ 12/);
  assert.ok(await page.locator('.tip').filter({ hasText: '병음 연습' }).count());
  for (const name of ['학습한 날', '지난 30일', '연습의 종류', '다시 볼 때까지', '최근 판']) { await card(page, name).scrollIntoViewIfNeeded(); await audit(page, `통계의 ${name}`); await shot(page, `${id}-통계-${name}`); }
  assert.match(await card(page, '학습한 날').getByRole('img').getAttribute('aria-label'), /공부한 날 \d+일/);
  await soon(async () => assert.match(await card(page, '학습한 날').innerText(), new RegExp(`연속 ${of(30).streak.now}일 · 가장 길게 ${of(30).streak.best}일`)));
  // 공부한 시간: 막대마다 기록의 그 주와 그 달. 글로 복사한 것에는 종류의 이름이 화면의 것과 같다
  const spent = card(page, '공부한 시간');
  await spent.scrollIntoViewIfNeeded();
  const time = (secs) => (secs >= 3600 ? `${(secs / 3600).toFixed(1).replace(/\.0$/, '')}시간` : `${Math.round(secs / 60)}분`);
  assert.equal(st.bars.weeks.length, 12);
  await soon(async () => assert.match(await spent.locator('.st-said').innerText(), new RegExp(`${st.bars.weeks.at(-1).days}일 ${time(st.bars.weeks.at(-1).secs)} · 답 ${st.bars.weeks.at(-1).answers}$`)));
  const wide = await spent.locator('.st-plot').boundingBox();
  await page.touchscreen.tap(wide.x + (9.5 / 12) * wide.width, wide.y + wide.height / 2);
  await soon(async () => assert.match(await spent.locator('.st-said').innerText(), new RegExp(`${st.bars.weeks[9].days}일 ${time(st.bars.weeks[9].secs)} ·`)));
  await audit(page, '공부한 시간, 주마다');
  await spent.getByRole('radio', { name: '달마다' }).tap();
  await soon(async () => assert.match(await spent.locator('.st-said').innerText(), new RegExp(`^12월 · ${st.bars.months.at(-1).days}일 ${time(st.bars.months.at(-1).secs)}`)));
  await audit(page, '공부한 시간, 달마다'); await shot(page, `${id}-통계-시간`);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }));
  await press(page, '글로 복사');
  await page.getByRole('button', { name: '복사됨' }).waitFor();
  const copied = await page.evaluate(() => window.__copied);
  assert.match(copied, /^학습 기록 [\s\S]*- 연습 뜻 고르기\(중국어\) 20번 가운데 18번 맞힘/);
  assert.doesNotMatch(copied, /pick|pinyin/);
  // 언어와 기간을 바꾸면 모두 함께 바뀐다
  await page.getByRole('radio', { name: '중국어' }).tap();
  await page.getByRole('button', { name: '기간 30일' }).tap();
  await page.getByRole('menuitemradio', { name: '전체' }).tap();
  const zh = of(0, 'zh-TW');
  await soon(async () => assert.match(await kept.getByRole('button').first().getAttribute('aria-label'), new RegExp(`답 ${zh.kept.find((x) => x.n >= 20).n}$`)));
  await page.locator('.st:not([data-old])').waitFor();
  // 자꾸 잊는 말로 연습: 그 단어들만 나오고 다음에 열리는 연습은 그대로다
  const { practice } = (await rowsIn(page, 'settings')).find((r) => r.name === 'main');
  await card(page, '자꾸 잊는 말').getByRole('button', { name: /개 연습$/ }).tap();
  await settled(page);
  await page.getByRole('button', { name: '통계의 단어 지우기' }).waitFor();
  await page.getByRole('radiogroup', { name: '연습의 종류' }).getByRole('radio', { name: /^섞어서/ }).tap();
  await page.getByRole('button', { name: /^시작/ }).tap();
  await settled(page);
  const p = (await rowsIn(page, 'running')).find((r) => r.name === 'practice').state;
  assert.ok(p.quiz.every((q) => zh.hard.some((h) => h.itemId === q.itemId)));
  assert.deepEqual((await rowsIn(page, 'settings')).find((r) => r.name === 'main').practice, practice);
});

test('답이 스물이 안 되면 비율 대신 답의 수. 요약은 위의 셋만, 끔이면 가는 길이 없다. 홈의 연속일과 목표', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 3, edit: (s) => { s.settings.prefs = { preset: 'all', goal: { on: true, n: { word: 20, phrasal: 10, expr: 10 } } }; } }));
  await soon(async () => assert.equal(await page.getByRole('button', { name: '3일째 통계' }).count(), 1));
  await audit(page, '연속일이 있는 홈'); await shot(page, '홈-연속일');
  await page.getByRole('button', { name: '3일째 통계' }).tap();
  await loaded(page);
  await soon(async () => assert.match(await card(page, '복습에서 기억한 비율').innerText(), /답 \d+ · 20부터|기한에 한 복습 없음/));
  assert.equal(await page.locator('.meter').count(), 0);
  assert.equal(await card(page, '학습한 날').count(), 1);
  await press(page, '뒤로'); await settled(page);
  await press(page, '설정'); await settled(page);
  for (const [value, cards] of [['요약', 0], ['끔', null]]) {
    await page.getByRole('button', { name: /^보이는 것/ }).tap();
    await page.getByRole('radiogroup', { name: '통계' }).getByRole('radio', { name: value }).tap();
    await press(page, '설정으로'); await press(page, '홈으로');
    await page.getByRole('button', { name: /^연습/ }).tap(); await settled(page);
    if (cards === null) assert.equal(await page.getByRole('button', { name: '통계', exact: true }).count(), 0);
    else { await press(page, '통계'); await loaded(page); assert.equal(await card(page, '학습한 날').count(), cards); await press(page, '뒤로'); await settled(page); }
    await press(page, '뒤로'); await settled(page);
    await press(page, '설정'); await settled(page);
  }
});
