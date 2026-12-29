// 문장을 조각으로 나눈다. 문장 부호는 앞 조각에 붙여 줄 머리에 혼자 오지 않게 한다.
import type { Range } from '../../engine/index.ts';
import { langOf } from '../../lang/index.ts';

export type Words = { lang: string; text: string; seg?: string[]; read?: string[] };
/** i: seg에서의 차례 */
export type Piece = { i: number; text: string; read: string; from: number; to: number; head: string; tail: string };

/** 영어의 단어: 10:30, p.m., and/or, 주소처럼 빈칸 없이 이어 적은 것은 하나다. 긴 줄표에서는 끊는다 */
const TOKENS = /[\p{L}\p{N}](?:[\p{L}\p{N}'’-]|[^\s\p{L}\p{N}—–…]+(?=[\p{L}\p{N}]))*|[^\s\p{L}\p{N}]+/gu;

/** 자료실의 중국어 예문에는 낱말의 경계가 없다. 기기의 사전으로 나누고, 표시할 자리(cuts)에서는 늘 끊는다 */
function wordsIn(text: string, cuts: Range[]): string[] {
  const stops = [...new Set([0, ...cuts.flat(), text.length])].sort((a, b) => a - b);
  const parts = stops.slice(1).map((to, i) => text.slice(stops[i], to));
  const marked = new Set(cuts.map(([from]) => from));
  const split = typeof Intl.Segmenter === 'function' ? (() => { const s = new Intl.Segmenter('zh-Hant-TW', { granularity: 'word' }); return (part: string) => [...s.segment(part)].map((x) => x.segment); })() : (part: string) => [...part];
  return parts.flatMap((part, i) => (marked.has(stops[i]!) ? [part] : split(part)));
}

export function piecesOf({ lang, text, seg, read }: Words, cuts: Range[] = []): Piece[] {
  const isPunct = langOf(lang)?.isPunct ?? (() => false);
  const isSpaced = !seg && !lang.startsWith('zh');
  const isGap = (i: number) => i < 0 || i >= text.length || /\s/.test(text[i]!);
  const tokens = seg ?? (lang.startsWith('zh') ? wordsIn(text, cuts) : text.match(TOKENS)) ?? [text];
  const out: Piece[] = [];
  let at = 0;
  let head = '';
  tokens.forEach((token, i) => {
    const from = Math.max(at, text.indexOf(token, at));
    at = from + token.length;
    const last = out.at(-1);
    if (!isPunct(token)) {
      out.push({ i, text: token, read: read?.[i] ?? '', from, to: at, head, tail: '' });
      head = '';
      return;
    }
    // 뒤의 조각에 붙는 부호: 여는 괄호와 따옴표. 빈칸으로 단어를 나누는 말에서는 앞이 비고 뒤가 이어진 것
    const opens = isSpaced ? isGap(from - 1) && !isGap(at) : /^[「『（(“‘]/u.test(token);
    if (last && !opens) last.tail += isSpaced && isGap(from - 1) ? `\u00a0${token}` : token;
    else head += token;
  });
  const last = out.at(-1);
  if (last && head) last.tail += head;
  return out;
}

export type Mark = {
  key: string;
  ranges: Range[];
  state: 'due' | 'missed' | 'hard' | 'open' | 'key';
};
export type Group = { mark: Mark | null; pieces: Piece[] };

const meets = (a: Range, b: Piece) => a[0] < b.to && b.from < a[1];
const width = (m: Mark) => m.ranges.reduce((n, [a, b]) => n + b - a, 0);

/** 한 표현에 속한 이웃 조각을 묶는다. 겹치면 긴 표현이 먼저다 */
export function groupsOf(pieces: Piece[], marks: Mark[]): Group[] {
  const order = [...marks].sort((a, b) => width(b) - width(a));
  const out: (Group & { range: Range | null })[] = [];
  for (const piece of pieces) {
    const mark = order.find((m) => m.ranges.some((r) => meets(r, piece))) ?? null;
    const range = mark?.ranges.find((r) => meets(r, piece)) ?? null;
    const last = out.at(-1);
    if (last && mark && last.mark === mark && last.range === range && !last.pieces.at(-1)!.tail) last.pieces.push(piece);
    else out.push({ mark, range, pieces: [piece] });
  }
  return out;
}

/** 항목의 기본형이 문장에서 차지하는 자리. 문형은 `…` 사이의 조각들 */
export function findRanges(text: string, lemma: string): Range[] {
  const out: Range[] = [];
  let at = 0;
  for (const part of lemma.split('…').map((p) => p.trim()).filter(Boolean)) {
    const from = text.indexOf(part, at);
    if (from < 0) continue;
    at = from + part.length;
    out.push([from, at]);
  }
  return out;
}
