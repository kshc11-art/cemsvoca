// 며칠 학습한 기록을 엔진과 저장소로 만들어 백업 파일로 준다. 화면 시험은 이 파일을 '백업 복원'으로 넣고 시작한다.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { studyDay } from '../../../src/engine/index.ts';
import { beginner, rng, runDay, TZ, world } from '../../engine/helpers.ts';
import { newDevice, openApp } from '../../store/device.ts';
import { builtinPacks } from '../../../src/content/index.ts';
import { ROOT } from './harness.mjs';

export { builtinPacks };
const version = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8')).version;
export const dayOf = (date) => studyDay({ ms: Date.parse(`${date}T12:00:00+09:00`), tz: TZ });

/**
 * @param o.days 학습한 날 수. 마지막 날이 o.until의 전날이다
 * @param o.miss 복습에서 '몰랐음'이 되는 비율
 * @param o.edit (snapshot) => void 저장하기 전에 고침
 */
export async function history({ days = 5, until = '2026-12-24', minutes = 20, miss = 0.25, packs = builtinPacks, edit, inOrder = false } = {}) {
  const w = world(structuredClone(packs), minutes);
  w.s.settings.levels = { 'zh-TW.dialogue': 1 };
  // 복습은 섞여 나오는 것이 기본이다(0.11.0). 첫 화면이 정해져 있어야 하는 시험만 급한 것부터
  if (inOrder) w.s.settings.prefs = { order: { review: 'urgent', practice: 'urgent', sentence: 'oldest' } };
  const seen = new Set();
  const random = rng(7);
  const base = beginner(seen);
  const learner = (step, d) => {
    if (step.kind === 'review') {
      const missed = step.screen.targets.filter(() => random() < miss).map((t) => t.item.id);
      return step.screen.dir === 'produce' ? { e: { type: 'produce', result: missed.length ? 'missed' : 'known' }, secs: 14 } : { e: { type: 'review', missed, replayed: random() < 0.2 }, secs: 12 };
    }
    if (step.kind === 'tryout') return { e: { type: 'tryout', result: random() < 0.6 ? 'ok' : 'stuck' }, secs: 25 };
    if (step.kind === 'role') return { e: { type: 'role', ok: random() < 0.7 }, secs: 12 };
    return base(step, d);
  };
  const last = dayOf(until);
  for (let day = last - days; day < last; day++) runDay(w, day, learner);
  edit?.(w.s, w);
  return backupOf(w);
}

export async function backupOf(w) {
  const app = openApp(newDevice(), { builtins: w.s.packs, app: version });
  await app.loadSnapshot();
  /** 자료실에서 올라왔거나 직접 넣은 단어. 대화의 것은 묶음 안에 있다 */
  const own = w.s.items.filter((it) => it.by);
  const none = { cards: [], removedCards: [], progress: [], day: null, log: [], flags: [], marks: [], settings: null };
  await app.saveChanges({ ...none, cards: w.s.cards, progress: w.s.progress, marks: w.s.marks, flags: w.s.flags, log: w.log, settings: w.s.settings, items: own, variants: w.s.variants.filter((v) => own.some((it) => it.id === v.item)) });
  for (const day of w.s.days) await app.saveChanges({ ...none, day });
  return (await app.exportBackup()).text;
}

/** 첫 화면을 지나 설정에서 백업을 복원하고 홈으로 돌아온다 */
export async function restore(page, text) {
  const start = page.getByRole('button', { name: '시작', exact: true });
  await start.or(page.locator('.home-date')).first().waitFor();
  if (await start.isVisible()) await start.tap();
  await page.getByRole('button', { name: '설정' }).tap();
  await restoreFile(page, text);
  await page.getByRole('status').getByText(/복원 완료/).waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '홈으로' }).tap();
  await page.locator('.home-date').waitFor();
}

export async function restoreFile(page, text, name = 'cems-backup.json') {
  await page.getByRole('button', { name: /백업 복원/ }).tap();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('alertdialog').getByRole('button', { name: '파일 선택' }).tap()]);
  await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
}
