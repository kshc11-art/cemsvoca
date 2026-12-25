import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { record } from '../../src/device/recorder.ts';
import { speak } from '../../src/device/speech.ts';
import { pass, phone, settled } from './fakes.ts';

afterEach(() => mock.timers.reset());

test('멈추면 들을 수 있는 소리를 돌려주고 마이크를 끈다', async () => {
  const p = phone();
  let started = 0;
  const recording = record({ onStart: () => { started += 1; } });
  await pass(1500);
  assert.equal(started, 1);
  assert.equal(p.log.liveMic, 1);
  recording.stop();
  await pass(100);
  const result = (await settled(recording.done))!.value;
  assert.ok(result.ok);
  assert.equal(result.clip.blob.type, 'audio/mp4');
  assert.ok(result.clip.ms >= 1400 && result.clip.ms <= 1700, `${result.clip.ms}`);
  assert.equal(p.log.liveMic, 0);
  assert.equal(p.session.type, 'auto');

  const playing = result.clip.play();
  assert.equal(p.log.played.length, 1, '누른 순간에 재생');
  await pass(1000);
  assert.equal((await settled(playing))?.value, 'done');
  result.clip.dispose();
  assert.equal(await result.clip.play(), 'failed');
});

test('제한 시간이 되면 저절로 멈춘다', async () => {
  const p = phone();
  const recording = record({ maxMs: 2000 });
  await pass(1900);
  assert.equal(await settled(recording.done), null);
  await pass(300);
  assert.equal((await recording.done).ok, true);
  assert.equal(p.log.liveMic, 0);
});

for (const [name, options, error] of [
  ['거부', { mic: 'denied' }, 'denied'],
  ['다른 앱이 마이크를 씀', { mic: 'busy' }, 'failed'],
  ['마이크 기능 없음', { mic: 'none' }, 'unsupported'],
  ['녹음 기능 없음', { recorder: 'none' }, 'unsupported'],
  ['녹음기를 만들 수 없음', { recorder: 'throws' }, 'failed'],
  ['녹음 중 오류', { recorder: 'error' }, 'failed'],
  ['빈 녹음', { recorder: 'empty' }, 'failed'],
  ['멈춤 신호가 없음', { recorder: 'no-stop' }, 'failed'],
] as const) {
  test(`실패는 값으로 알리고 마이크를 남기지 않는다: ${name}`, async () => {
    const p = phone(options);
    const recording = record({ maxMs: 1000 });
    await pass(5000);
    assert.deepEqual((await settled(recording.done))?.value, { ok: false, error });
    assert.equal(p.log.liveMic, 0);
    assert.equal(p.session.type, 'auto');
  });
}

test('허용 창이 떠 있는 동안 화면을 떠나면, 나중에 열린 마이크도 끈다', async () => {
  const p = phone({ mic: { delay: 3000 } });
  const left = new AbortController();
  const recording = record({ signal: left.signal });
  await pass(100);
  left.abort();
  assert.deepEqual((await settled(recording.done))?.value, { ok: false, error: 'cancelled' });
  await pass(4000);
  assert.equal(p.log.micOpened, 1);
  assert.equal(p.log.liveMic, 0);
  assert.equal(p.log.recorded, 0);
});

test('녹음 중에 떠나면 버리고 마이크를 끈다', async () => {
  const p = phone();
  const left = new AbortController();
  const recording = record({ signal: left.signal });
  await pass(500);
  left.abort();
  assert.deepEqual((await settled(recording.done))?.value, { ok: false, error: 'cancelled' });
  assert.equal(p.log.liveMic, 0);
});

test('앱이 뒤로 가거나 마이크가 끊기면 거기까지의 소리를 남긴다', async () => {
  for (const cut of ['hidden', 'track'] as const) {
    const p = phone();
    const recording = record();
    await pass(700);
    if (cut === 'hidden') p.show('hidden');
    else p.endTrack();
    await pass(100);
    const result = (await settled(recording.done))?.value;
    assert.ok(result?.ok, cut);
    assert.equal(p.log.liveMic, 0, cut);
  }
});

test('소리는 한 번에 하나: 읽기와 녹음과 다시 듣기가 겹치지 않는다', async () => {
  const p = phone();
  const speaking = speak(['一', '二'], 'zh-TW');
  await pass(100);
  const recording = record();
  await pass(400);
  assert.equal((await settled(speaking))?.value.end, 'cancelled', '녹음을 시작하면 읽기를 멈춤');
  recording.stop();
  await pass(100);
  const result = await recording.done;
  assert.ok(result.ok);
  const playing = result.clip.play();
  await pass(100);
  const again = result.clip.play();
  await pass(100);
  assert.equal((await settled(playing))?.value, 'cancelled');
  const next = speak('三', 'zh-TW');
  await pass(1000);
  assert.equal((await settled(again))?.value, 'cancelled');
  assert.equal((await settled(next))?.value.end, 'done');
  const second = record();
  await pass(300);
  const over = speak('四', 'zh-TW');
  await pass(1500);
  assert.deepEqual((await settled(second.done))?.value, { ok: false, error: 'cancelled' });
  assert.equal((await settled(over))?.value.end, 'done');
  assert.equal(p.log.spoken.at(-1)!.mic, 0, '읽을 때 마이크는 꺼져 있음');
});

test('녹음한 뒤의 듣기도 speak()뿐이다: 재생 방식은 건드리지 않고, 마이크를 모두 끈 다음에 읽는다', async () => {
  const p = phone();
  const listen = async () => {
    p.log.calls.length = 0;
    const speaking = speak('一', 'zh-TW');
    assert.deepEqual(p.log.calls, ['speak']);
    await pass(1000);
    assert.equal((await speaking).end, 'done');
    assert.deepEqual(p.log.calls, ['speak']);
  };
  await listen();
  // 녹음하고 멈춤
  p.log.calls.length = 0;
  const recording = record();
  await pass(500);
  recording.stop();
  await pass(100);
  const result = await recording.done;
  assert.ok(result.ok);
  assert.deepEqual(p.log.calls, ['mic', 'mic off']);
  await listen();
  // 내 소리를 끝까지 듣거나 도중에 멈춘 뒤
  p.log.calls.length = 0;
  const playing = result.clip.play();
  await pass(1000);
  assert.equal(await playing, 'done');
  assert.deepEqual(p.log.calls, ['audio'], '내 소리는 <audio>라 재생 방식을 바꾸지 않아도 들린다');
  await listen();
  void result.clip.play();
  await pass(100);
  p.log.calls.length = 0;
  const cut = speak('二', 'zh-TW');
  assert.deepEqual(p.log.calls, ['pause', 'speak']);
  await pass(1000);
  assert.equal((await cut).end, 'done');
  // 녹음하는 도중에 듣기를 누르면 그 자리에서 마이크를 끄고 되돌린 후 읽는다
  p.log.calls.length = 0;
  const second = record();
  await pass(300);
  const over = speak('三', 'zh-TW');
  assert.deepEqual(p.log.calls, ['mic', 'mic off', 'speak']);
  await pass(1000);
  assert.equal((await over).end, 'done');
  assert.deepEqual(await second.done, { ok: false, error: 'cancelled' });
  assert.ok(p.log.spoken.every((l) => l.heard), '페이지의 소리나 마이크와 겹치지 않는다');
});

test('다른 방식을 쓰는 기기에서는 마이크를 열기 전에 재생 방식을 되돌린다. 다음 듣기는 다시 그 방식이다', async () => {
  const p = phone({ kept: { 'cems.sound': JSON.stringify({ way: 'session', isHeard: true, at: 1 }) } });
  void speak('一', 'zh-TW');
  await pass(1000);
  const recording = record();
  await pass(300);
  recording.stop();
  await pass(100);
  assert.ok((await recording.done).ok);
  void speak('二', 'zh-TW');
  await pass(1000);
  assert.deepEqual(p.log.calls, ['type playback', 'speak', 'type auto', 'mic', 'mic off', 'type playback', 'speak']);
});
