// 답 화면의 표현 한 줄과 그 표현을 다음에 묻는 날. 한 번 누르면 몰랐음, 두 번 누르면 어려움이고, 누른 뒤에는 날짜의 자리에 그 둘이 나와 둘째 누름이 있음을 보인다.
import type { Item, WordMark } from '../../engine/index.ts';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '../icons.tsx';
import { registerParts } from '../attrs.ts';
import { langTag } from '../format.ts';
import { AttrLine, Cautions } from './Attrs.tsx';

export type DueNote = { label: string; day: string | null; tone: 'plain' | 'missed' | 'quiet' };

type Props = {
  item: Item;
  lang: string;
  mark: WordMark;
  /** 세 모습마다의 날. 말 하나만 묻는 화면은 단추에 날이 있어 주지 않는다 */
  notes?: Record<WordMark, DueNote>;
  /** 줄을 누름: 다음 모습으로 */
  onNext?: () => void;
  onMark?: (mark: 'missed' | 'hard') => void;
  onMore: () => void;
};

export function DueRow({ item, lang, mark, notes, onNext, onMark, onMore }: Props) {
  const word = (
    <>
      <span className="due-word" data-learn>
        <span className="due-lemma" lang={langTag(lang)}>{item.lemma}</span>
        {item.read && <span className="due-read">{item.read}</span>}
      </span>
      {/* 말 하나만 묻는 화면에는 쓰임 줄에 '대만에서는'이 있다 */}
      <span className="due-ko"><span data-learn>{item.ko}</span><AttrLine parts={registerParts(item.attrs ?? {})} /><Cautions item={notes ? item : { check: item.check }} /></span>
    </>
  );
  const more = <IconButton label={`${item.lemma} 자세히`} icon={<Icon name="more" size={20} />} variant="ghost" size="sm" onClick={onMore} data-learn />;
  if (!notes) return <li className="due"><div className="due-main">{word}</div>{more}</li>;
  const isTouched = mark !== 'known';
  return (
    <li className="due" data-mark={isTouched ? mark : undefined}>
      <button type="button" className="due-main" aria-pressed={isTouched} onClick={onNext}>
        {word}
        {!isTouched && (
          <span className="due-day" data-tone={notes.known.tone}>
            <span className="due-label">{notes.known.label}</span>
            {notes.known.day && <span className="due-date">{notes.known.day}</span>}
          </span>
        )}
      </button>
      {isTouched ? (
        <div className="due-picks" role="group" aria-label={`${item.lemma} 답`}>
          {(['missed', 'hard'] as const).map((m) => (
            // 켜진 쪽을 또 누르는 것은 줄을 또 누르는 것과 같다: 같은 자리를 두 번 누르면 어디를 눌렀든 다음 모습이다
            <button key={m} type="button" className="due-pick" data-grade={m === 'missed' ? 1 : 2} aria-pressed={mark === m} onClick={() => (mark === m ? onNext?.() : onMark?.(m))}>
              <span>{m === 'missed' ? '몰랐음' : '어려움'}</span><small>{notes[m].tone === 'quiet' || !notes[m].day ? notes[m].label : notes[m].day}</small>
            </button>
          ))}
        </div>
      ) : more}
    </li>
  );
}
