// 0.12.0 통계: 기록에서 바로 센다. 읽기만 한다(DESIGN 7장, 형은 quizTypes.ts의 Stats)
import type { Clock, Dir, GoalRow, Item, Kept, Lang, LogEntry, Snapshot, Stats, StatsSpan, Status } from './types.ts';
import { EST } from './constants.ts';
import { ymd } from './day.ts';
import { groupOf, isZh } from './libkeys.ts';
import { nextDay } from './memory.ts';
import { notebookCounts, selection } from './notebook.ts';
import { cardsOn, todayOf } from './plan.ts';
import { prefsOf } from './prefs.ts';
import { aliasId, lineRef, packItems, tagsFor } from './util.ts';
import { syllables } from './answers.ts';

export const STATS = { weeks: 12, months: 6, hard: 10, lostAfter: 7, last: 7, missMin: 3, ahead: 30, calendar: 84, rounds: 8, few: 5, keptMin: 20, off: 0.05, lowKind: 0.75, gap: 0.2 };
const RECOGNISE = ['pickKo', 'pickWord', 'pickBlank', 'pickHear', 'colloc', 'particle', 'measure', 'script'];
const RECALL = ['spell', 'pinyin', 'dictate', 'cloze', 'tone', 'write', 'collocType'];
const langOfId = (id: string): Lang => (id.startsWith('zh') ? 'zh-TW' : 'en');

/**
 * 셀 줄: 되돌린 줄(undo가 가리키는 줄)과 되돌림 줄, '새로' 줄을 빼고, 말과 방향마다 마지막 '새로' 줄 앞의 것도 뺀다(그 말의 지금 카드가 아니다).
 * 다른 말로 합쳐진 말의 줄은 그 말의 것으로 센다
 */
export function counted(s: Snapshot, log: LogEntry[]): LogEntry[] {
  const undone = new Set(log.flatMap((e) => (e.src === 'undo' && e.undoes ? [e.undoes] : [])));
  const since = new Map<string, number>();
  for (const e of log) if (e.src === 'reset') since.set(`${e.itemId}|${e.dir}`, Math.max(since.get(`${e.itemId}|${e.dir}`) ?? -Infinity, e.ts));
  const alias = new Map(s.items.flatMap((it) => (aliasId(it) ? [[it.id, aliasId(it)!] as const] : [])));
  return log
    .filter((e) => e.src !== 'undo' && e.src !== 'reset' && !undone.has(e.id) && e.ts > (since.get(`${e.itemId}|${e.dir}`) ?? -Infinity))
    .map((e) => (alias.has(e.itemId) ? { ...e, itemId: alias.get(e.itemId)! } : e))
    .sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1));
}

const share = (right: number, n: number): number | null => (n >= STATS.few ? right / n : null);

export function statsOf(s: Snapshot, log: LogEntry[], span: StatsSpan, c: Clock, lang?: Lang): Stats {
  const today = todayOf(s, c);
  const mine = (id: string) => lang === undefined || isZh(langOfId(id)) === isZh(lang);
  const all = counted(s, log).filter((e) => mine(e.itemId));
  // 답 하나가 줄 둘을 남기는 판이 있다(플래시카드와 새 종류: 연습의 줄과, 일정에 계산되었으면 등급의 줄). 그런 판의 등급 줄은 답으로 세지 않는다
  const roundOf = (e: LogEntry) => e.id.split(':').slice(0, 2).join(':');
  const drilled = new Set(all.filter((e) => e.drill).map(roundOf));
  const isAnswer = (e: LogEntry) => e.drill !== undefined || (e.grade !== undefined && !(e.src === 'practice' && drilled.has(roundOf(e))));
  const first = Math.min(today, ...s.days.map((r) => r.day), ...all.map((e) => e.day));
  const from = span === 0 ? first : today - span + 1;
  const within = (day: number, a = from, b = today) => day >= a && day <= b;
  const lines = all.filter((e) => within(e.day));
  const secsOf = (r: Snapshot['days'][number]) => r.secs.review + r.secs.text + r.secs.tryout + (r.extra?.secs ?? 0);
  const sum = (a: number, b: number) => {
    const days = s.days.filter((r) => within(r.day, a, b));
    return { days: days.filter((r) => secsOf(r) > 0 || r.reviewed > 0 || (r.parts?.length ?? 0) > 0).length, secs: Math.round(days.reduce((n, r) => n + secsOf(r), 0)), answers: all.filter((e) => within(e.day, a, b) && isAnswer(e)).length, newCards: days.reduce((n, r) => n + r.newCards, 0) };
  };

  // 실제 기억률: 기한에 물은 복습(그날의 첫 답이고 처음 묻는 것이 아닌 것)에서 맞힌 비율
  const kept = (['read', 'listen', 'produce'] as Dir[]).flatMap((dir): Kept[] => {
    const asked = lines.filter((e) => e.dir === dir && e.grade !== undefined && e.changed && !e.first && !e.probe && (e.elapsedDays ?? 0) >= 1 && (e.src === 'review' || (e.src === 'practice' && e.due === true)));
    if (!asked.length) return [];
    const guesses = asked.flatMap((e) => (e.rBefore === undefined ? [] : [e.rBefore]));
    const grades: Kept['grades'] = [0, 0, 0, 0];
    for (const e of asked) grades[e.grade! - 1]!++;
    return [{ dir, n: asked.length, right: asked.filter((e) => e.grade! > 1).length, want: asked.reduce((n, e) => n + (e.want ?? 0.9), 0) / asked.length, guess: guesses.length ? guesses.reduce((a, b) => a + b, 0) / guesses.length : null, grades }];
  });

  // 자꾸 잊는 말: 간격이 7일을 넘었다가 다시 틀린 말, 세 번 넘게 틀린 말
  const items = new Map<string, Item>([...packItems(s.packs), ...s.items.map((it) => [it.id, it] as const)]);
  const off = new Set(s.marks.filter((m) => m.off).map((m) => m.itemId));
  const byItem = new Map<string, LogEntry[]>();
  for (const e of all) if (e.grade !== undefined && e.changed) byItem.set(e.itemId, [...(byItem.get(e.itemId) ?? []), e]);
  const hard = [...byItem].flatMap(([itemId, own]) => {
    const it = items.get(itemId);
    const inSpan = own.filter((e) => within(e.day));
    const [miss, lost] = [inSpan.filter((e) => e.grade === 1).length, inSpan.filter((e) => e.grade === 1 && (e.sBefore ?? 0) >= STATS.lostAfter).length];
    if (!it || off.has(itemId) || (lost < 1 && miss < STATS.missMin)) return [];
    return [{ itemId, lemma: it.lemma, ko: it.ko, lang: it.lang ?? langOfId(itemId), miss, lost, last: own.slice(-STATS.last).map((e) => e.grade! > 1) }];
  }).sort((a, b) => b.lost - a.lost || b.miss - a.miss || (a.itemId < b.itemId ? -1 : 1)).slice(0, STATS.hard);

  // 앞으로 30일과 밀린 것
  const cards = cardsOn(s, today).filter((k) => k.status === 'active' && mine(k.itemId) && nextDay(k) !== undefined);
  const est = (dir: Dir) => (dir === 'produce' ? EST.produce : EST.screen + EST.target);
  const overdueIds = [...new Set(cards.filter((k) => nextDay(k)! <= today).map((k) => k.itemId))];
  const ahead = Array.from({ length: STATS.ahead }, (_, i) => {
    const due = cards.filter((k) => nextDay(k) === today + 1 + i);
    return { day: today + 1 + i, n: due.length, secs: due.reduce((n, k) => n + est(k.dir), 0), ids: [...new Set(due.map((k) => k.itemId))] };
  });

  // 달력과 연속일(언어로 가르지 않는다: 하루 기록은 하나다)
  const secsBy = new Map(s.days.map((r) => [r.day, Math.round(secsOf(r))]));
  const calendar = Array.from({ length: STATS.calendar }, (_, i) => ({ day: today - STATS.calendar + 1 + i, secs: secsBy.get(today - STATS.calendar + 1 + i) ?? 0 }));
  const active = new Set(s.days.filter((r) => secsOf(r) > 0 || r.reviewed > 0 || (r.parts?.length ?? 0) > 0).map((r) => r.day));
  let [now, best, run] = [0, 0, 0];
  for (let d = Math.min(first, today); d <= today; d++) { run = active.has(d) ? run + 1 : 0; best = Math.max(best, run); }
  for (let d = active.has(today) ? today : today - 1; active.has(d); d--) now++;

  // 종류마다(다시 낸 답은 뺀다)
  const drills = lines.filter((e) => e.src === 'drill' && e.drill && !e.retry);
  const kindRows = new Map<string, Stats['kinds'][number]>();
  for (const e of drills) {
    const key = `${e.drill!.kind}|${langOfId(e.itemId)}`;
    const row = kindRows.get(key) ?? { kind: e.drill!.kind, lang: langOfId(e.itemId), n: 0, right: 0, secs: 0 };
    kindRows.set(key, { ...row, n: row.n + 1, right: row.right + Number(e.drill!.ok), secs: row.secs + Math.round((e.totalMs ?? 0) / 1000) });
  }
  const kinds = [...kindRows.values()].sort((a, b) => b.n - a.n || (a.kind < b.kind ? -1 : 1));
  const of = (names: string[]) => kinds.filter((k) => names.includes(k.kind)).reduce((a, k) => ({ n: a.n + k.n, right: a.right + k.right }), { n: 0, right: 0 });
  const said = kept.find((k) => k.dir === 'produce');
  const [rec, rcl] = [of(RECOGNISE), of(RECALL)];
  const [recognise, recall] = [share(rec.right, rec.n), share(rcl.right + (said?.right ?? 0), rcl.n + (said?.n ?? 0))];

  // 분포
  const spread = (lang ? [lang] : (['en', 'zh-TW'] as Lang[])).map((l) => {
    const status: Partial<Record<Status, number>> = {};
    for (const r of selection(s, [], { lang: l }, today).rows) status[r.status] = (status[r.status] ?? 0) + 1;
    const sIds: [string[], string[], string[], string[]] = [[], [], [], []];
    for (const k of cardsOn(s, today)) {
      if (k.status !== 'active' || k.s === undefined || isZh(langOfId(k.itemId)) !== isZh(l)) continue;
      const gap = (k.dueDay ?? 0) - (k.lastDay ?? 0);
      sIds[gap < 3 ? 0 : gap < 7 ? 1 : gap < 30 ? 2 : 3].push(k.itemId);
    }
    return { lang: l, status, s: sIds.map((x) => x.length) as [number, number, number, number], sIds };
  });

  // 최근 판: 기록의 줄을 판으로 묶는다(줄의 id는 `<날>:<판이 시작한 때>:<차례>`)
  const groups = new Map<string, LogEntry[]>();
  for (const e of all) if ((e.src === 'drill' || e.src === 'practice') && isAnswer(e) && !e.retry) groups.set(roundOf(e), [...(groups.get(roundOf(e)) ?? []), e]);
  const rounds = [...groups.values()].sort((a, b) => b[0]!.ts - a[0]!.ts).slice(0, STATS.rounds).map((g) => {
    const langs = new Set(g.map((e) => langOfId(e.itemId)));
    const timed = g.reduce((n, e) => n + (e.totalMs ?? 0), 0);
    return { at: g[0]!.ts, kind: g.find((e) => e.drill)?.drill!.kind ?? 'recall', lang: langs.size === 1 ? [...langs][0]! : null, n: g.length, right: g.filter((e) => (e.drill ? e.drill.ok : (e.grade ?? 0) > 1)).length, secs: Math.round((timed || g.at(-1)!.ts - g[0]!.ts) / 1000) };
  });

  // 제안(넷까지): 밀린 복습, 맞힌 비율이 낮은 종류, 알아보기와 떠올리기의 차이, 목표에서 벗어난 기억률
  const tips: Stats['tips'] = [];
  if (overdueIds.length) tips.push({ tip: 'overdue', n: overdueIds.length });
  const low = kinds.filter((k) => k.n >= STATS.few && k.right / k.n < STATS.lowKind).sort((a, b) => a.right / a.n - b.right / b.n)[0];
  if (low) tips.push({ tip: 'kind', kind: low.kind, share: low.right / low.n });
  if (recognise !== null && recall !== null && recognise - recall > STATS.gap) tips.push({ tip: 'gap', recognise, recall });
  for (const k of kept) if (k.n >= STATS.keptMin && Math.abs(k.right / k.n - k.want) > STATS.off) tips.push({ tip: 'kept', dir: k.dir, share: k.right / k.n, want: k.want });

  // 주와 달의 막대(0.14.0): 주는 오늘로 끝나는 7일씩 12개, 달은 달력의 달 6개
  const weeks = Array.from({ length: STATS.weeks }, (_, i) => { const to = today - 7 * (STATS.weeks - 1 - i); return { from: to - 6, to, ...sum(to - 6, to) }; }).map(({ newCards: _n, ...w }) => w);
  const ymOf = (d: number) => Math.floor(ymd(d) / 100);
  const wanted = [...new Set(Array.from({ length: 200 }, (_, i) => ymOf(today - i)))].slice(0, STATS.months).reverse();
  const months = wanted.map((ym) => {
    const days = s.days.filter((r) => ymOf(r.day) === ym && r.day <= today);
    return { ym, days: days.filter((r) => secsOf(r) > 0 || r.reviewed > 0 || (r.parts?.length ?? 0) > 0).length, secs: Math.round(days.reduce((n, r) => n + secsOf(r), 0)), answers: all.filter((e) => ymOf(e.day) === ym && e.day <= today && isAnswer(e)).length };
  });

  return { bars: { weeks, months }, ...(lang ? { lang } : {}), span, from, to: today, sum: sum(from, today), before: span === 0 ? null : sum(from - span, from - 1), kept, hard, ahead, overdue: overdueIds.length, overdueIds, calendar, streak: { now, best }, kinds, recognise, recall, spread, rounds, tips: tips.slice(0, 4) };
}

/** 일일 목표가 켜져 있으면 오늘의 줄들: 구분마다 오늘 새로 확인한 단어의 수와 목표 */
export function goalOf(s: Snapshot, c: Clock): GoalRow[] {
  const goal = prefsOf(s.settings).goal;
  if (!goal.on) return [];
  const rec = s.days.find((r) => r.day === todayOf(s, c));
  return (['word', 'phrasal', 'expr'] as const).flatMap((group) => {
    const n = goal.n[group];
    if (!n) return [];
    return [{ group, done: Object.values(rec?.byDeck ?? {}).reduce((a, d) => a + (d.by?.[group] ?? 0), 0), goal: n }];
  });
}

const cell = (v: string | number | undefined): string => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

/** 단어와 학습 기록의 표(CSV). 카드마다 한 줄, 카드가 없는 말은 한 줄. 숨긴 말은 내지 않는다. 태그는 엑셀의 Tags 칸처럼 쉼표로 잇는다(빈칸이 든 태그가 있다) */
export function recordsCsv(s: Snapshot, c: Clock): string {
  const today = todayOf(s, c);
  const marks = new Map(s.marks.map((m) => [m.itemId, m]));
  const cards = cardsOn(s, today);
  const out = ['id,lang,lemma,read,ko,group,tags,status,dir,due,interval,reps,miss,last,met'];
  for (const r of selection(s, [], {}, today).rows) {
    const it = r.item;
    const head = [it.id, it.lang ?? langOfId(it.id), it.lemma, it.read, it.ko, groupOf(it), tagsFor(marks.get(it.id), it).join(',')];
    const own = cards.filter((k) => k.itemId === it.id);
    if (!own.length) out.push([...head, r.status, '', '', '', '', '', '', ymd(r.metDay)].map(cell).join(','));
    for (const k of own) out.push([...head, r.cards.find((x) => x.dir === k.dir)?.status ?? r.status, k.dir, k.dueDay === undefined ? '' : ymd(k.dueDay), k.dueDay !== undefined && k.lastDay !== undefined ? k.dueDay - k.lastDay : '', k.reps, s.tally?.[it.id]?.miss ?? k.lapses, k.lastDay === undefined ? '' : ymd(k.lastDay), ymd(r.metDay)].map(cell).join(','));
  }
  return out.join('\n');
}

/** 제외한 문장과 이유를 모은 글(복사용): 줄마다 이유, 문장, 그 말. 이유는 answer(답이 틀림), odd(어색한 문장), vague(모호한 물음) */
export function flagReport(s: Snapshot): string {
  const variants = new Map(s.variants.map((v) => [v.id, v]));
  const lines = new Map(s.packs.flatMap((p) => p.lines.map((l) => [lineRef(p.id, l.id), l.text] as const)));
  const items = new Map<string, Item>([...packItems(s.packs), ...s.items.map((it) => [it.id, it] as const)]);
  return s.flags.filter((f) => !f.resolved).sort((a, b) => a.at - b.at).map((f) => {
    const v = variants.get(f.sentenceRef);
    return [f.kind, v?.text ?? lines.get(f.sentenceRef) ?? f.of ?? f.sentenceRef, v ? items.get(v.item)?.lemma ?? '' : ''].join('\t');
  }).join('\n');
}

/** 아이콘의 숫자: 오늘 기한인 말의 수(99까지) */
export const badgeOf = (s: Snapshot, c: Clock): number => Math.min(99, notebookCounts(s, todayOf(s, c)).due);

const mins = (secs: number): string => `${Math.round(secs / 60)}분`;
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const DIRS: Record<Dir, string> = { read: '읽기', listen: '듣기', produce: '말하기' };

/** 통계를 글로(0.14.0, 복사해 두거나 보내는 용도). 숫자만 담는다: 화면의 통계와 같은 값이고 새로 세지 않는다 */
export function statsReport(st: Stats): string {
  const span = st.span === 0 ? '전체' : `최근 ${st.span}일`;
  const out = [`학습 기록 ${ymd(st.from)}~${ymd(st.to)} (${span}${st.lang ? `, ${isZh(st.lang) ? '중국어' : '영어'}` : ''})`];
  out.push(`- 학습한 날 ${st.sum.days}일, ${mins(st.sum.secs)}, 답 ${st.sum.answers}개, 새 카드 ${st.sum.newCards}개`);
  if (st.before) out.push(`- 앞 기간: ${st.before.days}일, ${mins(st.before.secs)}, 답 ${st.before.answers}개`);
  out.push(`- 연속 ${st.streak.now}일(가장 길게 ${st.streak.best}일), 밀린 말 ${st.overdue}개`);
  for (const k of st.kept) out.push(`- ${DIRS[k.dir]} 복습 ${k.n}번 가운데 ${k.right}번 기억(${pct(k.right / k.n)}, 목표 ${pct(k.want)})`);
  for (const k of st.kinds.slice(0, 8)) out.push(`- 연습 ${k.kind}(${isZh(k.lang) ? '중국어' : '영어'}) ${k.n}번 가운데 ${k.right}번 맞힘`);
  if (st.hard.length) out.push(`- 자꾸 잃는 말: ${st.hard.map((h) => h.lemma).join(', ')}`);
  out.push(`- 최근 4주: ${st.bars.weeks.slice(-4).map((w) => mins(w.secs)).join(', ')}`);
  return out.join('\n');
}

/** 자료 점검의 한 줄. what: noKo 번역 없는 예문, noExample 쓸 예문 없음, sameKo 뜻이 같은 다른 말, read 음절로 나눌 수 없는 읽기(중국어), seg 조각과 글이 안 맞는 예문(중국어), onlyGe 양사가 個뿐(중국어) */
export type DataIssue = { itemId: string; lemma: string; lang: Lang; what: 'noKo' | 'noExample' | 'sameKo' | 'read' | 'seg' | 'onlyGe'; ref?: string; with?: string };

/**
 * 자료 점검(0.14.0): 만난 말의 자료에서 손볼 것을 찾는다. 읽기만 한다. 화면은 줄에서 바로 고치기로 간다.
 * 영어: 번역 없는 예문, 쓸 예문이 없는 말, 뜻이 같은 다른 말. 중국어: 그 셋과, 글자 수와 음절 수가 안 맞는 읽기, 조각을 이어도 글이 안 되는 예문, 양사가 個뿐인 말
 */
export function dataCheck(s: Snapshot, lang?: Lang): DataIssue[] {
  const off = new Set(s.marks.filter((m) => m.off).map((m) => m.itemId));
  const out = new Set(s.flags.filter((f) => !f.resolved).map((f) => f.sentenceRef));
  const items = s.items.filter((it) => it.lang && it.by === 'library' && !aliasId(it) && !off.has(it.id) && (lang === undefined || isZh(it.lang) === isZh(lang)));
  const byItem = new Map<string, Snapshot['variants']>();
  for (const v of s.variants) if (!out.has(v.id)) byItem.set(v.item, [...(byItem.get(v.item) ?? []), v]);
  const byKo = new Map<string, string[]>();
  for (const it of items) { const key = `${isZh(it.lang!)}|${it.ko.replace(/\s/g, '')}`; byKo.set(key, [...(byKo.get(key) ?? []), it.id]); }
  const issues: DataIssue[] = [];
  for (const it of items) {
    const add = (what: DataIssue['what'], more: Partial<DataIssue> = {}) => issues.push({ itemId: it.id, lemma: it.lemma, lang: it.lang!, what, ...more });
    const own = byItem.get(it.id) ?? [];
    if (!own.length) add('noExample');
    for (const v of own) {
      if (!v.ko.trim()) add('noKo', { ref: v.id });
      if (isZh(it.lang!) && v.seg && v.seg.join('') !== v.text) add('seg', { ref: v.id });
    }
    const twin = (byKo.get(`${isZh(it.lang!)}|${it.ko.replace(/\s/g, '')}`) ?? []).find((id) => id !== it.id);
    if (twin) add('sameKo', { with: twin });
    if (isZh(it.lang!)) {
      if (it.read && !syllables(it.lemma, it.read)) add('read');
      if ((it.extra?.measure ?? '').replace(/[（(].*?[）)]/g, '').trim() === '個') add('onlyGe');
    }
  }
  return issues;
}
