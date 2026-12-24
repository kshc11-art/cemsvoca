// 속성 줄: 급수, 목록, 격식. 근거 목록이 없는 값에는 물음표가 붙는다.
import { useState } from 'react';
import type { Item } from '../../engine/index.ts';
import type { AttrPart } from '../attrs.ts';

/** 뜻을 사전으로 확인하지 못한 단어와, 대만에서 다르게 쓰는 단어 */
export function Cautions({ item }: { item: Pick<Item, 'check' | 'extra'> }) {
  const { tw } = item.extra ?? {};
  if (!item.check && !tw) return null;
  return <span className="cautions">{item.check && <span>뜻 확인 필요</span>}{tw && <span>대만: <span lang="zh-Hant-TW" data-learn>{tw}</span></span>}</span>;
}

export const AiMark = () => <span className="ai-mark">AI</span>;

const Value = ({ part }: { part: AttrPart }) => <><span data-learn>{part.text}</span>{part.isGuess && <span className="guess">?<span className="vh"> 추정</span></span>}</>;

/** 답 화면: 읽기만 하는 한 줄 */
export function AttrLine({ parts }: { parts: AttrPart[] }) {
  if (!parts.length) return null;
  return <span className="attrs">{parts.map((p) => <span key={p.name + p.text}><Value part={p} /></span>)}</span>;
}

/** 자세히: 값을 누르면 어디에서 온 값인지 나온다 */
export function AttrButtons({ parts }: { parts: AttrPart[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!parts.length) return null;
  const shown = parts.find((p) => p.name + p.text === open);
  return (
    <div className="attrs-box">
      <div className="attrs">
        {parts.map((p) => {
          const key = p.name + p.text;
          return <button key={key} type="button" className="attr" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}><Value part={p} /></button>;
        })}
      </div>
      <p className="note" role="status">{shown && <span data-learn>{shown.from}</span>}</p>
    </div>
  );
}
