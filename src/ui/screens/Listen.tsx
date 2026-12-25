// 처음 듣기, 다시 듣기, 이어 따라 말하기: 글 없이 대화 전체를 듣는다.
import { type ReactNode, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Pack } from '../../engine/index.ts';
import { langName } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame } from '../parts/Frame.tsx';
import { Recorder } from '../parts/Recorder.tsx';
import { BlankTurn, Slow, SoundNote, Turns } from '../parts/Turns.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { SoundCheck } from './SoundCheck.tsx';
import { StepTop } from './StepTop.tsx';

/** 따라 말할 틈: 줄 사이를 이만큼 비운다 */
const SHADOW_GAP_MS = 2600;
const WHOLE_MS = 90_000;

type Props = {
  pack: Pack; kind: 'first' | 'again' | 'shadow'; next: string;
  /** 다시 들을 수 있는 횟수(5.7). 없으면 몇 번이든 */
  replays?: number;
  leave?: string; /** 다른 것 하기 */ other?: ReactNode; onNext: () => void; onLeave: () => void;
};

const NAME = { first: '처음 듣기', again: '다시 듣기', shadow: '이어 따라 말하기' };

export function Listen({ pack, kind, next, replays = Infinity, leave, other, onNext, onLeave }: Props) {
  const key = `whole:${pack.id}:${kind}`;
  const now = useSound(key);
  const [isChecking, setChecking] = useState(false);
  const isOver = now.end !== null;
  // 멈춘 것까지 한 번이라도 들었으면 다음이 채운 단추다. 단추의 자리는 바꾸지 않는다.
  const isHeard = !now.playing && (isOver || now.spent > 0);
  const left = 1 + replays - now.spent;
  const name = now.playing ? '멈춤' : !isHeard ? '듣기' : now.spent > 0 && left > 0 && left < Infinity ? `다시 듣기 ${left}회` : '다시 듣기';
  const trouble = soundTrouble(now, langName(pack.lang));
  const what = [key, pack.lines.map((l) => l.text), pack.lang, kind === 'shadow' ? { gapMs: SHADOW_GAP_MS } : {}] as const;
  const stateOf = (i: number) => (now.line === i ? 'now' : isOver || i < now.read ? 'heard' : 'wait');

  if (isChecking) return <SoundCheck onClose={() => setChecking(false)} />;
  return (
    <Frame
      step={kind} className="frame-listen" top={<StepTop pack={pack} name={NAME[kind]} leave={leave} onLeave={onLeave} />}
      foot={
        <div className="foot-stack">
          <div className="foot-pair" data-end>
            <Button label={name} icon={<Icon name={now.playing ? 'stop' : isHeard ? 'replay' : 'play'} size={20} />} size="lg" variant={isHeard ? 'ghost' : 'primary'} width="100%" isDisabled={!now.playing && left <= 0} onClick={() => sound.toggle(...what)} />
            <Slow size="lg" isDisabled={left - (now.playing && now.read > 0 ? 1 : 0) <= 0} onPlay={() => sound.slow(...what)} />
          </div>
          <Button label={next} size="lg" variant={isHeard ? 'primary' : 'ghost'} width="100%" onClick={onNext} />
        </div>
      }
    >
      <Turns label="대화">
        {pack.lines.map((line, i) => <BlankTurn key={line.id} pack={pack} line={line} state={stateOf(i)} rate={now.rate} />)}
      </Turns>
      {trouble && <SoundNote>{trouble}</SoundNote>}
      {/* 신호는 왔는데 안 들린 것은 앱이 모른다. 다녀오면 이 화면의 들은 횟수를 처음부터 센다 */}
      <Button className="sound-help" label="소리 안 들림" variant="ghost" size="sm" onClick={() => { sound.reset(); setChecking(true); }} />
      {other}
      {kind === 'shadow' && <Recorder maxMs={WHOLE_MS} />}
    </Frame>
  );
}
