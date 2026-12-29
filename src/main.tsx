import './theme/index.css';
import '@fontsource/lxgw-wenkai-tc/400.css';
import '@fontsource/lxgw-wenkai-tc/700.css';
import './ui/ui.css';
import './ui/parts/parts.css';
import './ui/screens/screens.css';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import koKR from '@astryxdesign/core/locales/ko-KR.generated.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startOffline } from './pwa.ts';
import { store } from './store/index.ts';
import { createApp } from './ui/app.ts';
import { Look } from './ui/Look.tsx';
import { noteError } from './ui/memory.ts';
import { Root } from './ui/Root.tsx';
import { APP_VERSION } from './version.ts';

const root = document.getElementById('root');
if (!root) throw new Error('#root 없음');

document.documentElement.dataset.version = APP_VERSION;
window.addEventListener('error', (e) => noteError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => noteError(e.reason));
const app = createApp(store);
void app.load();

createRoot(root).render(
  <StrictMode>
    <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
      <Look app={app}>
        <Root app={app} />
      </Look>
    </InternationalizationProvider>
  </StrictMode>,
);
void startOffline();
