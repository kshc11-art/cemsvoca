// 기록과 자료: 백업, 기기 비우기, 복원, 묶음 가져오기, 저장 실패.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { audit } from './lib/audit.mjs';
import { LIMIT, reopen, use } from './lib/day.mjs';
import { ROOT, rowsIn, setTime, waitForOffline } from './lib/harness.mjs';
import { finishDay, firstRun, lookAll, press, settled, step, where } from './lib/learner.mjs';
import { history, restore, restoreFile } from './lib/seed.mjs';

const kit = use();
const STORES = ['cards', 'progress', 'days', 'log', 'marks', 'flags', 'packs'];
const everything = async (page) => Object.fromEntries(await Promise.all(STORES.map(async (name) => [name, (await rowsIn(page, name)).map((r) => JSON.stringify(r)).sort()])));
const pack = async (n) => JSON.parse(await readFile(path.join(ROOT, `src/content/zh.d.orig-000${n}.json`), 'utf8'));

async function choose(page, tap, name, text) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tap()]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
}
const importFile = (page, text) => choose(page, () => page.getByRole('button', { name: /^파일에서 가져오기/ }).tap(), 'pack.json', typeof text === 'string' ? text : JSON.stringify(text));

test('백업하고 기기를 비운 후 복원하면 그대로다', LIMIT, async () => {
  const phone = await kit.phone({ acceptDownloads: true });
  let page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await finishDay(page, { look: lookAll });
  await press(page, '닫기');
  await page.getByRole('button', { name: /표현장/ }).tap();
  await page.locator('.nb-row > button').first().tap();
  await press(page, '북마크');
  await press(page, '닫기');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await press(page, '홈으로');
  const before = await everything(page);

  await press(page, '설정');
  await page.getByText('백업 없음').waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /백업 저장/ }).tap()]);
  assert.equal(download.suggestedFilename(), 'cems-backup-20261224.json.gz');
  const text = await readFile(await download.path());
  await page.getByText(/백업 완료/).first().waitFor();

  await page.close();
  page = await phone.open(`${kit.site.origin}/cemsvoca/check/`);
  await page.evaluate(() => new Promise((done, fail) => { const r = indexedDB.deleteDatabase('cems'); r.onsuccess = done; r.onerror = fail; }));
  page = await reopen(phone, page);
  await press(page, '시작');
  assert.deepEqual(await rowsIn(page, 'cards'), []);
  await press(page, '설정');
  await restoreFile(page, text);
  await page.getByText(/복원 완료 · 12\.24\. 백업/).first().waitFor();
  assert.deepEqual(await everything(page), before);
  await press(page, '홈으로');
  await page.getByRole('img', { name: '12.24. 완료' }).waitFor();
});

test('마지막 백업 후 학습한 날이 7일을 넘으면 영수증에 백업 한 줄이 나온다', LIMIT, async () => {
  const receipt = async (page) => {
    await press(page, '오늘 시작');
    await settled(page);
    await press(page, '홈으로');
    await press(page, '오늘은 여기까지');
    await page.locator('.receipt').waitFor();
    return page.locator('.receipt-act');
  };
  const phone = await kit.phone({ acceptDownloads: true });
  let page = await phone.open();
  // 오늘까지 7일이면 아직이고, 8일이면 나온다. 알릴 날이 아니면 백업을 만들지도 않는다.
  await restore(page, await history({ days: 6 }));
  await page.evaluate(() => { window.__packed = 0; window.CompressionStream = class extends CompressionStream { constructor(...a) { super(...a); window.__packed += 1; } }; });
  assert.equal(await (await receipt(page)).count(), 0);
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__packed), 0);

  const other = await kit.phone({ acceptDownloads: true });
  page = await other.open();
  await restore(page, await history({ days: 7 }));
  const line = await receipt(page);
  assert.match(await line.textContent(), /백업 없음 · 학습 8일/);
  const [download] = await Promise.all([page.waitForEvent('download'), line.getByRole('button', { name: '백업 저장' }).tap()]);
  const file = JSON.parse(gunzipSync(await readFile(await download.path())));
  assert.ok(file.state.days.length === 8, '오늘의 기록까지 들어 있다');
  await line.getByText('백업 완료').waitFor();
  assert.equal(await line.getByRole('button').count(), 0);
  await setTime(other, '2026-12-25T09:00');
  page = await reopen(other, page);
  assert.equal(await (await receipt(page)).count(), 0, '백업한 다음 날에는 없다');

  // 백업이 오래되었으면 다시 나온다.
  const old = await kit.phone();
  page = await old.open();
  await restore(page, await history({ days: 10, edit: (s) => { s.settings.lastBackupAt = Date.parse('2026-12-16T10:00:00+09:00'); } }));
  assert.match(await (await receipt(page)).textContent(), /마지막 백업 후 학습 8일/);
});

test('틀린 백업과 취소는 지금 기록을 바꾸지 않는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '오늘 시작');
  await step(page);
  await press(page, '홈으로');
  await press(page, '설정');
  const before = await everything(page);
  await page.getByRole('button', { name: /백업 복원/ }).tap();
  await press(page, '취소');
  const good = await page.evaluate(() => 1) && JSON.stringify({ format: 'cems-backup-1', exportedAt: '2026-12-24T00:00:00Z', app: '0.2.0', db: 1, content: {}, state: {}, log: [], settings: {}, sha256: 'x' });
  for (const [text, said] of [['글', '백업 파일 아님'], ['{}', '백업 파일 아님'], [good, '손상된 파일 · 기록 그대로'], [good.replace('"db":1', '"db":99'), '더 새 앱의 백업 · 앱을 다시 연 후 복원']]) {
    await restoreFile(page, text);
    await page.getByRole('button', { name: /백업 복원/ }).filter({ hasText: said }).waitFor();
  }
  assert.deepEqual(await everything(page), before);
  await press(page, '홈으로');
  await page.getByRole('button', { name: '이어 하기' }).waitFor();
});

test('틀린 묶음은 까닭을 보여 주고 넣지 않는다. 옳은 묶음은 넣고 기록은 그대로다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '설정');
  const before = await everything(page);

  await importFile(page, '{"format":"cems-pack-1"');
  await page.getByText('학습 자료 파일 아님 · 바뀐 것 없음').first().waitFor();

  const wrong = await pack(2);
  wrong.rev += 1;
  wrong.title = '壞掉的檔';
  wrong.lines[0].spans[0].item = 'zh:없음:o9';
  await importFile(page, wrong);
  const row = page.locator('.packs li');
  assert.match(await row.textContent(), /壞掉的檔.*검사 미통과 · 넣지 않음.*K\d/);

  await importFile(page, await pack(2));
  await page.locator('.packs').getByText('이미 있음').waitFor();
  assert.deepEqual(await everything(page), before);

  const fresh = await pack(4);
  fresh.id = 'zh.d.test-0009';
  fresh.title = '買早餐';
  fresh.titleKo = '아침 사기';
  fresh.order = 0;
  delete fresh.scene;
  await importFile(page, fresh);
  await page.locator('.packs').getByText('추가').waitFor();
  await page.getByRole('button', { name: /^하루/ }).tap();
  await page.getByRole('button', { name: /^덱/ }).tap();
  await page.getByText('대화 5편').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).tap();
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  await press(page, '설정으로');
  await press(page, '홈으로');
  // 그림이 없는 상황은 종이 한 장으로 보인다.
  assert.match(await page.locator('.page').textContent(), /買早餐아침 사기/);
});

test('복원하는 동안 [오늘 시작]을 눌러도 화면이 비지 않는다: 끝날 때까지 기다리고 홈에 남는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  const file = await history({ days: 3 });
  // 실제 자료가 든 백업은 복원에 3초쯤 걸린다. 여기서는 검사 하나를 늦춘다
  await page.evaluate(() => { const real = crypto.subtle.digest.bind(crypto.subtle); crypto.subtle.digest = async (...a) => { await new Promise((done) => { setTimeout(done, 1500); }); return real(...a); }; });
  await press(page, '설정');
  await settled(page);
  await restoreFile(page, file);
  await page.getByText('준비 중').waitFor();
  await press(page, '홈으로');
  await settled(page);
  const start = page.getByRole('button', { name: '오늘 시작' });
  await start.tap({ force: true });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.home-date').count(), 1, '기다리는 동안 홈');
  await audit(page, '복원을 기다리는 홈');
  await page.waitForFunction(() => /[1-9]/.test([...document.querySelectorAll('.home-head button')].find((l) => l.textContent.startsWith('표현장'))?.textContent ?? ''));
  assert.equal(await page.locator('.home-date').count(), 1);
  await start.tap();
  await settled(page);
  assert.equal(await where(page), 'front', '복원한 기록의 복습');
});

test('마친 날에 새 대화를 넣으면 영수증의 다음 학습이 그것을 안다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await restore(page, await history({ days: 40 }));
  await press(page, '오늘 시작');
  await finishDay(page);
  const next = () => page.locator('.entry', { hasText: '다음 학습' }).locator('dd').textContent();
  assert.equal(await next(), '새 대화 없음');
  await press(page, '자료 가져오기');
  await settled(page);
  await importFile(page, { ...(await pack(1)), id: 'zh.d.new-9', title: '買雨傘', source: { type: 'textbook', name: '시험 책', private: true } });
  await page.getByText('추가', { exact: true }).waitFor();
  await press(page, '홈으로');
  await settled(page);
  await press(page, '오늘 기록');
  await settled(page);
  assert.equal(await next(), '새 대화');
  assert.equal(await page.getByRole('button', { name: '자료 가져오기' }).count(), 0);
});

test('저장이 안 되면 알리고, 다시 저장하면 이어진다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await firstRun(page);
  const block = (name) => page.evaluate((error) => {
    window.__put ??= IDBObjectStore.prototype.put;
    window.__refused ??= 0;
    IDBObjectStore.prototype.put = error ? function put() { window.__refused++; throw new DOMException('', error); } : window.__put;
  }, name);
  await block('QuotaExceededError');
  await press(page, '오늘 시작');
  await page.getByRole('alert').getByText('저장 공간 부족').waitFor();
  const before = await page.evaluate(() => window.__refused);
  await step(page);
  assert.equal(await where(page), 'questions', '화면은 이어진다');
  // 화면은 저장보다 먼저 넘어간다. 이 저장도 막힌 뒤에 푼다: 줄을 서 있을 때 풀면 그 저장이 앞의 것까지 넣고 알림이 스스로 사라진다(느린 저장소)
  await page.waitForFunction((n) => window.__refused > n, before);
  await block(null);
  await press(page, '다시 저장');
  await page.getByRole('alert').waitFor({ state: 'detached' });
  page = await reopen(phone, page);
  await press(page, '이어 하기');
  assert.equal(await where(page), 'questions');
});

test('다른 창에서 먼저 저장하면 그 기록으로 갱신한다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  const other = await phone.open();
  await press(other, '오늘 시작');
  await step(other);
  await other.locator('.question').waitFor();
  await press(page, '오늘 시작');
  await page.getByRole('alert').getByText('다른 창에서 먼저 저장').waitFor();
  await press(page, '확인');
  await press(page, '이어 하기');
  assert.equal(await where(page), 'questions');
  assert.equal((await rowsIn(page, 'days')).length, 1);
});

test('저장소를 열 수 없으면 빈 화면이 아니라 다시 시도가 나온다', LIMIT, async () => {
  const phone = await kit.phone();
  await phone.context.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function blocked(...args) { if (window.__open) return open.apply(this, args); throw new DOMException('', 'InvalidStateError'); };
  });
  const page = await phone.open();
  await page.getByText('저장소 응답 없음').waitFor();
  await page.evaluate(() => { window.__open = true; });
  await press(page, '다시 시도');
  await page.getByRole('button', { name: '시작', exact: true }).waitFor();
});

/** 그림도 질문도 없는 대화 n편: 내장 대화의 줄을 빌려 이름만 바꾼다 */
async function book(n) {
  const from = await pack(2);
  const { scene: _, questions: __, ...rest } = from;
  return { format: 'cems-bundle-1', packs: Array.from({ length: n }, (___, i) => ({ ...rest, id: `zh.d.book-${i + 1}`, order: i - 20, title: i === 0 ? '龘先生' : `${rest.title}${i + 1}`, source: { type: 'textbook', name: `연습책 1권 ${i + 1}과`, private: false } })) };
}

test('대화를 많이 넣으면 권마다 모아 보이고, 새 글자의 글꼴을 받아 둔다. 통신이 없으면 알리고 다시 받는다', LIMIT, async () => {
  const phone = await kit.phone();
  const page = await phone.open();
  await firstRun(page);
  await press(page, '설정');
  await settled(page);
  await waitForOffline(page);
  kit.site.online = false;
  await importFile(page, await book(8));
  const report = page.locator('.set-report');
  await report.getByText('추가 8편').waitFor();
  assert.deepEqual([await report.locator('.packs li').count(), await report.locator('.packs-error').textContent()], [1, '1~8과']);
  await report.getByText('통신 없음').waitFor();
  await audit(page, '넣은 대화');
  kit.site.online = true;
  const asked = kit.site.requests.length;
  await press(page, '다시 받기');
  await report.getByText('저장').waitFor();
  assert.ok(kit.site.requests.slice(asked).some((r) => r.includes('/fonts/')));
  phone.errors.length = 0; // 일부러 끊은 글꼴 요청
});

test('그림 없는 대화의 홈은 종이 한 장이다. 듣기 전에는 줄의 길이만, 한 날 후에는 글이 보인다', LIMIT, async () => {
  const phone = await kit.phone();
  let page = await phone.open();
  await firstRun(page);
  await press(page, '설정');
  await settled(page);
  await importFile(page, await book(2));
  await page.locator('.set-report').getByText('저장').waitFor();
  await press(page, '홈으로');
  await settled(page);
  const sheetText = () => page.locator('.page').innerText();
  assert.match(await sheetText(), /연습책 1권 1과/);
  assert.equal(await page.locator('.page-body span').count(), 0, '듣기 전에 글을 보이지 않는다');
  assert.ok(await page.locator('.page-body i').count() > 4);
  await audit(page, '그림 없는 대화의 홈');
  await press(page, '오늘 시작');
  await finishDay(page, { look: lookAll });
  await press(page, '닫기');
  assert.ok(await page.locator('.page-body span').count() > 4);
  await setTime(phone, '2026-12-25T09:00');
  page = await reopen(phone, page);
  await page.locator('.home-date').waitFor();
  assert.match(await page.locator('.page-top').innerText(), /2일째/);
  assert.ok(await page.locator('.page-body span').count() > 4);
});

test('지우기: 백업을 저장해야 지울 수 있고, 남는 것을 먼저 말하고, 고른 것만 지운다. 그 백업으로 되돌아간다', { timeout: 90_000 }, async () => {
  const phone = await kit.phone({ acceptDownloads: true });
  const page = await phone.open();
  await restore(page, await history({ days: 3 }));
  const before = await everything(page);
  await press(page, '설정');
  // 단어와 기록의 표
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^표로 내보내기/ }).tap()]);
  const rows = (await readFile(await csv.path(), 'utf8')).trim().split('\n');
  assert.match(csv.suggestedFilename(), /\.csv$/);
  assert.match(rows[0], /lemma.*due/);
  assert.ok(rows.length > 5);
  await page.getByText(/내보냄/).first().waitFor();
  await page.getByRole('button', { name: /^지우기/ }).tap();
  await settled(page);
  await audit(page, '지우기');
  await page.getByRole('radio', { name: /^학습 기록/ }).tap();
  assert.equal(await page.getByRole('button', { name: '학습 기록 지우기' }).count(), 0, '백업 전에는 지울 수 없다');
  const save = () => Promise.all([page.waitForEvent('download'), press(page, '백업 저장')]).then(([d]) => d);
  const text = await readFile(await (await save()).path());
  // 다른 것으로 바꾸면 다시 백업부터
  await page.getByRole('button', { name: '학습 기록 지우기' }).waitFor();
  await page.getByRole('radio', { name: /^글/ }).tap();
  await page.getByRole('button', { name: '백업 저장' }).waitFor();
  await page.getByRole('radio', { name: /^학습 기록/ }).tap();
  await press(page, '학습 기록 지우기');
  const ask = page.getByRole('alertdialog');
  assert.match(await ask.innerText(), /지움: 카드[\s\S]*남음: 단어 자료/);
  await audit(page, '지우기의 확인');
  await ask.getByRole('button', { name: '취소' }).tap();
  assert.deepEqual(await everything(page), before);
  await press(page, '학습 기록 지우기');
  await ask.getByRole('button', { name: '지우기' }).tap();
  await page.getByRole('status').getByText('학습 기록 지움').waitFor();
  assert.deepEqual([await rowsIn(page, 'cards'), await rowsIn(page, 'log')], [[], []]);
  await press(page, '설정으로');
  await restoreFile(page, text);
  await page.getByText(/복원 완료/).first().waitFor();
  assert.deepEqual(await everything(page), before);
});
