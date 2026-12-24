// 화면 하나의 틀: 위 줄, 가운데, 아래 단추. 아래 단추의 자리는 화면이 바뀌어도 그대로다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { setStatusBar } from '../../theme/statusBar.ts';
import { Icon, type IconName } from '../icons.tsx';

type FrameProps = {
  tone?: 'page' | 'scene';
  top?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
  /** 바뀌면 가운데가 새로 나타나고, 두 번 누름이 다음 화면의 단추에 닿지 않게 잠깐 막는다 */
  step: string;
  className?: string;
};

const REST_MS = 320;

export function Frame({ tone = 'page', top, foot, children, step, className = '' }: FrameProps) {
  const resting = useRest(step);
  const main = useRef<HTMLElement>(null);
  useEffect(() => { setStatusBar(tone); }, [tone]);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [step]);
  return (
    <div className={`frame ${className}`} data-tone={tone} data-resting={resting || undefined}>
      {top}
      <main className="frame-main" ref={main}><div className="frame-body" key={step}>{children}</div></main>
      {foot && <footer className="frame-foot">{foot}</footer>}
    </div>
  );
}

/** 화면이 막 바뀌었는지 */
function useRest(step: string): boolean {
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(setReady, REST_MS, step);
    return () => clearTimeout(timer);
  }, [step]);
  return ready !== step;
}

/** 새 화면의 제목. 화면이 바뀌면 초점이 여기로 온다 */
export function Title({ children, className = '', isHidden = false }: { children: ReactNode; className?: string; isHidden?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return <h1 ref={ref} tabIndex={-1} className={`${isHidden ? 'vh' : 'title'} ${className}`}>{children}</h1>;
}

type TopBarProps = {
  /** 닫기 또는 뒤로 */
  leave: { label: string; icon?: IconName; onPress: () => void };
  children?: ReactNode;
  end?: ReactNode;
};

export function TopBar({ leave, children, end }: TopBarProps) {
  return (
    <header className="topbar">
      <IconButton label={leave.label} icon={<Icon name={leave.icon ?? 'close'} />} variant="ghost" size="sm" onClick={leave.onPress} />
      <div className="topbar-mid">{children}</div>
      <div className="topbar-end">{end}</div>
    </header>
  );
}

/** 복습과 연습의 진행: 지금 화면까지 */
export function Progress({ index, total, label }: { index: number; total: number; label: string }) {
  return <ProgressBar label={label} isLabelHidden value={index + 1} max={total} />;
}
