// 기기 음성으로 읽어 주기. 누름 안에서 speak()를 부르는 것뿐이다: 대상 아이폰에서 사람이 들은 유일한 방식(check 0.1.1)이다.
// 0.2.0부터 0.5.0까지는 재생 방식을 바꾸고 소리 없는 파일을 함께 틀었고(check 0.1.2의 방식), 확인하지 않은 채로 내보내 아이폰에서 소리가 나지 않았다.
// 다른 방식은 소리 확인에서 그 기기의 사람이 들었을 때만 쓴다(audio.ts의 WAYS).
import { closeWay, openWay, pause, soundWay, takeAudio, type SoundWay } from './audio.ts';

const VOICE_WAIT_MS = 2000;
const LINE_GAP_MS = 1000;
const CANCEL_REST_MS = 250; // cancel() 직후의 speak()는 삼켜질 수 있다.

export type SpeakEnd =
  | 'done'
  /** signal이 끊겼거나, 다른 소리(speak, record, clip.play)가 시작됨 */
  | 'cancelled'
  /** 그 언어의 음성이 기기에 없음. 다른 음성으로 읽지 않는다 */
  | 'no-voice'
  /** 종료 신호가 오지 않은 줄이 있음. 소리가 났는지는 알 수 없다 */
  | 'no-end'
  | 'failed'
  | 'unsupported';

/** played: 종료 신호까지 온 줄 수. voice: 쓴 음성의 이름 */
export type SpeakResult = { end: SpeakEnd; played: number; voice: string | null };

export type SpeakOptions = {
  /** 1이 기본 빠르기 */
  rate?: number;
  gapMs?: number;
  /** 줄이 시작되면 번호, 마치면 null. 취소된 뒤에는 부르지 않는다 */
  onLine?: (index: number | null) => void;
  /** 화면을 떠날 때 끊는다 */
  signal?: AbortSignal;
  /** 소리 확인에서만 정한다. 없으면 이 기기에서 들린 방식 */
  way?: SoundWay;
  /** 소리 확인이 볼 신호: start, end, error …, none(시작도 없음), no end, silent playing, silent pause(시키지 않은 멈춤) */
  onEvent?: (name: string) => void;
};

const synth = () => globalThis.speechSynthesis as SpeechSynthesis | undefined;
const normLang = (lang: string) => lang.replace('_', '-').toLowerCase();

// 아이폰은 zh-TW와 en-US에 효과용 음성(Eddy, Albert 등)도 함께 준다. 같은 조건이면 뒤로 미룬다.
const isNovelty = (voice: SpeechSynthesisVoice) => /eloquence|speech\.synthesis\.voice/.test(voice.voiceURI ?? '');

export function pickVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  const rank = (v: SpeechSynthesisVoice) => (v.localService ? 0 : 2) + (isNovelty(v) ? 1 : 0);
  return voices.filter((v) => normLang(v.lang) === normLang(lang)).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

const voiceNow = (lang: string) => pickVoice(synth()?.getVoices() ?? [], lang);

/** 그 언어의 음성. 목록이 늦게 채워질 수 있어 2초까지 다시 본다. */
export async function findVoice(lang: string, signal?: AbortSignal): Promise<SpeechSynthesisVoice | null> {
  for (let waited = 0; synth() && !voiceNow(lang) && waited < VOICE_WAIT_MS && !signal?.aborted; waited += 100) await pause(100, signal);
  return voiceNow(lang);
}

/** 줄의 제한 시간. 한자와 한글은 한 글자 0.6초, 로마자는 여러 글자가 한 소리라 0.2초로 잡는다. */
export function lineLimitMs(text: string, rate = 1): number {
  const ms = [...text].reduce((sum, char) => sum + (char < '\u0250' ? 200 : 600), 0);
  return 3000 + ms / rate;
}

let utterance: SpeechSynthesisUtterance | null = null; // 붙들어 두지 않으면 iOS가 종료 신호를 잃는다.
let cancelledAt = 0;

function cancel() {
  utterance = null;
  synth()?.cancel();
  cancelledAt = Date.now();
}

type LineEnd = 'end' | 'limit' | 'dead' | 'error' | 'cancelled';

function speakLine(text: string, lang: string, voice: SpeechSynthesisVoice | null, rate: number, signal: AbortSignal, onEvent: (name: string) => void = () => {}): Promise<LineEnd> {
  return new Promise((resolve) => {
    const mine = new SpeechSynthesisUtterance(text);
    let started = false;
    const finish = (how: LineEnd) => {
      mine.onstart = mine.onend = mine.onerror = null;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (utterance === mine) utterance = null;
      resolve(how);
    };
    // 끝을 먼저 정하고 멈춘다. WebKit은 cancel()이 돌아오기 전에 error를 불러, 뒤에 정하면 모두 '실패'가 된다.
    const onAbort = () => { finish('cancelled'); cancel(); };
    const timer = setTimeout(() => { onEvent(started ? 'no end' : 'none'); finish(started ? 'limit' : 'dead'); cancel(); }, lineLimitMs(text, rate));
    signal.addEventListener('abort', onAbort);
    mine.lang = lang;
    mine.rate = rate;
    if (voice) mine.voice = voice;
    mine.onstart = () => { started = true; onEvent('start'); };
    mine.onend = () => { onEvent('end'); finish('end'); };
    mine.onerror = (e) => { onEvent(`error ${e.error}`); finish('error'); };
    utterance = mine;
    if (synth()!.paused) synth()!.resume(); // 앱을 오갔다 오면 멈춘 채일 수 있다.
    synth()!.speak(mine);
  });
}

/**
 * 줄을 차례로 읽는다. 첫 줄은 누른 순간에 나와야 하므로 누름 처리 안에서, 앞에 await 없이 부른다.
 * 실패는 던지지 않고 end로 알린다. 읽는 중에 다시 부르면 앞의 것은 'cancelled'가 된다.
 */
export async function speak(lines: string | string[], lang: string, { rate = 1, gapMs = LINE_GAP_MS, onLine, signal, way = soundWay(), onEvent }: SpeakOptions = {}): Promise<SpeakResult> {
  const result: SpeakResult = { end: 'cancelled', played: 0, voice: null };
  const ending = (end: SpeakEnd): SpeakResult => ({ ...result, end });
  if (!synth()) return ending('unsupported');
  if (signal?.aborted) return result;

  const run = new AbortController();
  const stop = () => run.abort();
  const release = takeAudio(stop, () => closeWay(way));
  const silent = openWay(way);
  for (const type of ['playing', 'pause']) silent?.addEventListener(type, () => onEvent?.(`silent ${type}`), { signal: run.signal });
  signal?.addEventListener('abort', stop);
  try {
    let voice = voiceNow(lang);
    let lost = false;
    for (const [i, text] of (typeof lines === 'string' ? [lines] : lines).entries()) {
      const sinceCancel = Math.max(0, Date.now() - cancelledAt); // 기기 시계가 뒤로 가도 오래 기다리지 않는다.
      const rest = Math.max(i > 0 ? gapMs : 0, CANCEL_REST_MS - sinceCancel);
      if (rest > 0) await pause(rest, run.signal);
      // 목록이 통째로 비어 있으면 아직 오지 않은 것이다. 누른 순간을 놓치지 않게 lang만으로 읽기 시작한다.
      voice ??= voiceNow(lang);
      if (!voice && synth()!.getVoices().length > 0) voice = await findVoice(lang, run.signal);
      if (run.signal.aborted) return result;
      if (!voice && synth()!.getVoices().length > 0) return ending('no-voice');
      result.voice = voice?.name ?? null;

      onLine?.(i);
      const how = await speakLine(text, lang, voice, rate, run.signal, onEvent);
      if (how === 'cancelled') return result;
      onLine?.(null);
      if (how === 'end') result.played += 1;
      else if (how === 'limit') lost = true;
      else return ending(how === 'dead' ? 'no-end' : 'failed'); // 시작 신호도 없으면 남은 줄도 소리가 없다.
    }
    return ending(lost ? 'no-end' : 'done');
  } finally {
    signal?.removeEventListener('abort', stop);
    release();
  }
}
