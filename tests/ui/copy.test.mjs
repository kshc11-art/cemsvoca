// 소스에 적힌 문구 전체의 규칙. 화면에 잘 나오지 않는 오류 문구까지 본다. 그려진 화면은 tests/ui/look.mjs와 screens.mjs가 본다.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseAst } from 'vite';
import { copyFaults } from './lib/audit.mjs';

const SRC = new URL('../../src/', import.meta.url);
const files = [...readdirSync(new URL('ui/', SRC), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => `ui/${f}`), 'engine/util.ts', 'engine/view.ts', 'engine/checkPack.ts', 'engine/checkShape.ts', 'main.tsx'];

/** 파일에 있는 한글 문구: 문자열, 틀 문자열의 조각, JSX의 글 */
function phrases(file) {
  const out = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.type === 'Literal' && typeof node.value === 'string') out.push(node.value.trim());
    if (node.type === 'JSXText') out.push(node.value.trim());
    if (node.type === 'TemplateElement') out.push((node.value.cooked ?? node.value.raw).trim());
    // 던지는 오류의 글은 화면에 나오지 않는다.
    if (node.type === 'ThrowStatement') return;
    Object.values(node).forEach(visit);
  };
  visit(parseAst(readFileSync(new URL(file, SRC), 'utf8'), { lang: 'tsx' }, file).body);
  return out.filter((text) => /[가-힣]/.test(text));
}

test('소스의 문구는 규칙을 지킨다', () => {
  const all = files.flatMap((file) => phrases(file).map((text) => ({ file, text })));
  assert.ok(all.length > 150, `문구 ${all.length}개`);
  assert.deepEqual(all.flatMap(({ file, text }) => copyFaults(text).map((fault) => `${file} ${fault}`)), []);
});

test('규칙이 잡아야 할 것을 잡는다', () => {
  for (const text of ['몰랐던 표현을 누릅니다', '파일을 고르세요', '저장 완료!', '바로 시작', '복습 — 대화', '저장됨.', '완료 🎉']) assert.notDeepEqual(copyFaults(text), [], text);
  for (const text of ['몰랐던 표현 선택', '12.24. 다시 확인', '1.7.', '기한 그대로']) assert.deepEqual(copyFaults(text), [], text);
});
