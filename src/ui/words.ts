// 단어 넣기의 화면이 쓰는 셈: 물을 것이 없는 줄은 저절로 선택하고, 적던 글은 앱이 닫혀도 남긴다. 찾고 넣는 규칙은 엔진이 정한다.
import type { Changes, Clock, Item, LibEntry, Snapshot, WordChoice, WordHit, WordLine } from '../engine/index.ts';
import { findWords, parseWords, takeWord } from '../engine/index.ts';
import { NO_CHANGES } from './changes.ts';
import { STATUS } from './format.ts';
import { recall, remember } from './memory.ts';

const meanings = (ko: string) => ko.split(/[,;/]/).map((x) => x.replace(/\s+/g, '')).filter(Boolean);
/** 꼴만 다른 같은 뜻(위험하다, 위험한)은 끝을 떼어 견준다 */
const ENDING = /(?:스럽다|스러운|하다|하는|하게|되다|적인|로운|롭다|이다|한|함|된|인|다|는)$/;
const stemOf = (x: string) => x.replace(ENDING, '') || x;
const isSame = (a: string, b: string) => { const have = new Set(meanings(a).map(stemOf)); return meanings(b).some((x) => have.has(stemOf(x))); };
/** 이미 복습에 있어 넣을 것이 아닌 뜻 */
export const isHeld = (c: WordChoice): boolean => c.from === 'mine' && c.card;

/**
 * 묻지 않아도 되는 선택. 뜻을 적어 왔으면 그 뜻이 이긴다: 같은 뜻의 내 것이나 예문이 있는 자료실의 행이 있으면 그것, 없으면 적어 온 뜻.
 * 적어 오지 않았으면 만났지만 복습에 없는 내 것 → 쓸 예문이 있는 뜻이 하나 → 자료실의 뜻이 하나 → 자료실에 없고 사전의 뜻이 하나.
 * 이미 복습에 있거나 여럿이면 null
 */
export function clearChoice(hit: WordHit): number | null {
  const { choices } = hit;
  // 가르고도 병음이나 괄호가 남은 줄은 저절로 켜지 않고 확인하게 둔다
  if (isIn(hit) || hit.line.doubt) return null;
  const at = (is: (c: WordChoice) => boolean) => choices.flatMap((c, i) => (is(c) ? [i] : []));
  const typed = choices.find((c) => c.from === 'typed');
  if (typed) return at((c) => c.from === 'mine' && isSame(typed.ko, c.item.ko))[0] ?? at((c) => c.from === 'library' && c.usable && isSame(typed.ko, c.entry.ko))[0] ?? choices.indexOf(typed);
  const mine = at((c) => c.from === 'mine');
  if (mine.length === 1) return mine[0]!;
  const usable = at((c) => c.from === 'library' && c.usable);
  if (usable.length) return usable.length === 1 ? usable[0]! : null;
  const library = at((c) => c.from === 'library');
  const rest = library.length ? library : at((c) => c.from === 'dict');
  return rest.length === 1 ? rest[0]! : null;
}
/** 이미 복습에 있는 단어인지. 다른 뜻을 적어 왔으면 새로 넣을 뜻이다 */
function isIn({ choices }: WordHit): boolean {
  const typed = choices.find((c) => c.from === 'typed');
  return choices.some((c) => c.from === 'mine' && c.card && (!typed || isSame(typed.ko, c.item.ko)));
}

/** choose: 뜻을 물어야 함. ready: 저절로 선택됨. have: 이미 복습에 있음. unknown: 어디에도 없음 */
export type WordGroup = 'choose' | 'ready' | 'have' | 'unknown';
export function groupOf(hit: WordHit): WordGroup {
  if (isIn(hit)) return 'have';
  if (!hit.choices.length) return hit.line.doubt ? 'choose' : 'unknown';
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
  if (said) return hit.choices.flatMap((c, i) => (said.includes(nameOf(c)) && !isHeld(c) ? [i] : []));
  const clear = clearChoice(hit);
  return clear === null ? [] : [clear];
}
/** 뜻 하나를 켜거나 끈다 */
export function togglePick(hit: WordHit, picks: Picks, i: number): Picks {
  const now = picksOf(hit, picks);
  const next = now.includes(i) ? now.filter((x) => x !== i) : [...now, i];
  return { ...picks, [hit.line.word]: next.map((x) => nameOf(hit.choices[x]!)) };
}
/** 넣으면 생기는 항목. 두 줄(ran, run)이 같은 뜻에 닿을 수 있다 */
const idOf = (h: WordHit, c: WordChoice): string => (c.from === 'library' ? c.entry.id : c.from === 'mine' ? c.item.id : c.from === 'dict' ? c.newId : `${h.line.word}:${c.ko}`);
/** 넣을 뜻의 수: 한 단어의 뜻 둘은 둘로, 같은 뜻에 닿는 두 줄은 하나로 센다 */
export const countPicks = (hits: WordHit[], picks: Picks): number => new Set(hits.flatMap((h) => picksOf(h, picks).map((i) => idOf(h, h.choices[i]!)))).size;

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

/** 넣은 뒤에 달라진 것. 새 단어 가운데 다음 날부터 물을 것(ready)과 문장을 기다리는 것(bare), 기다리다가 문장이 생긴 것(woken), 읽기만 생긴 것(read) */
export type Added = { ready: number; bare: number; woken: number; read: number };
type Held = Pick<Snapshot, 'cards' | 'items'>;
export function addedIn(before: Held, after: Held): Added {
  const had = new Set(before.cards.map((c) => c.itemId));
  const waited = new Set(before.cards.filter((c) => c.srcRef === undefined).map((c) => c.itemId));
  const mute = new Set(before.items.filter((it) => !it.read).map((it) => it.id));
  const fresh = after.cards.filter((c) => !had.has(c.itemId));
  const bare = fresh.filter((c) => c.srcRef === undefined).length;
  const woken = new Set(after.cards.filter((c) => c.srcRef !== undefined && waited.has(c.itemId)).map((c) => c.itemId));
  return { ready: fresh.length - bare, bare, woken: woken.size, read: after.items.filter((it) => it.read && mute.has(it.id) && !woken.has(it.id)).length };
}

/** 남은 줄을 다시 적을 글로. rest: 읽지 못한 줄은 적은 그대로 뒤에 붙는다. 한 줄에 여럿이 적혀 있던 단어는 저마다 한 줄이 된다 */
export function textOf(lines: WordLine[], all: WordLine[], rest: string[] = []): string {
  const shared = (raw: string) => all.filter((l) => l.raw === raw).length > 1;
  return [...lines.map((l) => (l.raw !== undefined && !shared(l.raw) ? l.raw : l.ko ? `${l.word}: ${l.ko}` : l.word)), ...rest].join('\n');
}

// ── 적던 글: 이 기기에만, 다 넣을 때까지 ──

/** step: 보던 화면. 앱을 닫아도 돌아갈 곳은 적기와 찾은 것뿐이다: [단어 넣기]는 언제나 적는 쪽을 연다. answer: 붙여 넣은 답. off: 답에서 처음과 다르게 끄거나 켠 단어 */
export type WordDraft = { step: 'write' | 'found' | 'unknown' | 'answer'; text: string; picks: Picks; answer: string; off: string[] };
const DRAFT = 'cems.words';
const textIn = (x: unknown): string => (typeof x === 'string' ? x : '');
const listIn = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y) => typeof y === 'string') : []);
/** 남겨 둔 것을 읽는다. 앞의 앱이 남긴 것과 망가진 것도 쓸 수 있는 모양으로 받는다 */
export function wordDraft(): WordDraft {
  const kept = recall<Partial<Record<keyof WordDraft, unknown>>>(DRAFT) ?? {};
  const text = textIn(kept.text);
  const picks = Object.fromEntries(Object.entries(kept.picks ?? {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, listIn(v)]));
  return { step: kept.step === 'found' && parseWords(text).length ? 'found' : 'write', text, picks, answer: textIn(kept.answer), off: listIn(kept.off) };
}
export const isBlank = (d: WordDraft): boolean => !d.text.trim() && !d.answer.trim();
export const keepWordDraft = (draft: WordDraft | null): void => remember(DRAFT, draft && { ...draft, step: draft.step === 'found' ? 'found' : 'write' });

/** 물음을 복사해 다른 앱에 간 때. 그 사이에 앱이 닫혔으면 답을 붙여 넣는 화면으로 다시 연다 */
const LEFT = 'cems.answer';
const LEFT_MS = 3_600_000;
export const leaveForAnswer = (isLeaving: boolean, now = Date.now()): void => remember(LEFT, isLeaving ? now : null);
export const backForAnswer = (now = Date.now()): boolean => { const at = recall<number>(LEFT); return typeof at === 'number' && at > 0 && now - at < LEFT_MS; };

/** 뜻이 여럿일 때 무엇인지 가르는 한 줄: 풀이, 없으면 연어 하나, 없으면 예문 */
export const hintOf = (of: Item | LibEntry | undefined): string | undefined => of?.extra?.en ?? of?.extra?.colloc?.split(/[,，、;；]/)[0]?.trim() ?? (of && 'ex' in of ? of.ex.find((x) => !x.bad)?.text : undefined);
