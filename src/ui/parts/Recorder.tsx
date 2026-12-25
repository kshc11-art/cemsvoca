// 내 소리 녹음과 다시 듣기. 녹음은 이 화면을 떠나면 지워진다.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { record, type Clip, type RecordError, type Recording } from '../../device/index.ts';
import { Icon } from '../icons.tsx';

const TROUBLE: Record<Exclude<RecordError, 'cancelled'>, string> = {
  denied: '마이크 허용 안 됨 · 기기 설정에서 변경', unsupported: '녹음 기능 없음', failed: '녹음 안 됨',
};

type Mode = { is: 'empty' } | { is: 'asking' } | { is: 'recording'; from: number } | { is: 'ready'; isPlaying: boolean };

export function Recorder({ maxMs, onReady }: { maxMs?: number; onReady?: () => void }) {
  const [mode, setMode] = useState<Mode>({ is: 'empty' });
  const [trouble, setTrouble] = useState<string | null>(null);
  const clip = useRef<Clip | null>(null);
  const recording = useRef<Recording | null>(null);
  const leave = useRef<AbortController | null>(null);

  useEffect(() => {
    leave.current = new AbortController();
    return () => {
      leave.current?.abort();
      clip.current?.dispose();
      clip.current = null;
    };
  }, []);

  const start = () => {
    clip.current?.dispose();
    clip.current = null;
    setTrouble(null);
    setMode({ is: 'asking' });
    const signal = leave.current!.signal;
    recording.current = record({ maxMs, signal, onStart: () => setMode({ is: 'recording', from: Date.now() }) });
    void recording.current.done.then((result) => {
      recording.current = null;
      if (signal.aborted) return;
      if (result.ok) {
        clip.current = result.clip;
        onReady?.();
        setMode({ is: 'ready', isPlaying: false });
      } else {
        setMode({ is: 'empty' });
        if (result.error !== 'cancelled') setTrouble(TROUBLE[result.error]);
      }
    });
  };

  const listen = () => {
    const mine = clip.current;
    if (!mine) return;
    setMode({ is: 'ready', isPlaying: true });
    void mine.play(leave.current!.signal).then((end) => {
      if (clip.current !== mine) return;
      setMode({ is: 'ready', isPlaying: false });
      if (end === 'failed') setTrouble('소리 재생 안 됨');
    });
  };

  const isBusy = mode.is === 'asking' || mode.is === 'recording';
  return (
    <div className="recorder">
      {mode.is === 'ready' ? (
        <button type="button" className="round" data-on={mode.isPlaying || undefined} onClick={listen} aria-label="내 소리 듣기"><Icon name="play" size={30} filled /></button>
      ) : (
        <button
          type="button" className="round" data-recording={mode.is === 'recording' || undefined} aria-label={isBusy ? '녹음 마침' : '녹음'}
          onClick={isBusy ? () => recording.current?.stop() : start}
        >
          <Icon name={isBusy ? 'stop' : 'mic'} size={isBusy ? 24 : 30} filled={isBusy} />
        </button>
      )}
      <span className="round-label" aria-hidden="true">
        {mode.is === 'ready' ? '내 소리 듣기' : mode.is === 'recording' ? <>녹음 중 <Elapsed from={mode.from} /></> : mode.is === 'asking' ? '마이크 준비' : '녹음'}
      </span>
      <div className="recorder-more">
        {mode.is === 'ready' && <Button label="다시 녹음" variant="ghost" size="sm" onClick={start} />}
        {trouble && <p className="note" role="status">{trouble}</p>}
      </div>
    </div>
  );
}

function Elapsed({ from }: { from: number }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSecs(Math.floor((Date.now() - from) / 1000)), 250);
    return () => clearInterval(timer);
  }, [from]);
  return <span>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>;
}
