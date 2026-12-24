import type { Plugin } from 'vite';

/** @fontsource의 CSS에서 옛 형식(woff)을 뺀다. 그대로 두면 app/에 같은 글꼴이 두 벌 들어간다. */
export function kaiFont(): Plugin {
  return {
    name: 'cems:kai-font',
    enforce: 'pre',
    transform: {
      filter: { id: /@fontsource\/lxgw-wenkai-tc\/\d+\.css$/ },
      handler: (code) => ({ code: code.replace(/,\s*url\([^)]+\.woff\) format\('woff'\)/g, ''), map: null }),
    },
  };
}
