import './theme/index.css';
import '@fontsource/lxgw-wenkai-tc/400.css';
import '@fontsource/lxgw-wenkai-tc/700.css';
import './ui/ui.css';
import './ui/parts/parts.css';
import './ui/screens/screens.css';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { Theme } from '@astryxdesign/core/theme';
import koKR from '@astryxdesign/core/locales/ko-KR.generated.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startOffline } from './pwa.ts';
import { store } from './store/index.ts';
import { cemsTheme } from './theme/built/cems.js';
import { createApp } from './ui/app.ts';
import { Root } from './ui/Root.tsx';
import { APP_VERSION } from './version.ts';

const root = document.getElementById('root');
if (!root) throw new Error('#root 없음');

document.documentElement.dataset.version = APP_VERSION;
const app = createApp(store);
void app.load();

createRoot(root).render(
  <StrictMode>
    <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
      <Theme theme={cemsTheme}>
        <Root app={app} />
      </Theme>
    </InternationalizationProvider>
  </StrictMode>,
);
void startOffline();
