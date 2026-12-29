// 줄 따라 말하기: 듣고, 두 번 따라 말하고, 원하면 녹음해 듣는다.
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { Pack } from '../../engine/index.ts';
import { langName } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame } from '../parts/Frame.tsx';
import { Recorder } from '../parts/Recorder.tsx';
import { PlayIcon, Slow, SoundNote, Speaker } from '../parts/Turns.tsx';
import { Words } from '../parts/Words.tsx';
import { isOn, sound, soundTrouble, useSound } from '../sound.ts';
import { StepTop } from './StepTop.tsx';
import { FixButton } from '../sheets/FixSheet.tsx';

const TIMES = 2;

type Props = { pack: Pack; at: number; /** 마지막 줄의 단추 */ last?: string; leave?: string; onNext: () => void; onLeave: () => void };

export function Shadow({ pack, at, last = '다음 단계', leave, onNext, onLeave }: Props) {
  const line = pack.lines[at]!;
  const key = `line:${line.id}`;
  const now = useSound(key);
  const [rounds, setRounds] = useState(0);
  // 한 번 듣고 나면 따라 말한 것으로 한 칸을 채운다.
  useEffect(() => setRounds((n) => Math.max(n, Math.min(TIMES, now.heard))), [now.heard]);
  const trouble = soundTrouble(now, langName(pack.lang));
  return (
    <Frame
      step={line.id} top={<StepTop pack={pack} name="따라 말하기" at={[at + 1, pack.lines.length]} leave={leave} onLeave={onLeave} />}
      foot={
        <div className="foot-pair" data-slow>
          <IconButton label={now.playing ? '멈춤' : '줄 듣기'} icon={<PlayIcon isPlaying={now.playing} />} size="lg" variant="secondary" onClick={() => sound.toggle(key, line.text, pack.lang)} />
          <Slow size="lg" onPlay={() => sound.slow(key, line.text, pack.lang)} />
          <Button label={at === pack.lines.length - 1 ? last : '다음 줄'} size="lg" variant="primary" width="100%" onClick={onNext} />
        </div>
      }
    >
      <div className="hero hero-line">
        <Speaker pack={pack} line={line} isOn />
        <Words when="before" sentence={line.seg ? { lang: pack.lang, text: line.text, seg: line.seg, read: line.read } : { lang: pack.lang, text: line.text }} />
        <p className="ko" data-learn>{line.ko}</p>
        <FixButton target={{ ref: `${pack.id}/${line.id}`, itemIds: [] }} />
        <p className="rounds" data-playing={isOn(now) || undefined}>
          <span>듣고 2회 따라 말하기</span>
          <span className="rounds-marks" aria-hidden="true">
            {Array.from({ length: TIMES }, (_, i) => <i key={i} data-on={i < rounds || undefined}>{i < rounds && <Icon name="check" size={14} />}</i>)}
          </span>
        </p>
        {trouble && <SoundNote>{trouble}</SoundNote>}
      </div>
      <Recorder />
    </Frame>
  );
}
