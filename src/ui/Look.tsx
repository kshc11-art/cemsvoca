// 설정의 모양과 소리를 앱 전체에 입힌다: 밝기, 색, 글자 크기, 한자 글꼴, 읽는 빠르기와 지역. 병음은 Words.tsx가 스스로 본다.
import { type ReactNode, useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { badgeOf, prefsOf, type LookPrefs } from '../engine/index.ts';
import { showBadge } from '../device/index.ts';
import { cemsTheme } from '../theme/built/cems.js';
import { setStatusLook } from '../theme/statusBar.ts';
import { accentCss } from '../theme/tokens.ts';
import type { App } from './app.ts';
import { recall, remember } from './memory.ts';
import { sound } from './sound.ts';

/** 저장소를 읽기 전의 첫 그림에 쓸, 지난번의 모양 */
const KEPT = 'cems.look';

export function Look({ app, children }: { app: App; children: ReactNode }) {
  const { phase, snapshot, now } = useSyncExternalStore(app.subscribe, app.get);
  const prefs = prefsOf(snapshot.settings);
  const look = (phase === 'loading' && recall<LookPrefs>(KEPT)) || prefs.look;
  const { theme, accent, size, font } = look;
  const { rate, en, zh } = prefs.sound;
  useLayoutEffect(() => {
    const html = document.documentElement;
    if (theme === 'auto') delete html.dataset.theme; else html.dataset.theme = theme;
    html.dataset.size = String(size);
    html.dataset.font = font;
    setStatusLook(theme, accent);
    if (phase !== 'loading') remember(KEPT, look);
  }, [phase, theme, accent, size, font]);
  // 아이콘의 숫자는 앱이 열려 있을 때 놓은 그대로 남는다. 허락을 받지 않았으면 showBadge가 아무것도 하지 않는다
  const due = phase === 'ready' && prefs.show.badge ? badgeOf(snapshot, now) : 0;
  useEffect(() => { if (phase === 'ready') void showBadge(due); }, [phase, due]);
  // 기본인 지역은 넘기지 않는다: 기본의 소리는 0.10.0까지와 같은 길이다
  useLayoutEffect(() => sound.like({ rate, voices: { ...(en !== 'US' && { en: `en-${en}` }), ...(zh !== 'TW' && { 'zh-TW': `zh-${zh}` }) } }), [rate, en, zh]);
  return <Theme theme={cemsTheme} mode={theme === 'auto' ? 'system' : theme}><style>{accentCss(accent)}</style>{children}</Theme>;
}
