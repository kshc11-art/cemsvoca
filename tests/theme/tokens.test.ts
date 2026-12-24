import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setStatusBar } from '../../src/theme/statusBar.ts';
import { colors } from '../../src/theme/tokens.ts';

type Name = keyof typeof colors;

const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

const TEXT: [Name, Name][] = [
  ['ink', 'page'], ['ink', 'paper'], ['ink', 'greenPale'], ['ink', 'missedPale'],
  ['inkSoft', 'page'], ['inkSoft', 'paper'], ['inkSoft', 'greenPale'], ['inkSoft', 'missedPale'],
  ['green', 'page'], ['green', 'paper'], ['green', 'greenPale'], ['onGreen', 'green'], ['onGreenPale', 'greenPale'],
  ['missed', 'page'], ['missed', 'paper'], ['missed', 'missedPale'], ['onMissed', 'missed'],
  ['tagInk', 'tag'], ['tagInkSoft', 'tag'], ['sceneInk', 'tag'], ['sceneInk', 'onScene'], ['ink', 'segment'],
  ['onScene', 'scene'], ['onScene', 'sceneDeep'], ['onSceneSoft', 'scene'], ['onSceneSoft', 'sceneDeep'],
];

for (const [index, scheme] of ['밝은', '어두운'].entries()) {
  test(`글자 대비 4.5:1 이상, 누르는 것의 테두리 3:1 이상(${scheme} 화면)`, () => {
    const at = (name: Name) => colors[name][index] ?? '';
    for (const [text, ground] of TEXT) assert.ok(contrast(at(text), at(ground)) >= 4.5, `${text} / ${ground}: ${contrast(at(text), at(ground)).toFixed(2)}`);
    for (const ground of ['page', 'paper'] as const) assert.ok(contrast(at('control'), at(ground)) >= 3, `control / ${ground}`);
  });
}

test('첫 화면과 설치 정보의 색은 바탕색과 같다', async () => {
  const html = await readFile(new URL('../../src/index.html', import.meta.url), 'utf8');
  assert.deepEqual([...html.matchAll(/name="theme-color" content="([^"]+)"/g)].map((m) => m[1]), colors.page);
  const manifest = JSON.parse(await readFile(new URL('../../src/public/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.deepEqual([manifest.background_color, manifest.theme_color], [colors.page[0], colors.page[0]]);
});

test('상태 표시줄은 화면의 바탕을 따른다', () => {
  const metas = [{ media: '(prefers-color-scheme: light)', content: '' }, { media: '(prefers-color-scheme: dark)', content: '' }];
  Object.defineProperty(globalThis, 'document', { value: { querySelectorAll: () => metas }, configurable: true });
  setStatusBar('scene');
  assert.deepEqual(metas.map((m) => m.content), colors.scene);
  setStatusBar('page');
  assert.deepEqual(metas.map((m) => m.content), colors.page);
});
