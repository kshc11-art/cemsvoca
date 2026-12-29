// 화면을 고르는 곳과 저장소의 문제를 알리는 곳.
import { Component, type ReactNode, useEffect, useRef } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { StoreErrorCode } from '../store/index.ts';
import { AppContext, type App, useApp, useAppState } from './app.ts';
import { noteError } from './memory.ts';
import { Frame, Title } from './parts/Frame.tsx';
import { Day } from './screens/Day.tsx';
import { FirstRun } from './screens/FirstRun.tsx';
import { Home } from './screens/Home.tsx';
import { Notebook } from './screens/Notebook.tsx';
import { PickPractice, PickWords } from './screens/Pick.tsx';
import { Practice } from './screens/Practice.tsx';
import { AddWords } from './screens/AddWords.tsx';
import { KeyScreen } from './screens/Receive.tsx';
import { Settings } from './screens/Settings.tsx';
import { Stats } from './screens/Stats.tsx';
import { Texts } from './screens/Texts.tsx';

export function Root({ app }: { app: App }) {
  useEffect(() => {
    const wake = () => { if (!document.hidden) app.wake(); };
    document.addEventListener('visibilitychange', wake);
    return () => document.removeEventListener('visibilitychange', wake);
  }, [app]);
  return <AppContext value={app}><div className="app"><TextSize /><Trouble /><Net onHome={() => app.show('home')}><Screens /></Net></div></AppContext>;
}

/** 화면을 그리다 멈추면 React는 앱 전체를 지운다. 빈 화면 대신 까닭과 나갈 단추를 보인다 */
class Net extends Component<{ children: ReactNode; onHome: () => void }, { trouble: string | null }> {
  override state = { trouble: null as string | null };
  static getDerivedStateFromError(error: unknown) { return { trouble: String(error) }; }
  override componentDidCatch(error: unknown) { noteError(error); }
  override render() {
    if (this.state.trouble === null) return this.props.children;
    return (
      <Frame
        step="stuck" className="frame-stuck"
        foot={
          <div className="foot-stack">
            <Button label="홈으로" size="lg" variant="primary" width="100%" onClick={() => { this.props.onHome(); this.setState({ trouble: null }); }} />
            <Button label="앱 다시 열기" size="md" variant="ghost" width="100%" onClick={() => location.reload()} />
          </div>
        }
      >
        <Title>화면을 열지 못함</Title>
        <p>저장된 기록은 그대로</p>
        <p className="note" data-learn>{this.state.trouble}</p>
      </Frame>
    );
  }
}

const LARGE_PX = 25; // 본문 17px의 1.5배쯤

/** 아이폰의 글자 크기가 크면 <html data-text="large">. 배치를 바꾸는 규칙이 읽는다 */
function TextSize() {
  const probe = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = probe.current;
    if (!el) return;
    const look = () => {
      if (el.getBoundingClientRect().height >= LARGE_PX) document.documentElement.dataset.text = 'large';
      else delete document.documentElement.dataset.text;
    };
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return <span ref={probe} className="text-probe" aria-hidden="true" />;
}

function Screens() {
  const { phase, view, snapshot } = useAppState();
  if (phase === 'loading') return <div className="frame" data-tone="page" aria-busy="true" />;
  if (phase === 'blocked') return null;
  // 과정을 모두 끄고 단어 덱만 켜 둘 수 있다.
  if (!snapshot.settings.courses.length && !snapshot.decks?.length) return <FirstRun />;
  switch (view) {
    case 'home': return <Home />;
    case 'day': return <Day />;
    case 'notebook': return <Notebook />;
    case 'stats': return <Stats />;
    case 'words': return <AddWords key="words" at="write" />;
    case 'ask': return <AddWords key="ask" at="ask" />;
    case 'practice': return <Practice />;
    case 'pick': return <PickPractice />;
    case 'new': return <PickWords />;
    case 'settings': return <Settings />;
    case 'key': return <KeyScreen />;
    case 'texts': return <Texts />;
  }
}

const TROUBLE: Record<StoreErrorCode, { title: string; note?: string; act: string }> = {
  unavailable: { title: '저장소 응답 없음', note: '이 화면의 기록은 아직 저장 전', act: '다시 시도' },
  full: { title: '저장 공간 부족', note: '기기 공간 확보 후 다시 저장', act: '다시 저장' },
  failed: { title: '저장 안 됨', note: '이 화면의 기록은 아직 저장 전', act: '다시 저장' },
  stale: { title: '다른 창에서 먼저 저장', note: '그 기록으로 갱신', act: '확인' },
  newer: { title: '앱 업데이트 필요', act: '앱 다시 열기' },
};

function Trouble() {
  const app = useApp();
  const { trouble, phase } = useAppState();
  if (!trouble) return null;
  const { title, note, act } = TROUBLE[trouble];
  const onAct = () => (trouble === 'newer' ? location.reload() : trouble === 'stale' ? app.dismiss() : app.retry());
  return (
    <aside className="trouble" data-whole={phase === 'blocked' || undefined} role="alert">
      <p><b>{title}</b>{note && phase !== 'blocked' && <span>{note}</span>}</p>
      <Button label={act} variant="secondary" size="sm" onClick={onAct} />
    </aside>
  );
}
