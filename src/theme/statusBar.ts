import { colors } from './tokens.ts';

/** 아이폰 상태 표시줄 색. 초록 바탕이 화면 맨 위까지 닿는 화면은 'scene', 나머지는 'page'. */
export function setStatusBar(surface: 'page' | 'scene') {
  const [light, dark] = colors[surface];
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = meta.media.includes('dark') ? dark : light;
  }
}
