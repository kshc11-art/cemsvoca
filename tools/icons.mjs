// 앱 아이콘 만들기: 음료 컵의 주문 라벨. 실행: node tools/icons.mjs (Playwright가 있는 곳에서)
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const at = (file) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const css = await readFile(at('node_modules/@fontsource/lxgw-wenkai-tc/700.css'), 'utf8');
const slices = await Promise.all(
  [...css.matchAll(/@font-face \{[^}]*?files\/([\w-]+\.woff2)[^}]*?unicode-range: ([^;]+);/g)]
    .filter(([, , range]) => range.split(',').some((r) => {
      const [from, to = from] = r.slice(2).split('-').map((x) => parseInt(x, 16));
      return from <= 0x6587 && 0x6587 <= to; // 文
    }))
    .map(async ([, file]) => (await readFile(at(`node_modules/@fontsource/lxgw-wenkai-tc/files/${file}`))).toString('base64')),
);

// 512 기준 그림. scale은 라벨만 줄인다(maskable은 가운데 80% 원 안에 들어가야 한다).
const picture = (scale) => `<!DOCTYPE html><style>
@font-face{font-family:Kai;src:url(data:font/woff2;base64,${slices[0]})}
body{margin:0}svg{display:block;width:100vw;height:100vh}</style>
<svg viewBox="0 0 512 512">
<rect width="512" height="512" fill="#0C5C45"/>
<g transform="translate(256 256) rotate(-4) scale(${scale})">
<rect x="-172" y="-180" width="344" height="372" rx="20" fill="#073528" opacity=".55"/>
<rect x="-172" y="-190" width="344" height="372" rx="20" fill="#fff"/>
<text x="0" y="66" text-anchor="middle" font-family="Kai" font-size="288" fill="#15211C">文</text>
<path d="M-136 114H136" stroke="#15211C" stroke-opacity=".45" stroke-width="7" stroke-dasharray="17 14.875"/>
<rect x="-136" y="136" width="96" height="18" rx="4" fill="#0C5C45"/><rect x="72" y="136" width="64" height="18" rx="4" fill="#0C5C45"/>
</g></svg>`;

const browser = await chromium.launch();
for (const [file, size, scale] of [['icon-180', 180, 1], ['icon-192', 192, 1], ['icon-512', 512, 1], ['icon-maskable-512', 512, 0.78]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(picture(scale));
  await page.evaluate(() => document.fonts.load('10px Kai', '文'));
  await page.screenshot({ path: at(`src/public/${file}.png`) });
  await page.close();
}
await browser.close();
