import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { kaiCharacters, readSlices, slicesFor } from '../../tools/fontSlices.ts';
import { shownCode, unseenTexts } from '../../tools/serviceWorker.ts';

const css = `
@font-face{font-family:K;src:url(../fonts/a.woff2)format("woff2");unicode-range:U+4e00,U+4e8c-4e94}
@font-face{font-family:K;src:url("../fonts/b.woff2") format("woff2");unicode-range:U+30??;font-weight:700}
@font-face{font-family:X;src:local("x")}`;

test('조각마다 파일과 글자 범위를 읽는다', () => {
  assert.deepEqual(readSlices(css), [
    { url: '../fonts/a.woff2', ranges: [[0x4e00, 0x4e00], [0x4e8c, 0x4e94]] },
    { url: '../fonts/b.woff2', ranges: [[0x3000, 0x30ff]] },
  ]);
});

test('쓰인 글자가 든 조각만 남긴다', () => {
  const slices = readSlices(css);
  assert.deepEqual(slicesFor('一', slices), ['../fonts/a.woff2']);
  assert.deepEqual(slicesFor('五。', slices), ['../fonts/a.woff2', '../fonts/b.woff2']);
  assert.deepEqual(slicesFor('六', slices), []);
});

test('한자와 문장 부호를 모으고 한글은 모으지 않는다', () => {
  const found = kaiCharacters('const a = "我要一杯。？", b = "큰 컵", c = "\\u8c37\\u{20b9f}"');
  for (const c of '我要一杯。？谷𠮟0A') assert.ok(found.has(c), c);
  assert.ok(!found.has('큰'));
});

test('화면에 나오지 않는 표는 표시한 사이의 이어진 글자만 뺀다. 같은 글자가 다른 곳에 있으면 센다', () => {
  const table = '们这个说时国会来为学么对';
  const source = `const word = '這個國';\n  // glyphs: off 간체의 표\n  // 后는 번체에도 있다\n  const S = '${table}';\n  // glyphs: on\nconst other = '说';`;
  const hidden = unseenTexts(source);
  assert.deepEqual(hidden, [table]);
  const bundled = `var a="這個國",b="${table}",c="说",d=/[\\u3400-\\u9fff]/,f=RegExp("^[\\\\u3400-\\\\u9fff]+"),e="\\u8c37";`;
  const found = kaiCharacters(shownCode(bundled, hidden));
  assert.deepEqual(['這', '個', '國', '说', '谷', '们', '学', '\u3400', '\u9fff'].map((c) => found.has(c)), [true, true, true, true, true, false, false, false, false]);
  assert.deepEqual(unseenTexts(`const a = '${table}';\n/** 줄 가운데의 // glyphs: off는 표시가 아니다 */`), []);
  // 끝 표시가 없거나, 짧은 글자들(화면의 글자까지 지운다)이거나, 표가 없으면 알린다
  assert.throws(() => unseenTexts(`// glyphs: off\nconst S = '${table}';`), /glyphs: on/);
  assert.throws(() => unseenTexts("// glyphs: off\nconst M = { 们: '們', 这: '這' };\n// glyphs: on"), /이어진/);
  assert.throws(() => unseenTexts('// glyphs: off\nconst M = 1;\n// glyphs: on'), /이어진/);
});

test('실제 글꼴 자료에서 예시 대화의 글자가 모두 조각에 들어 있다', async () => {
  const file = createRequire(import.meta.url).resolve('@fontsource/lxgw-wenkai-tc/400.css');
  const slices = readSlices(await readFile(file, 'utf8'));
  assert.ok(slices.length > 100);
  for (const c of '你好，請問要喝什麼？我一杯珍珠奶茶。大還是小謝多少錢六十塊') assert.ok(slicesFor(c, slices).length > 0, c);
});
