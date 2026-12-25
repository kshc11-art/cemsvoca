import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { keepSoundCheck, playTone, soundCheck, soundWay, WAYS } from '../../src/device/audio.ts';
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

test('기본 방식: 처음 누를 때도 그 뒤에도 speak()뿐이다. 재생 방식과 소리 없는 파일은 건드리지 않는다', async () => {
  const p = phone();
  for (const rate of [1, 0.75, 1]) {
    const speaking = speak(LINES, 'zh-TW', { rate });
    await pass(5000);
    assert.equal((await speaking).end, 'done');
  }
  assert.deepEqual(p.log.calls, Array(9).fill('speak'));
  // 듣던 중에 다시 눌러도 멈추고 쉬었다가 speak()뿐이다
  p.log.calls.length = 0;
  void speak(LINES, 'zh-TW');
  await pass(100);
  const next = speak('六十塊。', 'zh-TW');
  await pass(2000);
  assert.equal((await next).end, 'done');
  assert.deepEqual(p.log.calls, ['speak', 'cancel', 'speak']);
});

const keep = (way: string) => ({ 'cems.sound': JSON.stringify({ way, isHeard: true, at: 1 }) });

test('이 기기에서 들린 방식을 어디서나 쓴다. 처음과 그 뒤의 차례가 정해져 있다', async () => {
  const wanted = {
    plain: [['speak'], ['speak']],
    session: [['type playback', 'speak'], ['speak']],
    clip: [['type playback', 'audio', 'speak'], ['audio', 'speak']],
  };
  for (const [way, turns] of Object.entries(wanted)) {
    const p = phone({ kept: keep(way) });
    assert.equal(soundWay(), way);
    for (const [n, want] of turns.entries()) {
      p.log.calls.length = 0;
      const speaking = speak('六十塊。', 'zh-TW');
      assert.equal(p.log.spoken.length, n + 1, `${way}: 누른 순간에 speak()`);
      await pass(2000);
      await speaking;
      assert.deepEqual(p.log.calls, want, `${way} ${n + 1}번째`);
    }
    // 기본으로 돌아오면 앞의 방식이 남긴 것을 되돌린다
    p.log.calls.length = 0;
    void speak('六十塊。', 'zh-TW', { way: 'plain' });
    await pass(2000);
    void speak('六十塊。', 'zh-TW', { way: 'plain' });
    await pass(2000);
    assert.deepEqual(p.log.calls, way === 'plain' ? ['speak', 'speak'] : ['type auto', 'speak', 'speak'], `${way} 다음의 기본`);
  }
});

test('적어 둔 것이 없거나 읽을 수 없거나 모르는 방식이면 기본이다. 적을 수 없는 기기에서는 앱이 열려 있는 동안만 기억한다', () => {
  for (const kept of [{} as Record<string, string>, { 'cems.sound': '{' }, { 'cems.sound': '{"way":"nope"}' }, { 'cems.sound': 'null' }]) {
    phone({ kept });
    assert.deepEqual([soundWay(), soundCheck()], ['plain', null]);
  }
  phone();
  keepSoundCheck({ way: 'clip', isHeard: true, at: 5 });
  assert.deepEqual([soundWay(), soundCheck()], ['clip', { way: 'clip', isHeard: true, at: 5 }]);
  phone();
  assert.equal(soundWay(), 'plain', '다른 기기');
  phone({ kept: null });
  assert.equal(soundWay(), 'plain');
  keepSoundCheck({ way: 'session', isHeard: true, at: 5 });
  assert.equal(soundWay(), 'session');
  keepSoundCheck({ way: 'plain', isHeard: true, at: 6 });
  assert.equal(soundWay(), 'plain');
});

test('페이지의 소리가 켜지면 읽는 소리가 끊기는 기기에서, 기본은 언제나 들린다', async () => {
  const p = phone();
  for (let i = 0; i < 3; i++) {
    void speak(LINES, 'zh-TW');
    await pass(5000);
  }
  assert.ok(p.log.spoken.length === 9 && p.log.spoken.every((l) => l.heard));
});

test('소리 확인이 볼 신호: 시작, 끝, 오류, 짧은 무음이 돈 것', async () => {
  const seen = async (o: Parameters<typeof phone>[0], way?: 'clip') => {
    phone(o);
    const events: string[] = [];
    const speaking = speak('六十塊。', 'zh-TW', { way, onEvent: (name) => events.push(name) });
    await pass(8000);
    return [(await speaking).end, ...events];
  };
  assert.deepEqual(await seen({}), ['done', 'start', 'end']);
  assert.deepEqual(await seen({ dead: [0] }), ['no-end', 'none']);
  assert.deepEqual(await seen({ noEnd: [0] }), ['no-end', 'start', 'no end']);
  assert.deepEqual(await seen({}, 'clip'), ['done', 'clip', 'start', 'end']);
});

test('두 음성을 한 번에: 줄마다 제 언어와 음성으로 읽는다', async () => {
  const p = phone();
  const speaking = speak([{ text: '六十塊。', lang: 'zh-TW' }, { text: 'Sixty.', lang: 'en-US' }], 'zh-TW');
  await pass(3000);
  assert.deepEqual(await speaking, { end: 'done', played: 2, voice: 'Samantha' });
  assert.deepEqual(p.log.spoken.map((l) => [l.text, l.lang, l.voice]), [['六十塊。', 'zh-TW', 'Meijia'], ['Sixty.', 'en-US', 'Samantha']]);
});

test('신호음: 읽는 소리도 재생 방식도 쓰지 않는다. 끝나면 놓아준다', async () => {
  const p = phone();
  const playing = playTone();
  await pass(2500);
  assert.deepEqual([await playing, p.log.calls, p.log.spoken.length], [['playing', 'ended'], ['audio'], 0]);
  phone({ noPlay: true });
  assert.deepEqual(await playTone(), ['error NotAllowedError']);
});

test('줄의 표시는 소리가 시작된 때에 온다. 2초가 지나도 시작이 없으면 알리고, 끊지는 않는다', async () => {
  const p = phone({ dead: [0] });
  const marks: string[] = [];
  const speaking = speak('六十塊。', 'zh-TW', { onLine: (i) => marks.push(`line ${i}`), onLate: () => marks.push('late') });
  await pass(1900);
  assert.deepEqual(marks, []);
  await pass(200);
  assert.deepEqual(marks, ['late']);
  assert.equal(await settled(speaking), null, '제한 시간까지는 기다린다');
  assert.equal(p.log.calls.filter((c) => c === 'cancel').length, 0);
  await pass(5000);
  assert.deepEqual(await speaking, { end: 'no-end', played: 0, voice: 'Meijia' });
  assert.deepEqual(marks, ['late'], '시작하지 않은 줄은 표시하지 않는다');
});

test('앱이 뒤로 가면 멈춘다', async () => {
  const p = phone();
  const speaking = speak(LINES, 'zh-TW');
  await pass(100);
  p.show('hidden');
  assert.equal((await settled(speaking))?.value.end, 'cancelled');
  await pass(5000);
  assert.equal(p.log.spoken.length, 1);
});

test('재생 방식을 바꿀 수 없는 기기에서도 세 방식 모두 읽는다', async () => {
  for (const way of WAYS) {
    phone({ noAudioSession: true });
    const speaking = speak('六十塊。', 'zh-TW', { way });
    await pass(1000);
    assert.equal((await speaking).end, 'done', way);
  }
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

test('우리 것이 아닌 말이 줄에 걸려 있으면 비우고 250ms를 쉰 후 읽는다', async () => {
  const p = phone({ stuck: true });
  const speaking = speak('六十塊。', 'zh-TW');
  await pass(2000);
  assert.equal((await speaking).end, 'done');
  assert.deepEqual([p.log.calls, p.log.spoken[0]!.heard, p.log.spoken[0]!.at >= 250], [['cancel', 'speak'], true, true]);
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
  assert.ok(p.log.spoken.at(-1)!.heard);
});
