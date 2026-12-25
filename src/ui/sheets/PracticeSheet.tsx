// 연습 시작 시트: 무엇을 연습할지, 종류마다 지금 몇 개를 물을 수 있는지. 마지막에 한 종류가 선택된 채 열린다.
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Drill, Filter } from '../../engine/index.ts';
import { DRILL, drillCount, practicePreview, startPractice } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { num } from '../format.ts';
import { Sheet } from './Sheet.tsx';

type Props = { isOpen: boolean; filter: Filter; name: string; /** 물을 수 있는 표현의 수 */ count: number; onClose: () => void };
export type PracticeKind = 'recall' | Drill['kind'];

/** what: 무엇으로 묻는지. none: 하나도 없을 때 무엇이 있으면 생기는지. secs: 문제 하나의 시간 */
const KINDS: { kind: PracticeKind; name: string; what: string; none: string; secs: number }[] = [
  { kind: 'recall', name: '뜻 떠올리기', what: '스스로 판정', none: '쓸 문장이 있는 표현', secs: 0 },
  { kind: 'tone', name: '성조', what: '중국어 단어', none: '중국어 단어를 만나면', secs: 6 },
  { kind: 'order', name: '문장 순서', what: '중국어 예문, 영어 긴 문장', none: '대화나 글을 읽으면', secs: 25 },
  { kind: 'cloze', name: '빈칸', what: '글에서 찾아본 영어 표현', none: '글에서 표현을 찾아보면', secs: 25 },
];

const LAST = 'cems.practice';
const memory = () => { try { return globalThis.localStorage as Storage | undefined; } catch { return undefined; } };
const lastKind = (): PracticeKind => { try { return KINDS.find((k) => k.kind === memory()?.getItem(LAST))?.kind ?? 'recall'; } catch { return 'recall'; } };
const keepKind = (kind: PracticeKind) => { try { memory()?.setItem(LAST, kind); } catch { /* 저장이 막힌 기기 */ } };

export function PracticeSheet({ isOpen, filter, name, count, onClose }: Props) {
  const app = useApp();
  const { snapshot, recent, now } = useAppState();
  const [said, setSaid] = useState<PracticeKind>(lastKind);
  const plan = useMemo(() => {
    if (!isOpen) return null;
    const first = startPractice(snapshot, recent, filter, now);
    const secs = first?.screens.slice(0, first.limit).reduce((n, s) => n + s.est, 0) ?? 0;
    return { ...practicePreview(snapshot, recent, filter, now), minutes: Math.max(1, Math.round(secs / 60)) };
  }, [isOpen, snapshot, recent, filter, now]);
  const counts = useMemo(() => (isOpen ? Object.fromEntries(KINDS.map(({ kind }) => [kind, kind === 'recall' ? count : drillCount(snapshot, recent, filter, kind, now)])) as Record<PracticeKind, number> : null), [isOpen, snapshot, recent, filter, now, count]);
  // 마지막에 한 종류에 물을 것이 없으면 있는 첫 종류
  const kind = counts && !counts[said] ? KINDS.find((k) => counts[k.kind])?.kind ?? said : said;
  const start = () => {
    keepKind(kind);
    if (kind === 'recall' ? app.startPractice(filter) : app.startDrill(filter, kind)) onClose();
  };
  const it = KINDS.find((k) => k.kind === kind)!;
  const n = Math.min(DRILL.round, counts?.[kind] ?? 0);
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="연습" head={<h2>연습</h2>}
      foot={<Button label="시작" size="lg" variant="primary" width="100%" isDisabled={!counts?.[kind] || (kind === 'recall' && !plan?.screens)} onClick={start} />}
    >
      {plan && counts && (
        <div className="plan">
          <p className="plan-what" data-learn>{name}</p>
          <div className="kinds" role="radiogroup" aria-label="연습의 종류">
            {KINDS.map((k) => (
              <button key={k.kind} type="button" role="radio" className="kind" aria-checked={k.kind === kind} disabled={!counts[k.kind]} onClick={() => setSaid(k.kind)}>
                <i aria-hidden="true" /><span><b>{k.name}</b><small>{counts[k.kind] ? k.what : k.none}</small></span><span className="num">{num(counts[k.kind])}</span>
              </button>
            ))}
          </div>
          {kind === 'recall' ? plan.screens > 0 ? (
            <>
              <p className="plan-size"><b>{plan.screens}</b>화면 <span>약 {plan.minutes}분</span></p>
              <dl className="plan-rules">
                {plan.dueIncluded > 0 && <div><dt>오늘 기한 {plan.dueIncluded}개</dt><dd>오늘 복습으로 기록</dd></div>}
                <div><dt>{plan.dueIncluded > 0 ? '그 외 맞힌 표현' : '맞힌 표현'}</dt><dd>기한 그대로</dd></div>
                <div><dt>틀린 표현</dt><dd>내일 다시</dd></div>
              </dl>
            </>
          ) : <p className="note">오늘 물을 문장 없음</p> : n > 0 && (
            <>
              <p className="plan-size"><b>{n}</b>문제 <span>약 {Math.max(1, Math.round((n * it.secs) / 60))}분</span></p>
              {kind === 'tone' && <dl className="plan-rules"><div><dt>틀린 성조</dt><dd>말하기 복습에 다시 나옴</dd></div></dl>}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
