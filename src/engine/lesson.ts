import type { DayState, PartId, Pack, PackProgress, Stage, Tryout } from './types.ts';
import { HOLD_CANDIDATES, LINE_SECS, START_MIN_SECS } from './constants.ts';
import { langOf } from '../lang/index.ts';
import { fromText, must, newProgress, stageLabel } from './util.ts';
import { checkOpen } from './deckday.ts';
import { isLib } from './decks.ts';
import { TEXT, chunkLines } from './reading.ts';
import { countWords } from './forms.ts';
import { setTones } from './drills.ts';

export const wordsIn = (pack: Pack, fromPara = 1, toPara = Infinity): number =>
  pack.lines.reduce((n, l) => n + ((l.para ?? 1) >= fromPara && (l.para ?? 1) <= toPara ? countWords(l.text) : 0), 0);

/** 읽기 단계인지: 시간 재며 읽기, 끊어 읽기, 다시 읽기 */
export const isReadStage = (st: Stage): boolean => (st.sec === 'text' && (st.kind === 'READ' || st.kind === 'CHUNK')) || (st.sec === 'tryout' && st.kind === 'again');

/**
 * 역할 말하기에서 사용자가 말할 줄. 화자가 둘이면 그 화자의 줄이다.
 * 화자가 셋 이상이면(0.14.0) 둘째 화자를 맡는 첫날에는 첫째 화자가 아닌 모든 사람의 줄을 말한다: 어느 줄도 듣기만 하고 지나가지 않는다.
 * 첫째 화자를 맡는 날은 그 사람의 줄만이다. 기록(PackProgress.roles)은 전처럼 맡은 화자의 이름에 적힌다
 */
export const ownLines = (pack: Pack, speaker: string): number[] => {
  const sp = pack.speakers ?? [];
  const rest = sp.length > 2 && speaker === sp[1]?.id;
  return pack.lines.map((l, i) => (l.sp !== undefined && (rest ? l.sp !== sp[0]!.id : l.sp === speaker) ? i : -1)).filter((i) => i >= 0);
};

export const pendingNow = (pack: Pack, p: PackProgress): Tryout[] =>
  (pack.tryouts ?? []).filter((t) => t.when === 'now' && !p.tryouts[t.id]);

export const firstDaySecs = (pack: Pack): number => (pack.kind === 'reading' ? wordsIn(pack) * TEXT.secsPerWord + 30 : pack.lines.length * LINE_SECS + 60);

/** 묶음 하나의 오늘 단계(5.7, 5.8). 그날 차례가 아닌 단계는 넣지 않는다 */
export function stagesFor(pack: Pack, p: PackProgress): Stage[] {
  const text = (kinds: ('D1' | 'D2' | 'D3' | 'D4' | 'D5')[]): Stage[] => kinds.map((kind) => ({ sec: 'text', kind, pack: pack.id, replay: false }));
  const sp = pack.speakers ?? [];
  const role = (step: 'R1' | 'R2'): Stage[] => {
    const speaker = (step === 'R2' ? sp[1] ?? sp[0] : sp[0])?.id;
    return speaker ? [{ sec: 'tryout', kind: 'role', pack: pack.id, speaker, step }] : [];
  };
  const now: Stage[] = (pack.tryouts ?? []).filter((t) => t.when === 'now').map((t) => ({ sec: 'tryout', kind: 'tryout', pack: pack.id, tryout: t.id }));
  // 읽는 글(5.18): 읽기, 끊어 읽기. 다시 읽기는 하루가 따로 정한다
  if (p.step === 'READ') return [{ sec: 'text', kind: 'READ', pack: pack.id, replay: false }, { sec: 'text', kind: 'CHUNK', pack: pack.id, replay: false }];
  if (p.step === 'CHUNK') return [{ sec: 'text', kind: 'CHUNK', pack: pack.id, replay: false }];
  const first = ['D1', 'D2', 'D3'] as const;
  const second = ['D4', 'D5'] as const;
  switch (p.step) {
    case 'D1': case 'D2': case 'D3':
      return [...text(first.slice(first.indexOf(p.step))), ...role('R2'), ...now];
    case 'D4': case 'D5':
      return [...text(second.slice(second.indexOf(p.step))), ...role('R1'), ...now];
    case 'R2': return [...role('R2'), ...now];
    case 'R1': return [...role('R1'), ...now];
    case 'NOW': return now;
    default: return [];
  }
}

/** 지금 단계와 그 묶음, 진행 */
export function current(d: DayState): { st: Stage; pack: Pack; p: PackProgress } {
  const st = must(d.stages[d.stageAt]);
  return { st, pack: must(d.packs[st.pack]), p: must(d.progress[st.pack]) };
}

function stageValid(d: DayState, i: number): boolean {
  const st = d.stages[i];
  if (!st || d.doneStages.includes(i)) return false;
  const p = d.progress[st.pack];
  const pack = d.packs[st.pack];
  if (!p || !pack) return false;
  if (st.sec === 'text') return st.replay || (p.status === 'active' && p.step === st.kind);
  if (st.kind === 'role') return p.status === 'active' && p.step === st.step;
  if (st.kind === 'again') return p.status === 'done';
  const id = st.tryout;
  const t = (pack.tryouts ?? []).find((x) => x.id === id);
  if (!t || p.tryouts[t.id]) return false;
  return t.when === 'now' ? p.status === 'active' && p.step === 'NOW' : p.status === 'done';
}

/** 단계 경계에서 보는 시간(5.3): 복습 후 남은 시간을 글·대화와 써 보기가 2:1로 나누고, 한쪽이 비면 다른 쪽이 쓴다 */
function inBudget(d: DayState, i: number): boolean {
  if (d.more) return true;
  const { review, text, tryout } = d.record.secs;
  const left = d.total - review - text - tryout;
  if (d.extra) return left > 0;
  const rest = d.total - review;
  const part = d.textPart ?? 2 / 3;
  if (d.stages[i]?.sec === 'tryout') return tryout < rest * (1 - part) || left > 0;
  const tryoutWaits = d.stages.some((s, j) => j > i && s.sec === 'tryout' && !d.doneStages.includes(j));
  return text < (tryoutWaits ? rest * part : rest);
}

export function hasWork(d: DayState): boolean {
  return d.stages.some((_, i) => stageValid(d, i));
}


/** 지금 단계를 마친 것으로 하고 묶음의 진행을 옮긴다 */
export function completeStage(d: DayState): void {
  const { st, pack, p } = current(d);
  d.doneStages.push(d.stageAt);
  const label = stageLabel(st, pack);
  if (!d.doneLabels.includes(label)) d.doneLabels.push(label);
  const mine = ((d.doneBy ??= {})[pack.id] ??= []);
  if (!mine.includes(label)) mine.push(label);
  if (!d.touched.includes(pack.id)) d.touched.push(pack.id);
  const replay = (st.sec === 'text' && st.replay) || (st.sec === 'tryout' && st.kind === 'again');
  if (replay) p.heardDay = d.day;
  else if (p.lastDay !== d.day) {
    p.lastDay = d.day;
    p.days++;
  }
  if (st.sec === 'text' && st.kind === 'READ') {
    // 문단에서 멈췄으면 단계는 그대로 두고 다음 읽는 날 잇는다
    if (p.para === undefined) {
      p.chunks = chunkLines(pack, new Set(Object.values(d.cards).filter((c) => c.srcRef?.startsWith(`${pack.id}/`)).map((c) => c.itemId)));
      p.step = p.chunks.length ? 'CHUNK' : 'NOW';
    }
  } else if (st.sec === 'text' && st.kind === 'CHUNK') {
    p.step = 'NOW';
  }
  else if (st.sec === 'text' && !replay && st.kind !== 'READ') {
    if (st.kind === 'D2') {
      const lang = langOf(pack.lang);
      const met = new Set(d.met);
      p.tokens = pack.lines.reduce((n, l) => n + (lang?.countTokens(l) ?? 0), 0);
      p.metTokens = pack.lines.reduce((n, l) => n + l.spans.filter((sp) => met.has(sp.item)).length, 0);
      // 질문이 없는 묶음(기계로 바꾼 교재)은 뜻을 하나도 열지 않은 것만으로 본다
      const allRight = p.firstListen !== undefined ? p.firstListen.right === p.firstListen.of : (pack.questions ?? []).length === 0;
      // 질문을 모두 맞히고 아무 뜻도 열어 보지 않았으면 D3~D5를 건너뛴다(5.7)
      if (allRight && p.lookups === 0) p.short = true;
      p.step = p.short ? 'R2' : 'D3';
    } else if (st.kind !== 'CHUNK') p.step = ({ D1: 'D2', D2: 'D3', D3: 'R2', D4: 'D5', D5: 'R1' } as const)[st.kind];
  } else if (st.sec === 'tryout' && st.kind === 'role') {
    p.step = st.step === 'R2' && !p.short ? 'D4' : 'NOW';
  }
  if (p.status === 'active' && p.step === 'NOW' && pendingNow(pack, p).length === 0) {
    p.status = 'done';
    p.step = 'END';
    p.endedDay = d.day;
  }
  d.changes.progress.push(p);
}

/** 이 과정의 기다리는 후보 수. cand0처럼 낱말 덱에서 온 것은 세지 않는다: 덱의 양은 하루 몫이 따로 정한다(5.17) */
function waitingOf(d: DayState): number {
  const fromDeck = Object.values(d.cards).filter((c) => c.status === 'candidate' && c.evidenceAt.at(-1) === d.day && isLib(d.items[c.itemId]) && !fromText(c)).length;
  return d.cand0 + d.tally.added - fromDeck - (d.record.newCards - (d.record.deckNew ?? 0));
}

/** 다음 묶음 시작(5.3, 5.7): 진행 중인 묶음 없음, 남은 시간, 후보 20개 미만 */
function tryStartPack(d: DayState): boolean {
  const pack = d.nextPack ? d.packs[d.nextPack] : undefined;
  // 읽는 글은 후보가 쌓여도, 쉬다 온 날에도 막지 않는다(5.18): 읽는 양이 목표다
  const reading = pack?.kind === 'reading';
  if (!pack || d.more || (!reading && (d.hold || d.back))) return false;
  if (Object.values(d.progress).some((p) => p.status === 'active')) return false;
  if (!reading && !d.holdOver && waitingOf(d) >= HOLD_CANDIDATES) return false;
  const { review, text, tryout } = d.record.secs;
  // 오늘 글·대화와 써 보기를 아직 하지 않았으면 남은 시간을 보지 않는다. 10분 과정은 12줄 대화의 첫날 예상 시간(10분)을 채울 수 없어 영영 시작하지 못한다
  const worked = d.doneStages.length > 0;
  if (worked && d.total - review - text - tryout < Math.max(firstDaySecs(pack), START_MIN_SECS)) return false;
  const p: PackProgress = { ...newProgress(pack.id), status: 'active', startedDay: d.day };
  if (reading) {
    p.step = 'READ';
    p.words = wordsIn(pack);
  }
  d.progress[pack.id] = p;
  d.changes.progress.push(p);
  const stages = stagesFor(pack, p);
  // 글·대화 단계는 남은 써 보기보다 먼저 한다
  const texts = stages.filter((s) => s.sec === 'text');
  const pendingFrom = d.stages.findIndex((_, i) => !d.doneStages.includes(i));
  const at = pendingFrom < 0 ? d.stages.length : pendingFrom;
  d.doneStages = d.doneStages.map((i) => (i >= at ? i + texts.length : i));
  d.stages.splice(at, 0, ...texts);
  d.stages.push(...stages.filter((s) => s.sec === 'tryout'));
  d.extra = worked;
  d.nextPack = null;
  d.packLeft--;
  if (d.unread) {
    d.unread = d.unread.filter((id) => id !== pack.id);
    d.packLeft = d.unread.length;
  }
  d.stageAt = -1;
  return true;
}

export function liveTargets(d: DayState, i: number): string[] {
  // 아직 내지 않은 화면의 말이 오늘 이미 계산됐으면(플래시카드, 빈칸, 글에서 다시 찾아봄) 묻지 않는다(0.10.0): 그 답이 오늘의 복습이고, 다시 물어도 둘째 답은 기록만 남는다
  const done = (k: string) => i >= d.screenAt && d.phase === 'review' && d.cards[k]!.status === 'active' && d.cards[k]!.lastDay === d.day;
  return (d.screens[i]?.targets ?? []).filter((k) => d.cards[k] && d.cards[k].status !== 'suspended' && !done(k));
}

/** 다음에 보여 줄 화면으로 옮긴다. 없으면 하루를 마친다 */
/** 하루가 서 있는 부분(0.9.0). 마쳤으면 null */
export const partOf = (d: DayState): PartId | null => (d.phase === 'done' ? null : d.phase === 'review' ? 'review' : d.phase === 'check' ? (d.check ? `words:${d.check.lang}` : null) : d.course ? `text:${d.course}` : null);

/**
 * 다음 자리로. 부분으로 연 하루(d.parts, 0.9.0)는 order에 든 부분만 하고 마친 부분을 하루 기록에 적는다. 부분 하나만 연 하루(only)는 그 부분에서 끝나고 완료한 날로 적지 않는다.
 * parts가 없는 하루(0.8.0까지의 하다 만 하루)는 전과 같다
 */
export function settle(d: DayState): void {
  settle0(d);
  if (d.parts) d.parts = { ...d.parts, at: partOf(d), done: d.record.parts ?? [] };
}

function settle0(d: DayState): void {
  const P = d.parts;
  const on = (id: PartId) => !P || P.order.includes(id);
  const fin = (id: PartId) => { if (P && !d.record.parts?.includes(id)) d.record.parts = [...(d.record.parts ?? []), id]; };
  const end = () => { d.phase = 'done'; if (!P?.only) d.record.done = true; };
  for (;;) {
    if (d.phase === 'done') return;
    if (d.phase === 'review') {
      if (!d.reviewClosed) {
        while (d.screenAt < d.screens.length && liveTargets(d, d.screenAt).length === 0) d.screenAt++;
        if (on('review') && d.screenAt < d.screens.length) return;
      }
      if (on('review')) fin('review');
      if (P?.only && P.order[0] === 'review') return end();
      d.phase = 'check';
    }
    if (d.phase === 'check') {
      const words = d.check ? (`words:${d.check.lang}` as const) : null;
      if (words && on(words)) {
        if (checkOpen(d) || d.check?.hold) return;
        d.record.checkDone = true;
        // 하나도 확인하지 못하고 끝난 새 단어(덱이 비었거나 후보가 한도에 닿아 있었다)는 마친 것이 아니다: 새 자료가 오면 그날 열 수 있다
        if (d.check!.at > 0 || (d.record.byDeck?.[d.check!.deck.id]?.checked ?? 0) > 0) fin(words);
      }
      if (P?.only && P.order[0]?.startsWith('words:')) return end();
      d.phase = 'lesson';
    }
    if (P && !(d.course && on(`text:${d.course}`))) return end();
    if (!d.stages.some((s, i) => s.sec === 'text' && stageValid(d, i)) && tryStartPack(d)) continue;
    const i = d.stages.findIndex((_, j) => stageValid(d, j) && inBudget(d, j));
    if (i < 0) {
      if (tryStartPack(d)) continue;
      setTones(d);
      // 오늘 한 단계가 있어야 마친 것이다. 글이나 대화를 지워서 할 것이 없어진 날은 마친 것이 아니다
      if (d.course && (d.doneStages.length > 0 || d.touched.length > 0)) fin(`text:${d.course}`);
      return end();
    }
    if (i !== d.stageAt) {
      d.stageAt = i;
      // 오늘 하다가 다른 부분으로 옮긴 단계면 그 자리에서 잇는다(0.9.0)
      const place = Object.entries(d.parts?.places ?? {}).find(([, x]) => JSON.stringify(x.stage) === JSON.stringify(d.stages[i]));
      d.pos = place ? place[1].pos : 0;
      if (place) d.parts = { ...d.parts!, places: Object.fromEntries(Object.entries(d.parts!.places!).filter(([k]) => k !== place[0])) };
    }
    const { st, pack } = current(d);
    // 맡을 줄이 없는 역할은 한 것으로 한다
    if (st.sec === 'tryout' && st.kind === 'role' && ownLines(pack, st.speaker).length === 0) {
      completeStage(d);
      continue;
    }
    return;
  }
}
