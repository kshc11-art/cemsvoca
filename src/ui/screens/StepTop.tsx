// 대화 단계의 위 줄: 묶음 제목과 단계 이름, 몇 번째 줄인지.
import type { Pack } from '../../engine/index.ts';
import { langTag } from '../format.ts';
import { Title, TopBar } from '../parts/Frame.tsx';

type Props = { pack: Pack; name: string; at?: [now: number, of: number]; /** 닫으면 가는 곳 */ leave?: string; onLeave: () => void };

export function StepTop({ pack, name, at, leave = '홈으로', onLeave }: Props) {
  return (
    <TopBar leave={{ label: leave, onPress: onLeave }} end={at && <span className="count">{at[0]} / {at[1]}</span>}>
      {/* 글의 제목은 길고 방금 읽은 것이라 단계의 이름만 둔다 */}
      <Title className="step-title">{pack.kind === 'dialogue' && <><span lang={langTag(pack.lang)} data-learn>{pack.title}</span> </>}<span className="step-name">{name}</span></Title>
    </TopBar>
  );
}
