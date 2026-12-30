// 하나를 정하는 단추: 누르면 목록이 뜬다. 정렬, 순서, 방향이 함께 쓴다. 언어의 갈피도 여기에 있다.
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@astryxdesign/core/DropdownMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import type { Lang } from '../../engine/index.ts';
import { LANGS, langName } from '../format.ts';
import { Icon, type IconName } from '../icons.tsx';

type Props<T extends string> = { label: string; value: T; options: [value: T, name: string, isOff?: boolean][]; onChange: (value: T) => void; /** 단추 앞의 그림 */ icon?: IconName; alignment?: 'start' | 'end' };

export function Choose<T extends string>({ label, value, options, onChange, icon, alignment = 'start' }: Props<T>) {
  const name = options.find(([v]) => v === value)?.[1] ?? value;
  return (
    <DropdownMenu
      button={{ label: `${label} ${name}`, variant: 'ghost', size: 'sm', className: 'choose', children: <span className="quick-in">{icon && <Icon name={icon} size={18} />}{name}<Icon name="down" size={16} /></span> }}
      hasChevron={false} presentation="popover" alignment={alignment} menuMaxHeight={420}
    >
      <DropdownMenuRadioGroup value={value} label={label} onChange={() => {}}>
        {/* 켜진 것을 다시 눌러도 받는다: 무작위는 누를 때마다 다시 섞는다 */}
        {options.map(([v, text, isOff]) => <DropdownMenuRadioItem key={v} value={v} label={text} isDisabled={isOff} onClick={() => onChange(v)} />)}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );
}

/** note: 이름 뒤의 수 */
export function LangTabs({ lang, onChange, note }: { lang: Lang; onChange: (lang: Lang) => void; note?: (lang: Lang) => string }) {
  return (
    <SegmentedControl label="언어" value={lang} onChange={(v) => onChange(v as Lang)} layout="fill" size="md">
      {LANGS.map((l) => <SegmentedControlItem key={l} value={l} label={`${langName(l)}${note?.(l) ?? ''}`} />)}
    </SegmentedControl>
  );
}
