import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { transformWithOxc, type Plugin } from 'vite';
import { kaiCharacters, readSlices, slicesFor } from './fontSlices.ts';

const digest = (body: string | Uint8Array, encoding: 'hex' | 'base64' = 'hex') => createHash('sha256').update(body).digest(encoding);

const UNSEEN = /^[ \t]*\/\/ glyphs: off\b[^\n]*\n([\s\S]*?)(\/\/ glyphs: on\b|$(?![\s\S]))/gm;
const RUN = 10;

/**
 * 화면에 나오지 않는 글자의 표(간체와 번체의 짝 등). 소스에서 `// glyphs: off`와 `// glyphs: on` 사이에 둔 것의 이어진 글자를 돌려준다.
 * 표가 다른 파일로 가거나 이름이 바뀌어도 표시만 함께 가면 된다. 표시가 떨어지면 첫 설치가 한도를 넘어 빌드가 멈춘다
 */
export function unseenTexts(source: string): string[] {
  return [...source.matchAll(UNSEEN)].flatMap(([, body = '', end]) => {
    if (!end) throw new Error("'// glyphs: off' 뒤에 '// glyphs: on'이 없음");
    const runs = body.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '').match(/\p{Script=Han}+/gu) ?? []; // 주석의 글자는 빌드에 없다
    // 짧은 글자를 지우면 화면의 글자까지 지운다
    if (!runs.length || runs.some((run) => [...run].length < RUN)) throw new Error(`'// glyphs: off'의 표는 ${RUN}자 이상 이어진 글자여야 함: ${runs.find((run) => [...run].length < RUN) ?? '글자 없음'}`);
    return runs;
  });
}

/** 빌드한 코드에서 그 표와, 한자인지 가리는 범위(`[\u3400-\u9fff]`. 글로 만든 정규식에서는 `\\`가 둘씩이다)의 두 끝만 뺀다. 같은 글자가 화면의 글에도 있으면 그쪽에서 센다 */
export const shownCode = (code: string, unseen: Iterable<string>): string =>
  [...unseen].reduce((rest, text) => rest.replaceAll(text, ''), code).replace(/\\{1,2}u[0-9a-f]{4}-\\{1,2}u[0-9a-f]{4}/gi, '');

/** 설치할 때 받는 글꼴의 한도(바이트). 2026.12.25.에 22조각 1.37MB였다. 조각 하나는 60KB쯤이다 */
const FONTS_MAX = 1_600_000;

/** src/sw.ts 앞에 저장할 파일 목록을 붙여 app/sw.js로 내보낸다. */
export function serviceWorker(): Plugin {
  let root = '';
  let publicDir = '';
  /** 화면에 나오지 않는 글자의 표 */
  const unseen = new Set<string>();
  return {
    name: 'cems:service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      publicDir = config.publicDir;
    },
    transform: {
      order: 'pre', // 주석이 없어지기 전의 소스
      handler(source) {
        for (const text of unseenTexts(source)) unseen.add(text);
      },
    },
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const app: [file: string, body: string | Uint8Array][] = [];
        const allFonts: string[] = [];
        const sizes = new Map<string, number>();
        let code = '';
        let slices: ReturnType<typeof readSlices> = [];
        for (const [file, output] of Object.entries(bundle)) {
          if (file.startsWith('fonts/')) {
            allFonts.push(file);
            sizes.set(file, output.type === 'asset' ? output.source.length : 0);
            continue;
          }
          const body = output.type === 'chunk' ? output.code : output.source;
          app.push([file, body]);
          if (output.type === 'chunk') code += output.code;
          // 글꼴 주소는 CSS 파일(assets/) 기준이다.
          if (file.endsWith('.css')) slices = readSlices(String(body)).map((s) => ({ ...s, url: path.posix.join(path.posix.dirname(file), s.url) }));
        }
        const dict: [file: string, integrity: string][] = [];
        for (const file of (await readdir(publicDir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())) {
          const name = path.posix.join(...path.relative(publicDir, file.parentPath).split(path.sep), file.name);
          const body = await readFile(path.join(publicDir, name));
          if (!name.startsWith('dict/')) app.push([name, body]);
          else if (name.endsWith('.json')) dict.push([name, `sha256-${digest(body, 'base64')}`]);
        }
        dict.sort(([a], [b]) => (a < b ? -1 : 1));

        const fonts = slicesFor(kaiCharacters(shownCode(code, unseen)), slices).sort();
        const bytes = fonts.reduce((sum, file) => sum + (sizes.get(file) ?? 0), 0);
        if (bytes > FONTS_MAX) {
          this.error(`첫 설치의 글꼴이 ${(bytes / 1e6).toFixed(2)}MB(${fonts.length}조각)로 한도 ${FONTS_MAX / 1e6}MB를 넘음. 화면에 나오지 않는 한자의 표가 있으면 앞뒤에 '// glyphs: off'와 '// glyphs: on'을 두고, 화면의 한자가 는 것이면 한도를 올릴 것`);
        }
        const list = {
          app: app.map(([file, body]) => [file, `sha256-${digest(body, 'base64')}`]).sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
          fonts,
          fontSet: digest(allFonts.sort().join()).slice(0, 12),
          dict,
          dictSet: digest(JSON.stringify(dict)).slice(0, 12),
        };
        const worker = await transformWithOxc(await readFile(path.join(root, 'sw.ts'), 'utf8'), 'sw.ts', { sourcemap: false });
        const version = digest(JSON.stringify(list) + worker.code).slice(0, 12);
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const PRECACHE = ${JSON.stringify({ version, ...list })};\n${worker.code}` });
      },
    },
  };
}
