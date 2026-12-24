// 새 상황: 상황과 낱말 힌트를 보고 말한 후 모범 문장과 견준다.
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { Step } from '../../engine/index.ts';
import { dayText, langName, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame } from '../parts/Frame.tsx';
import { findRanges, type Mark } from '../parts/pieces.ts';
import { Results } from '../parts/Results.tsx';
import { Slow, SoundNote } from '../parts/Turns.tsx';
import { Words } from '../parts/Words.tsx';
import { SceneArt } from '../scenes/Scene.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { SpokenAnswer } from './Review.tsx';
import { StepTop } from './StepTop.tsx';

type Props = { step: Extract<Step, { kind: 'tryout' }>; today: number; onResult: (result: 'stuck' | 'other' | 'ok') => void; onLeave: () => void };

export function Tryout({ step, today, onResult, onLeave }: Props) {
  const { pack, tryout, targets } = step;
  const { model } = tryout;
  const give = tryout.give ?? [];
  const [isOpen, setOpen] = useState(false);
  const key = `tryout:${tryout.id}`;
  const now = useSound(key);
  const trouble = soundTrouble(now, langName(pack.lang));
  const spoken = [key, model.text, pack.lang] as const;
  const marks: Mark[] = targets.map(({ item }) => ({ key: item.id, ranges: findRanges(model.text, item.lemma), state: 'key' }));
  const first = (days: (number | null)[]) => {
    const known = days.filter((d) => d !== null);
    return known.length ? dayText(Math.min(...known), today) : null;
  };
  // 말하기 카드가 없으면, 이 대화에 그 표현의 상황 문구가 있을 때만 새로 복습에 들어간다.
  const isNew = targets.some(({ item, card }) => item.kind !== 'word' && (card || pack.lines.some((l) => l.spans.some((sp) => sp.item === item.id && sp.cue))));
  return (
    <Frame
      step={tryout.id} isOpen={isOpen} top={<StepTop pack={pack} name={tryout.when === 'now' ? '새 상황' : '지연 확인'} onLeave={onLeave} />}
      foot={isOpen ? (
        <Results
          list={[
            { label: '막힘', when: first(targets.map((t) => t.ifStuck)) ?? (isNew ? '내일부터' : '기록만'), onPress: () => onResult('stuck') },
            { label: '다른 말로 됨', when: '기록만', onPress: () => onResult('other') },
            { label: '됐음', when: first(targets.map((t) => t.ifOk)) ?? '기록만', onPress: () => onResult('ok') },
          ]}
        />
      ) : <Button label="답 보기" size="lg" variant="primary" width="100%" onClick={() => { setOpen(true); sound.play(...spoken); }} />}
    >
      <div className="board">
        <div className="board-words">
          <p className="board-title" lang={langTag(pack.lang)} data-learn>{pack.title}</p>
          {give.length ? (
            <ul>
              {give.map((g) => (
                <li key={g.text} data-learn>
                  <span className="board-zh" lang={langTag(pack.lang)}>{g.text}</span>
                  <span className="board-read">{g.read}</span>
                  <span className="board-ko">{g.ko}</span>
                </li>
              ))}
            </ul>
          ) : <p className="board-read" data-learn>{pack.titleKo}</p>}
        </div>
        <SceneArt scene={pack.scene} />
      </div>
      <h2 className="cue" data-learn>{tryout.promptKo}</h2>
      <SpokenAnswer isOpen={isOpen}>
        <div className="card-top">
          <Words sentence={{ lang: pack.lang, text: model.text, seg: model.seg, read: model.read }} marks={marks} />
          <IconButton label="문장 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={() => sound.play(...spoken)} />
        </div>
        <div className="card-ko"><p className="ko ko-soft" data-learn>{model.ko}</p><Slow onPlay={() => sound.slow(...spoken)} /></div>
      </SpokenAnswer>
      {trouble && <SoundNote>{trouble}</SoundNote>}
    </Frame>
  );
}
