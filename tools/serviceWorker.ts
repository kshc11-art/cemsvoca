import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { transformWithOxc, type Plugin } from 'vite';
import { kaiCharacters, readSlices, slicesFor } from './fontSlices.ts';

const digest = (body: string | Uint8Array, encoding: 'hex' | 'base64' = 'hex') => createHash('sha256').update(body).digest(encoding);

/** src/sw.ts 앞에 저장할 파일 목록을 붙여 app/sw.js로 내보낸다. */
export function serviceWorker(): Plugin {
  let root = '';
  let publicDir = '';
  return {
    name: 'cems:service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      publicDir = config.publicDir;
    },
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const app: [file: string, body: string | Uint8Array][] = [];
        const allFonts: string[] = [];
        let code = '';
        let slices: ReturnType<typeof readSlices> = [];
        for (const [file, output] of Object.entries(bundle)) {
          if (file.startsWith('fonts/')) {
            allFonts.push(file);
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

        const list = {
          app: app.map(([file, body]) => [file, `sha256-${digest(body, 'base64')}`]).sort(([a = ''], [b = '']) => (a < b ? -1 : 1)),
          fonts: slicesFor(kaiCharacters(code), slices).sort(),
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
