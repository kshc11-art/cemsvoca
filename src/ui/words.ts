// 단어 넣기의 화면이 쓰는 셈: 물을 것이 없는 줄은 저절로 선택하고, 적던 글은 앱이 닫혀도 남긴다. 찾고 넣는 규칙은 엔진이 정한다.
import type { Card, Changes, Clock, LibEntry, Snapshot, WordChoice, WordHit, WordLine } from '../engine/index.ts';
import { findWords, takeWord } from '../engine/index.ts';
import { NO_CHANGES } from './changes.ts';
import { STATUS } from './format.ts';

const meanings = (ko: string) => ko.split(/[,;/]/).map((x) => x.replace(/\s+/g, '')).filter(Boolean);
const isSame = (a: string, b: string) => { const have = new Set(meanings(a)); return meanings(b).some((x) => have.has(x)); };

/**
 * 묻지 않아도 되는 선택. 만났지만 복습에 없는 내 것 → 적어 온 뜻(자료실에 같은 뜻이 있으면 예문이 있는 그 행) → 쓸 예문이 있는 뜻이 하나 → 자료실의 뜻이 하나 → 자료실에 없고 사전의 뜻이 하나.
 * 이미 복습에 있거나 여럿이면 null
 */
export function clearChoice({ choices }: WordHit): number | null {
  if (choices.some((c) => c.from === 'mine' && c.card)) return null;
  const at = (is: (c: WordChoice) => boolean) => choices.flatMap((c, i) => (is(c) ? [i] : []));
  const mine = at((c) => c.from === 'mine');
  if (mine.length === 1) return mine[0]!;
  const typed = choices.find((c) => c.from === 'typed');
  if (typed) return at((c) => c.from === 'library' && c.usable && isSame(typed.ko, c.entry.ko))[0] ?? choices.indexOf(typed);
  const usable = at((c) => c.from === 'library' && c.usable);
  if (usable.length) return usable.length === 1 ? usable[0]! : null;
  const library = at((c) => c.from === 'library');
  const rest = library.length ? library : at((c) => c.from === 'dict');
  return rest.length === 1 ? rest[0]! : null;
}

/** choose: 뜻을 물어야 함. ready: 저절로 선택됨. have: 이미 복습에 있음. unknown: 어디에도 없음 */
export type WordGroup = 'choose' | 'ready' | 'have' | 'unknown';
export function groupOf(hit: WordHit): WordGroup {
  if (hit.choices.some((c) => c.from === 'mine' && c.card)) return 'have';
  if (!hit.choices.length) return 'unknown';
  return clearChoice(hit) === null ? 'choose' : 'ready';
}
export function groupsIn(hits: WordHit[]): Record<WordGroup, WordHit[]> {
  const out: Record<WordGroup, WordHit[]> = { choose: [], ready: [], have: [], unknown: [] };
  for (const h of hits) out[groupOf(h)].push(h);
  return out;
}

const lemmaOf = (c: WordChoice, word: string): string => (c.from === 'library' ? c.entry.lemma : c.from === 'mine' ? c.item.lemma : c.from === 'dict' ? c.lemma : word);
/**
 * 뜻을 찾은 꼴마다 묶는다: ran에는 run의 뜻과 ran의 뜻이 함께 온다. 차례는 엔진이 정한 것이다.
 * found: 적은 꼴로는 없고 다른 한 꼴로만 찾았을 때 그 꼴(paces → pace). groups의 lemma는 단어 곁에 적힌 꼴과 다를 때만 있다
 */
export function formsOf({ line, choices }: WordHit): { found: string | null; groups: { lemma: string | null; at: number[] }[] } {
  const own = line.word.toLowerCase();
  const by = new Map<string, number[]>();
  choices.forEach((c, i) => { const k = lemmaOf(c, line.word).toLowerCase(); by.set(k, [...(by.get(k) ?? []), i]); });
  const forms = [...by.keys()];
  const found = forms.length === 1 && forms[0] !== own ? forms[0]! : null;
  return { found, groups: [...by].map(([lemma, at]) => ({ lemma: lemma === own || lemma === found ? null : lemma, at })) };
}

/** 단어마다 넣기로 한 뜻들의 이름. 빈 목록은 넣지 않기로 한 것이고, 없으면 저절로 선택된 것이다 */
export type Picks = Record<string, string[]>;
/** 선택의 이름. 자료가 바뀌어 차례가 달라져도 같은 뜻을 가리킨다 */
const nameOf = (c: WordChoice): string => (c.from === 'library' ? `library:${c.entry.id}` : c.from === 'mine' ? `mine:${c.item.id}` : `${c.from}:${c.ko}`);
/** 이 줄에서 넣을 것의 번호들 */
export function picksOf(hit: WordHit, picks: Picks): number[] {
  if (groupOf(hit) === 'have') return [];
  const said = picks[hit.line.word];
  if (said) return hit.choices.flatMap((c, i) => (said.includes(nameOf(c)) ? [i] : []));
  const clear = clearChoice(hit);
  return clear === null ? [] : [clear];
}
/** 뜻 하나를 켜거나 끈다 */
export function togglePick(hit: WordHit, picks: Picks, i: number): Picks {
  const now = picksOf(hit, picks);
  const next = now.includes(i) ? now.filter((x) => x !== i) : [...now, i];
  return { ...picks, [hit.line.word]: next.map((x) => nameOf(hit.choices[x]!)) };
}
/** 넣을 뜻의 수: 한 단어의 뜻 둘은 둘로 센다 */
export const countPicks = (hits: WordHit[], picks: Picks): number => hits.reduce((n, h) => n + picksOf(h, picks).length, 0);

/** 자료실의 행 하나를 넣는다. 예문이 없으면 내 글에서 그 단어가 든 줄을, 그것도 없으면 문장을 기다린다 */
export function takeEntry(s: Snapshot, entry: LibEntry, c: Clock): Changes {
  const [hit] = findWords([{ lang: entry.lang, word: entry.lemma }], s, [entry], []);
  const i = hit?.choices.findIndex((x) => x.from === 'library' && x.entry.id === entry.id) ?? -1;
  return hit && i >= 0 ? takeWord(s, hit, i, c) : NO_CHANGES;
}

/** 저장된 단어가 언제부터 나오는지: 넣지 않았으면 null */
export function addedWhen(s: Snapshot, itemId: string): string | null {
  const card = s.cards.find((c) => c.itemId === itemId);
  if (!card) return null;
  return card.status !== 'candidate' ? '복습 중' : card.srcRef === undefined ? STATUS.empty : '내일부터';
}

/** 방금 넣은 카드 가운데 다음 날부터 물을 것(ready)과 문장이 없어 기다리는 것(bare) */
export function addedIn(before: Card[], after: Card[]): Added {
  const had = new Set(before.map((c) => c.itemId));
  const fresh = after.filter((c) => !had.has(c.itemId));
  const bare = fresh.filter((c) => c.srcRef === undefined).length;
  return { ready: fresh.length - bare, bare };
}
export type Added = { ready: number; bare: number };

/** 남은 줄을 다시 적을 글로. 한 줄에 여럿이 적혀 있던 단어는 저마다 한 줄이 된다 */
export function textOf(lines: WordLine[], all: WordLine[]): string {
  const shared = (raw: string) => all.filter((l) => l.raw === raw).length > 1;
  return lines.map((l) => (l.raw !== undefined && !shared(l.raw) ? l.raw : l.ko ? `${l.word}: ${l.ko}` : l.word)).join('\n');
}

// ── 적던 글: 이 기기에만, 다 넣을 때까지 ──

/** step: 보던 화면. answer: 붙여 넣은 답. off: 답에서 넣지 않기로 한 단어 */
export type WordDraft = { step: 'write' | 'found' | 'unknown' | 'answer'; text: string; picks: Picks; answer: string; off: string[] };
const EMPTY: WordDraft = { step: 'write', text: '', picks: {}, answer: '', off: [] };
const DRAFT = 'cems.words';
const memory = () => { try { return globalThis.localStorage as Storage | undefined; } catch { return undefined; } };
export function wordDraft(): WordDraft {
  try { return { ...EMPTY, ...JSON.parse(memory()?.getItem(DRAFT) ?? '{}') as Partial<WordDraft> }; } catch { return EMPTY; }
}
export const isBlank = (d: WordDraft): boolean => d.step === 'write' && !d.text.trim() && !d.answer.trim();
export function keepWordDraft(draft: WordDraft | null): void {
  try { if (draft) memory()?.setItem(DRAFT, JSON.stringify(draft)); else memory()?.removeItem(DRAFT); } catch { /* 저장이 막힌 기기 */ }
}

/** 물음을 복사해 다른 앱에 간 때. 그 사이에 앱이 닫혔으면 답을 붙여 넣는 화면으로 다시 연다 */
const LEFT = 'cems.answer';
const LEFT_MS = 3_600_000;
export const leaveForAnswer = (isLeaving: boolean, now = Date.now()): void => { try { if (isLeaving) memory()?.setItem(LEFT, String(now)); else memory()?.removeItem(LEFT); } catch { /* 저장이 막힌 기기 */ } };
export const backForAnswer = (now = Date.now()): boolean => { const at = Number(memory()?.getItem(LEFT) ?? 0); return at > 0 && now - at < LEFT_MS; };
