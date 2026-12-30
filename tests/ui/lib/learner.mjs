// 화면을 실제로 눌러 하루를 하는 사람. tests/ui/*.mjs가 함께 쓴다.
const button = (page, name, exact = true) => page.getByRole('button', { name, exact });
/** 화면이 바뀌고 단추를 누를 수 있게 된 때 */
export const settled = (page) => page.locator('.frame:not([data-resting])').waitFor();
export const press = (page, name, exact) => button(page, name, exact).tap();

/** 지금 보이는 화면의 이름 */
export async function where(page) {
  const names = {
    first: button(page, '시작'), home: page.locator('.home-date'), done: page.getByRole('heading', { name: '오늘 완료' }).and(page.locator('h1')),
    read: page.locator('.frame-read'), chunk: page.locator('.frame-chunk'), front: button(page, '답 보기').or(page.locator('.frame-new').getByRole('button', { name: '뜻 보기' })), sorted: page.locator('.new-n'), listen: page.locator('.frame-listen'), questions: page.locator('.question'), lines: page.locator('.turn-now'), shadow: page.locator('.hero-line'),
    tones: page.locator('.tone-keys'), review: page.locator('.pick'), judge: page.locator('.results, .grades'),
  };
  await page.locator(['.home-date', '.receipt', '.tone-keys', '.frame-foot button', '.frame-read', '.empty'].join(',')).first().waitFor();
  for (const [name, locator] of Object.entries(names)) if (await locator.first().isVisible()) return name;
  return 'other';
}

/** 앞면의 단추: 복습은 [답 보기], 새 단어는 [뜻 보기] */
export const openFront = (page) => button(page, '답 보기').or(page.locator('.frame-new').getByRole('button', { name: '뜻 보기' })).tap();

/** 복습의 답 화면에서 답한다. n: 등급(1 몰랐음, 2 어려움, 3 알았음, 4 쉬움). 말이 여럿이면 모두 그 등급이다 */
export async function answer(page, n = 3) {
  const one = page.locator('.grade');
  if (await one.count()) return ((await one.count()) >= n ? page.locator(`.grade[data-grade="${n}"]`) : one.last()).tap();
  if (n < 3) for (const row of await page.locator('.due-main').all()) for (let i = 0; i < n; i++) await row.tap();
  await press(page, '다음');
}

/** 답 화면에 적힌, 그 답(기본은 도움 없이 맞힘. 다시 들었으면 어려움)으로 다음에 묻는 날. 말이 여럿이면 첫째의 것 */
export async function dateOf(page, n = 3) {
  const one = page.locator('.grade');
  const text = await (await one.count() ? ((await one.count()) >= n ? one.nth(n - 1) : one.last()) : page.locator('.due-day').first()).textContent();
  return text.match(/(내일|보류|[\d.]+\.)$/)?.[1] ?? null;
}

export async function firstRun(page, minutes = 20) {
  await page.getByRole('radio', { name: `${minutes}분` }).tap();
  await press(page, '시작');
  await button(page, '오늘 시작').waitFor();
  await settled(page);
}

/**
 * 지금 화면에서 한 번 앞으로 간다. 누른 화면의 이름을 돌려준다.
 * plan.look(page): 줄 보기에서 조각을 누름. plan.wrong: 질문을 틀림. plan.judge: 0이면 판정이 있는 화면마다 몰랐음. plan.read(page): 글을 다 읽기 전에 누름.
 */
export async function step(page, plan = {}) {
  await settled(page);
  const at = await where(page);
  switch (at) {
    case 'front': await openFront(page); return at;
    // 새 단어를 다 본 결과: 다음 부분으로. 새로 배운 것이 있으면 그 아래에 플래시카드가 있다
    case 'sorted': await page.locator('.frame-foot button').first().tap(); return at;
    case 'review': await answer(page, plan.judge === 0 ? 1 : 3); return at;
    case 'judge': await (await page.locator('.grades').count() ? answer(page, plan.judge === 0 ? 1 : 3) : page.locator('.results-row button').nth(plan.judge ?? -1).tap()); return at;
    case 'listen': await page.locator('.frame-foot button').filter({ hasNotText: /듣기|멈춤|느리게/ }).or(button(page, '이어 따라 말하기')).first().tap(); return at;
    case 'questions': {
      const answers = { '손님이 주문한 것은 무엇입니까?': 1, '값은 얼마입니까?': 0, '점원이 손님에게 정해 달라고 한 것은 무엇입니까?': 2 };
      const text = await page.locator('.question').textContent();
      const right = answers[text] ?? 0;
      await page.locator('.option').nth(plan.wrong ? (right + 1) % 3 : right).tap();
      await page.locator('.frame-foot button').tap();
      return at;
    }
    case 'lines': await plan.look?.(page); await page.locator('.foot-pair button').last().tap(); return at;
    case 'shadow': case 'chunk': await page.locator('.foot-pair button').last().tap(); return at;
    // 대화를 한 날의 끝의 성조: 건너뛴다
    case 'tones': await press(page, '건너뛰기'); return at;
    case 'read': await plan.read?.(page); await press(page, '다 읽음'); return at;
    default: return at;
  }
}

/** 조각을 하나씩 모두 눌러 쪽지를 열고 닫는다(쪽지가 다음 줄의 글을 가린다). 표현을 열면 조각이 묶여 수가 줄어든다 */
export async function lookAll(page) {
  const words = page.locator('.turn-now button.word');
  for (let i = 0; i < await words.count(); i++) {
    await words.nth(i).tap();
    await page.locator('.slip').getByRole('button', { name: '닫기' }).tap();
    await page.locator('.slip').waitFor({ state: 'detached' });
  }
}

/** 하루를 완료 화면까지. 지나온 화면의 이름들을 돌려준다. plan.tones 'stop': 끝의 성조에서 멈춘다 */
export async function finishDay(page, plan = {}) {
  const seen = [];
  for (let i = 0; i < 200; i++) {
    const at = await where(page);
    if (at === 'done' || (at === 'tones' && plan.tones === 'stop')) return seen;
    const mark = await page.locator('.frame-body').evaluate((el) => (el.dataset.t = String(Math.random())));
    const shown = await page.locator('.frame-body').innerHTML();
    seen.push(await step(page, plan));
    // 화면이 바뀌거나, 같은 화면에서 답이 열리거나(복습), 다음 부분이 나올 때까지(끊어 읽기) 기다린다.
    await page.waitForFunction(([t, was, old]) => document.querySelector('.frame-body')?.dataset.t !== t || (was === 'front' && document.querySelector('.spoken[data-open], .frame-new .paper[data-more]'))
      || (was === 'chunk' && document.querySelector('.frame-body').innerHTML !== old), [mark, at, shown]);
  }
  throw new Error(`완료에 이르지 못함: ${seen.slice(-5)}`);
}
