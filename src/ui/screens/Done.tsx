// 하루 완료: 오늘 한 것과 앞으로 두 주의 복습.
import { Button } from '@astryxdesign/core/Button';
import type { DayState, DaySummary } from '../../engine/index.ts';
import { dateText, langTag } from '../format.ts';
import { Frame, Title } from '../parts/Frame.tsx';
import { Cut, Entry, Forecast, Receipt } from '../parts/Receipt.tsx';

type Props = { day: DayState; summary: DaySummary; onMore: () => void; onImport: () => void; onClose: () => void };

export function Done({ day, summary, onMore, onImport, onClose }: Props) {
  const { known, missed, added, stepLabels, tryouts, forecast, tomorrowStep, noNewPack, canMore } = summary;
  const tried = tryouts.ok + tryouts.other + tryouts.stuck;
  const lang = Object.values(day.packs)[0]?.lang ?? 'zh-TW';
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
          {known + missed > 0 && <Entry name="내일 다시 볼 표현" value={missed} />}
          <Entry name="새로 넣은 표현" value={added} />
          {summary.packTitle && (
            <Entry name={<><span lang={langTag(lang)} data-learn>{summary.packTitle}</span> <span className="entry-steps">{stepLabels.join(', ')}</span></>} value="완료" />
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
      </Receipt>
    </Frame>
  );
}
