// 표현 한 줄과 그 표현을 다음에 묻는 날. 줄을 누르면 몰랐던 표현이 되고 날짜가 바뀐다.
import type { Item } from '../../engine/index.ts';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '../icons.tsx';
import { registerParts } from '../attrs.ts';
import { langTag } from '../format.ts';
import { AttrLine, Cautions } from './Attrs.tsx';

export type DueNote = { label: string; day: string | null; tone: 'plain' | 'missed' | 'quiet' };

type Props = {
  item: Item;
  lang: string;
  note: DueNote;
  isMissed: boolean;
  onToggle: () => void;
  onMore: () => void;
};

export function DueRow({ item, lang, note, isMissed, onToggle, onMore }: Props) {
  return (
    <li className="due" data-missed={isMissed || undefined}>
      <button type="button" className="due-main" aria-pressed={isMissed} onClick={onToggle}>
        <span className="due-word" data-learn>
          <span className="due-lemma" lang={langTag(lang)}>{item.lemma}</span>
          {item.read && <span className="due-read">{item.read}</span>}
        </span>
        <span className="due-ko"><span data-learn>{item.ko}</span><AttrLine parts={registerParts(item.attrs ?? {})} /><Cautions item={item} /></span>
        <span className="due-day" data-tone={note.tone}>
          <span className="due-label">{note.label}</span>
          {note.day && <span className="due-date">{note.day}</span>}
        </span>
      </button>
      <IconButton label={`${item.lemma} 자세히`} icon={<Icon name="more" size={20} />} variant="ghost" size="sm" onClick={onMore} data-learn />
    </li>
  );
}
