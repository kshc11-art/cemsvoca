// 대화 단계의 위 줄: 묶음 제목과 단계 이름, 몇 번째 줄인지.
import type { Pack } from '../../engine/index.ts';
import { langTag } from '../format.ts';
import { Title, TopBar } from '../parts/Frame.tsx';

type Props = { pack: Pack; name: string; at?: [now: number, of: number]; onLeave: () => void };

export function StepTop({ pack, name, at, onLeave }: Props) {
  return (
    <TopBar leave={{ label: '홈으로', onPress: onLeave }} end={at && <span className="count">{at[0]} / {at[1]}</span>}>
      <Title className="step-title"><span lang={langTag(pack.lang)} data-learn>{pack.title}</span> <span className="step-name">{name}</span></Title>
    </TopBar>
  );
}
