// 단어 확인: 단어 덱의 아직 만나지 않은 단어를 예문으로 보고 아는지 가린다. 몰랐던 것만 다음 학습일부터 복습에 나온다.
import { useMemo, useState } from 'react';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { CheckStep, DayState } from '../../engine/index.ts';
import { attrsOf } from '../../engine/index.ts';
import { isHeard, useAppState } from '../app.ts';
import { answerParts } from '../attrs.ts';
import { langName, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { AiMark, AttrLine, Cautions } from '../parts/Attrs.tsx';
import { Frame, Progress, Title, TopBar } from '../parts/Frame.tsx';
import type { Mark } from '../parts/pieces.ts';
import { Results } from '../parts/Results.tsx';
import { Slow } from '../parts/Turns.tsx';
import { Words } from '../parts/Words.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { Front } from './Review.tsx';
import { FixButton } from '../sheets/FixSheet.tsx';

type Props = { day: DayState; step: CheckStep; onAnswer: (known: boolean) => void; onLeave: () => void };

export function Check({ day, step, onAnswer, onLeave }: Props) {
  const { snapshot } = useAppState();
  const { item, entry, sentence, index } = step;
  const [isOpen, setOpen] = useState(false);
  const key = `check:${entry.id}`;
  const heard = useSound(key);
  const said = [key, sentence.text, sentence.lang] as const;
  const play = () => sound.play(...said);
  const playSlow = () => sound.slow(...said);
  const marks = useMemo<Mark[]>(() => sentence.spans.map((sp) => ({ key: item.id, ranges: sp.r, state: 'key' })), [sentence, item.id]);
  const top = (
    <TopBar leave={{ label: '홈으로', onPress: onLeave }} end={<span className="count">{index + 1}번째</span>}>
      <Progress index={progressOf(day)} total={100} label="단어 확인" />
    </TopBar>
  );
  if (!isOpen) return <Front step={`${key}:front`} top={top} sentence={sentence} marks={marks} dir={isHeard(step) ? 'listen' : 'read'} heard={heard} onPlay={play} onSlow={playSlow} onOpen={() => setOpen(true)} />;

  const trouble = soundTrouble(heard, langName(sentence.lang));
  return (
    <Frame
      step={`${key}:back`} top={top}
      foot={<Results list={[{ label: '몰랐음', when: '내일부터 복습', onPress: () => onAnswer(false) }, { label: '알았음', when: '복습 없음', onPress: () => onAnswer(true) }]} />}
    >
      <Title isHidden>답</Title>
      <div className="answer">
        <Words sentence={sentence} marks={marks} hasRead={sentence.read !== undefined} />
        {(sentence.ko || entry.ex[0]?.ai) && <p className="ko ko-soft"><span data-learn>{sentence.ko}</span>{entry.ex[0]?.ai && <AiMark />}</p>}
      </div>
      <div className="check-card">
        <div className="check-word">
          <p data-learn><span className="due-lemma" lang={langTag(entry.lang)}>{item.lemma}</span> <span className="due-read">{item.read}</span></p>
          <div className="speak">
            <FixButton target={{ ref: sentence.ref, itemIds: [item.id], entry }} />
            <Slow onPlay={playSlow} />
            <IconButton label="문장 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={play} />
          </div>
        </div>
        <p className="check-ko" data-learn>{item.ko}</p>
        <AttrLine parts={answerParts(attrsOf(item), snapshot.uploads ?? [])} />
        <Cautions item={item} />
        {trouble && <p className="note" role="status">{trouble}</p>}
      </div>
    </Frame>
  );
}

/** 오늘의 확인이 얼마나 남았는지: 시간, 몰랐던 단어의 수, 덱의 남은 단어 가운데 먼저 차는 것 */
function progressOf({ check }: DayState): number {
  if (!check) return 0;
  const share = Math.max(check.secs / Math.max(1, check.budget), check.pending / (2 * Math.max(1, check.quota)), check.at / Math.max(1, check.feed.length));
  return Math.min(99, Math.round(share * 100));
}
