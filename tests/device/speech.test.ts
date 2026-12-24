import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { findVoice, lineLimitMs, pickVoice, speak } from '../../src/device/speech.ts';
import { IPHONE_VOICES, pass, phone, settled, voice } from './fakes.ts';

const LINES = ['要大杯還是小杯？', '大杯，謝謝。', '六十塊。'];
afterEach(async () => {
  await pass(120_000); // 앞 시험의 발화가 남지 않게 한다.
  mock.timers.reset();
});

test('한 번 누르면 첫 줄이 그 순간에 나오고 1초 간격으로 이어진다', async () => {
  const p = phone();
  const marks: (number | null)[] = [];
  const speaking = speak(LINES, 'zh-TW', { onLine: (i) => marks.push(i) });
  assert.equal(p.log.spoken.length, 1, '누른 순간에 speak()');
  await pass(5000);
  assert.deepEqual((await settled(speaking))?.value, { end: 'done', played: 3, voice: 'Meijia' });
  assert.deepEqual(p.log.spoken.map((l) => [l.text, l.lang, l.voice]), LINES.map((text) => [text, 'zh-TW', 'Meijia']));
  assert.deepEqual(marks, [0, null, 1, null, 2, null]);
  const gap = p.log.spoken[1]!.at - p.log.spoken[0]!.at - 500;
  assert.ok(gap >= 1000 && gap <= 1100, `간격 ${gap}`);
});

test('무음 모드: 읽는 동안 재생 방식은 playback이고 소리 없는 파일이 돈다. 마치면 되돌린다', async () => {
  const p = phone();
  const speaking = speak(LINES, 'zh-TW');
  await pass(5000);
  await speaking;
  assert.ok(p.log.spoken.every((l) => l.session === 'playback' && l.silence));
  assert.equal(p.session.type, 'auto');
  assert.equal(p.silence(), false);
});

test('재생 방식을 바꿀 수 없는 기기에서도 소리 없는 파일은 돈다', async () => {
  const p = phone({ noAudioSession: true });
  const speaking = speak('六十塊。', 'zh-TW');
  assert.equal(p.log.spoken[0]!.silence, true);
  await pass(1000);
  assert.equal((await speaking).end, 'done');
});

test('빠르기를 넘기고, 제한 시간도 그만큼 바뀐다', async () => {
  const p = phone();
  const speaking = speak('六十塊。', 'zh-TW', { rate: 0.8 });
  await pass(1000);
  await speaking;
  assert.equal(p.log.spoken[0]!.rate, 0.8);
  assert.equal(lineLimitMs('六十塊。'), 3000 + 4 * 600);
  assert.equal(lineLimitMs('六十塊。', 0.5), 3000 + 4 * 1200);
  assert.ok(lineLimitMs('He got up at three every morning.') < 10_000, '로마자는 글자마다 길게 잡지 않는다');
});

test('효과용 음성과 대륙 음성보다 일반 대만 음성을 먼저 쓴다', () => {
  phone();
  const pick = (lang: string, list = IPHONE_VOICES) => pickVoice(list as SpeechSynthesisVoice[], lang)?.name;
  assert.equal(pick('zh-TW'), 'Meijia');
  assert.equal(pick('en-US'), 'Samantha');
  assert.equal(pick('zh-TW', [voice('Eddy', 'zh_TW', true)]), 'Eddy');
  assert.equal(pick('zh-TW', [voice('Tingting', 'zh-CN')]), undefined);
});

test('목록이 비어 있어도 누른 순간에 첫 줄을 읽고, 목록이 오면 그 음성을 쓴다', async () => {
  const p = phone({ voicesAt: 1200 });
  const speaking = speak(LINES, 'zh-TW');
  assert.deepEqual([p.log.spoken[0]!.voice, p.log.spoken[0]!.lang], [null, 'zh-TW']);
  await pass(6000);
  assert.deepEqual(await speaking, { end: 'done', played: 3, voice: 'Meijia' });
  assert.equal(p.log.spoken[1]!.voice, 'Meijia');
});

test('늦게 채워지는 음성을 2초까지 기다린다', async () => {
  phone({ voicesAt: 1500 });
  const found = findVoice('zh-TW');
  await pass(1600);
  assert.equal((await settled(found))?.value?.name, 'Meijia');
  phone({ voicesAt: 9000 });
  const none = findVoice('zh-TW');
  await pass(2200);
  assert.deepEqual(await settled(none), { value: null });
});

test('맞는 음성이 없으면 다른 음성으로 읽지 않고 no-voice', async () => {
  const p = phone({ voices: [voice('Tingting', 'zh-CN')] });
  const speaking = speak(LINES, 'zh-TW');
  await pass(2200);
  assert.deepEqual(await speaking, { end: 'no-voice', played: 0, voice: null });
  assert.equal(p.log.spoken.length, 0);
  assert.equal(p.session.type, 'auto');
});

test('음성 합성이 없으면 unsupported', async () => {
  phone({ noSynth: true });
  assert.deepEqual(await speak(LINES, 'zh-TW'), { end: 'unsupported', played: 0, voice: null });
  assert.equal(await findVoice('zh-TW'), null);
});

test('종료 신호가 없는 줄은 제한 시간 뒤 넘어가고 no-end', async () => {
  const p = phone({ noEnd: [1] });
  const speaking = speak(LINES, 'zh-TW');
  await pass(1500 + lineLimitMs(LINES[1]!) - 200);
  assert.equal(p.log.spoken.length, 2, '제한 시간 전에는 기다린다');
  await pass(3000);
  assert.deepEqual(await speaking, { end: 'no-end', played: 2, voice: 'Meijia' });
  assert.equal(p.log.swallowed, 0, 'cancel() 직후의 줄이 삼켜지지 않는다');
});

test('시작 신호도 없으면 남은 줄을 기다리지 않고 no-end', async () => {
  const p = phone({ dead: [0, 1, 2] });
  const speaking = speak(LINES, 'zh-TW');
  await pass(lineLimitMs(LINES[0]!) + 100);
  assert.deepEqual((await settled(speaking))?.value, { end: 'no-end', played: 0, voice: 'Meijia' });
  assert.equal(p.log.spoken.length, 1);
});

test('멈춘 채인 합성기를 풀고 읽는다', async () => {
  const p = phone({ paused: true });
  const speaking = speak('六十塊。', 'zh-TW');
  await pass(1000);
  assert.equal((await speaking).end, 'done');
  assert.equal(p.log.resumed, 1);
});

test('화면을 떠나면 멈추고 표시를 더 부르지 않는다', async () => {
  const p = phone();
  const left = new AbortController();
  const marks: (number | null)[] = [];
  const speaking = speak(LINES, 'zh-TW', { signal: left.signal, onLine: (i) => marks.push(i) });
  await pass(100);
  left.abort();
  assert.deepEqual((await settled(speaking))?.value, { end: 'cancelled', played: 0, voice: 'Meijia' });
  await pass(5000);
  assert.equal(p.log.spoken.length, 1);
  assert.deepEqual(marks, [0]);
  assert.equal(p.session.type, 'auto');
  assert.equal((await speak(LINES, 'zh-TW', { signal: left.signal })).end, 'cancelled');
  assert.equal(p.log.spoken.length, 1);
});

test('줄 사이에서도 바로 멈춘다', async () => {
  const p = phone();
  const left = new AbortController();
  const speaking = speak(LINES, 'zh-TW', { signal: left.signal });
  await pass(900);
  left.abort();
  assert.deepEqual((await settled(speaking))?.value, { end: 'cancelled', played: 1, voice: 'Meijia' });
  assert.equal(p.log.spoken.length, 1);
});

test('읽는 중에 다시 부르면 앞의 것을 멈추고 새것만 읽는다', async () => {
  const p = phone();
  const first = speak(LINES, 'zh-TW');
  await pass(100);
  const second = speak('六十塊。', 'zh-TW');
  await pass(2000);
  assert.equal((await first).end, 'cancelled');
  assert.deepEqual(await second, { end: 'done', played: 1, voice: 'Meijia' });
  assert.deepEqual(p.log.spoken.map((l) => l.text), [LINES[0], '六十塊。']);
  assert.equal(p.log.swallowed, 0, '멈춘 직후의 speak()가 삼켜지지 않는다');
  assert.equal(p.session.type, 'auto');
});

test('연달아 세 번 눌러도 마지막 것만 남는다', async () => {
  const p = phone();
  const all = [speak('一', 'zh-TW'), speak('二', 'zh-TW'), speak('三', 'zh-TW')];
  await pass(3000);
  assert.deepEqual((await Promise.all(all)).map((r) => r.end), ['cancelled', 'cancelled', 'done']);
  assert.equal(p.log.spoken.at(-1)!.text, '三');
  assert.equal(p.silence(), false);
});
