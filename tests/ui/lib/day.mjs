// 시험 파일마다 되풀이되는 준비: 서버와 브라우저, 전화기 한 대, 오류와 바깥 요청 확인.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach } from 'node:test';
import { launch, openPhone, setMicrophone, setTime, setVoice, startSite } from './harness.mjs';

export const LIMIT = { timeout: 60_000 };
export const SE = { viewport: { width: 375, height: 812 }, screen: { width: 375, height: 812 } };

/** use().phone(): 정해진 날의 새 전화기. 시험이 끝나면 화면 오류와 바깥으로 나간 요청이 없는지 본다 */
export function use() {
  const kit = { site: null, browser: null, phones: [] };
  before(async () => { kit.browser = await launch(); });
  after(async () => { await kit.browser?.close(); });
  beforeEach(async () => { kit.site = await startSite(); kit.phones = []; });
  afterEach(async () => {
    const seen = kit.phones.map((p) => ({ errors: p.errors, external: p.external }));
    for (const p of kit.phones) await p.close();
    await kit.site.close();
    for (const { errors, external } of seen) assert.deepEqual({ errors, external }, { errors: [], external: [] });
  });
  kit.phone = async ({ time = '2026-12-24T09:00', voice = 'ok', voiceMs, mic = 'ok', ...options } = {}) => {
    const phone = await openPhone(kit.browser, kit.site, { ...SE, ...options });
    kit.phones.push(phone);
    phone.context.on('page', (page) => page.on('filechooser', () => {})); // 파일 선택을 처음부터 받아 둔다. 누를 때 켜면 늦을 수 있다.
    await setVoice(phone, voice, voiceMs);
    await setMicrophone(phone, mic);
    await setTime(phone, time);
    return phone;
  };
  return kit;
}

/** 앱을 닫고 다시 연다. 저장소는 그대로다 */
export async function reopen(phone, page) {
  await page.waitForTimeout(60); // 마지막 저장이 끝날 틈
  await page.close();
  return phone.open();
}

/** 앱이 뒤로 갔다가 다시 보임 */
export const wake = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
