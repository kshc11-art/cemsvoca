// 하루: 엔진이 준 단계를 그리고 사건을 돌려준다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { keepAwake } from '../../device/index.ts';
import type { Dir } from '../../engine/index.ts';
import { toneOf } from '../../engine/index.ts';
import { type DayMove, READING, screenOf, useApp, useAppState } from '../app.ts';
import { isAiSentence } from '../attrs.ts';
import { usePartners } from '../parts/Uses.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { OtherButton } from '../sheets/OtherSheet.tsx';
import { Check, Checked } from './Check.tsx';
import { Done } from './Done.tsx';
import { DayTones } from './Drills.tsx';
import { Lines } from './Lines.tsx';
import { Listen } from './Listen.tsx';
import { Questions } from './Questions.tsx';
import { Chunk, Read } from './Read.tsx';
import { Review } from './Review.tsx';
import { Role } from './Role.tsx';
import { Shadow } from './Shadow.tsx';
import { Tryout } from './Tryout.tsx';

/** 홈으로 */
function Home() {
  const app = useApp();
  useEffect(() => app.show('home'), [app]);
  return null;
}

/** 하루의 끝의 성조를 건너뛴 날: [더 하기]로 이어 한 뒤에 다시 묻지 않는다 */
let skippedDay: number | null = null;

export function Day() {
  const app = useApp();
  const { day, snapshot } = useAppState();
  const [more, setMore] = useState<string | null>(null);
  const kept = useRef<{ seq: number; key: string } | null>(null);
  const [isSkipped, setSkipped] = useState(() => day !== null && skippedDay === day.day);
  /** 이 화면에서 성조를 묻기 시작했다 */
  const isAsked = useRef(false);
  if (day && toneOf(day)) isAsked.current = true;
  /** 이 화면에서 새 단어를 보았고 그 결과를 아직 넘기지 않았다 */
  const isSorting = useRef(false);
  useEffect(() => keepAwake(), []);
  const step = useMemo(() => (day ? screenOf(day) : null), [day]);
  usePartners(useMemo(() => Object.values(day?.items ?? {}), [day?.items]));
  if (!day || !step) return null;

  const send = (e: DayMove) => app.move(day.seq, e);
  const onLeave = () => app.show('home');
  // 잘못 연 뜻을 되돌리면 seq가 늘지만 보던 화면이다: 답이 닫히거나 소리가 다시 나지 않게 같은 열쇠를 쓴다
  const key = kept.current?.seq === day.seq ? kept.current.key : `${day.day}:${day.seq}`;
  const undo = (itemIds: string[], dir: Dir) => {
    for (const itemId of itemIds) {
      const next = app.move(app.get().day?.seq ?? day.seq, { type: 'undo', itemId, dir });
      if (next) kept.current = { seq: next.seq, key };
    }
  };
  const next = () => send({ type: 'next' });
  // 새 단어를 다 본 자리: 다음 부분으로 가기 전에 결과가 한 번 나온다. 다시 열었을 때는 없다
  if (step.kind === 'check') isSorting.current = true;
  else if (isSorting.current && day.check?.at) return <Checked day={day} onNext={() => { isSorting.current = false; if (step.kind === 'done' && day.parts?.only) onLeave(); else app.go(); }} onBack={() => send({ type: 'checkBack' })} onLeave={onLeave} />;

  switch (step.kind) {
    case 'check':
      // 문장을 제외하면 seq가 늘지만 같은 단어다: 열어 둔 뜻이 다시 닫히지 않게 단어로 구분한다
      return <Check key={`${day.day}:${step.entry.id}`} day={day} step={step} onAnswer={(g) => send({ type: 'check', known: g > 2, g })} onBack={() => send({ type: 'checkBack' })} onFlag={(why) => send({ type: 'flag', why })} onLeave={onLeave} />;
    case 'review':
      return (
        <>
          <Review
            key={key} mode="day" screen={step.screen} index={step.index} total={step.total} today={day.day} items={day.items} cards={day.cards} isAi={isAiSentence(snapshot, step.screen.sentence.ref)}
            onRecognise={(said, replayed, t) => send({ type: 'review', ...said, replayed, ...t })}
            onProduce={(result, t) => send({ type: 'produce', result, ...t })}
            onLookup={(itemId, pos) => send({ type: 'lookup', itemId, pos, line: 0 })} onUndo={(itemIds) => undo(itemIds, step.screen.dir)}
            onFlag={(why) => send({ type: 'flag', why })} onMore={setMore} onLeave={onLeave}
          />
          <ItemSheet itemId={more} dir={step.screen.dir} onClose={() => setMore(null)} />
        </>
      );
    // 뜻을 선택해도 seq가 는다. 읽던 자리와 시간이 처음으로 돌아가지 않게 단계로 구분한다.
    case 'read':
      return <Read key={`${day.day}:${day.stageAt}:${step.pack.id}`} day={day} step={step} send={send} onLeave={onLeave} />;
    case 'chunk':
      return <Chunk key={`${day.day}:${day.stageAt}:${step.line}`} day={day} step={step} send={send} onLeave={onLeave} />;
    case 'listen':
      return <Listen key={key} pack={step.pack} kind={step.again ? 'again' : 'first'} replays={step.replays} next={step.again ? '이어 따라 말하기' : step.pack.questions?.length ? '질문' : '줄 보기'} other={<OtherButton day={day} />} onNext={next} onLeave={onLeave} />;
    case 'questions':
      return <Questions key={key} pack={step.pack} onDone={(picked) => send({ type: 'answers', picked })} onLeave={onLeave} />;
    case 'lines':
      return <Lines key={key} day={day} pack={step.pack} at={step.line} level={snapshot.settings.levels[day.course ?? ''] ?? 1} send={send} onUndo={(itemIds) => undo(itemIds, 'listen')} onLeave={onLeave} />;
    case 'shadow':
      return step.line === 'all'
        ? <Listen key={key} pack={step.pack} kind="shadow" next="다음 단계" onNext={next} onLeave={onLeave} />
        : <Shadow key={key} pack={step.pack} at={step.line} onNext={next} onLeave={onLeave} />;
    case 'role':
      return <Role key={key} step={step} cards={day.cards} onResult={(ok) => send({ type: 'role', ok })} onLeave={onLeave} />;
    case 'tryout':
      return <Tryout key={key} step={step} today={day.day} onResult={(result) => send({ type: 'tryout', result })} onLeave={onLeave} />;
    case 'done': {
      // 부분 하나만 하려고 연 하루는 완료 화면 없이 홈이다: 홈의 그 줄에 마친 것이 보인다
      const over = day.parts?.only ? <Home /> : <Done key={key} day={day} summary={step.summary} onMore={() => send({ type: 'more' })} onImport={() => app.show(day.course === READING ? 'texts' : 'settings')} onClose={onLeave} />;
      // 완료 화면 앞의 성조. 다 했거나 건너뛰었으면 완료 화면이다. 막 답한 마지막 문제는 DayTones가 보여 주고 넘어간다
      return day.tones && !isSkipped && (toneOf(day) || isAsked.current) ? <DayTones day={day} onSkip={() => { skippedDay = day.day; setSkipped(true); }} over={over} /> : over;
    }
  }
}
