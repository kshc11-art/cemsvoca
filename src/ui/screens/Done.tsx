// 하루 완료: 오늘 한 것과 앞으로 두 주의 복습.
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { DayState, DaySummary } from '../../engine/index.ts';
import { courseOf, forecastOf, usablePack } from '../../engine/index.ts';
import { READING, useAppState } from '../app.ts';
import { backupOverdue, useBackup } from '../backup.ts';
import { dateText, noonOf, titleTag } from '../format.ts';
import { Frame, Title } from '../parts/Frame.tsx';
import { Icon } from '../icons.tsx';
import { Cut, Entry, Forecast, HeldEntry, Receipt } from '../parts/Receipt.tsx';
import { type Words, WordsSheet } from './Stats.tsx';

type Props = { day: DayState; summary: DaySummary; onMore: () => void; onImport: () => void; onClose: () => void };

export function Done({ day, summary, onMore, onImport, onClose }: Props) {
  const { known, missed, held, added, stepLabels, tryouts, tomorrowStep, noNewPack: noneThen, canMore, reading = [], fellOut = 0 } = summary;
  const tried = tryouts.ok + tryouts.other + tryouts.stuck;
  // 단어 확인은 수가 있는 줄로 보인다. 엔진이 준 단계 이름에서는 뺀다.
  const checked = day.record.checked ?? 0;
  const steps = stepLabels.filter((name) => name !== '낱말 확인' && !READ_STEPS.has(name));
  // 하루에 대화 둘을 할 수 있다. 읽은 글은 속도와 함께 제 줄이 있다.
  const talks = (summary.packs ?? []).filter((p) => day.packs[p.id]?.kind === 'dialogue').map((p) => ({ ...p, steps: p.stepLabels.length ? p.stepLabels : steps }));
  const isReading = day.course === READING;
  // 마친 후의 연습과 표현장에서 바뀐 것까지 지금의 자료로 센다. 04시를 넘겨 마쳤어도 이 영수증의 날에서 센다.
  const { snapshot } = useAppState();
  // 마친 후에 들어온 대화도 다음에 할 것이다(글은 하루가 센다)
  const hasCome = noneThen && !isReading && snapshot.packs.some((p) => courseOf(p) === day.course && usablePack(p) && (snapshot.progress.find((x) => x.packId === p.id)?.status ?? 'new') === 'new');
  const noNewPack = noneThen && !hasCome;
  const forecast = useMemo(() => forecastOf(snapshot, noonOf(day.day)), [snapshot, day.day]);
  // 내일 다시 볼 것: 오늘의 마지막 답이 몰랐음인 카드. 새로 넣은 것: 오늘 눌러 기다리는 후보
  const again = useMemo(() => [...new Set(snapshot.cards.filter((k) => k.status === 'active' && k.lastDay === day.day && k.lastGrade === 1).map((k) => k.itemId))], [snapshot.cards, day.day]);
  const fresh = useMemo(() => [...new Set(snapshot.cards.filter((k) => k.status === 'candidate' && k.evidenceAt.at(-1) === day.day).map((k) => k.itemId))], [snapshot.cards, day.day]);
  const [words, setWords] = useState<Words | null>(null);
  return (
    <>
    <Frame
      step="done" tone="scene" className="frame-receipt"
      foot={
        <div className="foot-stack">
          <Button label="닫기" size="lg" variant="on-scene" width="100%" onClick={onClose} />
          {canMore ? <Button label="더 하기" size="md" variant="on-scene-quiet" width="100%" onClick={onMore} />
            : noNewPack && <Button label={isReading ? '글 넣기' : '자료 가져오기'} size="md" variant="on-scene-quiet" width="100%" onClick={onImport} />}
        </div>
      }
    >
      <Receipt title={<Title>{day.record.done ? '오늘 완료' : '오늘 여기까지'}</Title>} when={`${dateText(day.day)}${summary.minutes ? ` ${summary.minutes}분` : ''}`}>
        <Cut />
        <dl className="entries">
          {known + missed > 0 && <Entry name="기억한 표현" value={known} />}
          {known + missed > 0 && <Entry name="내일 다시 볼 표현" value={<Open name="내일 다시 볼 표현" n={missed - held.length} ids={again} onOpen={setWords} />} />}
          <HeldEntry items={held} />
          <Entry name="새로 넣은 표현" value={<Open name="새로 넣은 표현" n={added} ids={fresh} onOpen={setWords} />} />
          {checked > 0 && <Entry name={<><span data-learn>{day.check?.deck.name ?? '단어'}</span> <span className="entry-steps">단어 확인</span></>} value={checked} />}
          {talks.map((p) => p.steps.length > 0 && <Entry key={p.id} name={<><span lang={titleTag(p.title)} data-learn>{p.title}</span> <span className="entry-steps">{p.steps.join(', ')}</span></>} value="완료" />)}
          {reading.map((r) => <ReadEntry key={`${r.packId}:${r.again}`} {...r} />)}
          {tried > 0 && <Entry name="새 상황에서 된 말" value={`${tryouts.ok + tryouts.other} / ${tried}`} />}
        </dl>
        <Cut />
        <h2 className="receipt-sub">앞으로 2주 복습</h2>
        <Forecast list={forecast} />
        <Cut />
        <dl className="entries">
          <Entry name="다음 학습" value={noNewPack ? (isReading ? '읽을 글 없음' : '새 대화 없음') : tomorrowStep ?? (hasCome ? '새 대화' : '복습')} />
          {fellOut > 0 && <Entry name={<>놓친 표현 <span className="entry-steps">2주 동안 복습 차례 없음 · 표현장에서 되돌리기</span></>} value={fellOut} />}
        </dl>
        <BackupLine />
      </Receipt>
    </Frame>
    <WordsSheet words={words} onClose={() => setWords(null)} />
    </>
  );
}

/** 수를 누르면 그 단어들이 열린다 */
const Open = ({ name, n, ids, onOpen }: { name: string; n: number; ids: string[]; onOpen: (w: Words) => void }) => (n > 0 && ids.length > 0
  ? <button type="button" className="entry-open" aria-label={`${name} ${n}`} onClick={() => onOpen({ title: name, ids })}>{n}<Icon name="next" size={16} /></button> : <>{n}</>);

const READ_STEPS = new Set(['읽기', '끊어 읽기', '다시 읽기']);

/** 읽은 글 하나: 분당 단어 수와 지난번과의 차이, 100단어당 뜻을 연 수 */
function ReadEntry({ title, again, wpm, lastWpm, per100 }: NonNullable<DaySummary['reading']>[number]) {
  const change = wpm !== null && lastWpm !== null ? wpm - lastWpm : null;
  const notes = [again ? '다시 읽기' : '읽기', per100 !== null && `100단어에 뜻 확인 ${per100}번`, change !== null && `지난번보다 ${change > 0 ? '+' : ''}${change}`].filter(Boolean);
  return <Entry name={<><span lang={titleTag(title)} data-learn>{title}</span> <span className="entry-steps">{notes.join(' · ')}</span></>} value={wpm === null ? '읽음' : <>분당 {wpm}<small>단어</small></>} />;
}

/** 백업한 지 오래되었을 때의 한 줄. 알릴 날이 아니면 백업을 만들지 않는다 */
function BackupLine() {
  const { snapshot } = useAppState();
  const [first] = useState(() => backupOverdue(snapshot));
  return first && <BackupOffer {...first} />;
}

/** 저장한 후에는 그 자리에 결과를 둔다 */
function BackupOffer({ days, isFirst }: { days: number; isFirst: boolean }) {
  const { save, isWaiting } = useBackup();
  const [done, setDone] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <>
      <Cut />
      <div className="receipt-act" role="status">
        <p>{done?.text ?? `${isFirst ? '백업 없음 ·' : '마지막 백업 후'} 학습 ${days}일`}</p>
        {!done?.ok && <Button label="백업 저장" variant="secondary" size="sm" isLoading={isWaiting} onClick={() => { void save().then((result) => { if (result) setDone(result); }); }} />}
      </div>
    </>
  );
}
