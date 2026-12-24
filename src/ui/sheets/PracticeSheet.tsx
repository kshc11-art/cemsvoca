// 연습 시작 시트: 무엇을 몇 화면 묻고, 판정이 어떻게 기록되는지.
import { useMemo } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Filter } from '../../engine/index.ts';
import { practicePreview, startPractice } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { Sheet } from './Sheet.tsx';

type Props = { isOpen: boolean; filter: Filter; name: string; /** 물을 수 있는 표현의 수 */ count: number; onClose: () => void };

export function PracticeSheet({ isOpen, filter, name, count, onClose }: Props) {
  const app = useApp();
  const { snapshot, recent, now } = useAppState();
  const plan = useMemo(() => {
    if (!isOpen) return null;
    const first = startPractice(snapshot, recent, filter, now);
    const secs = first?.screens.slice(0, first.limit).reduce((n, s) => n + s.est, 0) ?? 0;
    return { ...practicePreview(snapshot, recent, filter, now), minutes: Math.max(1, Math.round(secs / 60)) };
  }, [isOpen, snapshot, recent, filter, now]);
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="연습" head={<h2>연습</h2>}
      foot={<Button label="시작" size="lg" variant="primary" width="100%" isDisabled={!plan?.screens} onClick={() => { if (app.startPractice(filter)) onClose(); }} />}
    >
      {plan && (
        <div className="plan">
          <p className="plan-what" data-learn>{name}</p>
          {plan.screens > 0 ? (
            <>
              <p className="plan-size"><b>{plan.screens}</b>화면 <span>표현 {count}개 · 약 {plan.minutes}분</span></p>
              <dl className="plan-rules">
                {plan.dueIncluded > 0 && <div><dt>오늘 기한 {plan.dueIncluded}개</dt><dd>오늘 복습으로 기록</dd></div>}
                <div><dt>{plan.dueIncluded > 0 ? '그 외 맞힌 표현' : '맞힌 표현'}</dt><dd>기한 그대로</dd></div>
                <div><dt>틀린 표현</dt><dd>내일 다시</dd></div>
              </dl>
            </>
          ) : <p className="note">오늘 물을 문장 없음</p>}
        </div>
      )}
    </Sheet>
  );
}
