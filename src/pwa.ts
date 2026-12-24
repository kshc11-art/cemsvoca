// 서비스 워커 등록과 새 버전 적용, 새 자료에 필요한 글꼴 조각.
import { kaiCharacters, readSlices, slicesFor } from '../tools/fontSlices.ts';

let allowed = true;
let ready = false;

function reloadIfReady() {
  if (!allowed || !ready) return;
  ready = false;
  location.reload();
}

/** 새 판을 받으면 화면을 다시 연다. 학습 중에는 false로 미루고, 홈으로 돌아오면 true로 푼다. */
export function allowReload(value: boolean) {
  allowed = value;
  reloadIfReady();
}

export async function startOffline() {
  const { serviceWorker } = navigator;
  if (!serviceWorker) return;

  let controlled = Boolean(serviceWorker.controller);
  serviceWorker.addEventListener('controllerchange', () => {
    ready = controlled; // 첫 설치는 새 판이 아니다.
    controlled = true;
    reloadIfReady();
  });

  try {
    const registration = await serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    // 홈 화면 앱은 며칠씩 닫히지 않는다. 다시 보일 때마다 새 판을 확인한다.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {});
    });
  } catch {
    // 저장이 막힌 창에서는 통신이 있을 때만 쓴다.
  }
}

// ── 중국어 글꼴 조각 ──

/** 굵기마다 쓰일 글자 */
export type Glyphs = { 400: string; 700: string };

/**
 * 새로 들어온 자료의 글자에 필요한 글꼴 조각을 미리 받는다. 받은 조각은 서비스 워커가 저장해 통신이 없을 때도 쓴다.
 * 글꼴로 읽어 들이지는 않는다(자료실 하나에 200조각). 돌려주는 값은 받지 못한 조각의 수
 */
export async function fetchGlyphs(needs: Glyphs): Promise<number> {
  const urls = new Set<string>();
  // 굵기마다 한 번만 센다. 조각마다(230개) 다시 세면 실제 자료에서 화면이 1초 넘게 멈춘다
  const kai = { 400: kaiCharacters(needs[400]), 700: kaiCharacters(needs[700]) };
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const weight = rule.style.getPropertyValue('font-weight') === '700' ? 700 : 400;
      const slices = readSlices(`@font-face{src:${rule.style.getPropertyValue('src')};unicode-range:${rule.style.getPropertyValue('unicode-range')};}`);
      for (const url of slicesFor(kai[weight], slices)) urls.add(new URL(url, sheet.href ?? location.href).href);
    }
  }
  const list = [...urls];
  let missing = 0;
  // 한 번에 여섯씩
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let url = list.pop(); url; url = list.pop()) missing += await fetch(url).then((r) => (r.ok ? 0 : 1), () => 1);
  }));
  return missing;
}
