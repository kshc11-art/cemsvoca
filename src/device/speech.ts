// 기기 음성으로 읽어 주기. 누름 안에서 speak()를 부르는 것뿐이다: 대상 아이폰에서 사람이 들은 유일한 방식(check 0.1.1)이다.
// 0.2.0부터 0.5.0까지는 재생 방식을 바꾸고 소리 없는 파일을 함께 틀었고(check 0.1.2의 방식), 확인하지 않은 채로 내보내 아이폰에서 소리가 나지 않았다.
// 다른 방식은 소리 확인에서 그 기기의 사람이 들었을 때만 쓴다(audio.ts의 WAYS).
import { openWay, pause, soundWay, takeAudio, type SoundWay } from './audio.ts';

const VOICE_WAIT_MS = 2000;
const LINE_GAP_MS = 1000;
const START_WAIT_MS = 2000;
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

/** 읽을 줄. 언어를 적지 않으면 speak()에 준 것 */
export type Said = string | { text: string; lang: string };

/** played: 시작과 종료 신호가 모두 온 줄 수. voice: 쓴 음성의 이름 */
export type SpeakResult = { end: SpeakEnd; played: number; voice: string | null };

export type SpeakOptions = {
  /** 1이 기본 빠르기 */
  rate?: number;
  gapMs?: number;
  /** 줄의 소리가 시작되면 번호, 마치면 null. 시작하지 않은 줄과 취소된 뒤에는 부르지 않는다 */
  onLine?: (index: number | null) => void;
  /** 2초가 지나도 줄이 시작되지 않음. 늦게 시작하면 onLine이 온다 */
  onLate?: () => void;
  /** 화면을 떠날 때 끊는다 */
  signal?: AbortSignal;
  /** 소리 확인에서만 정한다. 없으면 이 기기에서 들린 방식 */
  way?: SoundWay;
  /** 소리 확인이 볼 신호: start, end, error …, none(시작도 없음), no end, clip(짧은 무음이 돎) */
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
/** 그 언어와 지역의 음성이 지금 이 기기에 있는지(설정에서 지역을 켤 수 있는지) */
export const hasVoice = (lang: string): boolean => voiceNow(lang) !== null;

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

type LineEnd = 'end' | 'lost' | 'dead' | 'error' | 'cancelled';
type LineTells = { onStart: () => void; onLate: () => void; onEvent: (name: string) => void };

function speakLine(text: string, lang: string, voice: SpeechSynthesisVoice | null, rate: number, signal: AbortSignal, { onStart, onLate, onEvent }: LineTells): Promise<LineEnd> {
  return new Promise((resolve) => {
    const mine = new SpeechSynthesisUtterance(text);
    let started = false;
    const finish = (how: LineEnd) => {
      mine.onstart = mine.onend = mine.onerror = null;
      clearTimeout(timer);
      clearTimeout(late);
      signal.removeEventListener('abort', onAbort);
      if (utterance === mine) utterance = null;
      resolve(how);
    };
    // 끝을 먼저 정하고 멈춘다. WebKit은 cancel()이 돌아오기 전에 error를 불러, 뒤에 정하면 모두 '실패'가 된다.
    const onAbort = () => { finish('cancelled'); cancel(); };
    const timer = setTimeout(() => { onEvent(started ? 'no end' : 'none'); finish(started ? 'lost' : 'dead'); cancel(); }, lineLimitMs(text, rate));
    const late = setTimeout(() => { if (!started) onLate(); }, START_WAIT_MS);
    signal.addEventListener('abort', onAbort);
    mine.lang = lang;
    mine.rate = rate;
    if (voice) mine.voice = voice;
    mine.onstart = () => { started = true; onEvent('start'); onStart(); };
    mine.onend = () => { onEvent('end'); finish(started ? 'end' : 'lost'); };
    mine.onerror = (e) => { onEvent(`error ${e.error}`); finish('error'); };
    utterance = mine;
    synth()!.speak(mine);
  });
}

/**
 * 줄을 차례로 읽는다. 첫 줄은 누른 순간에 나와야 하므로 누름 처리 안에서, 앞에 await 없이 부른다.
 * 실패는 던지지 않고 end로 알린다. 읽는 중에 다시 부르면 앞의 것은 'cancelled'가 된다.
 */
export async function speak(lines: string | Said[], lang: string, { rate = 1, gapMs = LINE_GAP_MS, onLine, onLate, signal, way = soundWay(), onEvent }: SpeakOptions = {}): Promise<SpeakResult> {
  const result: SpeakResult = { end: 'cancelled', played: 0, voice: null };
  const ending = (end: SpeakEnd): SpeakResult => ({ ...result, end });
  if (!synth()) return ending('unsupported');
  if (signal?.aborted) return result;

  const run = new AbortController();
  const stop = () => run.abort();
  const onHide = () => { if (document.visibilityState === 'hidden') stop(); }; // 뒤에 두고 간 말은 줄에 걸려 다음 말을 막는다.
  const release = takeAudio(stop);
  document.addEventListener('visibilitychange', onHide);
  // 우리 것이 아닌 말이 걸려 있으면 비운다. 방금 멈춘 것은 이미 쉬는 중이다. resume()은 iOS 27.2에서 아무 일도 하지 않는다.
  if (Date.now() - cancelledAt >= CANCEL_REST_MS && (synth()!.speaking || synth()!.pending)) cancel();
  openWay(way, () => onEvent?.('clip'));
  signal?.addEventListener('abort', stop);
  try {
    let voice: SpeechSynthesisVoice | null = null;
    let lost = false;
    for (const [i, said] of (typeof lines === 'string' ? [lines] : lines).entries()) {
      const { text, lang: mine } = typeof said === 'string' ? { text: said, lang } : said;
      const sinceCancel = Math.max(0, Date.now() - cancelledAt); // 기기 시계가 뒤로 가도 오래 기다리지 않는다.
      const rest = Math.max(i > 0 ? gapMs : 0, CANCEL_REST_MS - sinceCancel);
      if (rest > 0) await pause(rest, run.signal);
      // 목록이 통째로 비어 있으면 아직 오지 않은 것이다. 누른 순간을 놓치지 않게 lang만으로 읽기 시작한다.
      if (!voice || normLang(voice.lang) !== normLang(mine)) voice = voiceNow(mine);
      if (!voice && synth()!.getVoices().length > 0) voice = await findVoice(mine, run.signal);
      if (run.signal.aborted) return result;
      if (!voice && synth()!.getVoices().length > 0) return ending('no-voice');
      result.voice = voice?.name ?? null;

      let isOn = false;
      const how = await speakLine(text, mine, voice, rate, run.signal, {
        onStart: () => { isOn = true; onLine?.(i); }, onLate: () => onLate?.(), onEvent: (name) => onEvent?.(name),
      });
      if (how === 'cancelled') return result;
      if (isOn) onLine?.(null);
      if (how === 'end') result.played += 1;
      else if (how === 'lost') lost = true;
      else return ending(how === 'dead' ? 'no-end' : 'failed'); // 시작 신호도 없으면 남은 줄도 소리가 없다.
    }
    return ending(lost ? 'no-end' : 'done');
  } finally {
    signal?.removeEventListener('abort', stop);
    document.removeEventListener('visibilitychange', onHide);
    release();
  }
}
