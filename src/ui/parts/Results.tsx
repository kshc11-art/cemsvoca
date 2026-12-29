// 스스로 매기는 판정 단추. 아래 줄은 그 판정으로 정해지는 다음 날짜다.
import type { ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Grade } from '../../engine/index.ts';

export type Result = { label: string; when?: string; onPress: () => void };

/** 마지막 것이 가장 잘한 판정이며 화면에서 하나뿐인 채운 단추다. extra는 그 아래 한 줄 */
export function Results({ list, extra }: { list: Result[]; extra?: Result }) {
  return (
    <div className="results">
      <div className="results-row">
        {list.map(({ label, when, onPress }, i) => (
          <Button key={label} label={when ? `${label}, ${when}` : label} size="lg" variant={i === list.length - 1 ? 'primary' : 'secondary'} onClick={onPress}>
            <span className="result"><span>{label}</span>{when && <span className="result-when">{when}</span>}</span>
          </Button>
        ))}
      </div>
      {extra && (
        <Button label={extra.when ? `${extra.label}, ${extra.when}` : extra.label} variant="ghost" size="md" width="100%" onClick={extra.onPress}>
          <span className="result-line">{extra.label}{extra.when && <span className="result-when">{extra.when}</span>}</span>
        </Button>
      )}
    </div>
  );
}

export const GRADE: Record<Grade, string> = { 1: '몰랐음', 2: '어려움', 3: '알았음', 4: '쉬움' };

type GradesProps = {
  /** 등급마다 다음에 묻는 날. 날이 없으면 이름만 */
  when: Partial<Record<Grade, string>>;
  /** 낼 수 있는 가장 높은 등급. 도움을 받아 맞힌 것(글자를 먼저 봄, 다시 들음)은 2까지다 */
  most?: 2 | 3 | 4;
  /** 2까지인 까닭 */
  why?: string;
  /** 날이 없는 까닭. 단추 위의 한 줄 */
  note?: string;
  extra?: ReactNode;
  onGrade: (grade: Grade) => void;
};

/** 단추 넷(0.10.0). 몰랐음은 떨어져 있고, 떠올린 셋은 한 테두리 안에 있다. 어려움은 색이 아니라 반만 찬 모양으로 알아본다 */
export function Grades({ when, most = 4, why, note, extra, onGrade }: GradesProps) {
  const button = (grade: Grade) => {
    const under = [grade === 2 && why, when[grade]].filter(Boolean).join(' · ');
    return (
      <button key={grade} type="button" className="grade" data-grade={grade} aria-label={under ? `${GRADE[grade]}, ${under}` : GRADE[grade]} onClick={() => onGrade(grade)}>
        <span>{GRADE[grade]}</span>{under && <small>{under}</small>}
      </button>
    );
  };
  return (
    <div className="grades">
      {(note || extra) && <div className="grades-top"><p className="note">{note}</p>{extra}</div>}
      <div className="grades-row">
        {button(1)}
        <div className="grades-known" data-count={most - 1}>{([2, 3, 4] as Grade[]).filter((g) => g <= most).map(button)}</div>
      </div>
    </div>
  );
}
