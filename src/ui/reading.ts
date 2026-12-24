// 읽기 화면의 셈: 줄을 표시가 같은 조각으로 나누기, 붙여 넣은 글의 제목, 멈출 문단, 읽던 자리.
import type { Pack, PackProgress, Range, Snapshot } from '../engine/index.ts';
import { countWords } from '../engine/index.ts';

/** met: 다른 글에서 이미 찾아본 말. found: 넣을 때 찾은 표현. picked: 이 글에서 뜻을 선택해 복습에 들어간 곳. unknown: 뜻 없이 표시만 한 곳 */
export type Look = 'met' | 'found' | 'picked' | 'unknown';
export type LineMark = { key: string; r: Range[]; look: Look };
export type LinePiece = { from: number; to: number; text: string; look?: Look; key?: string; isOpen: boolean };

const RANK: Record<Look, number> = { met: 1, found: 2, unknown: 3, picked: 4 };
const covers = (r: Range[], from: number, to: number) => r.some(([a, b]) => a <= from && to <= b);

/** 줄의 [from, to)를 표시가 같은 조각으로. 겹치면 선택한 것이 먼저다. 조각을 이으면 그대로 그 글이다 */
export function markedPieces(text: string, marks: LineMark[], open: Range[] = [], from = 0, to = text.length): LinePiece[] {
  const cuts = [from, to, ...[...marks.map((m) => m.r), open].flat(2)].filter((n) => n >= from && n <= to);
  const stops = [...new Set(cuts)].sort((a, b) => a - b);
  return stops.slice(1).map((end, i) => {
    const at = stops[i]!;
    const mark = marks.filter((m) => covers(m.r, at, end)).sort((a, b) => RANK[b.look] - RANK[a.look])[0];
    return { from: at, to: end, text: text.slice(at, end), look: mark?.look, key: mark?.key, isOpen: covers(open, at, end) };
  });
}

const TITLE_MAX = 90;

/** 첫 줄이 제목처럼 보이면(짧고 마침표가 없고 아래에 글이 더 있으면) 떼어 제목으로 쓴다. 아니면 제목은 비우고 글을 그대로 둔다 */
export function splitTitle(text: string): { title: string; body: string } {
  const clean = text.replace(/\r\n?/g, '\n').trimStart();
  const end = clean.indexOf('\n');
  const first = (end < 0 ? clean : clean.slice(0, end)).trim();
  const body = end < 0 ? '' : clean.slice(end + 1).trim();
  return body && [...first].length <= TITLE_MAX && !/[.,;:]["'’”)]*$/.test(first) ? { title: first, body } : { title: '', body: clean };
}

/** 여기까지 읽음: 아래 끝이 기준선보다 위에 있는 마지막 문단. 하나도 없으면 첫 문단 */
export const lastRead = (paras: { para: number; bottom: number }[], line: number): number =>
  paras.filter((p) => p.bottom <= line).at(-1)?.para ?? paras[0]?.para ?? 1;

/** 다 읽는 데 걸리는 시간의 어림(분). 잰 속도가 없으면 분당 130단어 */
export const readMinutes = (words: number, wpm?: number | null): number => Math.max(1, Math.round(words / (wpm || 130)));

export type Text = { pack: Pack; progress: PackProgress | undefined; words: number };

/** 넣은 글: 읽을 것(넣은 순서)이 먼저, 그 아래 읽은 것(최근에 읽은 것부터) */
export function textsOf(s: Snapshot): Text[] {
  const list = s.packs.filter((p) => p.kind === 'reading' && p.source.type === 'pasted')
    .map((pack): Text => ({ pack, progress: s.progress.find((p) => p.packId === pack.id), words: pack.lines.reduce((n, l) => n + countWords(l.text), 0) }));
  const isRead = (t: Text) => t.progress?.status === 'done';
  const rank = (t: Text) => (t.progress?.status === 'active' ? 0 : isRead(t) ? 2 : 1);
  return list.sort((a, b) => rank(a) - rank(b) || (isRead(a) ? (b.progress?.lastDay ?? 0) - (a.progress?.lastDay ?? 0) : (a.pack.order ?? 0) - (b.pack.order ?? 0)));
}

// ── 읽던 자리 ──────────────────────────────────────

const PLACE = 'cems.reading';
export type Place = { id: string; /** 읽은 시간 */ ms: number; /** 글의 어디를 보고 있었는지(0~1) */ at: number };

/** 앱을 닫았다 열어도 읽던 곳과 읽은 시간부터 잇는다. 기록이 아니라 편의이므로 백업에 넣지 않고, 저장이 안 되는 기기에서는 처음부터 읽는다 */
export function savedPlace(id: string): Place | null {
  try {
    const place = JSON.parse(localStorage.getItem(PLACE) ?? 'null') as Place | null;
    return place?.id === id && Number.isFinite(place.ms) && Number.isFinite(place.at) ? place : null;
  } catch {
    return null;
  }
}
export function savePlace(place: Place | null): void {
  try {
    if (place) localStorage.setItem(PLACE, JSON.stringify(place));
    else localStorage.removeItem(PLACE);
  } catch { /* 저장이 막힌 기기 */ }
}
