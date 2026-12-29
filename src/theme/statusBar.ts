import { type Accent, accents, colors } from './tokens.ts';

type Surface = 'page' | 'scene';
let [now, mode, accent]: [Surface, 'auto' | 'light' | 'dark', Accent] = ['page', 'auto', 'green'];

function paint() {
  const [light, dark] = now === 'scene' && accent !== 'green' ? accents[accent].scene : colors[now];
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = (mode === 'auto' ? meta.media.includes('dark') : mode === 'dark') ? dark : light;
}

/** 아이폰 상태 표시줄 색. 초록 바탕이 화면 맨 위까지 닿는 화면은 'scene', 나머지는 'page'. */
export function setStatusBar(surface: Surface) { now = surface; paint(); }
/** 설정에서 정한 밝기와 색 */
export function setStatusLook(nextMode: typeof mode, nextAccent: Accent) { [mode, accent] = [nextMode, nextAccent]; paint(); }
