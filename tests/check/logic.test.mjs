import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VERSION, ZH_LINES, EN_LINE, STEPS,
  pickVoice, lineTimeoutMs, verdict, reopenOk, testFileText, checkFileText, iosVersion, resultText,
} from '../../check/logic.js';

const voice = (name, lang, localService = true, voiceURI = '') => ({ name, lang, localService, default: false, voiceURI });

test('확인 화면의 판 번호는 앱과 별개로 0.1.3이다', () => {
  assert.equal(VERSION, '0.1.3');
});

test('문장과 단계는 계획서의 것이다', () => {
  assert.deepEqual(ZH_LINES, ['你好，請問要喝什麼？', '我要一杯珍珠奶茶。', '要大杯還是小杯？', '大杯，謝謝。多少錢？', '六十塊。']);
  assert.equal(EN_LINE, 'He got up at three every morning, burned the first few batches, and kept at it.');
  assert.deepEqual(STEPS, ['install', 'ways', 'zh', 'en', 'record', 'file', 'keep']);
});

test('pickVoice: 목록이 비어 있으면 null', () => {
  assert.equal(pickVoice([], 'zh-TW'), null);
});

test('pickVoice: zh_TW 표기와 대소문자 차이를 같은 언어로 본다', () => {
  assert.equal(pickVoice([voice('Meijia', 'zh_TW')], 'zh-TW').name, 'Meijia');
  assert.equal(pickVoice([voice('Meijia', 'ZH-tw')], 'zh-TW').name, 'Meijia');
});

test('pickVoice: zh-CN만 있으면 null', () => {
  assert.equal(pickVoice([voice('Tingting', 'zh-CN'), voice('Sinji', 'zh-HK')], 'zh-TW'), null);
});

test('pickVoice: 기기에 있는 음성을 먼저 쓴다', () => {
  assert.equal(pickVoice([voice('Net', 'zh-TW', false), voice('Meijia', 'zh-TW', true)], 'zh-TW').name, 'Meijia');
  assert.equal(pickVoice([voice('Net', 'zh-TW', false)], 'zh-TW').name, 'Net');
});

test('pickVoice: 아이폰의 효과용 음성보다 일반 음성을 먼저 쓴다', () => {
  const list = [
    voice('Eddy', 'zh-TW', true, 'com.apple.eloquence.zh-TW.Eddy'),
    voice('Meijia', 'zh-TW', true, 'com.apple.voice.compact.zh-TW.Meijia'),
    voice('Albert', 'en-US', true, 'com.apple.speech.synthesis.voice.Albert'),
    voice('Samantha', 'en-US', true, 'com.apple.voice.compact.en-US.Samantha'),
  ];
  assert.equal(pickVoice(list, 'zh-TW').name, 'Meijia');
  assert.equal(pickVoice(list, 'en-US').name, 'Samantha');
  assert.equal(pickVoice(list.slice(0, 1), 'zh-TW').name, 'Eddy');
});

test('lineTimeoutMs: 글자 수 × 600 + 3000', () => {
  assert.equal(lineTimeoutMs('六十塊。'), 5400);
  assert.equal(lineTimeoutMs('你好，請問要喝什麼？'), 9000);
});

const ok = {
  install: { standalone: true },
  zh: { voice: 'Meijia', lang: 'zh-TW', played: 5, answer: '대만 중국어' },
  en: { voice: 'Samantha', lang: 'en-US', answer: '자연스러움' },
  record: { heard: '들림', after: '같음' },
  file: { ok: true },
  keep: { ok: true, persisted: true },
  ai: { ok: true, status: 400 },
};
const cases = [
  ['install', {}, 'pass'],
  ['install', { standalone: false }, 'fail'],
  ['zh', {}, 'pass'],
  ['zh', { lang: 'zh_TW' }, 'pass'],
  ['zh', { answer: '구별하기 어려움' }, 'pass'],
  ['zh', { voice: null, lang: null }, 'fail'],
  ['zh', { played: 4 }, 'fail'],
  ['zh', { answer: '대륙 중국어' }, 'fail'],
  ['zh', { answer: '소리 없음' }, 'fail'],
  ['zh', { answer: undefined }, 'unknown'],
  ['en', {}, 'pass'],
  ['en', { answer: '어색함' }, 'pass'],
  ['en', { voice: null, lang: null }, 'fail'],
  ['en', { answer: '소리 없음' }, 'fail'],
  ['en', { answer: undefined }, 'unknown'],
  ['record', {}, 'pass'],
  ['record', { heard: '들리지 않음' }, 'fail'],
  ['record', { after: '작아짐' }, 'fail'],
  ['record', { after: '소리 없음' }, 'fail'],
  ['record', { after: undefined }, 'unknown'],
  ['record', { error: 'denied', heard: undefined, after: undefined }, 'fail'],
  ['file', {}, 'pass'],
  ['file', { ok: false }, 'fail'],
  ['file', { ok: undefined }, 'unknown'],
  ['keep', {}, 'pass'],
  ['keep', { ok: false }, 'fail'],
  ['keep', { ok: undefined }, 'unknown'],
  ['ai', {}, 'pass'],
  ['ai', { status: 200 }, 'pass'],
  ['ai', { ok: false, status: undefined }, 'fail'],
];
for (const [step, change, want] of cases) {
  test(`verdict: ${step} ${JSON.stringify(change)} → ${want}`, () => {
    assert.equal(verdict(step, { ...ok[step], ...change }), want);
  });
}
for (const step of Object.keys(ok)) {
  test(`verdict: ${step} 데이터가 없거나 건너뛰면 unknown`, () => {
    assert.equal(verdict(step, undefined), 'unknown');
    assert.equal(verdict(step, { ...ok[step], skipped: true }), 'unknown');
  });
}

test('reopenOk: 다른 실행에서 저장한 값을 새로 연 화면에서 읽어야 통과', () => {
  assert.equal(reopenOk({ savedRunId: 'a', currentRunId: 'a', navType: 'navigate' }), false);
  assert.equal(reopenOk({ savedRunId: 'a', currentRunId: 'b', navType: 'reload' }), false);
  assert.equal(reopenOk({ savedRunId: 'a', currentRunId: 'b', navType: 'navigate' }), true);
  assert.equal(reopenOk({ savedRunId: undefined, currentRunId: 'b', navType: 'navigate' }), false);
});

test('시험 파일: 저장한 내용만 같다고 판정한다', () => {
  const text = testFileText('t-1');
  assert.deepEqual(JSON.parse(text), { format: 'cems-check-1', token: 't-1' });
  assert.equal(checkFileText(text, 't-1'), true);
  assert.equal(checkFileText(text, 't-2'), false);
  assert.equal(checkFileText('{"format":"cems-check-1","tok', 't-1'), false);
  assert.equal(checkFileText('{"token":"t-1"}', 't-1'), false);
  assert.equal(checkFileText('null', 't-1'), false);
});

test('iosVersion: 고정된 사용자 에이전트를 실제 판으로 적지 않는다', () => {
  const ua = (os, rest) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
  assert.equal(iosVersion(ua('17_5', 'Mobile/15E148'), false), '17.5');
  assert.equal(iosVersion(ua('18_6', 'Mobile/15E148'), false), '18.6');
  // iOS 26부터 Safari는 OS 자리에 18_x를 적는다. 홈 화면 앱에는 Version/ 표시가 없다.
  assert.equal(iosVersion(ua('18_6', 'Mobile/15E148'), true), '26 이상');
  assert.equal(iosVersion(ua('18_6', 'Version/26.1 Mobile/15E148 Safari/604.1'), true), '26.1');
  assert.equal(iosVersion('Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36', true), null);
});

const env = { ios: '19.1', width: 393, height: 852 };

test('resultText: 계획서의 예시와 글자까지 같다', () => {
  const state = { ...ok, ways: { plain: { answer: '안 들림', signals: '시작 0.1, 끝 2.4' }, tone: { answer: '들림', signals: '' } }, record: { heard: '들림', after: '작아짐' } };
  assert.equal(resultText(state, env), `아이폰 확인 0.1.3
홈 화면 앱: 통과
소리 방식: 문제 (1 기본 안 들림 [시작 0.1, 끝 2.4], 2 신호음 들림)
중국어 음성: 통과 (대만 중국어, Meijia zh-TW, 5/5줄)
영어 음성: 통과 (자연스러움, Samantha en-US)
녹음: 문제 (들림, 녹음 후 작아짐)
파일 가져오기: 통과
저장 유지: 통과 (유지 요청 허용)
AI 직접 연결: 통과 (400)
기기: iOS 19.1, 393x852`);
});

test('resultText: 확인하지 않은 항목은 미확인', () => {
  const skipped = Object.fromEntries(Object.keys(ok).map((k) => [k, { skipped: true }]));
  const want = `아이폰 확인 0.1.3
홈 화면 앱: 미확인
소리 방식: 미확인
중국어 음성: 미확인
영어 음성: 미확인
녹음: 미확인
파일 가져오기: 미확인
저장 유지: 미확인
AI 직접 연결: 미확인
기기: iOS 미확인, 1024x768`;
  assert.equal(resultText({}, { ios: null, width: 1024, height: 768 }), want);
  assert.equal(resultText(skipped, { ios: null, width: 1024, height: 768 }), want);
});

test('resultText: 문제는 이유를 함께 적는다', () => {
  const lines = resultText({
    install: { standalone: false },
    zh: { voice: null, lang: null, played: 0, answer: '소리 없음' },
    en: { voice: null, lang: null, answer: '소리 없음' },
    record: { error: 'denied', skipped: true },
    file: { ok: false },
    keep: { ok: false },
    ai: { ok: false },
  }, env).split('\n');
  assert.deepEqual(lines.slice(1, 9), [
    '홈 화면 앱: 문제',
    '소리 방식: 미확인',
    '중국어 음성: 문제 (소리 없음, zh-TW 음성 없음, 0/5줄)',
    '영어 음성: 문제 (소리 없음, en-US 음성 없음)',
    '녹음: 미확인 (마이크 사용 거부)',
    '파일 가져오기: 문제',
    '저장 유지: 문제 (저장 실패)',
    'AI 직접 연결: 문제 (연결 오류)',
  ]);
});
