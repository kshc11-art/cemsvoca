// 줄 보기: 지난 줄은 글로, 지금 줄은 조각으로, 남은 줄은 길이로만.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { DayState, Pack } from '../../engine/index.ts';
import { lineSentence } from '../../engine/index.ts';
import type { DayMove } from '../app.ts';
import { langName } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame } from '../parts/Frame.tsx';
import { Gloss, nextNote, openPiece, type Opened, Slip } from '../parts/Gloss.tsx';
import { BlankTurn, PastTurn, PlayIcon, Slow, SoundNote, Speaker, Turns } from '../parts/Turns.tsx';
import { Words } from '../parts/Words.tsx';
import { isOn, sound, soundTrouble, useSound } from '../sound.ts';
import { StepTop } from './StepTop.tsx';
import { FixButton } from '../sheets/FixSheet.tsx';

type Props = { day: DayState; pack: Pack; at: number; level: number; send: (e: DayMove) => void; onUndo: (itemIds: string[]) => void; onLeave: () => void };

export function Lines({ day, pack, at, level, send, onUndo, onLeave }: Props) {
  const line = pack.lines[at]!;
  const sentence = lineSentence(pack, line);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [hasKo, setKo] = useState(false);
  const card = useRef<HTMLLIElement>(null);
  const key = `line:${line.id}`;
  const now = useSound(key);
  const past = useSound(`past:${pack.id}`);
  const [pastLine, setPastLine] = useState<number | null>(null);
  /** 번역 쪽지가 열린 지난 줄 */
  const [noteOn, setNoteOn] = useState<number | null>(null);
  const playPast = (i: number) => { setPastLine(i); sound.play(`past:${pack.id}`, pack.lines[i]!.text, pack.lang); };
  const trouble = soundTrouble(now, langName(pack.lang)) ?? soundTrouble(past, langName(pack.lang));
  useEffect(() => { void card.current?.scrollIntoView({ block: 'nearest' }); }, [hasKo]);

  const isLast = at === pack.lines.length - 1;
  return (
    <Frame
      step={line.id} className="frame-lines" top={<StepTop pack={pack} name="줄 보기" at={[at + 1, pack.lines.length]} onLeave={onLeave} />}
      foot={
        <div className="foot-pair" data-slow>
          <IconButton label={now.playing ? '멈춤' : '줄 듣기'} icon={<PlayIcon isPlaying={now.playing} />} size="lg" variant="secondary" onClick={() => sound.toggle(key, line.text, pack.lang)} />
          <Slow size="lg" onPlay={() => sound.slow(key, line.text, pack.lang)} />
          <Button label={isLast ? '따라 말하기' : '다음 줄'} size="lg" variant="primary" width="100%" onClick={() => send({ type: 'next' })} />
        </div>
      }
    >
      <Turns label="대화">
        {pack.lines.slice(0, at).map((l, i) => (
          <PastTurn key={l.id} pack={pack} line={l} isOn={isOn(past) && pastLine === i} onPlay={() => { setOpened(null); setNoteOn(noteOn === i ? null : i); playPast(i); }}
            note={noteOn === i && <Slip label="줄 뜻" isUpper rects={(li) => [li.querySelector('.turn-text')!.getBoundingClientRect()]} onClose={() => setNoteOn(null)} head={<><p className="slip-ko" data-learn>{l.ko}</p><IconButton label="줄 듣기" icon={<Icon name="sound" size={20} />} variant="ghost" size="sm" onClick={() => playPast(i)} /></>} />} />
        ))}
        <li className="turn-now" ref={card} aria-current="true">
          <Speaker pack={pack} line={line} isOn />
          <Words
            sentence={sentence} size="card" when="before" marks={opened ? [opened.mark] : []} hasRead={level <= 1 || opened !== null}
            press={({ pieces, mark }) => {
              const found = openPiece(sentence, pieces[0]!, day.items);
              if (!found) return null;
              const isShown = opened !== null && mark?.key === opened.mark.key;
              return {
                label: `${pieces.map((p) => p.text).join('')} 뜻`, expanded: isShown,
                onPress: () => {
                  setNoteOn(null);
                  setOpened(isShown ? null : found);
                  if (!isShown) send({ type: 'lookup', itemId: found.itemId, line: at, pos: found.pos });
                },
              };
            }}
          />
          {opened && <Gloss opened={opened} lang={pack.lang} note={(item) => nextNote(item, pack.kind === 'reading' ? 'read' : 'listen', day.cards, day.day)} undo={{ dir: 'listen', run: onUndo }} onClose={() => setOpened(null)} />}
          <div className="turn-ko">
            {hasKo ? <p className="ko ko-soft" data-learn>{line.ko}</p> : <Button label="줄 뜻" variant="ghost" size="sm" onClick={() => setKo(true)} />}
            <FixButton target={{ ref: `${pack.id}/${line.id}`, itemIds: opened ? [opened.itemId] : [] }} />
          </div>
          {trouble && <SoundNote>{trouble}</SoundNote>}
        </li>
        {pack.lines.slice(at + 1).map((l) => <BlankTurn key={l.id} pack={pack} line={l} state="wait" />)}
      </Turns>
    </Frame>
  );
}
