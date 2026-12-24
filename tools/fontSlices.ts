export type Slice = { url: string; ranges: [from: number, to: number][] };

/** 빌드한 CSS의 @font-face마다 글꼴 파일과 담긴 글자 범위. */
export function readSlices(css: string): Slice[] {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].flatMap(([, body = '']) => {
    const url = /url\(["']?([^"')]+\.woff2)["']?\)/.exec(body)?.[1];
    const range = /unicode-range:\s*([^;]+)/i.exec(body)?.[1];
    if (!url || !range) return [];
    return [{ url, ranges: range.split(',').map(readRange) }];
  });
}

// U+4e00, U+4e00-4eff, U+4e?? 세 가지 표기.
function readRange(text: string): [number, number] {
  const [from = '', to = from] = text.trim().replace(/^u\+/i, '').split('-');
  return [parseInt(from.replaceAll('?', '0'), 16), parseInt(to.replaceAll('?', 'f'), 16)];
}

/** 해서체로 보일 수 있는 글자: 한자, 주음, 한중일 문장 부호. 숫자와 로마자는 중국어 줄에 섞이므로 언제나 넣는다. */
export function kaiCharacters(code: string): Set<string> {
  const plain = code.replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})/gi, (_, a?: string, b?: string) => String.fromCodePoint(parseInt(a ?? b ?? '', 16)));
  return new Set([
    ...'0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    ...(plain.match(/[\p{Script=Han}\p{Script=Bopomofo}\u3000-\u303F！（），：；？～]/gu) ?? []),
  ]);
}

/** 글자를 그리는 데 필요한 조각. 범위가 겹치면 브라우저가 쓸 수 있는 것을 모두 넣는다. */
export function slicesFor(characters: Iterable<string>, slices: Slice[]): string[] {
  const codes = [...characters].map((c) => c.codePointAt(0) ?? 0);
  return slices.filter(({ ranges }) => codes.some((code) => ranges.some(([from, to]) => code >= from && code <= to))).map(({ url }) => url);
}
