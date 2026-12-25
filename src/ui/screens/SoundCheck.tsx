// 소리 확인: 두 음성의 문장을 읽고 들렸는지 묻는다. 차례는 sound.ts의 checkStep, 들린 방식은 이 기기에서 쓴다.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { findVoice, keepSoundCheck, playTone, speak } from '../../device/index.ts';
import { langOf } from '../../lang/index.ts';
import { APP_VERSION } from '../../version.ts';
import { clock } from '../app.ts';
import { langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { Recorder } from '../parts/Recorder.tsx';
import { checkStep, checkText, iosVersion, readSecs, wayName, wayOf, type SoundAsk, type SoundTry } from '../sound.ts';

/** 두 문장 모두 대상 아이폰에서 들은 것이다(check 0.1.1) */
const LINES = [
  { lang: 'zh-TW', name: '중국어', text: '你好，請問要喝什麼？' },
  { lang: 'en', name: '영어', text: 'He got up at three every morning, burned the first few batches, and kept at it.' },
] as const;
const ttsOf = (lang: string) => langOf(lang)!.ttsLang;
const RECORD_MS = 5000;

const TITLE: Record<SoundAsk, string> = { plain: '문장 듣기', tone: '신호음', again: '문장 한 번 더', session: '방법 2', clip: '방법 3', record: '녹음 후 듣기' };
const SIGNAL: Record<string, string> = { start: '시작', end: '끝', none: '신호 없음', 'no end': '끝 신호 없음', clip: '무음 재생', playing: '재생', ended: '끝' };
const signalName = (name: string) => SIGNAL[name] ?? name.replace(/^error/, '오류');

const isHomeApp = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function SoundCheck({ onClose }: { onClose: () => void }) {
  const [tries, setTries] = useState<SoundTry[]>([]);
  const [isRecord, setRecord] = useState(false);
  /** 음성의 이름. undefined: 찾는 중, null: 없음 */
  const [voices, setVoices] = useState<(string | null | undefined)[]>([undefined, undefined]);
  useEffect(() => {
    const left = new AbortController();
    void Promise.all(LINES.map((l) => findVoice(ttsOf(l.lang), left.signal))).then((found) => { if (!left.signal.aborted) setVoices(found.map((v) => v?.name ?? null)); });
    return () => left.abort();
  }, []);
  const step = checkStep(tries);
  const add = (one: SoundTry) => {
    const all = [...tries, one];
    const next = checkStep(all);
    setTries(all);
    if (one.ask === 'record') setRecord(false);
    else if (next.is === 'over') keepSoundCheck({ way: next.way ?? 'plain', isHeard: next.way !== null, at: clock().ms });
  };
  if (isRecord) return <Ask key="record" ask="record" voices={voices} onAnswer={add} onClose={onClose} />;
  if (step.is === 'ask') return <Ask key={step.ask} ask={step.ask} voices={voices} onAnswer={add} onClose={onClose} />;

  const { way, stuck } = step;
  const isRecorded = tries.some((t) => t.ask === 'record');
  return (
    <Frame
      step={`sound:over:${isRecorded}`} className="frame-sound" top={<Top onClose={onClose} />}
      foot={
        <div className="foot-stack">
          <Button label="닫기" size="lg" variant="primary" width="100%" onClick={onClose} />
          {way && !isRecorded ? <Button label="녹음 후 듣기도 확인" size="md" variant="ghost" width="100%" onClick={() => setRecord(true)} />
            : !way && <Button label="처음부터 다시" size="md" variant="ghost" width="100%" onClick={() => setTries([])} />}
        </div>
      }
    >
      <Title><span className={way ? 'key-right' : 'key-right sound-silent'}><Icon name={way ? 'right' : 'wrong'} size={26} />{way ? '들림' : stuck === 'voice' ? '음성만 안 들림' : '안 들림'}</span></Title>
      {way && way !== 'plain' && <p className="note">쓰는 방식 {wayName(way)}</p>}
      {stuck && <Look what={stuck === 'output' ? ['volume', 'bluetooth'] : ['silent', 'reopen']} />}
      <Copied text={checkText(tries, { version: APP_VERSION, ios: iosVersion(navigator.userAgent, CSS.supports('anchor-name', '--a')), isHomeApp: isHomeApp(), voices: voices.map((v) => v ?? null) })} />
    </Frame>
  );
}

const Top = ({ onClose }: { onClose: () => void }) => <TopBar leave={{ label: '뒤로', icon: 'back', onPress: onClose }}><p className="step-title">소리 확인</p></TopBar>;

const LOOK = {
  silent: ['무음 모드', '끄기'], volume: ['음량', '소리가 나는 동안 옆 단추로 올리기'], bluetooth: ['블루투스', '이어폰, 스피커, 차와 연결 끊기'], reopen: ['앱', '완전히 닫고 다시 열기'],
} as const;
const Look = ({ what }: { what: (keyof typeof LOOK)[] }) => (
  <section className="sound-look">
    <h2>아이폰에서 볼 것</h2>
    <dl>{what.map((one) => <div key={one}><dt>{LOOK[one][0]}</dt><dd>{LOOK[one][1]}</dd></div>)}</dl>
  </section>
);

type AskProps = { ask: SoundAsk; voices: (string | null | undefined)[]; onAnswer: (one: SoundTry) => void; onClose: () => void };

function Ask({ ask, voices, onAnswer, onClose }: AskProps) {
  /** turn: 몇 번째 듣기인지. line: 나고 있는 문장 */
  const [now, setNow] = useState<{ turn: number; isPlaying: boolean; line: number | null; read: number }>({ turn: 0, isPlaying: false, line: null, read: 0 });
  const [isReady, setReady] = useState(ask !== 'record');
  const run = useRef<AbortController | null>(null);
  const signals = useRef<{ from: number; list: string[] }>({ from: 0, list: [] });
  useEffect(() => () => run.current?.abort(), []);
  // 없다고 밝혀진 음성만 뺀다. 목록이 아직 오지 않았으면 언어만으로 읽는다
  const lines = LINES.filter((_, i) => voices[i] !== null);
  const missing = LINES.filter((_, i) => voices[i] === null).map((l) => l.name);
  const isTone = ask === 'tone';

  const mark = (name: string) => { const { from, list } = signals.current; list.push(`${signalName(name)} ${((performance.now() - from) / 1000).toFixed(1)}`); };
  const play = () => {
    run.current?.abort();
    const mine = new AbortController();
    run.current = mine;
    signals.current = { from: performance.now(), list: [] };
    // 소리는 누른 이 순간에 시작한다. 화면은 그다음이다
    const playing = isTone ? playTone().then((list) => { if (run.current === mine) list.forEach(mark); })
      : speak(lines.map((l) => ({ text: l.text, lang: ttsOf(l.lang) })), ttsOf('zh-TW'), {
        way: wayOf(ask), signal: mine.signal, onEvent: (name) => { if (run.current === mine) mark(name); },
        onLine: (line) => { if (run.current === mine) setNow((old) => ({ ...old, line, read: line ?? old.read + 1 })); },
      });
    setNow((old) => ({ turn: old.turn + 1, isPlaying: true, line: null, read: 0 }));
    void playing.then(() => { if (run.current === mine) setNow((old) => ({ ...old, isPlaying: false, line: null })); });
  };
  const answer = (isHeard: boolean) => { mark('답'); onAnswer({ ask, isHeard, signals: signals.current.list.join(', ') }); };
  const isPlayed = now.turn > 0;
  return (
    <Frame
      step={`sound:${ask}`} className="frame-sound" top={<Top onClose={onClose} />}
      foot={
        <div className="foot-stack">
          <Button label={isPlayed ? '다시 듣기' : isTone ? '신호음 듣기' : '문장 듣기'} icon={<Icon name={isPlayed ? 'replay' : 'play'} size={20} />} size="lg" variant={isPlayed ? 'ghost' : 'primary'} width="100%" isDisabled={!isReady || (!isTone && !lines.length)} onClick={play} />
          <div className="foot-pair">
            <Button label="안 들림" size="lg" variant="secondary" width="100%" isDisabled={!isPlayed && lines.length > 0} onClick={() => answer(false)} />
            <Button label="들림" size="lg" variant="secondary" width="100%" isDisabled={!isPlayed} onClick={() => answer(true)} />
          </div>
        </div>
      }
    >
      <Title>{TITLE[ask]}</Title>
      {ask === 'plain' && <p className="note">무음 모드 끄기 · 음량 올리기</p>}
      {ask === 'again' && <Look what={['silent', 'volume', 'bluetooth']} />}
      {ask === 'record' && <Recorder maxMs={RECORD_MS} onReady={() => setReady(true)} />}
      {isTone ? <p className="note">짧은 소리 하나 · 음성 아님</p> : (
        <>
          <ol className="sound-lines" aria-label="읽을 문장">
            {lines.map((l, i) => (
              <li key={l.lang} className="turn" data-state={now.line === i ? 'now' : isPlayed && i < now.read ? 'heard' : 'wait'}>
                <p lang={langTag(l.lang)} data-learn>{l.text}</p>
                <span key={now.turn} className="turn-bar" style={{ ['--secs' as string]: `${readSecs(l.text, l.lang).toFixed(2)}s` }} aria-hidden="true"><i /></span>
              </li>
            ))}
          </ol>
          <p className="note">도중에 끊기거나 하나만 들리면 안 들림</p>
        </>
      )}
      <p className="note" role="status">{missing.length > 0 ? `${missing.join(', ')} 음성 없음` : now.isPlaying ? <span className="vh">재생 중</span> : null}</p>
    </Frame>
  );
}

function Copied({ text }: { text: string }) {
  const [done, setDone] = useState<boolean | null>(null);
  const copy = () => { void Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setDone(true), () => setDone(false)); };
  return (
    <section className="sound-said">
      <h2>확인한 내용</h2>
      <pre>{text}</pre>
      <Button label={done ? '복사 완료' : '복사'} size="md" variant="secondary" width="100%" onClick={copy} />
      <p className="note" role="status">{done === false && '복사 안 됨 · 위의 글을 길게 눌러 복사'}</p>
    </section>
  );
}
