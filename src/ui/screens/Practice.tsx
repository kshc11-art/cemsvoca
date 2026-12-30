// 표현장의 연습과 그 완료.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { addToReview, drillCount, practiceStep, selectFilter, type PracticeState, type PracticeStep } from '../../engine/index.ts';
import { keepAwake } from '../../device/index.ts';
import { isDrill, isFlash, isQuiz, type PracticeMove, useApp, useAppState } from '../app.ts';
import { isAiSentence } from '../attrs.ts';
import { dateText, itemLang, langTag } from '../format.ts';
import { Frame, Title } from '../parts/Frame.tsx';
import { Cut, Entry, HeldEntry, Receipt } from '../parts/Receipt.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { usePartners } from '../parts/Uses.tsx';
import { Drills } from './Drills.tsx';
import { Flash } from './Flash.tsx';
import { Quiz } from './Quiz.tsx';
import { Review } from './Review.tsx';

export function Practice() {
  const app = useApp();
  const { practice, snapshot, recent, now } = useAppState();
  const [more, setMore] = useState<string | null>(null);
  useEffect(() => keepAwake(), []);
  const step = useMemo(() => (practice?.kind === 'recall' ? practiceStep(practice) : null), [practice]);
  const items = useMemo(() => Object.fromEntries([...snapshot.packs.flatMap((p) => p.items), ...snapshot.items].map((it) => [it.id, it])), [snapshot.packs, snapshot.items]);
  const cards = practice?.kind === 'recall' ? practice.cards : null;
  const ids = cards && [...new Set(Object.values(cards).map((k) => k.itemId))].join(' ');
  usePartners(useMemo(() => ids?.split(' ').flatMap((id) => items[id] ?? []) ?? [], [ids, items]));
  // 한 번 더: 마지막에 정한 그대로. 낼 것이 없어졌으면 단추가 없다
  const last = snapshot.settings.practice;
  if (practice && isFlash(practice)) return <Flash />;
  if (practice && isQuiz(practice)) return <Quiz />;
  if (practice && isDrill(practice)) return <Drills onMore={last && drillCount(snapshot, recent, selectFilter(last.select), practice.kind, now) ? () => { void app.startRound({ ...last, kind: practice.kind }); } : null} />;
  if (practice?.kind !== 'recall' || !step) return null;
  const send = (e: PracticeMove) => app.movePractice(practice.seq, e);

  if (step.kind === 'done') return <PracticeDone practice={practice} summary={step.summary} onMore={() => send({ type: 'more' })} onClose={app.closePractice} />;
  return (
    <>
      <Review
        key={`${practice.logBase}:${practice.seq}`} mode="practice" screen={step.screen} index={step.index} total={step.total} today={practice.day} items={items} isAi={isAiSentence(snapshot, step.screen.sentence.ref)}
        onRecognise={(said, replayed, t) => send({ type: 'review', ...said, replayed, ...t })}
        onProduce={(result, t) => send({ type: 'produce', result, ...t })}
        onFlag={(why) => send({ type: 'flag', why })} onMore={setMore}
        onLeave={() => (practice.at === 0 ? app.closePractice() : void send({ type: 'stop' }))}
      />
      <ItemSheet itemId={more} dir={step.screen.dir} onClose={() => setMore(null)} />
    </>
  );
}

type DoneProps = { practice: PracticeState; summary: Extract<PracticeStep, { kind: 'done' }>['summary']; onMore: () => void; onClose: () => void };

function PracticeDone({ practice, summary, onMore, onClose }: DoneProps) {
  const app = useApp();
  const { snapshot } = useAppState();
  const { known, counted, tomorrow, held, missedNoCard, canMore } = summary;
  const minutes = Math.max(1, Math.round((practice.lastMs - practice.logBase) / 60_000));
  const [item, setItem] = useState<string | null>(null);
  const left = missedNoCard.filter((it) => !snapshot.cards.some((c) => c.itemId === it.id));
  return (
    <>
    <Frame
      step="practice-done" tone="scene" className="frame-receipt"
      foot={
        <div className="foot-stack">
          <Button label="닫기" size="lg" variant="on-scene" width="100%" onClick={onClose} />
          {canMore && <Button label={practice.at < practice.limit ? '이어 하기' : `${Math.min(10, practice.screens.length - practice.limit)}개 더`} size="md" variant="on-scene-quiet" width="100%" onClick={onMore} />}
        </div>
      }
    >
      <Receipt title={<Title>연습 완료</Title>} when={`${dateText(practice.day)} ${minutes}분`}>
        <Cut />
        <dl className="entries">
          <Entry name="맞힌 표현" value={known} />
          <Entry name="내일 다시 볼 표현" value={tomorrow} />
          <HeldEntry items={held} />
          <Entry name="오늘 복습으로 기록" value={counted} />
        </dl>
        {missedNoCard.length > 0 && (
          <>
            <Cut />
            <h2 className="receipt-sub">복습 밖에서 틀린 표현 {missedNoCard.length}</h2>
            <p className="receipt-words" data-learn>{missedNoCard.map((it) => <button key={it.id} type="button" className="receipt-word" lang={langTag(itemLang(it))} onClick={() => setItem(it.id)}>{it.lemma}</button>)}</p>
            {left.length > 0
              ? <Button label="복습에 넣기" variant="secondary" size="md" width="100%" onClick={() => app.outside((s, c) => addToReview(s, left.map((it) => it.id), c))} />
              : <p className="note" role="status">내일부터 복습</p>}
          </>
        )}
      </Receipt>
    </Frame>
    <ItemSheet itemId={item} onClose={() => setItem(null)} />
    </>
  );
}
