// 0.9.0 부분으로 시작하기: 부분 시작과 옮기기. 하루는 학습일에 하나이고, 부분을 옮길 때마다 저장된 것에서 그 하루를 다시 짠다
import type { Clock, DayRecord, DayState, Filter, Group, Home, HomeRow, Lang, LibEntry, LogEntry, PartId, PartState, Quick, Select, Snapshot } from './types.ts';
import { SHARE } from './constants.ts';
import { cardsOn, planDay, textChoice, todayOf, usablePack } from './plan.ts';
import { homeSummary } from './view.ts';
import { selection } from './notebook.ts';
import { isDue } from './memory.ts';
import type { PlanOpt } from './plan.ts';
import { WORDS, deckOfDay, wordDecks } from './decks.ts';
import { partOf } from './lesson.ts';
import { courseOf, deckDay } from './util.ts';
import { groupOf, isZh } from './libkeys.ts';

export { groupOf };

export { partOf };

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
    const mins = mix ? s.settings.mix?.minutes : undefined;
    opt = { words: deck ?? null, checkDone: !deck?.query || done.includes(`words:${deck.query.lang}`), ...(mins?.review ? { cap: () => Math.max(0, mins.review! * 60 - (rec?.secs.review ?? 0)) } : {}), ...(mins?.words ? { budget: mins.words * 60 } : {}) };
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
  // 하던 대화나 글의 자리: 같은 날 그 단계로 돌아오면 그 줄에서 잇는다. 다시 짠 하루가 이미 그 단계에 서 있으면 바로 놓는다
  const places = { ...from.parts?.places };
  const st = from.phase === 'lesson' ? from.stages[from.stageAt] : undefined;
  if (st && from.course) places[`text:${from.course}`] = { stage: st, pos: from.pos };
  const here = d.phase === 'lesson' ? Object.entries(places).find(([, x]) => JSON.stringify(x.stage) === JSON.stringify(d.stages[d.stageAt])) : undefined;
  if (here) { d.pos = here[1].pos; delete places[here[0]]; }
  d.parts = { ...d.parts!, ...(Object.keys(places).length ? { places } : {}), begun: [...new Set([...(from.parts?.begun ?? []), ...(from.parts?.at && from.phase !== 'done' ? [from.parts.at] : [])])] };
  return d;
}

const GROUPS: Group[] = ['word', 'phrasal', 'expr'];
const QUICK: Quick[] = ['due', 'weak', 'missed', 'star', 'today'];

/** 대상을 표현장의 조건으로(만난 단어). 연습의 수와 시작에 그대로 넣는다 */
export function selectFilter(sel: Select): Filter {
  const q = sel.quick;
  return {
    ...sel.filter, lang: sel.lang,
    ...(sel.group?.length ? { group: sel.group } : {}), ...(sel.deck ? { deck: sel.deck } : {}),
    ...(q === 'due' ? { status: ['due' as const] } : q === 'weak' ? { status: ['weak' as const] } : q === 'missed' ? { recent: 'missed' as const } : q === 'star' ? { star: true } : q === 'today' ? { metToday: true } : {}),
  };
}

/** 구분마다, 빠른 선택마다의 수(만난 단어). 구동사는 영어에만 있다 */
export function selectCounts(s: Snapshot, recent: LogEntry[], lang: Lang, c: Clock): { group: Group; all: number; quick: Record<Quick, number> }[] {
  const day = todayOf(s, c);
  const n = (sel: Select) => selection(s, recent, selectFilter(sel), day).rows.length;
  return GROUPS.filter((g) => g !== 'phrasal' || !isZh(lang)).map((group) => ({ group, all: n({ lang, group: [group] }), quick: Object.fromEntries(QUICK.map((quick) => [quick, n({ lang, group: [group], quick })])) as Record<Quick, number> }));
}

/** 오늘 [오늘 시작]이 할 수 있는 부분 모두(순서대로): 복습, 켜진 덱마다의 새 단어, 켜진 과정마다의 대화나 글 */
function partsOf(s: Snapshot): PartId[] {
  const courses = s.settings.courses.filter((course) => s.packs.some((p) => courseOf(p) === course && usablePack(p)));
  return ['review', ...wordDecks(s).flatMap((x) => (x.query ? [`words:${x.query.lang}` as const] : [])), ...courses.map((x) => `text:${x}` as const)];
}

/** [다른 것 하기]에 보일 부분: 오늘 아직 마치지 않았고 지금 서 있지 않은 것 */
export function othersOf(s: Snapshot, d: DayState, _c: Clock): PartId[] {
  const done = d.record.parts ?? [];
  return partsOf(s).filter((x) => !done.includes(x) && x !== partOf(d));
}

/**
 * 홈의 줄(0.9.0). 과정마다 하루를 한 번씩 짜 본다(저장하지 않는다): 화면은 저장된 것이 바뀔 때만 다시 부른다.
 * 구분마다의 모두(total)와 남은 수(left)는 저장 층이 실어 준 수(Snapshot.groups)가 있을 때만 안다. 없으면 배운 수만 맞다
 */
export function home(s: Snapshot, running: DayState | null, recent: LogEntry[], c: Clock): Home {
  const day = todayOf(s, c);
  const rec = s.days.find((r) => r.day === day && r.started);
  const done = rec?.parts ?? [];
  const live = running && running.day === day && running.phase !== 'done' ? running : null;
  const begun = new Set<PartId>([...(live?.parts?.begun ?? []), ...(live && partOf(live) ? [partOf(live)!] : [])]);
  const state = (id: PartId, has: boolean): PartState => (done.includes(id) ? 'done' : begun.has(id) ? 'begun' : has ? 'open' : 'none');
  const planned = rec ? rec.course : textChoice(s).course;
  const courses = partsOf(s).filter((x) => x.startsWith('text:')).map((x) => x.slice(5));
  // 과정마다의 계획: 그 과정의 대화나 글, 같은 언어의 덱의 새 단어. 과정이 없으면 덱만의 하루
  const plans = new Map<string | null, ReturnType<typeof homeSummary>>();
  const planOf = (course: string | null) => {
    if (!plans.has(course)) plans.set(course, homeSummary(s, c, course === planned ? { checkDone: false } : { choice: { course }, words: deckOfDay(s, course) ?? null, checkDone: false }));
    return plans.get(course)!;
  };
  const main = planOf(planned);
  const cards = cardsOn(s, day).filter((k) => k.status === 'active' && isDue(k, day));
  const rows: HomeRow[] = [{
    part: 'review', id: 'review', state: state('review', main.dueItems + main.newItems > 0), count: main.dueItems, done: rec?.reviewed ?? 0, minutes: done.includes('review') ? 0 : main.minutes.review,
    overdueDays: Math.max(0, ...cards.map((k) => day - (k.dueDay ?? day))), speak: new Set(cards.filter((k) => k.dir === 'produce').map((k) => k.itemId)).size, waiting: s.cards.filter((k) => k.status === 'candidate').length,
  }];
  const met = s.items.filter((it) => it.by === 'library' && it.lang);
  for (const deck of wordDecks(s)) {
    if (!deck.query) continue;
    const lang = deck.query.lang;
    const id = `words:${lang}` as const;
    const course = courses.find((x) => isZh(x.split('.')[0] as Lang) === isZh(lang)) ?? null;
    const w = planOf(planned !== null && isZh(planned.split('.')[0] as Lang) === isZh(lang) ? planned : course);
    const mine = w.words?.id === deck.id ? w : homeSummary(s, c, { words: deck, checkDone: false });
    const ask = mine.words?.ask ?? 0;
    const waiting = mine.words?.waiting ?? 0;
    const groups = GROUPS.filter((g) => g !== 'phrasal' || !isZh(lang)).map((group) => {
      const learned = met.filter((it) => isZh(it.lang!) === isZh(lang) && groupOf(it) === group);
      const total = s.groups?.[lang]?.[group] ?? learned.length;
      return { group, left: Math.max(0, total - learned.length), today: (rec && deckDay(rec, deck.id)?.by?.[group]) || 0, learned: learned.length, total };
    });
    rows.push({ part: 'words', id, state: state(id, ask > 0), lang, deck: { id: deck.id, name: deck.name }, groups, count: done.includes(id) ? 0 : ask, done: (rec && deckDay(rec, deck.id)?.checked) || 0, minutes: done.includes(id) ? 0 : mine.minutes.words, ...(ask === 0 && waiting > 0 && !done.includes(id) ? { blocked: waiting } : {}) });
  }
  for (const course of courses) {
    const id = `text:${course}` as const;
    const p = planOf(course).pack;
    const pr = p ? s.progress.find((x) => x.packId === p.id) : undefined;
    const lang = course.split('.')[0] as Lang;
    const m = planOf(course).minutes;
    rows.push({ part: 'text', id, state: state(id, p !== null), course, lang, pack: p ? { id: p.id, title: p.title, step: pr?.step ?? null, again: pr?.status === 'done' } : null, count: p && !done.includes(id) ? 1 : 0, done: done.includes(id) ? 1 : 0, minutes: done.includes(id) ? 0 : m.text + m.tryout });
  }
  const langs = [...new Set<Lang>([...s.items.flatMap((it) => (it.lang ? [it.lang] : [])), ...s.packs.map((p) => p.lang)].map((l) => (isZh(l) ? 'zh-TW' : 'en')))];
  const quick = langs.flatMap((lang) => QUICK.map((pick) => ({ lang, pick, count: selection(s, recent, selectFilter({ lang, quick: pick }), day).rows.length })));
  rows.push({ part: 'practice', quick, count: selection(s, recent, {}, day).rows.length, done: rec?.extra?.screens ?? 0, minutes: 0 });
  const mix = s.settings.mix?.[weekend(day) ? 'weekend' : 'weekday'];
  const deck = deckOfDay(s, planned);
  const all = (['review', ...(deck?.query ? [`words:${deck.query.lang}`] : []), ...(planned ? [`text:${planned}`] : [])] as PartId[]).filter((x) => !done.includes(x) && (!mix || mix.includes(x)));
  const minutes = rows.reduce((n, r) => n + (r.part !== 'practice' && all.includes(r.id) ? r.minutes : 0), 0);
  return { day, rows, all: { parts: all, minutes }, used: Math.round(usedOf(rec) / 60), limit: s.settings.minutes, running: live ? partOf(live) : null, weekend: weekend(day) };
}
