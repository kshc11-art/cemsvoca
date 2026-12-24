import test from 'node:test';
import assert from 'node:assert/strict';
import { enForms, findForm, frameOf, libId, libKey, matchTags, senseIn, tagsOf, tonelessRead, usableExample } from '../../src/engine/libkeys.ts';

test('열쇠: 영어는 소문자와 공백 하나, 중국어는 글자 그대로, 끝의 뜻 번호는 뗀다', () => {
  assert.equal(libKey('en', '  Give  Up '), 'give up');
  assert.equal(libKey('en', 'bank2'), 'bank');
  assert.equal(libKey('zh-TW', ' 行¹ '), '行');
  assert.equal(libKey('zh-TW', '還 是'), '還是');
  assert.deepEqual([senseIn('bank2'), senseIn('行¹'), senseIn('bank')], [2, 1, undefined]);
});

test('ID: 구동사와 숙어 시트의 같은 표현은 같은 ID, 뜻 번호가 다르면 다른 ID', () => {
  assert.equal(libId('en', 'p', libKey('en', 'Give up'), 1), 'en:give up:up1');
  assert.equal(libId('en', 'p', libKey('en', 'give  up'), 1), 'en:give up:up1');
  assert.equal(libId('en', 'w', 'bank', 2), 'en:bank:uw2');
  assert.equal(libId('zh-TW', 'w', '還是', 1), 'zh:還是:uw1');
  assert.notEqual(tonelessRead('hái'), tonelessRead('huán'));
  assert.equal(tonelessRead('péngyou'), tonelessRead('péng yǒu'));
});

test('활용 꼬리: -s, -es, -ed, -d, -ing, -ies, -ied, e 탈락, 겹자음', () => {
  const f = (w: string) => enForms(w);
  assert.ok(f('walk').has('walks') && f('walk').has('walked') && f('walk').has('walking'));
  assert.ok(f('watch').has('watches') && f('bake').has('baked') && f('bake').has('baking'));
  assert.ok(f('carry').has('carries') && f('carry').has('carried'));
  assert.ok(f('stop').has('stopped') && f('stop').has('stopping'));
  assert.ok(!f('play').has('plaies'));
});

test('예문 속 자리: 낱말 경계를 지키고 못 찾으면 null', () => {
  assert.deepEqual(findForm('en', 'bake', 'She baked two cakes.'), [[4, 9]]);
  assert.equal(findForm('en', 'art', 'The party started late.'), null);
  assert.deepEqual(findForm('en', 'give up', 'He gave nothing but she gives up easily.'), [[24, 32]]);
  assert.deepEqual(findForm('zh-TW', '還是', '要大杯還是小杯？'), [[3, 5]]);
  assert.equal(findForm('zh-TW', '還是', '要大杯。'), null);
  // 글자 아닌 것이 든 기본형은 그대로 찾되 다른 말의 일부는 아니다
  assert.deepEqual(findForm('en', '24/7', 'The shop is open 24/7 now.'), [[17, 21]]);
  assert.equal(findForm('en', '24/7', 'Call 124/75 instead.'), null);
  assert.deepEqual(findForm('en', '9-to-5', 'She left her 9-to-5 job.'), [[13, 19]]);
  assert.equal(usableExample('en', '24/7', 'The shop is open 24/7 now.'), 'ok');
});

test('틀: 기본형의 자리만 다른 문장은 같은 틀', () => {
  assert.equal(frameOf('en', 'apple', 'The apple is essential to the plan.'), frameOf('en', 'bridge', 'The bridge is essential to the plan.'));
  assert.notEqual(frameOf('en', 'apple', 'The apple fell.'), frameOf('en', 'bridge', 'A bridge fell.'));
  assert.equal(frameOf('en', 'apple', 'Nothing here.'), null);
});

test('쓸 수 있는 예문: 자리 표시, 조각, 기본형 없음을 가린다', () => {
  assert.equal(usableExample('en', 'apple', 'She ate an apple after lunch.'), 'ok');
  assert.equal(usableExample('en', 'apple', 'TEMPLATE sentence with apple here.'), 'placeholder-example');
  assert.equal(usableExample('en', 'apple', 'Red apple here.'), 'fragment-example');
  assert.equal(usableExample('en', 'apple', 'She ate a pear after lunch.'), 'example-without-word');
  assert.equal(usableExample('zh-TW', '暫停', '暫停。'), 'fragment-example');
  assert.equal(usableExample('zh-TW', '暫停', '比賽暫停了十分鐘。'), 'ok');
});

test('토막: 확인된 값은 느낌표 토막도, 쓸 예문이 있으면 use:deck', () => {
  const tags = tagsOf({ lang: 'en', kind: 'word', attrs: { cefr: 'B2', register: 'formal', list: 'toefl|awl' }, by: { cefr: 'source', list: 'source' }, ex: [{ text: 'x' }] }, { register: 'guess' }, ['sheet:word']);
  assert.deepEqual(tags, ['lang:en', 'kind:word', 'cefr:B2', 'cefr!:B2', 'list:toefl', 'list!:toefl', 'list:awl', 'list!:awl', 'register:formal', 'use:deck', 'sheet:word']);
  assert.ok(!tagsOf({ lang: 'en', kind: 'word', attrs: {}, ex: [{ text: 'x', bad: true }] }).includes('use:deck'));
  assert.ok(matchTags(tags, { lang: 'en', attrs: { cefr: ['B1', 'B2'], list: ['toefl'] } }));
  assert.ok(!matchTags(tags, { lang: 'en', attrs: { cefr: ['B1'] } }));
  assert.ok(!matchTags(tags, { lang: 'en', attrs: { register: ['formal'] }, sure: true }), '추정값은 확인된 값만 볼 때 맞지 않는다');
  assert.ok(matchTags(tags, { lang: 'en', attrs: { cefr: ['B2'] }, sure: true }));
  assert.ok(!matchTags([...tags, 'tw:other'], { lang: 'en', not: ['tw:other'] }));
  assert.ok(!matchTags(tags, { lang: 'zh-TW' }) && !matchTags(tags, { lang: 'en', kind: ['expr'] }));
});
