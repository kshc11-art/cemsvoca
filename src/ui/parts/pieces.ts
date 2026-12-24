// 문장을 조각으로 나눈다. 문장 부호는 앞 조각에 붙여 줄 머리에 혼자 오지 않게 한다.
import type { Range } from '../../engine/index.ts';
import { langOf } from '../../lang/index.ts';

export type Words = { lang: string; text: string; seg?: string[]; read?: string[] };
export type Piece = { text: string; read: string; from: number; to: number; head: string; tail: string };

const TOKENS = /[\p{L}\p{N}][\p{L}\p{N}'’-]*|[^\s\p{L}\p{N}]+/gu;

export function piecesOf({ lang, text, seg, read }: Words): Piece[] {
  const isPunct = langOf(lang)?.isPunct ?? (() => false);
  const tokens = seg ?? text.match(TOKENS) ?? [text];
  const out: Piece[] = [];
  let at = 0;
  let head = '';
  tokens.forEach((token, i) => {
    const from = Math.max(at, text.indexOf(token, at));
    at = from + token.length;
    const last = out.at(-1);
    if (!isPunct(token)) {
      out.push({ text: token, read: read?.[i] ?? '', from, to: at, head, tail: '' });
      head = '';
    } else if (last && !/^[「『（(“‘]/u.test(token)) last.tail += token;
    else head += token;
  });
  const last = out.at(-1);
  if (last && head) last.tail += head;
  return out;
}

export type Mark = {
  key: string;
  ranges: Range[];
  state: 'due' | 'missed' | 'open' | 'key';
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
