// 처음 듣기, 다시 듣기, 이어 따라 말하기: 글 없이 대화 전체를 듣는다.
import { Button } from '@astryxdesign/core/Button';
import type { Pack } from '../../engine/index.ts';
import { langName } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame } from '../parts/Frame.tsx';
import { Recorder } from '../parts/Recorder.tsx';
import { BlankTurn, SoundNote, Turns } from '../parts/Turns.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { StepTop } from './StepTop.tsx';

/** 따라 말할 틈: 줄 사이를 이만큼 비운다 */
const SHADOW_GAP_MS = 2600;
const WHOLE_MS = 90_000;

type Props = { pack: Pack; kind: 'first' | 'again' | 'shadow'; next: string; onNext: () => void; onLeave: () => void };

const NAME = { first: '처음 듣기', again: '다시 듣기', shadow: '이어 따라 말하기' };

export function Listen({ pack, kind, next, onNext, onLeave }: Props) {
  const key = `whole:${pack.id}:${kind}`;
  const now = useSound(key);
  const isOver = now.end !== null;
  const trouble = soundTrouble(now, langName(pack.lang));
  const play = () => (now.playing ? sound.stop() : sound.play(key, pack.lines.map((l) => l.text), pack.lang, kind === 'shadow' ? { gapMs: SHADOW_GAP_MS } : {}));
  const stateOf = (i: number) => (now.line === i ? 'now' : isOver || i < now.read ? 'heard' : 'wait');

  // 듣기 전에는 듣기가, 들은 후에는 다음이 채운 단추다. 두 단추의 자리는 같다.
  const listen = <Button key="listen" label={now.playing ? '멈춤' : isOver ? '다시 듣기' : '듣기'} icon={<Icon name={now.playing ? 'stop' : isOver ? 'replay' : 'play'} size={20} />} size="lg" variant={isOver ? 'ghost' : 'primary'} width="100%" onClick={play} />;
  const go = <Button key="go" label={next} size="lg" variant={isOver ? 'primary' : 'ghost'} width="100%" onClick={onNext} />;
  return (
    <Frame
      step={kind} className="frame-listen" top={<StepTop pack={pack} name={NAME[kind]} onLeave={onLeave} />}
      foot={
        <div className="foot-stack">{isOver ? [go, listen] : [listen, go]}</div>
      }
    >
      <Turns label="대화">
        {pack.lines.map((line, i) => <BlankTurn key={line.id} pack={pack} line={line} state={stateOf(i)} />)}
      </Turns>
      {trouble && <SoundNote>{trouble}</SoundNote>}
      {kind === 'shadow' && <Recorder maxMs={WHOLE_MS} />}
    </Frame>
  );
}
