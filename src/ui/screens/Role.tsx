// 역할 말하기: 상대의 줄은 소리로만, 내 줄은 상황을 보고 말한 후 답을 연다.
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { Card, Item, Step } from '../../engine/index.ts';
import { cardKey } from '../../engine/index.ts';
import { partnerLines } from '../app.ts';
import { langName, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame } from '../parts/Frame.tsx';
import { Results } from '../parts/Results.tsx';
import { BlankTurn, Slow, SoundNote, Turns } from '../parts/Turns.tsx';
import { Words } from '../parts/Words.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { SpokenAnswer } from './Review.tsx';
import { StepTop } from './StepTop.tsx';
import { FixButton } from '../sheets/FixSheet.tsx';

type Props = { step: Extract<Step, { kind: 'role' }>; cards: Record<string, Card>; onResult: (ok: boolean) => void; onLeave: () => void };

export function Role({ step, cards, onResult, onLeave }: Props) {
  const { pack, speaker } = step;
  const line = pack.lines[step.line]!;
  const mine = pack.lines.map((l, i) => (l.sp === speaker ? i : -1)).filter((i) => i >= 0);
  const partner = partnerLines(step);
  const me = pack.speakers?.find((s) => s.id === speaker);
  const [isOpen, setOpen] = useState(false);
  const announce = useAnnounce();
  const theirs = useSound(`role:${step.line}`);
  const answer = useSound(`answer:${line.id}`);
  const trouble = soundTrouble(theirs, langName(pack.lang)) ?? soundTrouble(answer, langName(pack.lang));
  const said = [`role:${step.line}`, partner.map((l) => l.text), pack.lang] as const;
  const spoken = [`answer:${line.id}`, line.text, pack.lang] as const;
  // 막히면 그 줄의 문형과 굳은 표현이 말하기 복습에 나온다. 처음이면 내일부터, 복습하던 것과 보류한 것은 내일 다시(5.9).
  const kept = line.spans.filter((sp) => sp.cue).flatMap((sp) => pack.items.find((it) => it.id === sp.item && it.kind !== 'word') ?? []);
  const isKnown = (it: Item) => cards[cardKey({ itemId: it.id, dir: 'produce' })]?.s !== undefined;
  const ifStuck = !kept.length ? '기록만' : kept.every(isKnown) ? '내일 다시' : '내일부터 복습';
  return (
    <Frame
      step={line.id} isOpen={isOpen} top={<StepTop pack={pack} name="역할 말하기" at={[mine.indexOf(step.line) + 1, mine.length]} onLeave={onLeave} />}
      foot={isOpen ? (
        <Results
          list={[
            { label: '막힘', when: ifStuck, onPress: () => { announce(`막힘 ${kept.map((it) => it.lemma).join(', ')} ${ifStuck}`); onResult(false); } },
            { label: '됐음', when: '기록만', onPress: () => onResult(true) },
          ]}
        />
      ) : <Button label="답 보기" size="lg" variant="primary" width="100%" onClick={() => { setOpen(true); sound.play(...spoken); }} />}
    >
      {partner.length > 0 && (
        <div className="partner">
          <Turns label="상대의 말">
            {partner.map((l, i) => <BlankTurn key={l.id} pack={pack} line={l} state={theirs.line === i ? 'now' : theirs.heard > 0 ? 'heard' : 'wait'} rate={theirs.rate} />)}
          </Turns>
          <div className="speak">
            <Slow onPlay={() => sound.slow(...said)} />
            <IconButton label="상대의 말 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={() => sound.play(...said)} />
          </div>
        </div>
      )}
      {me && <p className="cue-who">내 역할 <span lang={langTag(pack.lang)} data-learn>{me.name}</span> <span data-learn>{me.roleKo}</span></p>}
      <h2 className="cue" data-learn>{line.cueKo ?? line.ko}</h2>
      <SpokenAnswer isOpen={isOpen}>
        <div className="card-top">
          <Words sentence={{ lang: pack.lang, text: line.text, seg: line.seg, read: line.read }} />
          <IconButton label="문장 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={() => sound.play(...spoken)} />
        </div>
        <div className="card-ko"><p className="ko ko-soft" data-learn>{line.ko}</p><FixButton target={{ ref: `${pack.id}/${line.id}`, itemIds: [] }} /><Slow onPlay={() => sound.slow(...spoken)} /></div>
      </SpokenAnswer>
      {trouble && <SoundNote>{trouble}</SoundNote>}
    </Frame>
  );
}
