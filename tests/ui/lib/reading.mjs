// 읽기의 시험이 함께 쓰는 글과 손짓. 글은 모두 이 시험을 위해 지은 것이다.
import { settled, press, where } from './learner.mjs';
import { closeSheet, sheet } from './notebook.mjs';
import { openDecks } from './library.mjs';

const PARAS = [
  'The ferry had been out of service since March, and most people in the village gave up waiting for it. They bought a second boat instead, a small grey one that smelled of diesel and oranges, and took turns at the wheel.',
  'Mira was the last to learn. She put it off for weeks because the engine scared her, and because her brother, who had crossed the bay every summer since he was nine, laughed whenever she held the fennick, the old mooring rope, as if it might bite.',
  'One quiet morning she went down to the harbour alone. The water was flat. She scraped the skerrils off the ladder, started the engine on the third try, and steered in a wide circle that brought her back to where she began, soaked and extremely pleased with herself.',
  'Nobody saw it. She told them anyway, and by evening the circle had become a crossing.',
];
/** fennick과 skerrils는 없는 말이다. taps: 화면의 위에서 아래까지 흩어진 단어 */
export const ARTICLE = { title: 'The Second Boat', text: ['The Second Boat', ...PARAS].join('\n\n'), taps: ['ferry', 'diesel', 'engine', 'mooring', 'harbour', 'circle', 'soaked', 'evening'] };
export const LONG = { title: 'A Longer Crossing', text: ['A Longer Crossing', ...PARAS, ...PARAS, ...PARAS.slice(1)].join('\n\n') };

/** 홈에서 글 하나를 넣고 홈으로 돌아온다 */
export async function addText(page, { title, text }) {
  await page.getByRole('button', { name: /^(읽을 글|영어 글 글 넣기)/ }).first().tap();
  await settled(page);
  await press(page, '글 넣기');
  await settled(page);
  await page.getByLabel('글', { exact: true }).fill(text);
  await page.getByText(/^[\d,]+단어/).waitFor();
  await press(page, '넣기');
  await page.locator('.texts').getByText(title).waitFor();
  await press(page, '홈으로');
  await settled(page);
}

/** 중국어 대화를 끄고 영어 읽기만 남긴다 */
export async function onlyReading(page) {
  await openDecks(page);
  await sheet(page).getByRole('switch', { name: '중국어 대화' }).tap();
  await closeSheet(page);
  await settled(page);
}

/** 글에서 그 단어의 자리(여러 줄에 걸치지 않는다). nth: 몇 번째 것 */
export const wordBox = (page, word, nth = 1) => page.evaluate(([w, n]) => {
  const all = document.createTreeWalker(document.querySelector('.passage'), NodeFilter.SHOW_TEXT);
  let left = n;
  while (all.nextNode()) {
    const node = all.currentNode;
    if (node.parentElement.closest('.slip')) continue;
    for (const hit of node.data.matchAll(new RegExp(`\\b${w}\\b`, 'g'))) {
      if (--left) continue;
      const r = document.createRange();
      r.setStart(node, hit.index);
      r.setEnd(node, hit.index + w.length);
      const { x, y, width, height } = r.getBoundingClientRect();
      return { x, y, width, height };
    }
  }
  return null;
}, [word, nth]);

export async function tapWord(page, word, { scroll = true, nth = 1 } = {}) {
  let box = await wordBox(page, word, nth);
  if (scroll && (box.y < 120 || box.y > 600)) {
    await page.locator('.frame-main').evaluate((m, by) => m.scrollBy(0, by), box.y - 300);
    box = await wordBox(page, word, nth);
  }
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** 읽기와 끊어 읽기를 지나 그 화면까지. ms: 읽은 시간을 이만큼으로 한다(performance.now를 앞으로 옮긴다) */
export async function readTo(page, goal, { ms } = {}) {
  for (let i = 0; i < 60; i++) {
    await settled(page);
    const at = await where(page);
    if (at === goal) return;
    if (at === 'read') {
      if (ms) await page.waitForTimeout(150); // 막 닫힌 쪽지 뒤에 시간이 다시 가기 시작할 틈
      if (ms) await page.evaluate((add) => { const real = Performance.prototype.now.bind(performance); performance.now = () => real() + add; }, ms);
      await press(page, '다 읽음');
      if (ms) await page.evaluate(() => { delete performance.now; }); // 옮긴 채로 두면 대화 상자의 움직임이 멈춘다
    } else if (at === 'chunk') await page.locator('.foot-pair button').last().tap();
    else throw new Error(`읽기가 아닌 화면: ${at}`);
    await page.waitForTimeout(40);
  }
  throw new Error(`${goal}에 이르지 못함`);
}
