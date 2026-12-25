// 0.9.0 부분으로 시작하기: 부분 시작과 옮기기. 하루는 학습일에 하나이고, 부분을 옮길 때마다 저장된 것에서 그 하루를 다시 짠다
import type { Clock, DayRecord, DayState, Group, Lang, LibEntry, PartId, Snapshot } from './types.ts';
import { SHARE } from './constants.ts';
import { planDay, textChoice, todayOf, usablePack } from './plan.ts';
import type { PlanOpt } from './plan.ts';
import { WORDS, deckOfDay, wordDecks } from './decks.ts';
import { partOf } from './lesson.ts';
import { courseOf } from './util.ts';
import { isZh } from './libkeys.ts';

export { partOf };

/** 단어, 구동사, 표현. 낱말 파일의 행은 시트의 이름(`sheet:` 태그)으로, 그 밖은 종류로 가른다 */
export function groupOf(x: { kind: string; tags?: string[]; attrs?: Record<string, unknown> }): Group {
  const sheet = (x.tags ?? []).find((t) => t.startsWith('sheet:'))?.slice(6) ?? (typeof (x.attrs?.sheet as { v?: unknown } | undefined)?.v === 'string' ? String((x.attrs!.sheet as { v: string }).v) : undefined);
  if (sheet !== undefined && /phrasal/i.test(sheet)) return 'phrasal';
  if (sheet === 'word') return 'word';
  return sheet !== undefined || x.kind !== 'word' ? 'expr' : 'word';
}

const langOfPart = (part: PartId): Lang | null => (part.startsWith('words:') ? (part.slice(6) as Lang) : null);
const weekend = (day: number): boolean => [0, 6].includes(new Date(day * 86_400_000).getUTCDay());
const usedOf = (r: DayRecord | undefined): number => (r ? r.secs.review + r.secs.text + r.secs.tryout : 0);

/** [오늘 시작]: 오늘의 부분을 차례로(내 조합에 든 것, 오늘 따로 마친 것은 뺀다) */
export function startDay(s: Snapshot, c: Clock): DayState {
  return startPart(s, null, 'all', c)!;
}

/**
 * 부분 하나를 시작하거나 이어 한다('all'이면 남은 부분을 차례로). 열려 있는 오늘의 하루(running)가 그 부분에 서 있으면 그 자리에서 잇고,
 * 아니면 저장된 것에서 하루를 다시 짠다: 하루 기록(쓴 시간, 복습한 수, 새 카드, 마친 부분)이 이어지고, 오늘의 선택과 되돌리기 장부를 넘겨받는다.
 * 넘겨받기 전에 running의 변경은 저장되어 있어야 한다. 시작할 것이 없으면 null('all'은 언제나 하루를 준다: 할 것이 없으면 완료한 하루)
 */
export function startPart(s: Snapshot, running: DayState | null, part: PartId | 'all', c: Clock, o: { group?: Group } = {}): DayState | null {
  const day = todayOf(s, c);
  const live = running && running.day === day ? running : null;
  if (live && live.phase !== 'done' && part !== 'all' && partOf(live) === part && !o.group) return live.parts ? { ...live, parts: { ...live.parts, at: part } } : live;
  const rec = s.days.find((r) => r.day === day && r.started);
  const done = rec?.parts ?? [];
  const total = s.settings.minutes * 60;
  const left = total - usedOf(rec);
  const planned = rec ? rec.course : textChoice(s).course;
  let opt: PlanOpt;
  let order: PartId[];
  let mixed = false;
  if (part === 'all') {
    const deck = deckOfDay(s, planned);
    const mix = s.settings.mix?.[weekend(day) ? 'weekend' : 'weekday'];
    const all: PartId[] = ['review', ...(deck?.query ? [`words:${deck.query.lang}` as const] : []), ...(planned ? [`text:${planned}` as const] : [])];
    order = all.filter((x) => !done.includes(x) && (!mix || mix.includes(x)));
    mixed = mix !== undefined;
    opt = { words: deck ?? null, checkDone: !deck?.query || done.includes(`words:${deck.query.lang}`) };
  } else if (part === 'review') {
    // 복습만: 남은 하루 시간을 쓴다(평소의 몫보다 적으면 평소의 몫). 하루 시간을 다 쓴 뒤와 오늘 이미 복습을 마친 뒤에는 새 카드를 넣지 않는다
    order = ['review'];
    const again = done.includes('review');
    opt = { words: deckOfDay(s, planned) ?? null, cap: (normal) => (again ? total * SHARE.review : Math.max(normal, left)), noNew: again || left <= 0 };
  } else if (langOfPart(part)) {
    const lang = langOfPart(part)!;
    const deck = wordDecks(s).find((x) => x.query && isZh(x.query.lang) === isZh(lang));
    if (!deck || (done.includes(part) && !o.group)) return null;
    order = [part];
    opt = { words: deck, checkDone: false, ...(o.group ? { keep: (e: LibEntry) => groupOf(e) === o.group } : {}) };
  } else {
    const course = part.slice(5);
    if (done.includes(part) || !s.settings.courses.includes(course) || !s.packs.some((p) => courseOf(p) === course && usablePack(p))) return null;
    order = [part];
    // 그 과정의 켜진 글·대화 덱이 있으면 그 덱의 묶음만(오늘의 차례인 덱이 그 과정이면 그것)
    const turn = textChoice(s);
    const deck = turn.course === course ? turn.deck : (s.decks ?? []).filter((x) => x.on && x.kind === 'packs' && x.course === course).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))[0];
    opt = { choice: { course, ...(deck ? { deck } : {}) }, words: deckOfDay(s, course) ?? null, checkDone: true };
  }
  const only = part !== 'all';
  const d = planDay(s, c, {
    ...opt,
    shape: (d0) => {
      d0.parts = { order, done, begun: [], at: null, ...(only ? { only: true as const } : {}), ...(mixed ? { mix: true as const } : {}) };
      if (!only) return;
      // 따로 연 부분은 남은 하루 시간을 쓴다. 남은 것이 그 부분의 평소 몫보다 적으면 평소 몫만큼
      if (part !== 'review') d0.phase = langOfPart(part) ? 'check' : 'lesson';
      if (d0.check && langOfPart(part)) d0.check.budget = Math.max(d0.check.budget, left, total * WORDS.checkAlone);
      if (part.startsWith('text:')) d0.total = Math.max(total, total - left + total * (SHARE.text + SHARE.tryout));
    },
  });
  if (only && d.phase === 'done') return null;
  return live ? carry(live, d) : d;
}

/** 오늘의 하루를 다시 짤 때 넘겨받는 것: 오늘의 수, 오늘 한 선택과 되돌릴 모습(새 하루가 싣고 있는 카드의 것만), 하루를 시작할 때 있던 글 */
function carry(from: DayState, d: DayState): DayState {
  const has = (key: string) => d.cards[key] !== undefined;
  d.tally = { ...from.tally };
  d.looked = [...new Set([...from.looked, ...d.looked])];
  d.touched = [...new Set([...from.touched.filter((id) => d.packs[id]), ...d.touched])];
  d.doneLabels = [...new Set([...from.doneLabels, ...d.doneLabels])];
  if (from.doneBy) d.doneBy = { ...from.doneBy, ...d.doneBy };
  const read = [...(from.read ?? []).filter((r) => d.packs[r.packId]), ...(d.read ?? [])];
  if (read.length) d.read = read;
  const held = [...new Set([...(from.heldToday ?? []).filter((id) => d.items[id]), ...(d.heldToday ?? [])])];
  if (held.length) d.heldToday = held;
  if (from.fellOut && !d.fellOut) d.fellOut = from.fellOut;
  if (from.kept) d.kept = [...new Set([...from.kept, ...(d.kept ?? [])])];
  if (from.gone) d.gone = [...new Set([...from.gone, ...(d.gone ?? [])])];
  if (from.had) d.had = from.had;
  const acts = (from.acts ?? []).filter((a) => has(a.key));
  if (acts.length) d.acts = acts;
  const undo = Object.entries(from.undo ?? {}).filter(([key]) => has(key));
  if (undo.length) d.undo = Object.fromEntries(undo);
  if (from.tones && !d.tones) d.tones = from.tones;
  d.parts = { ...d.parts!, begun: [...new Set([...(from.parts?.begun ?? []), ...(from.parts?.at && from.phase !== 'done' ? [from.parts.at] : [])])] };
  return d;
}
