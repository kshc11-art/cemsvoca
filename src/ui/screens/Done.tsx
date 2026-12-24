// 하루 완료: 오늘 한 것과 앞으로 두 주의 복습.
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { DayState, DaySummary } from '../../engine/index.ts';
import { forecastOf } from '../../engine/index.ts';
import { useAppState } from '../app.ts';
import { backupOverdue, useBackup } from '../backup.ts';
import { dateText, langTag, noonOf } from '../format.ts';
import { Frame, Title } from '../parts/Frame.tsx';
import { Cut, Entry, Forecast, HeldEntry, Receipt } from '../parts/Receipt.tsx';

type Props = { day: DayState; summary: DaySummary; onMore: () => void; onImport: () => void; onClose: () => void };

export function Done({ day, summary, onMore, onImport, onClose }: Props) {
  const { known, missed, held, added, stepLabels, tryouts, tomorrowStep, noNewPack, canMore } = summary;
  const tried = tryouts.ok + tryouts.other + tryouts.stuck;
  const lang = Object.values(day.packs)[0]?.lang ?? 'zh-TW';
  // 단어 확인은 수가 있는 줄로 보인다. 엔진이 준 단계 이름에서는 뺀다.
  const checked = day.record.checked ?? 0;
  const steps = stepLabels.filter((name) => name !== '낱말 확인');
  // 마친 후의 연습과 표현장에서 바뀐 것까지 지금의 자료로 센다. 04시를 넘겨 마쳤어도 이 영수증의 날에서 센다.
  const { snapshot } = useAppState();
  const forecast = useMemo(() => forecastOf(snapshot, noonOf(day.day)), [snapshot, day.day]);
  return (
    <Frame
      step="done" tone="scene" className="frame-receipt"
      foot={
        <div className="foot-stack">
          <Button label="닫기" size="lg" variant="on-scene" width="100%" onClick={onClose} />
          {canMore ? <Button label="더 하기" size="md" variant="on-scene-quiet" width="100%" onClick={onMore} />
            : noNewPack && <Button label="자료 가져오기" size="md" variant="on-scene-quiet" width="100%" onClick={onImport} />}
        </div>
      }
    >
      <Receipt title={<Title>{day.record.done ? '오늘 완료' : '오늘 여기까지'}</Title>} when={`${dateText(day.day)}${summary.minutes ? ` ${summary.minutes}분` : ''}`}>
        <Cut />
        <dl className="entries">
          {known + missed > 0 && <Entry name="기억한 표현" value={known} />}
          {known + missed > 0 && <Entry name="내일 다시 볼 표현" value={missed - held.length} />}
          <HeldEntry items={held} lang={lang} />
          <Entry name="새로 넣은 표현" value={added} />
          {checked > 0 && <Entry name={<><span data-learn>{day.check?.deck.name ?? '단어'}</span> <span className="entry-steps">단어 확인</span></>} value={checked} />}
          {summary.packTitle && steps.length > 0 && (
            <Entry name={<><span lang={langTag(lang)} data-learn>{summary.packTitle}</span> <span className="entry-steps">{steps.join(', ')}</span></>} value="완료" />
          )}
          {tried > 0 && <Entry name="새 상황에서 된 말" value={`${tryouts.ok + tryouts.other} / ${tried}`} />}
        </dl>
        <Cut />
        <h2 className="receipt-sub">앞으로 2주 복습</h2>
        <Forecast list={forecast} />
        <Cut />
        <dl className="entries">
          <Entry name="다음 학습" value={noNewPack ? '새 대화 없음' : tomorrowStep ?? '복습'} />
        </dl>
        <BackupLine />
      </Receipt>
    </Frame>
  );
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
