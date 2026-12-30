// 지금 보이는 화면의 점검: 문구 규칙, 누르는 영역, 이름, 대비, 넘침.
import assert from 'node:assert/strict';

/** 설명 문장, 느낌표와 긴 줄표, 그림 글자, 쓰지 않는 말, 문장의 마침표. 배우는 글자(data-learn)는 대상이 아니다 */
export const COPY_RULES = [
  [/니다|세요|십시오|[어아예에]요|까요|네요|하자/, '설명 문장'],
  [/[!！—–]/, '느낌표나 긴 줄표'],
  [/\p{Extended_Pictographic}/u, '그림 글자'],
  [/고르[다는세기]|고른|골라|골랐|끝나|끝난|끝내|끝낸|바로|꼭|따로|보통/, '쓰지 않는 말'],
  [/[가-힣]\.($|\s)/, '마침표'],
];
/** 이름으로 쓴 '보통'(설정의 간단·보통·모두, 빈도의 단계), '고르기'(연습의 종류), 설정의 '바로 보기'는 문장 속의 말이 아니다 */
const NAMES = /^보통( [\d,]+)?( 뺌)?$|^((뜻|단어|빈칸|듣고) )?고르기( (·|맞힘|연습|\d).*)?$|^새 단어 뜻 바로 보기$/;
export const copyFaults = (text) => COPY_RULES.filter(([rule]) => rule.test(text) && !NAMES.test(text)).map(([, name]) => `${name}: ${text}`);

const look = () => {
  const faults = [];
  const say = (what, el) => faults.push(`${what}: ${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(' ').filter((c) => !/^x[0-9a-z]+$/.test(c)).join('.')} "${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30)}"`);
  const modal = [...document.querySelectorAll('dialog[open]')].at(-1); // 시트 위에 시트가 열릴 수 있다
  const root = modal ?? document.body;
  const W = document.documentElement.clientWidth;
  const H = document.documentElement.clientHeight;
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[inert]');
  const isHiddenText = (el) => Boolean(el.closest('.vh')) || getComputedStyle(el).clipPath === 'inset(50%)';

  // 글자와 읽히는 이름
  const texts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement;
    const text = walker.currentNode.data.trim();
    if (text && el && !el.closest('script,style,[data-learn]') && shown(el)) texts.push(text);
  }
  for (const el of root.querySelectorAll('[aria-label],[placeholder],[title]')) {
    if (el.closest('[data-learn]') || !shown(el)) continue;
    for (const name of ['aria-label', 'placeholder', 'title']) if (el.getAttribute(name)) texts.push(el.getAttribute(name));
  }

  // 누르는 것
  for (const el of root.querySelectorAll('button,a[href],input,textarea,[role="button"],[role="radio"]')) {
    if (!shown(el) || el.closest('.vh') || el.disabled) continue;
    const name = el.getAttribute('aria-label') ?? el.labels?.[0]?.textContent ?? el.textContent;
    if (!name.trim()) say('이름 없음', el);
    if (el.matches('input,textarea') && parseFloat(getComputedStyle(el).fontSize) < 16) say('16px보다 작은 입력 칸은 아이폰이 화면을 키움', el);
    const box = (el.closest('.astryx-text-input,.astryx-text-area,.astryx-selectable-card') ?? el).getBoundingClientRect();
    if (!box.width) continue;
    // 읽는 글 속의 표현은 글자의 일부다. 누름은 글 전체가 받고 글자에서 16px 떨어져도 그 단어로 본다.
    if (el.matches('.passage .mark')) continue;
    // 가운데에서 21px 떨어진 네 곳이 같은 단추에 닿으면 44px이다. 가려진 곳은 보지 않는다.
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (x < 22 || x > W - 22 || y < 22 || y > H - 22) continue;
    const at = document.elementFromPoint(x, y);
    if (!at || !(el.contains(at) || at.contains(el))) continue;
    for (const [dx, dy] of [[21, 0], [-21, 0], [0, 21], [0, -21]]) {
      const hit = document.elementFromPoint(x + dx, y + dy);
      // 붙어 있는 아래 단추에 반쯤 가려진 것은 밀면 드러난다
      if (hit?.closest('.sheet-foot') && !el.closest('.sheet-foot')) continue;
      const outside = Math.abs(dx) > box.width / 2 + 0.5 || Math.abs(dy) > box.height / 2 + 0.5;
      if (outside && !(hit && (el.contains(hit) || hit.contains(el)) && hit !== root && !hit.matches('.frame-body,.frame-main,.words,.word-box,ul,li,div'))) { say(`44px보다 작음 ${Math.round(box.width)}x${Math.round(box.height)}`, el); break; }
    }
  }

  // 대비: 바탕색이 정해진 가장 가까운 상자와 견준다. 그림 위의 글자는 상자가 없으므로 이름표 등 제 바탕을 갖는다.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const rgba = (color) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  const over = ([r, g, b, a], [R, G, B]) => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1];
  const light = (c) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const backOf = (el) => {
    const layers = [];
    for (let at = el; at; at = at.parentElement) {
      const css = getComputedStyle(at);
      const c = rgba(css.backgroundColor);
      if (css.backgroundImage !== 'none' && c[3] < 1) return null;
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reduceRight((under, c) => over(c, under), [255, 255, 255, 1]);
  };
  const seen = new Set();
  const again = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (again.nextNode()) {
    const el = again.currentNode.parentElement;
    if (!again.currentNode.data.trim() || !el || seen.has(el) || el.closest('svg,script,style,.chunk-wait') || !shown(el) || isHiddenText(el)) continue;
    if (el.closest('[aria-disabled="true"],:disabled')) continue;
    seen.add(el);
    const css = getComputedStyle(el);
    const back = backOf(el);
    if (!back) continue;
    let opacity = 1;
    for (let at = el; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
    const c = rgba(css.color);
    const front = over([c[0], c[1], c[2], c[3] * opacity], back);
    const [hi, lo] = [light(front.slice(0, 3)), light(back.slice(0, 3))].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const px = parseFloat(css.fontSize);
    const need = px >= 24 || (px >= 18.6 && Number(css.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < need - 0.01) say(`대비 ${ratio.toFixed(2)}`, el);
  }

  // 옆으로 넘침과 잘린 글자
  if (document.documentElement.scrollWidth > W) faults.push(`옆으로 넘침 ${document.documentElement.scrollWidth - W}`);
  // 화면의 가운데와 시트는 제 안에서 스크롤되므로 문서의 너비로는 드러나지 않는다
  for (const el of root.querySelectorAll('.frame-main, .frame-foot, .topbar, .sheet, .slip')) {
    if (shown(el) && el.scrollWidth > el.clientWidth) say(`안에서 옆으로 넘침 ${el.scrollWidth - el.clientWidth}`, el);
  }
  for (const el of root.querySelectorAll('button, h1, h2, h3, p, dt, dd, li')) {
    if (!shown(el) || el.closest('.vh,.nb-quick')) continue;
    const css = getComputedStyle(el);
    if (css.overflowX !== 'visible' && css.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1) say('글자 잘림', el);
    const box = el.getBoundingClientRect();
    if (box.width && box.right > W + 1 && !el.closest('.scene,.shelf,.merge-cards')) say(`화면 밖 ${Math.round(box.right - W)}`, el);
  }
  // 화면의 너비에 드는 단어와 단추의 이름이 좁은 칸 때문에 가운데에서 끊긴 것
  const learned = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (learned.nextNode()) {
    const node = learned.currentNode;
    if (!node.parentElement?.closest('[data-learn], button') || !shown(node.parentElement) || isHiddenText(node.parentElement)) continue;
    // 단추의 이름은 우리말도 빈칸에서만 줄을 바꾼다
    const words = node.parentElement.closest('button') && !node.parentElement.closest('[data-learn]') ? /[^\s]{2,}/gu : /(?<=^|\s)[^\s\p{L}]*\p{Script=Latin}{2,}[^\s\p{L}]*(?=\s|$)/gu;
    for (const word of node.data.matchAll(words)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const parts = [...range.getClientRects()].filter((r) => r.width > 0);
      if (parts.length > 1 && parts.at(-1).top - parts[0].top > 4 && parts.reduce((n, r) => n + r.width, 0) < W * 0.72) say(`단어가 끊김 ${word[0]}`, node.parentElement);
    }
  }
  // 단추의 이름은 줄임표로도 잘리지 않는다. 표현장의 줄은 배우는 글자를 한 줄로 줄이므로 뺀다.
  for (const el of root.querySelectorAll('button *')) {
    // 기다리는 단추는 이름을 감추고 도는 그림만 보인다
    if (!shown(el) || el.closest('.vh,svg,.nb-row,[aria-busy="true"]') || isHiddenText(el)) continue;
    if (getComputedStyle(el).overflowX !== 'visible' && el.scrollWidth > el.clientWidth && ![...el.children].some((c) => c.scrollWidth > c.clientWidth)) say('단추 글자 잘림', el.closest('button'));
  }
  return { texts: [...new Set(texts)], faults: [...new Set(faults)] };
};

/** 화면 하나를 점검한다. 문제가 있으면 무엇인지 모두 알린다 */
export async function audit(page, name) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity));
  const { texts, faults } = await page.evaluate(look);
  assert.deepEqual([...faults, ...texts.flatMap(copyFaults)], [], name);
  return texts;
}
