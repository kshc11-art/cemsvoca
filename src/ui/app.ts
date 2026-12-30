// 화면이 읽는 상태와 사건. 규칙은 엔진, 저장은 store가 맡고 여기서는 둘을 잇기만 한다.
import { createContext, useContext, useSyncExternalStore } from 'react';
import type {
  Changes, CheckStep, Clock, DayEvent, DayState, DictStore, DrillAnswer, DrillState, Filter, FixRow, Flash as FlashCard, FlashDir, FlashState, Front, Grade, Group, Item, Lang, PartId, Select, LibEntry, LibFile, LogEntry, Lookup, Pack, PracticeEvent, PracticeState, ReadStep, ReviewScreen, Settings, Snapshot, Step,
  AnyPractice, FlagWhy, Preset, PrefsPatch, QuizAnswer, QuizMode, QuizState, UploadPlan, WordLine,
} from '../engine/index.ts';
import {
  addToReview, answerDrill, answerFlash, backFlash, flashAdd, flashAgain, flashMissed, flashOf, flashWant, selectFilter, startFlash, startPart, applyFound, applyToDay, applyToPractice, backDrill, checkEnd, checkOf, dispatch, drillOf, findInText, fixItem, hideWord, fixLine, holdItem, idsOf, lookup, lookupKeys, markItem, peekItem, phraseKeysOf, practiceDispatch, practiceStep, ownLines, prefsOf, probeWords, setPrefs, setPreset, seedOf, answerQuiz, backQuiz, flagQuiz, QUIZ_KINDS, quizAdd, quizEnd, quizOf, quizWant, startQuiz, readOf,
  readSplit, removeText, resumeItem, startDay, startDrill, startPractice, stepOf, studyDay, tagItems, unfix, unhideWord, unflag, wordKeys,
} from '../engine/index.ts';
import { requestPersistence } from '../device/index.ts';
import type { Erase, ImportResult, RestoreResult, StoreErrorCode } from '../store/index.ts';
import type { Store } from '../store/store.ts';
import { changedSince, StoreError, type store as wholeStore } from '../store/index.ts';
import { allowReload } from '../pwa.ts';
import { addLog, applyChanges, chain, NO_CHANGES } from './changes.ts';
import { createFeeder, type Feed } from './feed.ts';
import { fixChanges, type Draft } from './fix.ts';
import { backForAnswer } from './words.ts';
import { backForKey, createReceiver, NOT_RECEIVED, type ReceiveState } from './receive.ts';
import { sound } from './sound.ts';

/** words: 단어 넣기. ask: 모르는 단어를 AI에 묻기. pick: 무엇을 연습할지. new: 어떤 새 단어를 할지 */
export type View = 'home' | 'day' | 'notebook' | 'words' | 'ask' | 'pick' | 'new' | 'practice' | 'stats' | 'settings' | 'texts' | 'key';

/** 영어 글 읽기의 과정. 묶음이 없어도 켤 수 있는 과정은 이것뿐이다 */
export const READING = 'en.reading';

/** 고친 것의 줄에서 문장의 칸 */
const tagsIn = (text: string) => text.split(',').map((t) => t.trim()).filter(Boolean);
const lineField = (field: FixRow['field']) => field.slice(3) as 'text' | 'ko' | 'read';

export type AppState = {
  /** loading: 처음 읽는 중. blocked: 읽지 못함 */
  phase: 'loading' | 'blocked' | 'ready';
  trouble: StoreErrorCode | null;
  view: View;
  snapshot: Snapshot;
  /** 최근 7일의 기록 */
  recent: LogEntry[];
  day: DayState | null;
  /** 하던 연습 하나: 스스로 판정하는 것(kind 'recall'), 채점하는 것, 플래시카드(kind 'flash') */
  practice: Running | null;
  /** 연습 화면에 펼쳐진 것이나 지금 판의 선택. 통계에서 온 단어들(filter.ids)은 설정에 적지 않고 여기에만 있다: 다음에 옛 목록으로 열리지 않게 */
  pick: PracticeChoice | null;
  /** 답 화면에 보일 짝(비슷한 말, 반대말, 격식의 짝)의 뜻: 항목의 ID → 짝의 글자 → 뜻. 저장하지 않는다 */
  partners: Record<string, Record<string, string>>;
  /** 덱의 수(Snapshot.status)를 읽었을 때 새 단어를 어디까지 보았는지. 그 뒤에 본 만큼 남은 수에서 뺀다(leftIn) */
  countedAt: number;
  /** 자료 바로 받기 */
  receive: ReceiveState;
  /** 저장소의 것이 통째로 바뀌었는데(다른 창의 저장, 복원) 화면은 아직 옛 자료다. 그동안의 누름은 옛 자료로 계산한 것이라 받지 않는다 */
  isOutdated: boolean;
  /** 방금 지운 것을 되돌리는 길. 화면을 옮기면 없어진다 */
  undo: { text: string; make: (s: Snapshot, c: Clock) => Changes } | null;
  /** 화면을 다시 보게 된 시각. 날짜가 바뀌면 홈을 다시 그린다 */
  now: Clock;
};

type Bare<T> = T extends { at: number } ? Omit<T, 'at'> : never;
export type DayMove = Bare<DayEvent>;
export type PracticeMove = Bare<PracticeEvent>;

export const clock = (): Clock => ({ ms: Date.now(), tz: -new Date().getTimezoneOffset() });

/** 저장소에서 한 번에 읽어 화면에 넣는 것 */
type Loaded = Pick<AppState, 'snapshot' | 'day' | 'practice' | 'recent' | 'now'>;

const EMPTY: Snapshot = { packs: [], variants: [], items: [], cards: [], progress: [], days: [], flags: [], marks: [], settings: { courses: [], minutes: 20, levels: {} } };
const RECENT_DAYS = 7;
/** 이만큼 누르지 않았으면 쉬다 온 것이다. 그 사이에 04시를 넘겼으면 지난 날을 이어 가지 않는다 */
const BREAK_MS = 2 * 3_600_000;

/** 오늘의 학습일. 기기 시계가 뒤로 가면 기록된 마지막 날(엔진과 같은 규칙) */
export const todayIn = (s: Snapshot, c: Clock): number => Math.max(studyDay(c), ...s.days.map((r) => r.day));

/** 오늘 시작했고 아직 마치지 않은 하루 */
export const isOpen = (day: DayState | null): day is DayState => day !== null && day.phase !== 'done';

/** 오늘을 시작했지만 완료한 날이 아님: 진행 중이거나, 복습 도중에 '여기까지'를 누른 날. 연습은 이때 시작할 수 없다(5.16) */
export function isUnderway({ day, snapshot, now }: Pick<AppState, 'day' | 'snapshot' | 'now'>): boolean {
  const record = snapshot.days.find((r) => r.day === todayIn(snapshot, now));
  return isOpen(day) || (record?.started === true && !record.done);
}

/** 새 단어를 다 본 자리: 결과를 보이고 멈춰 있다. next가 다음 부분으로 넘긴다 */
export type CheckedStep = { kind: 'checked'; canBack: boolean };
export type AnyStep = Step | CheckStep | CheckedStep | ReadStep;
/** 지금 보일 화면. 단어 확인과 읽기는 엔진의 Step에 없어 먼저 본다 */
export function screenOf(day: DayState): AnyStep {
  const end = checkEnd(day);
  return end ? { kind: 'checked', canBack: end.canBack } : checkOf(day) ?? readOf(day) ?? stepOf(day);
}

/** 단어 확인을 소리로 묻는지. 덱에 방향이 없으면 중국어는 소리, 영어는 글자 */
export const isHeard = ({ deck, entry }: CheckStep): boolean => (deck.dir ?? (entry.lang.startsWith('zh') ? 'listen' : 'read')) === 'listen';

/** 덱에 남은 단어. 수는 부분을 마칠 때마다 다시 읽으므로, 그 사이에는 지금 본 것을 뺀다. 거두면 돌아온다 */
export function leftIn({ snapshot, day, countedAt }: Pick<AppState, 'snapshot' | 'day' | 'countedAt'>, deckId: string): number | undefined {
  const [status, k] = [snapshot.status?.[deckId], day?.check];
  if (!status || k?.deck.id !== deckId) return status?.unseen;
  const met = (to: number) => k.feed.slice(0, to).reduce((n, e) => n + 1 + (k.twins?.[e.id]?.length ?? 0), 0);
  return Math.max(0, status.unseen - met(k.at) + met(countedAt));
}

/** 새 단어의 소리 둘의 이름: 단어, 문장 */
export const checkSound = ({ id }: { id: string }): [word: string, line: string] => [`check:${id}`, `check:${id}:line`];

/** 화면이 열리면서 나는 소리: 누른 순간에 시작한다 */
export function openingSound(step: AnyStep): { key: string; lines: string | string[]; lang: string } | null {
  if (step.kind === 'check') return isHeard(step) ? { key: checkSound(step.entry)[0], lines: step.item.lemma, lang: step.entry.lang } : null;
  if (step.kind === 'review') return screenSound(step.screen);
  if (step.kind === 'lines' || (step.kind === 'shadow' && step.line !== 'all')) {
    const line = step.pack.lines[step.line as number];
    return line ? { key: `line:${line.id}`, lines: line.text, lang: step.pack.lang } : null;
  }
  if (step.kind === 'role') {
    const lines = partnerLines(step);
    return lines.length ? { key: `role:${step.line}`, lines: lines.map((l) => l.text), lang: step.pack.lang } : null;
  }
  return null;
}

const screenSound = (screen: ReviewScreen) =>
  screen.dir === 'listen' ? { key: `review:${screen.id}`, lines: screen.sentence.text, lang: screen.sentence.lang } : null;

/** 내 차례 앞에 오는 상대의 줄들 */
export function partnerLines(step: Extract<Step, { kind: 'role' }>) {
  // 화자가 셋이 넘으면 첫째가 아닌 모든 사람의 줄이 내 것이다
  const own = new Set(ownLines(step.pack, step.speaker));
  let from = step.line;
  while (from > 0 && !own.has(from - 1)) from--;
  return step.pack.lines.slice(from, step.line);
}

/** 그 자리에서 멈춘 하루. 손상되어 멈출 수 없으면 null이고 그 하루는 버린다: 답은 누를 때마다 저장했으므로 없어지는 것은 하던 자리뿐이다 */
function stopped(day: DayState, c: Clock): DayState | null {
  try { return dispatch(day, { type: 'stop', at: day.seq }, c); } catch { return null; }
}
export type Running = AnyPractice;
export const isFlash = (p: Running): p is FlashState => p.kind === 'flash';
export const isQuiz = (p: Running): p is QuizState => p.kind === 'quiz';
export const isDrill = (p: Running): p is DrillState => p.kind !== 'recall' && p.kind !== 'flash' && p.kind !== 'quiz';
/** 한 판의 수 */
export const roundOf = (p: Running): number => (isFlash(p) ? p.flash.length : isQuiz(p) ? p.first : isDrill(p) ? p.drills.length : p.limit);
/** 연습 하나를 시작하는 데 드는 것. 마지막에 한 것이 설정에 남는다 */
export type PracticeChoice = NonNullable<Settings['practice']>;
/** 고르기와 쳐 넣기의 종류인가(플래시카드, 뜻 떠올리기, 성조, 배열, 내 글의 빈칸이 아닌 것) */
export const isQuizMode = (kind: PracticeChoice['kind']): kind is QuizMode => kind === 'mix' || kind in QUIZ_KINDS;
/** 채점하는 연습의 소리의 이름. 문제가 바뀌어도 같다: 맞힌 단어와 다음 문제의 소리가 한 재생에 이어진다 */
export const DRILL_SOUND = 'drill';
export const QUIZ_SOUND = 'quiz';
export const FLASH_SOUND = 'flash';
/** 플래시카드의 앞면. 장에 적힌 것은 단어 → 뜻의 앞면이다 */
export const dirOf = (p: FlashState, x: FlashCard): FlashDir => x.dir ?? p.dir;
export const frontOf = (p: FlashState, x: FlashCard): Front => (dirOf(p, x) === 'fromKo' ? 'ko' : x.front ?? 'word');
/** 마친 연습. 손상된 연습도 더 할 것이 없다 */
function isPracticeOver(practice: Running): boolean {
  // 플래시카드는 몰랐던 단어를 복습에 넣는 일까지 남아 있다
  try { if (isQuiz(practice)) return quizOf(practice) === null && quizEnd(practice).missedNoCard.length === 0; if (isFlash(practice)) return flashOf(practice) === null && flashMissed(practice).length === 0; return isDrill(practice) ? drillOf(practice) === null : practiceStep(practice).kind === 'done'; } catch { return true; }
}

export function createApp(store: Store) {
  let state: AppState = { phase: 'loading', trouble: null, view: 'home', snapshot: EMPTY, recent: [], day: null, practice: null, pick: null, partners: {}, countedAt: 0, receive: NOT_RECEIVED, isOutdated: false, undo: null, now: clock() };
  /** 하루나 연습의 화면을 마지막으로 누른 시각 */
  let touchedAt = 0;
  /** 연습을 정하는 화면에 온 곳 */
  let pickedFrom: View = 'home';
  let statsFrom: View = 'home';
  const feeder = createFeeder(store.library);
  /** 짝의 뜻을 찾아 본 단어 */
  const asked = new Set<string>();
  const dict = (keys: string[]) => (store as Partial<DictStore>).dict?.(keys) ?? Promise.resolve([]);
  /** 단어 덱의 수와 다음 단어를 읽은 학습일. 그 후에 기록이나 하루 시간이 바뀌었으면 null */
  let feedDay: number | null = null;
  let feedTurn = 0;
  /** 화면의 자료가 바뀐 횟수. 읽기를 기다리는 동안 바뀌었는지를 이것으로 안다 */
  let turn = 0;
  /** 마지막에 부른 저장. 끝나면(실패해도) 풀린다 */
  let lastSave: Promise<unknown> = Promise.resolve();
  /** 덱의 다음 단어는 밀려 있는 저장이 끝난 뒤에 읽는다: 앞서 읽으면 방금 고친 뜻이 빠진 행이 온다 */
  const feedOf = async (make: () => Snapshot, c: Clock) => { await lastSave; return feeder.load(make(), c); };
  const listeners = new Set<() => void>();
  const set = (part: Partial<AppState>) => {
    state = { ...state, ...part };
    // 볼 것이 없는 화면에는 서 있지 않는다: 하루나 연습이 어떤 까닭으로 없어져도 빈 화면이 아니라 홈이다
    if (state.phase === 'ready' && ((state.view === 'day' && !state.day) || (state.view === 'practice' && !state.practice))) state = { ...state, view: 'home' };
    listeners.forEach((tell) => tell());
  };

  /**
   * 읽은 것을 화면에 넣는 일은 모두 이 길로 한다. 기다리는 동안 답이나 표시가 들어왔으면 읽은 것은 옛것이므로 다시 읽는다:
   * 저장소는 저장과 읽기를 부른 순서대로 하나씩 하므로 다음에 읽은 것에는 그 변경이 들어 있다. put은 기다림 없이 한 번에 넣는다.
   * isWanted: 그 사이에 같은 일을 새로 시작했으면 false
   */
  async function renew<T>(read: () => Promise<T>, put: (value: T) => void, isWanted = () => true): Promise<void> {
    for (;;) {
      const before = turn;
      const value = await read();
      if (!isWanted()) return;
      if (before === turn) return put(value);
    }
  }
  const outdate = () => {
    turn++;
    set({ isOutdated: true });
  };

  const failed = (error: unknown) => {
    const code = error instanceof StoreError ? error.code : 'failed';
    if (code !== 'stale') return set({ trouble: code });
    if (state.isOutdated) return; // 이미 다시 읽는 중이다
    outdate();
    void load('stale');
  };

  const receiver = createReceiver({
    store,
    get: () => ({ receive: state.receive, feed: state.snapshot.settings.feed }),
    set: (part) => set({ receive: { ...state.receive, ...part } }),
    onList: (feed) => {
      turn++;
      set({ snapshot: { ...state.snapshot, settings: { ...state.snapshot.settings, feed } } });
    },
    onReceived: () => reread(),
    hold: (isBusy) => allowReload(!isBusy && state.view === 'home'),
  });

  const saved = () => { if (state.trouble && state.trouble !== 'stale') set({ trouble: null }); };

  async function load(trouble: StoreErrorCode | null = null): Promise<void> {
    try {
      await renew(read, (loaded) => {
        sound.reset();
        fill({ phase: 'ready', trouble, view: 'home', ...loaded });
        allowReload(true);
      });
      const c = clock();
      const errand = backForKey();
      // 바깥 AI에 묻는 동안 앱이 닫혔다
      if (!errand && backForAnswer()) show('ask');
      void receiver.start().then(() => {
        // GitHub에서 열쇠를 만들거나 고치는 동안 앱이 닫혔다
        if (errand && state.view === 'home') show('key');
        return receiver.lookToday((ms) => studyDay({ ...c, ms }) === studyDay(c), errand === 'fix');
      });
    } catch (error) {
      set({ phase: 'blocked', trouble: error instanceof StoreError ? error.code : 'failed' });
    }
  }

  /** 저장소의 것 모두와, 켜진 단어 덱의 다음 단어. 자료실을 읽지 못해도 나머지는 연다 */
  async function read(): Promise<Loaded> {
    const now = clock();
    const loaded = await store.loadSnapshot();
    const recent = await store.recentLog(RECENT_DAYS, now);
    const words = await feeder.load(loaded.snapshot, now).catch(() => ({}));
    return { ...loaded, now, recent, snapshot: { ...loaded.snapshot, ...words } };
  }

  /** 다시 읽은 것 모두를 화면에 넣는다. renew의 put에서만 부른다. 보던 하루와 연습은 그대로 둔다: 04시를 넘겼어도 쉬지 않고 하던 것이다 */
  function fill(part: Loaded & Partial<AppState>): void {
    const { view } = { ...state, ...part };
    turn++;
    feedDay = todayIn(part.snapshot, part.now);
    feedTurn++;
    set({ ...part, isOutdated: false, countedAt: (part.day ?? state.day)?.check?.at ?? 0 });
    if (state.view !== view) show('home'); // 보던 것이 새 자료에 없다
    else if (view !== 'day' && view !== 'practice') closeOldDay();
  }

  /** 기록, 하루 시간, 날짜가 바뀐 후: 단어 덱의 수와 다음 단어만 다시 읽는다 */
  async function freshen(): Promise<void> {
    const c = clock();
    const today = todayIn(state.snapshot, c);
    if (feedDay === today) return;
    feedDay = today;
    const mine = ++feedTurn;
    await renew(() => feedOf(() => state.snapshot, c).catch(() => null), (words) => { if (words) fillWords(words, c); }, () => mine === feedTurn);
  }
  function fillWords(words: Partial<Feed>, c: Clock): void {
    feedDay = todayIn(state.snapshot, c);
    set({ snapshot: { ...state.snapshot, ...words }, countedAt: state.day?.check?.at ?? 0 });
  }

  /** 엔진이 돌려준 변경 하나를 화면과 저장소에 함께 넣는다. 정말 저장되면 true: 적던 것은 그 뒤에 잊는다 */
  function commit(changes: Changes, running: { day?: DayState | null; practice?: Running | null } = {}): Promise<boolean> {
    if (state.isOutdated) return Promise.resolve(false);
    turn++;
    if (changes !== NO_CHANGES) feedDay = null;
    set({ snapshot: applyChanges(state.snapshot, changes), recent: addLog(state.recent, changes), ...running });
    const saving = store.saveChanges(changes, running).then(() => { saved(); return true; }, (error) => { failed(error); return false; });
    lastSave = saving;
    return saving;
  }

  /** 덱과 글의 변경은 열려 있는 하루의 남은 일을 바꾼다. 남은 것이 없어지면 그날의 완료까지 함께 저장한다 */
  function commitToDay(changes: Changes): Promise<boolean> {
    const { practice } = state;
    const day = state.day && applyToDay(state.day, changes);
    return commit(day && day !== state.day ? { ...changes, day: day.record } : changes, { ...(day && { day }), ...(practice && { practice: applyToPractice(practice, changes) }) });
  }

  /** 지난 학습일에 열어 둔 하루와 연습은 거기까지로 닫는다 */
  function closeOldDay(): void {
    const { day, practice, snapshot, now } = state;
    const today = todayIn(snapshot, now);
    if (day && day.day !== today) {
      // 쉬는 동안의 시간이 그날에 들어가지 않게 마지막 사건의 시각으로 닫는다.
      const closed = isOpen(day) ? stopped(day, { ms: day.lastMs, tz: day.tz }) : day;
      commit(closed === null || closed === day ? NO_CHANGES : closed.changes, { day: null });
    }
    if (practice && (practice.day !== today || isPracticeOver(practice))) commit(NO_CHANGES, { practice: null });
  }

  /**
   * 켜 둔 화면이 지난 날의 것이면 홈으로 간다. 마친 화면이거나 쉬다 왔을 때만이며, 쉬지 않고 04시를 넘기면 시작한 날로 이어 간다.
   * 화면이 다시 보일 때와, 화면이 꺼지지 않은 채 다음 날이 되었을 수 있으므로 누를 때마다 본다.
   */
  function leaveOldDay(): boolean {
    const { view, day, practice, snapshot } = state;
    const c = clock();
    const on = view === 'day' && day ? { day: day.day, isOver: day.phase === 'done' }
      : view === 'practice' && practice ? { day: practice.day, isOver: isPracticeOver(practice) }
        : null;
    if (!on || on.day === todayIn(snapshot, c) || (!on.isOver && c.ms - touchedAt < BREAK_MS)) return false;
    show('home');
    return true;
  }

  /** 켜 둔 홈이나 표현장의 단추가 어제의 것이면 오늘의 홈을 먼저 보인다 */
  function isYesterdaysTap(): boolean {
    if (todayIn(state.snapshot, clock()) === todayIn(state.snapshot, state.now)) return false;
    show('home');
    return true;
  }

  async function recount(): Promise<void> {
    await lastSave;
    const tally = await store.tally().catch(() => undefined);
    if (tally) set({ snapshot: { ...state.snapshot, tally } });
  }

  function show(view: View): void {
    sound.reset();
    const now = clock();
    set({ view, now, undo: null });
    if (view === 'notebook') void recount();
    if (view === 'home' || view === 'notebook' || view === 'texts') closeOldDay();
    void freshen();
    if (view === 'home') receiver.clear();
    allowReload(view === 'home' && !state.receive.busy);
  }

  function playOpening(day: DayState): void {
    sound.reset();
    const first = openingSound(screenOf(day));
    if (first) sound.play(first.key, first.lines, first.lang);
  }

  /** 새 단어의 문장을 제외한 뒤: 같은 단어이면 단어가 아니라 새 문장을 읽는다 */
  function playNext(before: DayState, day: DayState): void {
    const [was, step] = [checkOf(before), checkOf(day)];
    if (!step || was?.entry.id !== step.entry.id) return playOpening(day);
    sound.reset();
    if (isHeard(step)) sound.play(checkSound(step.entry)[1], step.sentence.text, step.sentence.lang);
  }

  function setDay(day: DayState): void {
    if (day.phase === 'done' && state.snapshot.days.every((r) => !r.done || r.day === day.day)) void requestPersistence();
    const before = state.day?.phase;
    // 하던 연습은 그대로 두고, 하루가 바꾼 카드를 그 안에도 접는다
    if (day.check?.at === 0) set({ countedAt: 0 });
    commit(day.changes, { day, ...(state.practice && { practice: applyToPractice(state.practice, day.changes) }) });
    // 복습이나 단어 확인을 마친 때와 하루를 마친 때 읽어 두면 홈이 처음부터 새 수로 열린다.
    if (before !== day.phase) void freshen();
  }

  return {
    get: () => state,
    subscribe: (tell: () => void) => {
      listeners.add(tell);
      return () => { listeners.delete(tell); };
    },

    load,
    show,

    /** 앱이 다시 보일 때 */
    wake(): void {
      if (state.phase !== 'ready') return;
      if (leaveOldDay()) return;
      set({ now: clock() });
      void freshen();
      if (state.view !== 'day' && state.view !== 'practice') closeOldDay();
      if (state.view === 'settings' || (state.view === 'key' && state.receive.trouble)) receiver.glance();
    },

    /** 저장하지 못한 것을 다시 저장 */
    retry(): void {
      if (state.phase === 'blocked') {
        set({ phase: 'loading', trouble: null });
        void load();
      } else store.saveChanges(NO_CHANGES).then(saved, failed);
    },
    dismiss(): void { set({ trouble: null }); },

    // ── 하루 ──
    openDay(): void {
      if (state.isOutdated || isYesterdaysTap()) return;
      const now = clock();
      touchedAt = now.ms;
      // 부분 하나만 하려고 연 하루였으면 남은 부분을 차례로 잇는다
      let day = !state.day ? startDay(state.snapshot, now) : state.day.parts?.only ? startPart(state.snapshot, state.day, 'all', now)! : state.day;
      // 복습 도중에 멈춘 날은 멈춘 자리부터 이어 간다.
      if (day === state.day && day.phase === 'done' && isUnderway({ ...state, now })) day = dispatch(day, { type: 'more', at: day.seq }, now);
      if (day !== state.day) setDay(day);
      set({ view: 'day', now });
      allowReload(false);
      playOpening(day);
    },
    /** 부분 하나를 시작하거나 이어 한다. 하던 부분은 그 자리에 남는다. 'all': 남은 부분을 차례로. 시작할 것이 없으면 false */
    startPart(part: PartId | 'all', group?: Group): boolean {
      if (state.isOutdated || isYesterdaysTap()) return false;
      const now = clock();
      touchedAt = now.ms;
      const day = startPart(state.snapshot, state.day, part, now, group && { group });
      if (!day) return false;
      if (day !== state.day) setDay(day);
      set({ view: 'day', now });
      allowReload(false);
      playOpening(day);
      return true;
    },
    /** 방금 본 단어들만 플래시카드로. 하던 하루는 그 자리에 있다 */
    flashThese(ids: string[], lang: Lang): void {
      const { day } = state;
      if (day && checkEnd(day)) this.move(day.seq, { type: 'next' });
      this.leaveDay();
      pickedFrom = 'home';
      void this.startRound({ kind: 'flash', size: ids.length > 20 ? 30 : ids.length > 10 ? 20 : 10, select: { lang, filter: { ids } } });
    },
    /** 지금 부분을 그 자리에 두고 홈으로 */
    leaveDay(): void { const { day } = state; if (day) this.move(day.seq, { type: 'leave' }); show('home'); },
    /** 홈에서 '오늘은 여기까지': 멈추고 영수증을 보인다 */
    endDay(at: number): void {
      if (state.isOutdated || isYesterdaysTap()) return;
      if (state.day && stopped(state.day, clock()) === null) { commit(NO_CHANGES, { day: null }); return; }
      this.move(at, { type: 'stop' });
      set({ view: 'day', now: clock() });
    },
    /** 이 사건이 지금 무엇을 바꾸는지. 되돌릴 것이 있을 때만 [취소]를 보이는 데 쓴다: 되돌릴 수 있는 조건은 엔진만 안다 */
    canMove(e: DayMove): boolean { return this.after(e) !== state.day; },
    /** 이 사건 뒤의 하루. 저장하지 않는다 */
    after(e: DayMove): DayState | null { const { day } = state; return day && dispatch(day, { ...e, at: day.seq } as DayEvent, clock()); },
    /** at: 누른 화면의 seq. 같은 화면을 두 번 눌러도 한 번만 반영된다. 화면이 바뀌면 그 화면의 소리를 낸다 */
    move(at: number, e: DayMove): DayState | null {
      if (leaveOldDay()) return null;
      touchedAt = Date.now();
      const day = state.day;
      if (!day) return null;
      const next = dispatch(day, { ...e, at } as DayEvent, clock());
      if (next === day) return day;
      setDay(next);
      if (state.day !== next) return state.day;
      // 잘못 연 뜻을 되돌려도 보던 화면이다
      if (next.seq !== day.seq && e.type !== 'undo') {
        if (next.phase === 'done') sound.reset();
        else if (e.type === 'flag' && day.phase === 'check') playNext(day, next);
        else playOpening(next);
      }
      return next;
    },

    // ── 표현장: 하루가 진행 중이면 그 하루에도 접어 함께 저장한다 ──
    /** null: 다시 읽는 중이라 받지 않음. 받았으면 정말 저장된 때 true, 다른 창이 먼저 저장했거나 저장하지 못했으면 false */
    outside(make: (s: Snapshot, c: Clock) => Changes): Promise<boolean> | null {
      if (state.isOutdated) return null;
      const changes = make(state.snapshot, clock());
      const { day, practice } = state;
      const saving = commit(changes, { ...(day && { day: applyToDay(day, changes) }), ...(practice && { practice: applyToPractice(practice, changes) }) });
      void freshen();
      return saving;
    },
    /** 고치기: 모아 둔 것을 한 번에 저장한다. word: 고친 글에 그 말이 없음. taken: 고친 기본형의 말이 이미 있음. busy: 다시 읽는 중이라 받지 않음. 받았으면 outside의 약속 */
    fix(draft: Draft): Promise<boolean> | 'word' | 'taken' | 'busy' {
      if (state.isOutdated) return 'busy';
      const changes = fixChanges(state.snapshot, draft, clock());
      if (typeof changes === 'string') return changes;
      return changes === NO_CHANGES ? Promise.resolve(true) : this.outside(() => changes) ?? 'busy';
    },
    /** 고친 것과 제외한 문장의 목록, 그것을 엑셀 원본에 넣을 표 */
    fixes: store.fixes,
    exportFixes: store.exportFixes,
    exportRecords: () => store.exportRecords(),
    openLog: () => store.openLog(),
    prepareErase: (what: Erase) => store.prepareErase(what),
    /** 고친 것 하나를 버린다: 자료의 값으로 돌아간다. 지운 말은 되살린다 */
    dropFix({ id, ref, field, now }: FixRow): void {
      this.outside((s, c) => {
        if (field === 'tw') return fixItem(s, id, { tw: false }, c);
        if (field === 'ex.removed') return unflag(s, ref!);
        if (field === 'removed') return unhideWord(s, id, c);
        if (field === 'tags') return tagItems(s, [id], [], tagsIn(now), c);
        if (field.startsWith('a.')) return fixItem(s, id, { attrs: { [field.slice(2)]: '' } }, c);
        if (field.startsWith('x.')) return unfix(s, { itemId: id, field: 'extra', key: field.slice(2) }, c);
        return field === 'ko' || field === 'read' || field === 'pos' ? unfix(s, { itemId: id, field }, c) : unfix(s, { sentenceRef: ref!, field: lineField(field) }, c);
      });
    },
    /** 고친 값을 다시 적는다: 방금 버린 것을 되돌리거나, 원본이 바뀌었어도 내 것을 그대로 둔다. 만나지 않은 단어는 그 행이 있어야 한다 */
    async redoFix({ id, ref, field, now }: FixRow): Promise<void> {
      const [entry] = await store.library.entries([id]).catch(() => []);
      this.outside((s, c) => {
        if (field === 'tw') return fixItem(s, id, { tw: true }, c, entry);
        if (field === 'removed') return hideWord(s, id, c, entry);
        if (field === 'tags') return tagItems(s, [id], tagsIn(now), [], c);
        if (field.startsWith('a.')) return fixItem(s, id, { attrs: { [field.slice(2)]: now } }, c, entry);
        if (field.startsWith('x.')) return fixItem(s, id, { extra: { [field.slice(2)]: now } }, c, entry);
        if (field === 'ko' || field === 'read' || field === 'pos') return fixItem(s, id, { [field]: now }, c, entry);
        return field === 'ex.removed' ? NO_CHANGES : fixLine(s, ref!, field === 'ex.read' ? { read: readSplit(now) } : { [lineField(field)]: now }, c, entry);
      });
    },
    /** 지우기: 자료의 말은 숨기고 직접 만든 말은 지운다. 다음 화면으로 갈 때까지 되돌릴 수 있다 */
    erase(ids: string[], name: string, entry?: LibEntry): boolean {
      const { snapshot: had } = state;
      const c = clock();
      const gone = chain(had, ids.map((id) => (s) => hideWord(s, id, c, entry)));
      if (!this.outside(() => gone)) return false;
      const own = new Set(gone.erased);
      const back: Changes = {
        ...NO_CHANGES, items: had.items.filter((it) => own.has(it.id)), variants: had.variants.filter((v) => gone.removedVariants?.includes(v.id)),
        cards: had.cards.filter((k) => own.has(k.itemId)), marks: had.marks.filter((m) => own.has(m.itemId)), packs: had.packs.filter((p) => gone.packs?.some((x) => x.id === p.id)),
      };
      set({ undo: { text: `${name} 지움`, make: (s, c) => chain(s, [() => back, ...ids.filter((id) => !own.has(id)).map((id) => (x: Snapshot) => unhideWord(x, id, c))]) } });
      return true;
    },
    /** 아는 말로 두었던 것(카드 없음)을 몇 주 뒤에 한 번 묻는다. 넣은 수를 돌려준다. 되돌리면 전의 모습이다 */
    probe(ids: string[]): number {
      const { snapshot: had } = state;
      const c = clock();
      const made = probeWords(had, ids, c);
      if (!made.cards.length || !this.outside(() => made)) return 0;
      const own = new Set(made.cards.map((k) => k.itemId));
      set({ undo: { text: `${made.cards.length}개 나중에 한 번 확인`, make: () => ({ ...NO_CHANGES, removedCards: made.cards.map(({ itemId, dir }) => ({ itemId, dir })), items: had.items.filter((it) => own.has(it.id)) }) } });
      return made.cards.length;
    },
    undo(): void { const { undo } = state; if (undo && this.outside(undo.make)) set({ undo: null }); },
    /** 말마다의 답한 수를 다시 읽는다: 앱을 연 뒤에 답한 것까지 */
    recount,
    /** 설정의 갈래를 바꾸고, 프리셋을 누른다 */
    prefer(patch: PrefsPatch): void { commit(setPrefs(state.snapshot, patch, clock())); if (patch.newPerDay !== undefined || patch.order?.words) void freshen(); },
    preset(preset: Preset): void { commit(setPreset(state.snapshot, preset, clock())); },
    saveSettings(settings: Partial<Settings>): void {
      commit({ ...NO_CHANGES, settings });
      if (settings.minutes || settings.courses) void freshen();
    },

    // ── 덱과 자료실 ──
    library: store.library,
    members: feeder.members,
    /** 덱을 만들고, 켜고 끄고, 지운다. 켜진 덱의 단어를 다 읽은 후에 화면이 바뀐다. 하루 도중에 끄거나 지운 덱은 남은 확인을 하지 않는다 */
    async changeDecks(make: (s: Snapshot, c: Clock) => Changes): Promise<boolean> {
      let saving = Promise.resolve(false);
      await renew(async () => {
        const c = clock();
        const changes = make(state.snapshot, c);
        return { c, changes, words: await feedOf(() => applyChanges(state.snapshot, changes), c).catch(() => ({})) };
      }, ({ c, changes, words }) => {
        saving = commitToDay(changes);
        feedTurn++;
        fillWords(words, c);
      });
      return saving;
    },
    async importLib(file: LibFile, bytes: number, sha256: string): Promise<void> {
      await store.library.saveLibFile(file, bytes, sha256, Date.now());
      await reread();
    },
    async importRows(plans: UploadPlan[]): Promise<void> {
      await store.library.save(...plans);
      await reread();
    },
    async removeUpload(id: string): Promise<void> {
      await store.library.removeUpload(id);
      await reread();
    },

    // ── 단어 넣기 ──
    /** 적은 단어들을 자료실과 사전에서 찾는다. noDict: 사전을 읽지 못했다 */
    lookupWords: (lines: WordLine[]) => (store as typeof wholeStore).lookupWords(wordKeys(lines)),

    // ── 읽을 글 ──
    /** 글에서 누른 자리의 뜻. 자료실이나 사전을 읽지 못하면 찾은 것만 보인다 */
    async findSenses(pack: Pack, line: number, at: number): Promise<Lookup> {
      const head = lookupKeys(pack, line, at);
      if (!head) return { word: '', keys: [], senses: [], more: [] };
      const [rows, words] = await Promise.all([store.library.lookup(pack.lang, head.keys).catch(() => []), dict(head.keys).catch(() => [])]);
      return lookup(pack, line, at, state.snapshot, rows, words);
    },
    /** 나눈 글을 넣는다. 자료실의 여러 단어 표현과 이미 만난 것을 문장에서 찾아 둔다. 처음 넣는 글이면 읽기 과정이 켜진다 */
    async addTexts(plan: Pack[]): Promise<boolean> {
      let saving = Promise.resolve(false);
      await renew(() => Promise.all(plan.map((pack) => store.library.lookup(pack.lang, phraseKeysOf(pack)).catch(() => []))), (found) => {
        const s = state.snapshot;
        const packs = plan.map((pack, i) => applyFound(pack, findInText(pack, s, found[i]!.filter((e) => e.kind !== 'word')), s));
        const { courses } = s.settings;
        // 읽을 글이 없던 날에 넣은 글은 오늘의 글이 된다
        saving = commitToDay({ ...NO_CHANGES, packs, settings: courses.includes(READING) ? null : { courses: [...courses, READING] } });
      });
      void freshen();
      return saving;
    },
    /** 글만 지운다. 만난 항목, 카드, 읽은 속도는 남는다 */
    removeText(packId: string): void {
      commitToDay(removeText(state.snapshot, packId, clock()));
      void freshen();
    },

    // ── 연습 ──
    /** 무엇을 연습할지 정하는 화면. from: 표현장에서 보던 조건이나 통계의 단어들, 그 언어와 종류. 뒤로 가거나 연습을 닫으면 온 곳이다 */
    openPick(from?: { filter?: Filter; lang: Lang; kind?: PracticeChoice['kind'] }): void {
      pickedFrom = state.view === 'notebook' || state.view === 'stats' ? state.view : 'home';
      if (from) {
        const { lang, filter, kind } = from;
        const pick: PracticeChoice = { kind: 'flash', size: 20, ...state.snapshot.settings.practice, ...(kind && { kind }), select: { lang, ...(filter && { filter }) } };
        set({ pick });
        remember(pick);
      } else set({ pick: null });
      show('pick');
    },
    openStats(): void {
      statsFrom = state.view === 'pick' ? 'pick' : 'home';
      show('stats');
    },
    leaveStats(): void { show(statsFrom); },
    leavePick(): void { show(pickedFrom); },
    /** 정한 대로 시작한다. 낼 것이 없거나 다시 읽는 중이면 false. 안 배운 단어는 저장 층이 그때 읽는다 */
    async startRound(choice: PracticeChoice, ready?: LibEntry[]): Promise<boolean> {
      const { kind, select, size } = choice;
      const rows = select.fresh ? await freshRows(select, size) : [];
      // 미리 읽어 둔 재료가 있으면 기다리지 않는다: 아이폰은 누른 그 순간에만 자판을 열고 소리를 낸다
      const pool = !isQuizMode(kind) || kind === 'spell' || kind === 'pinyin' || kind === 'dictate' ? [] : ready ?? await quizRows(select, kind, size);
      if (state.isOutdated) return false;
      const { snapshot, recent } = state;
      const c = clock();
      const practice = kind === 'flash' ? startFlash(snapshot, recent, select, { size, dir: prefsOf(snapshot.settings).order.dir }, rows, c)
        : isQuizMode(kind) ? startQuiz(snapshot, recent, select, kind, { size }, pool, c)
        : kind === 'recall' ? startPractice(snapshot, recent, selectFilter(select), c, { size }) : startDrill(snapshot, recent, selectFilter(select), kind, c, { size });
      if (!practice) return false;
      set({ pick: choice });
      commit(select.filter?.ids ? practice.changes : { ...practice.changes, settings: { ...practice.changes.settings, practice: choice } }, { practice });
      this.openPractice();
      return true;
    },
    /** 안 배운 단어 가운데 플래시카드로 낼 수 있는 수 */
    async countFresh(select: Select): Promise<number> {
      return store.library.flashCount(state.snapshot, flashWant(state.snapshot, select, 30));
    },
    /** 그 대상의 보기의 재료: 연습 화면이 종류마다의 수를 세고 그대로 시작하는 데 쓴다 */
    quizPool(select: Select): Promise<LibEntry[]> { return quizRows(select, 'pickKo', 100); },
    openPractice(): void {
      if (!state.practice) return;
      if (state.view === 'notebook' || state.view === 'home' || state.view === 'stats') pickedFrom = state.view;
      set({ view: 'practice', now: clock() });
      touchedAt = state.now.ms;
      allowReload(false);
      playPractice(state.practice);
    },
    movePractice(at: number, e: PracticeMove): PracticeState | null {
      if (leaveOldDay()) return null;
      touchedAt = Date.now();
      const { practice, day } = state;
      if (practice?.kind !== 'recall') return null;
      const next = practiceDispatch(practice, { ...e, at } as PracticeEvent, clock());
      if (next === practice) return practice;
      const changes = next.changes;
      // 마친 하루에도 넣어 두어야 '더 하기'가 옛 카드와 옛 기록으로 덮지 않는다.
      commit(changes, { practice: next, ...(day && { day: applyToDay(day, changes) }) });
      if (state.practice !== next) return null;
      playPractice(next);
      return next;
    },
    /** at: 누른 화면의 seq. 같은 화면을 두 번 눌러도 한 번만 받는다 */
    answerDrill(at: number, answer: DrillAnswer): void { moveDrill((p) => (p.seq === at ? answerDrill(p, answer, clock()) : p)); },
    /** 잘못 누름: 다음 답을 하기 전까지 마지막 답을 거둔다 */
    backDrill(): void { moveDrill((p) => backDrill(p, clock())); },
    // ── 고르기와 쳐 넣기 ──
    /** 답과 채점. 저장된 판의 결과를 준다(일정에 한 일이 적혀 있다). 받지 않았으면 null */
    answerQuiz(at: number, answer: QuizAnswer): QuizState | null { return moveQuiz((p) => (p.seq === at ? answerQuiz(p, answer, clock()) : p)); },
    backQuiz(): void { moveQuiz((p) => backQuiz(p, clock())); },
    /** 문장이나 물음이 이상함: 그 문제를 판에서 뺀다 */
    flagQuiz(why: FlagWhy): void { moveQuiz((p) => flagQuiz(p, why, clock())); },
    addQuiz(ids: string[]): void { moveQuiz((p) => quizAdd(p, ids, clock())); },
    // ── 플래시카드 ──
    answerFlash(at: number, grade: Grade, o: { saw?: boolean; revealMs?: number }): void { moveFlash((p) => (p.seq === at ? answerFlash(p, grade, clock(), o) : p)); },
    backFlash(): void { moveFlash((p) => backFlash(p, clock())); },
    /** 몰랐던 단어를 복습에 넣는다 */
    addFlash(ids: string[]): void { moveFlash((p) => flashAdd(p, ids, clock())); },
    /** 몰랐던 장만 한 번 더 */
    againFlash(): void { moveFlash((p) => flashAgain(p, clock()) ?? p); },
    /** 보고 있는 장부터 방향을 바꾼다. 다음에도 그 방향으로 시작한다 */
    turnFlash(dir: FlashDir): void {
      const { practice } = state;
      if (!practice || !isFlash(practice)) return;
      // 섞은 판에서 바꾸면 보고 있는 장부터 모두 그 방향이다
      const next: FlashState = { ...practice, dir, flash: practice.flash.map((x, i) => { if (i < practice.at) return x; const { dir: _d, ...rest } = x; return rest; }) };
      commit(setPrefs(state.snapshot, { order: { dir } }, clock()), { practice: next });
      playPractice(next);
    },
    closePractice(): void {
      commit(NO_CHANGES, { practice: null });
      show(pickedFrom);
    },

    /** 하루나 한 판의 단어들의 짝의 뜻을 한 번에 찾는다. 이미 찾은 단어는 다시 찾지 않는다. 찾지 못하면 짝만 보인다 */
    findPartners(items: (Item | LibEntry)[]): void {
      const list = items.filter((it) => it.extra && !asked.has(it.id));
      if (!list.length) return;
      for (const it of list) asked.add(it.id);
      store.library.partnersOf(list.map(({ id, lang, lemma, ko, kind, extra }) => ({ id, lang, lemma, ko, kind, extra }))).then((found) => { if (Object.keys(found).length) set({ partners: { ...state.partners, ...found } }); }, () => { for (const it of list) asked.delete(it.id); });
    },

    // ── 자료 ──
    receive: receiver,
    async importPacks(text: string): Promise<ImportResult> {
      const result = await store.importPacks(text);
      if (result.ok) await reread();
      return result;
    },
    exportBackup: () => store.exportBackupFile(),
    async restoreBackup(file: Uint8Array): Promise<RestoreResult> {
      outdate();
      let isIn = false;
      try {
        const result = await store.restoreBackup(file);
        isIn = result.ok;
        if (result.ok) {
          await reread();
          // 그 전에 받은 결과는 이제 없는 자료의 것이고, 백업에 든 목록과 만료일은 이 기기의 열쇠의 것이 아닐 수 있다
          receiver.clear();
          receiver.glance();
        }
        return result;
      } finally {
        if (!isIn) set({ isOutdated: false });
      }
    },
    /** 저장한 백업과 함께 온 지우기. 그 사이에 배운 것이 있으면 저장 층이 던지고, 기록은 그대로다 */
    async eraseData(erase: () => Promise<void>): Promise<void> {
      outdate();
      let isGone = false;
      try {
        await erase();
        isGone = true;
        await reread();
        receiver.clear();
        receiver.glance();
      } finally {
        if (!isGone) set({ isOutdated: false });
      }
    },
    /** 대화의 항목으로 합쳐진 단어의 기록은 옛 ID로 남아 있어 함께 읽는다 */
    itemLog: async (itemId: string) => (await Promise.all(idsOf(state.snapshot, itemId).map((id) => store.itemLog(id)))).flat(),
  };

  /** 만나지 않은 단어의 행: 고른 구분에서 덱의 순서대로, 예문이 있는 것만. 읽기만 하고 저장소에 올리지 않는다 */
  async function freshRows(select: Select, size: PracticeChoice['size']): Promise<LibEntry[]> {
    return store.library.flashRows(state.snapshot, flashWant(state.snapshot, select, size));
  }
  function moveFlash(make: (p: FlashState) => FlashState): void {
    if (leaveOldDay()) return;
    touchedAt = Date.now();
    const { practice, day } = state;
    if (!practice || !isFlash(practice)) return;
    const next = make(practice);
    if (next === practice) return;
    commit(next.changes, { practice: next, ...(day && { day: applyToDay(day, next.changes) }) });
    if (state.practice === next) playPractice(next);
  }

  /** 마지막에 한 선택을 설정에 적는다. 단어를 하나씩 가리킨 것은 적지 않는다 */
  function remember(practice: PracticeChoice): void {
    if (!practice.select.filter?.ids) commit({ ...NO_CHANGES, settings: { practice } });
  }

  /** 오답 보기의 재료. 읽지 못하면 만난 말만으로 만든다 */
  function quizRows(select: Select, mode: QuizMode, size: number): Promise<LibEntry[]> {
    const c = clock();
    return store.library.quizRows(state.snapshot, quizWant(state.snapshot, state.recent, select, mode, size, c), seedOf(`${mode}:${c.ms}`)).catch(() => []);
  }

  function moveQuiz(make: (p: QuizState) => QuizState): QuizState | null {
    if (leaveOldDay()) return null;
    touchedAt = Date.now();
    const { practice, day } = state;
    if (!practice || !isQuiz(practice)) return null;
    const next = make(practice);
    if (next !== practice) commit(next.changes, { practice: next, ...(day && { day: applyToDay(day, next.changes) }) });
    return next === practice || state.practice !== next ? null : next;
  }

  function moveDrill(make: (p: DrillState) => DrillState): void {
    if (leaveOldDay()) return;
    touchedAt = Date.now();
    const { practice, day } = state;
    if (!practice || !isDrill(practice)) return;
    const next = make(practice);
    if (next !== practice) commit(next.changes, { practice: next, ...(day && { day: applyToDay(day, next.changes) }) });
  }

  function playPractice(practice: Running): void {
    sound.reset();
    // 소리가 앞면인 장은 앞 장의 단추를 누른 그 순간에 난다(아이폰은 누른 때에만 소리를 낸다)
    if (isFlash(practice)) {
      const card = flashOf(practice);
      const front = card && frontOf(practice, card);
      if (card && (front === 'sound' || (front === 'word' && prefsOf(state.snapshot.settings).sound.auto))) sound.play(FLASH_SOUND, card.word, card.lang);
      return;
    }
    if (isDrill(practice)) {
      const drill = drillOf(practice);
      if (drill?.kind === 'tone' && drill.mode === 'hear') sound.play(DRILL_SOUND, drill.word, 'zh-TW');
      return;
    }
    if (isQuiz(practice)) { const quiz = quizOf(practice); if (quiz?.show.say) sound.play(QUIZ_SOUND, quiz.show.say, quiz.lang); return; }
    const step = practiceStep(practice);
    const first = step.kind === 'review' ? screenSound(step.screen) : null;
    if (first) sound.play(first.key, first.lines, first.lang);
  }

  /** 진행 중인 하루가 아직 묻지 않은 단어의 새 행. 쓸 예문이 없어진 단어는 넣지 않는다(있던 것으로 묻는다) */
  async function newRows(check: DayState['check']): Promise<Map<string, LibEntry>> {
    const rows = check ? await store.library.entries(check.feed.slice(check.at).map((e) => e.id)) : [];
    return new Map(rows.filter((e) => e.ex.some((x) => !x.bad)).map((e) => [e.id, e]));
  }
  /**
   * 하루 도중에 자료를 가져왔을 때. 차례가 있다: 다시 읽은 것과의 차이를 먼저 접고(하루가 든 옛 사본이 다음 저장에 새 값을 덮지 않게),
   * 그다음에 아직 묻지 않은 단어를 새 행으로 바꾼다. 거꾸로 하면 원본이 따라와 걷힌 고침이 앞의 값을 새 행에 도로 입힌다
   */
  function withNewData(day: DayState, before: Snapshot, after: Snapshot, rows: Map<string, LibEntry>): DayState {
    const next = applyToDay(day, changedSince(before, after));
    const { check } = next;
    const items = new Map(after.items.filter((it) => it.by === 'library').map((it) => [it.id, it]));
    return {
      ...next,
      items: Object.fromEntries(Object.entries(next.items).map(([id, it]) => [id, items.get(id) ?? it])),
      ...(check && { check: { ...check, feed: check.feed.map((e, i) => (i < check.at ? e : rows.get(e.id) ?? e)) } }),
    };
  }

  /** 저장소에 넣은 뒤에 다시 읽는다. 넣은 것은 이미 들어갔으므로 던지지 않는다: 읽지 못하면 한 번 더 해 보고, 그래도 안 되면 처음부터 연다 */
  function reread(): Promise<void> { return refresh().catch(refresh).catch(() => load()); }

  /** 보고 있는 화면은 그대로 두고 자료만 다시 읽는다 */
  async function refresh(): Promise<void> {
    asked.clear();
    await renew(async () => {
      const next = await read();
      return { next, rows: await newRows(next.day?.check) };
    }, ({ next, rows }) => {
      // 마친 하루도 [더 하기]로 이어질 수 있어 함께 접는다
      const day = next.day && withNewData(next.day, state.snapshot, next.snapshot, rows);
      const practice = next.practice && applyToPractice(next.practice, changedSince(state.snapshot, next.snapshot));
      fill({ ...next, day, practice });
      if (state.day || state.practice) commit(NO_CHANGES, { ...(state.day && { day: state.day }), ...(state.practice && { practice: state.practice }) });
    });
  }
}

export type App = ReturnType<typeof createApp>;

export const AppContext = createContext<App | null>(null);

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('AppContext 없음');
  return app;
}

export function useAppState(): AppState {
  const app = useApp();
  return useSyncExternalStore(app.subscribe, app.get);
}

export { addToReview, holdItem, markItem, peekItem, resumeItem };
