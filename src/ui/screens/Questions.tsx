// 듣고 답하는 질문. 하나씩 묻고 맞힌 답을 그 자리에서 보여 준다.
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { Pack } from '../../engine/index.ts';
import { Icon } from '../icons.tsx';
import { Frame } from '../parts/Frame.tsx';
import { SceneArt } from '../scenes/Scene.tsx';
import { StepTop } from './StepTop.tsx';

type Props = { pack: Pack; onDone: (picked: number[]) => void; onLeave: () => void };

export function Questions({ pack, onDone, onLeave }: Props) {
  const list = pack.questions ?? [];
  const [picked, setPicked] = useState<number[]>([]);
  const [at, setAt] = useState(0);
  const announce = useAnnounce();
  const question = list[at];
  // 질문이 없으면 이 단계는 한 것이다
  useEffect(() => { if (!question) onDone([]); }, [question, onDone]);
  if (!question) return <Frame step="questions" top={<StepTop pack={pack} name="질문" at={[0, 0]} onLeave={onLeave} />}>{null}</Frame>;
  const mine = picked[at];
  const isLast = at === list.length - 1;
  const pick = (i: number) => {
    if (mine !== undefined) return;
    setPicked([...picked, i]);
    announce(i === question.answer ? '정답' : `오답, 정답 ${question.options[question.answer]}`);
  };
  return (
    <Frame
      step={question.id} top={<StepTop pack={pack} name="질문" at={[at + 1, list.length]} onLeave={onLeave} />}
      foot={<Button label={isLast ? '줄 보기' : '다음 질문'} size="lg" variant="primary" width="100%" isDisabled={mine === undefined} onClick={() => (isLast ? onDone(picked) : setAt(at + 1))} />}
    >
      <h2 className="question" data-learn>{question.qKo}</h2>
      <div className="question-art"><SceneArt scene={pack.scene} /></div>
      <ul className="options">
        {question.options.map((text, i) => {
          const mark = mine === undefined ? undefined : i === question.answer ? 'right' : i === mine ? 'wrong' : 'other';
          return (
            <li key={text}>
              <button type="button" className="option" data-mark={mark} aria-disabled={mine !== undefined} onClick={() => pick(i)}>
                <span data-learn>{text}</span>
                <span className="option-mark">
                  {mark === 'right' && <>정답 <Icon name="right" size={20} /></>}
                  {mark === 'wrong' && <>오답 <Icon name="wrong" size={20} /></>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Frame>
  );
}
