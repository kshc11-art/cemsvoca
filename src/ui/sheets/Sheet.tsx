// 아래에서 올라오는 시트의 머리와 틀.
import type { ReactNode } from 'react';
import { BottomSheet } from '@astryxdesign/core/BottomSheet';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '../icons.tsx';

type Props = { isOpen: boolean; onClose: () => void; label: string; head: ReactNode; headEnd?: ReactNode; foot?: ReactNode; children: ReactNode; height?: 'hug' | 'tall' };

export function Sheet({ isOpen, onClose, label, head, headEnd, foot, children, height = 'hug' }: Props) {
  return (
    <BottomSheet isOpen={isOpen} onOpenChange={(open) => { if (!open) onClose(); }} label={label} height={height} padding={0}>
      <div className="sheet" data-height={height}>
        <header className="sheet-head">
          <div className="sheet-title">{head}</div>
          <div className="sheet-acts">{headEnd}<IconButton label="닫기" icon={<Icon name="close" />} variant="ghost" size="sm" onClick={onClose} /></div>
        </header>
        <div className="sheet-body">{children}</div>
        {foot && <footer className="sheet-foot">{foot}</footer>}
      </div>
    </BottomSheet>
  );
}
