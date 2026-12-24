import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { kaiCharacters, readSlices, slicesFor } from '../../tools/fontSlices.ts';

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

test('실제 글꼴 자료에서 예시 대화의 글자가 모두 조각에 들어 있다', async () => {
  const file = createRequire(import.meta.url).resolve('@fontsource/lxgw-wenkai-tc/400.css');
  const slices = readSlices(await readFile(file, 'utf8'));
  assert.ok(slices.length > 100);
  for (const c of '你好，請問要喝什麼？我一杯珍珠奶茶。大還是小謝多少錢六十塊') assert.ok(slicesFor(c, slices).length > 0, c);
});
