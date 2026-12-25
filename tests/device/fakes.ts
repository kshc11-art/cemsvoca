// 아이폰의 음성, 마이크, 화면 켜 두기의 대역. tests/check/flow.mjs의 대역처럼 실제로 겪는 함정을 함께 넣는다.
import { mock } from 'node:test';

const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

/** 시간을 조금씩 흘리며 사이마다 약속을 처리한다. */
export async function pass(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 50) {
    mock.timers.tick(Math.min(50, left));
    await new Promise((done) => { setImmediate(done); });
  }
}

export type Voice = { name: string; lang: string; localService: boolean; voiceURI: string };
export const voice = (name: string, lang: string, novelty = false): Voice => ({
  name, lang, localService: true, voiceURI: novelty ? `com.apple.eloquence.${lang}.${name}` : `com.apple.voice.compact.${lang}.${name}`,
});
export const IPHONE_VOICES = [voice('Eddy', 'zh-TW', true), voice('Tingting', 'zh-CN'), voice('Meijia', 'zh-TW'), voice('Albert', 'en-US', true), voice('Samantha', 'en-US')];

// 소리 없는 파일은 앱에서 계속 쓰므로 기기를 바꿔도 남는다. 지난 기기의 부름은 적지 않는다.
const audios = new Set<{ playing: boolean }>();
let calls: string[] = [];
let interrupt = () => {};

class Utterance {
  text: string;
  lang = '';
  rate = 1;
  voice: Voice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(text: string) { this.text = text; }
}

export type PhoneOptions = {
  voices?: Voice[];
  /** 음성 목록이 채워지는 시각(ms) */
  voicesAt?: number;
  lineMs?: number;
  /** 종료 신호가 없는 줄. 시작 신호는 옴 */
  noEnd?: number[];
  /** 아무 신호도 없는 줄 */
  dead?: number[];
  /** 앱이 뒤에 있는 동안 남은 말이 기다리는 줄에 걸려 있음. cancel()을 부르기 전에는 새 말이 나오지 않는다 */
  stuck?: boolean;
  /** 재생을 거절하는 기기 */
  noPlay?: boolean;
  noSynth?: boolean;
  mic?: 'denied' | 'busy' | 'none' | { delay: number };
  recorder?: 'none' | 'throws' | 'empty' | 'error' | 'no-stop';
  noAudioSession?: boolean;
  /** 이 기기에 적어 둔 것(localStorage). null이면 쓸 수 없는 기기 */
  kept?: Record<string, string> | null;
};

let clock = 0;
/** 새 기기 하나를 globalThis에 놓는다. 시간은 mock.timers가 맡는다. */
export function phone(o: PhoneOptions = {}) {
  mock.timers.reset();
  clock += 10_000_000;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: clock });
  const t0 = Date.now();
  const log = {
    spoken: [] as { text: string; lang: string; voice: string | null; rate: number; at: number; session: string; mic: number; heard: boolean }[],
    swallowed: 0, liveMic: 0, micOpened: 0, played: [] as string[], recorded: 0,
    /** 소리에 관한 부름을 온 차례대로 */
    calls: [] as string[],
  };
  calls = log.calls;
  let type = 'auto';
  const session = { get type() { return type; }, set type(to: string) { type = to; log.calls.push(`type ${to}`); } };
  audios.forEach((a) => { a.playing = false; });
  // 페이지의 <audio>와 마이크는 읽는 소리와 다른 자리를 쓰고, 그쪽이 켜져 있거나 켜지면 읽는 소리가 끊긴다(신호는 그대로 온다).
  const media = () => [...audios].some((a) => a.playing) || log.liveMic > 0;
  interrupt = () => { const last = log.spoken.at(-1); if (current && last) last.heard = false; };

  let current: { u: Utterance; timer: ReturnType<typeof setTimeout> | undefined } | null = null;
  let cancelledAt = -Infinity;
  const synth = {
    stuck: o.stuck ?? false,
    get speaking() { return synth.stuck || current !== null; },
    pending: false,
    getVoices: () => (Date.now() - t0 >= (o.voicesAt ?? 0) ? o.voices ?? IPHONE_VOICES : []),
    resume() { log.calls.push('resume'); },
    speak(u: Utterance) {
      log.calls.push('speak');
      if (current) throw new Error('두 발화가 겹침');
      if (Date.now() - cancelledAt < 100) { log.swallowed += 1; return; } // cancel() 직후의 speak()는 삼켜진다.
      const n = log.spoken.length;
      log.spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name ?? null, rate: u.rate, at: Date.now() - t0, session: type, mic: log.liveMic, heard: !media() && !synth.stuck });
      current = { u, timer: undefined };
      if (synth.stuck || o.dead?.includes(n)) return;
      queueMicrotask(() => u.onstart?.());
      if (o.noEnd?.includes(n)) return;
      current.timer = setTimeout(() => { current = null; u.onend?.(); }, o.lineMs ?? 500);
    },
    cancel() {
      log.calls.push('cancel');
      cancelledAt = Date.now();
      synth.stuck = false;
      if (!current) return;
      const { u, timer } = current;
      clearTimeout(timer);
      current = null;
      u.onerror?.({ error: 'interrupted' }); // WebKit은 cancel()이 돌아오기 전에 부른다.
    },
  };

  class FakeAudio extends EventTarget {
    src: string;
    playing = false;
    onplaying: (() => void) | null = null;
    currentTime = 0;
    error: unknown = null;
    #timer: ReturnType<typeof setTimeout> | undefined;
    constructor(src: string) { super(); this.src = src; audios.add(this); }
    async play() {
      calls.push('audio');
      if (o.noPlay) throw new DOMException('', 'NotAllowedError');
      this.playing = true;
      interrupt();
      queueMicrotask(() => { this.onplaying?.(); this.dispatchEvent(new Event('playing')); });
      log.played.push(type);
      clearTimeout(this.#timer);
      this.#timer = setTimeout(() => { this.playing = false; this.dispatchEvent(new Event('ended')); }, 800);
    }
    removeAttribute() { this.src = ''; }
    load() {}
    pause() { if (this.playing) calls.push('pause'); this.playing = false; clearTimeout(this.#timer); }
  }

  class Recorder extends EventTarget {
    static isTypeSupported(type: string) { return type.startsWith('audio/mp4'); }
    mimeType: string;
    state = 'inactive';
    constructor(_stream: unknown, { mimeType = '' }: { mimeType?: string } = {}) {
      super();
      if (o.recorder === 'throws') throw new DOMException('', 'NotSupportedError');
      this.mimeType = mimeType;
    }
    start() {
      this.state = 'recording';
      log.recorded += 1;
      if (o.recorder === 'error') setTimeout(() => this.dispatchEvent(new Event('error')), 100);
    }
    stop() {
      this.state = 'inactive';
      if (o.recorder === 'no-stop') return;
      setTimeout(() => {
        this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(o.recorder === 'empty' ? [] : ['sound'], { type: this.mimeType }) }));
        this.dispatchEvent(new Event('stop'));
      }, 0);
    }
  }

  const getUserMedia = async () => {
    if (o.mic === 'denied') throw new DOMException('', 'NotAllowedError');
    if (o.mic === 'busy') throw new DOMException('', 'NotReadableError');
    if (typeof o.mic === 'object') await new Promise((done) => { setTimeout(done, (o.mic as { delay: number }).delay); });
    log.liveMic += 1;
    log.micOpened += 1;
    log.calls.push('mic');
    const track = Object.assign(new EventTarget(), { live: true, stop() { if (track.live) { track.live = false; log.liveMic -= 1; log.calls.push('mic off'); } } });
    lastTrack = track;
    return { getTracks: () => [track] };
  };
  let lastTrack: EventTarget | null = null;

  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const nav: Record<string, unknown> = { mediaDevices: o.mic === 'none' ? undefined : { getUserMedia } };
  if (!o.noAudioSession) nav.audioSession = session;
  put('navigator', nav);
  put('document', doc);
  const notes = new Map(Object.entries(o.kept ?? {}));
  put('localStorage', o.kept === null ? undefined : { getItem: (k: string) => notes.get(k) ?? null, setItem: (k: string, v: string) => { notes.set(k, v); }, removeItem: (k: string) => { notes.delete(k); } });
  put('speechSynthesis', o.noSynth ? undefined : synth);
  put('SpeechSynthesisUtterance', Utterance);
  put('Audio', FakeAudio);
  put('MediaRecorder', o.recorder === 'none' ? undefined : Recorder);
  return {
    log, session, nav, doc,
    endTrack: () => lastTrack?.dispatchEvent(new Event('ended')),
    show(state: 'visible' | 'hidden') { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); },
  };
}

/** 약속이 아직 진행 중인지 본다. */
export async function settled<T>(p: Promise<T>): Promise<{ value: T } | null> {
  let out: { value: T } | null = null;
  void p.then((value) => { out = { value }; });
  await new Promise((done) => { setImmediate(done); });
  return out;
}
