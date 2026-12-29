// 대화의 뼈대. 글을 보이지 않는 단계에서는 줄마다 말한 사람과 길이만 그린다.
import type { ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Line, Pack } from '../../engine/index.ts';
import { langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { readSecs } from '../sound.ts';

const speakerOf = (pack: Pack, line: Line) => pack.speakers?.find((s) => s.id === line.sp);

export function Speaker({ pack, line, isOn = false }: { pack: Pack; line: Line; isOn?: boolean }) {
  const who = speakerOf(pack, line);
  return who ? <span className="turn-who" lang={langTag(pack.lang)} data-on={isOn || undefined} data-learn>{who.name}</span> : null;
}

export function BlankTurn({ pack, line, state, rate = 1 }: { pack: Pack; line: Line; state: 'wait' | 'now' | 'heard'; rate?: number }) {
  const who = speakerOf(pack, line);
  // 4초쯤 걸리는 줄이 가장 긴 막대다.
  const size = Math.min(1, readSecs(line.text, pack.lang) / 4);
  return (
    <li className="turn" data-state={state} data-side={line.sp === pack.speakers?.[1]?.id ? 'b' : 'a'} aria-current={state === 'now' || undefined}>
      <Speaker pack={pack} line={line} isOn={state === 'now'} />
      <span className="vh">{state === 'now' ? '재생 중' : state === 'heard' ? '들음' : '대기'}</span>
      <span className="turn-bar" style={{ inlineSize: `${Math.round(30 + size * 70)}%`, ['--secs' as string]: `${readSecs(line.text, pack.lang, rate).toFixed(2)}s` }} title={who?.roleKo} aria-hidden="true"><i /></span>
    </li>
  );
}

/** 지난 줄. 누르면 그 줄을 다시 읽는다 */
/** note: 누른 줄의 번역 쪽지 */
export function PastTurn({ pack, line, isOn, onPlay, note }: { pack: Pack; line: Line; isOn: boolean; onPlay: () => void; note?: ReactNode }) {
  return (
    <li className="turn" data-state="past" data-on={isOn || undefined}>
      <Speaker pack={pack} line={line} isOn={isOn} />
      <button type="button" className="turn-text" lang={langTag(pack.lang)} onClick={onPlay} data-learn>{line.text}</button>
      {note}
    </li>
  );
}

export function Turns({ children, label }: { children: ReactNode; label: string }) {
  return <ol className="turns" aria-label={label}>{children}</ol>;
}

export function SoundNote({ children }: { children: ReactNode }) {
  return <p className="note" role="status">{children}</p>;
}

export const PlayIcon = ({ isPlaying }: { isPlaying: boolean }) => <Icon name={isPlaying ? 'stop' : 'sound'} />;

/** 소리 단추 곁의 [느리게]. 소리를 다시 듣는 곳마다 있다 */
export const Slow = ({ onPlay, size = 'sm', isDisabled }: { onPlay: () => void; size?: 'sm' | 'lg'; isDisabled?: boolean }) => (
  <Button className="slow" label="느리게" variant="ghost" size={size} isDisabled={isDisabled} onClick={onPlay} />
);
