import './theme/index.css';
import '@fontsource/lxgw-wenkai-tc/400.css';
import '@fontsource/lxgw-wenkai-tc/700.css';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { Theme } from '@astryxdesign/core/theme';
import koKR from '@astryxdesign/core/locales/ko-KR.generated.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startOffline } from './pwa.ts';
import { cemsTheme } from './theme/built/cems.js';
import { TokenSheet } from './TokenSheet.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('#root 없음');

createRoot(root).render(
  <StrictMode>
    <InternationalizationProvider locale="ko-KR" messages={{ 'ko-KR': koKR }}>
      <Theme theme={cemsTheme}>
        <TokenSheet />
      </Theme>
    </InternationalizationProvider>
  </StrictMode>,
);
void startOffline();
