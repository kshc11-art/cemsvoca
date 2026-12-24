// 자료 바로 받기의 상태: 열쇠, 목록, 받는 중인 파일과 그 결과. 화면을 떠나도 받기는 이어진다. 규칙은 DESIGN 9.6.
import type { FeedFile, FeedPlace, FeedProblem, FeedRow, FeedState } from '../engine/feedTypes.ts';
import type { Lang } from '../engine/index.ts';
import { FEED, feedRows } from '../engine/index.ts';
import { githubFeed, keepAwake } from '../device/index.ts';
import type { Glyphs } from '../pwa.ts';
import type { ImportResult, Received } from '../store/index.ts';
import { StoreError } from '../store/index.ts';
import type { Store } from '../store/store.ts';
import { APP_VERSION } from '../version.ts';
import { glyphsOfEntries, troubleOf } from './imports.ts';

export type Trouble = { problem: FeedProblem | 'rejected' | 'full' | 'failed' | 'kept' | 'gone'; detail: string; /** rejected: 파일의 검사가 말한 것 */ text?: string };
export type Done =
  | { ok: true; kind: 'lib'; lang: Lang; counts: { added: number; changed: number; same: number }; glyphs: Glyphs }
  | { ok: true; kind: 'packs'; result: Extract<ImportResult, { ok: true }> }
  | { ok: false; trouble: Trouble };
export type ReceiveState = {
  /** 열쇠의 끝 네 글자. 열쇠 자체는 화면의 상태에 두지 않는다 */
  hint: string | null;
  isLooking: boolean;
  /** 받는 중인 파일의 경로 */
  busy: string | null;
  /** 목록을 보지 못한 까닭. 저장된 열쇠의 것이다 */
  trouble: Trouble | null;
  /** 방금 넣었으나 저장하지 않은 열쇠: 끝 네 글자와 까닭(확인하는 동안은 null) */
  tried: { hint: string; trouble: Trouble | null } | null;
  /** 받으려던 사이에 올린 곳에서 없어진 자료의 이름들 */
  gone: string[];
  /** 이번에 받은 결과. 경로마다 */
  done: Record<string, Done>;
};
export const NOT_RECEIVED: ReceiveState = { hint: null, isLooking: false, busy: null, trouble: null, tried: null, gone: [], done: {} };

export const placeOf = (feed: FeedState | undefined): FeedPlace => ({ ...FEED, ...(feed?.repo && { repo: feed.repo }) });
/** 화면의 줄. 목록 파일에 적힌 차례로, 거기에 없는 것은 뒤에 */
export function rowsOf(feed: FeedState | undefined): FeedRow[] {
  const at = new Map(feed?.index?.files.map((f, i) => [f.name, i]));
  return feedRows(feed?.files ?? [], feed?.index ?? null, feed?.got ?? {}, APP_VERSION).sort((a, b) => (at.get(a.file.name) ?? Infinity) - (at.get(b.file.name) ?? Infinity) || 0);
}

/** 붙여 넣은 글자가 이 앱의 열쇠가 아닌 까닭. wide: 저장소 하나로 좁힐 수 없는 종류(옛 CEMS가 같은 주소에서 읽을 수 있어 받지 않는다) */
export function keyProblem(text: string): 'wide' | 'other' | null {
  const key = text.trim();
  if (/^gh[a-z]_/.test(key)) return 'wide';
  return key.startsWith('github_pat_') ? null : 'other';
}

/**
 * 열쇠를 만드는 GitHub 화면. 저장소만 빼고 채워져 열린다(저장소는 주소로 채울 수 없다).
 * 소유자(target_name)는 넣지 않는다: 로그인한 사용자가 기본이고, 넣으면 잘못 열린다는 보고가 있다
 * 설명 칸에는 할 일을 적어 둔다: GitHub의 화면이 앱을 덮은 동안에도 보인다. 같은 이름의 열쇠는 만들 수 없어 시각을 붙인다
 */
export function tokenUrl({ repo }: FeedPlace, now: Date): string {
  const name = repo.split('/')[1] ?? '';
  const two = (n: number) => String(n).padStart(2, '0');
  const fields = new URLSearchParams({
    name: `CEMS ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}${two(now.getMinutes())}`,
    description: `Only select repositories → ${name} / Generate token / 나온 글자 복사`,
    expires_in: '365', contents: 'read',
  });
  return `https://github.com/settings/personal-access-tokens/new?${fields}`;
}
/** 만든 열쇠의 목록. 열쇠의 저장소와 권한은 여기에서 고친다(열쇠의 글자는 그대로다) */
export const TOKENS_URL = 'https://github.com/settings/personal-access-tokens';

/** 화면의 말. todo: 사용자가 할 일 */
export function troubleText({ problem, detail, text }: Trouble, { repo }: FeedPlace): { title: string; todo?: string } {
  const name = repo.split('/')[1];
  switch (problem) {
    case 'offline': return { title: '연결 없음' };
    case 'no-key': return { title: '열쇠 없음' };
    case 'bad-key': return { title: '열쇠가 맞지 않음', todo: '복사하다 빠진 글자, 또는 만료되었거나 지워진 열쇠' };
    case 'not-found': return detail === '403' ? { title: '자료를 읽을 권한 없음', todo: 'Permissions → Contents → Read-only' } : { title: '자료 저장소가 열리지 않음', todo: `Repository access → Only select repositories → ${name}` };
    case 'limited': return { title: 'GitHub이 답하지 않음', todo: '잠시 후 다시' };
    case 'broken': return { title: '받다가 끊김', todo: '바뀐 것 없음' };
    case 'too-new': return { title: '앱 업데이트 후 받기' };
    case 'rejected': return { title: text ?? '손상된 파일', todo: '바뀐 것 없음' };
    case 'full': return { title: '저장 공간 부족', todo: '바뀐 것 없음' };
    case 'failed': return { title: '저장 안 됨', todo: '바뀐 것 없음' };
    case 'kept': return { title: '삭제 안 됨', todo: '열쇠 그대로' };
    case 'gone': return { title: '올린 곳에 없음', todo: '바뀐 것 없음' };
  }
}
/** 열쇠를 고쳐야 풀리는 일 */
export const isKeyTrouble = (t: Trouble | null): boolean => t?.problem === 'bad-key' || t?.problem === 'not-found' || t?.problem === 'no-key';

/**
 * GitHub으로 나간 때와 까닭. 그 사이에 앱이 닫혔으면 열쇠 화면으로 다시 연다.
 * new: 새 열쇠를 만들러(돌아오면 붙여 넣는다). fix: 저장된 열쇠를 고치러(돌아오면 확인한다)
 */
export type Errand = 'new' | 'fix';
const LEFT = 'cems.key';
const LEFT_MS = 3_600_000;
const memory = () => { try { return globalThis.localStorage as Storage | undefined; } catch { return undefined; } };
export const leaveForKey = (errand: Errand | null): void => { try { if (errand) memory()?.setItem(LEFT, `${errand}:${Date.now()}`); else memory()?.removeItem(LEFT); } catch { /* 저장이 막힌 창 */ } };
export function backForKey(): Errand | null {
  const [errand, at] = (memory()?.getItem(LEFT) ?? '').split(':');
  return (errand === 'new' || errand === 'fix') && Date.now() - Number(at) < LEFT_MS ? errand : null;
}

const LOOK_AGAIN_MS = 60_000;

type Host = {
  store: Partial<Pick<Store, 'secrets'>> & { feed?: { look(place: FeedPlace): Promise<{ ok: true; feed: FeedState } | { ok: false; problem: FeedProblem; detail: string }>; receive(place: FeedPlace, file: FeedFile): Promise<Received> } };
  get(): { receive: ReceiveState; feed: FeedState | undefined };
  set(part: Partial<ReceiveState>): void;
  /** 새로 본 목록 */
  onList(feed: FeedState): void;
  /** 받은 것을 넣은 후: 자료를 다시 읽는다 */
  onReceived(): Promise<void>;
  /** 받는 동안 새 앱으로 다시 열지 않는다 */
  hold(isBusy: boolean): void;
};

export function createReceiver({ store, get, set, onList, onReceived, hold }: Host) {
  /** 저장하기 전의 열쇠를 물어보는 데만 쓴다. 저장된 열쇠로 하는 일은 store.feed가 한다 */
  const source = githubFeed();
  const troubleIn = (error: unknown): Trouble => ({ problem: error instanceof StoreError && error.code === 'full' ? 'full' : 'failed', detail: '' });

  /** 저장된 열쇠가 바뀐 횟수. 물은 답은 물을 때의 열쇠의 것이다 */
  let keyTurn = 0;
  let running: { key: number; end: Promise<boolean> } | null = null;

  /** 목록을 본다. 실패해도 마지막 목록은 남는다. 같은 열쇠로 이미 보고 있으면 그 답을 함께 기다린다 */
  function look(): Promise<boolean> {
    if (running?.key === keyTurn) return running.end;
    const mine = { key: keyTurn, end: ask(keyTurn) };
    running = mine;
    void mine.end.then(() => { if (running === mine) running = null; });
    return mine.end;
  }
  async function ask(key: number): Promise<boolean> {
    if (!store.feed) return false;
    set({ isLooking: true });
    const answer = await store.feed.look(placeOf(get().feed)).catch((error: unknown) => ({ ok: false as const, ...troubleIn(error) }));
    if (key !== keyTurn) {
      // 앞 열쇠의 답은 버린다. 저장소에는 그 답의 목록과 만료일이 적혔을 수 있어, 지금 열쇠가 있으면 그것으로 다시 본다
      if (get().receive.hint !== null) void Promise.resolve(running?.end).then(look);
      return false;
    }
    if (answer.ok) onList(answer.feed);
    set({ isLooking: false, trouble: answer.ok ? null : { problem: answer.problem, detail: answer.detail } });
    return answer.ok;
  }

  /** 파일 하나를 받아 넣은 결과. 던지지 않는다 */
  async function take(file: FeedFile): Promise<Done> {
    try {
      const result = await store.feed!.receive(placeOf(get().feed), file);
      if (result.ok) {
        await onReceived();
        return result.kind === 'lib' ? { ok: true, kind: 'lib', lang: result.file.lang, counts: result.counts, glyphs: glyphsOfEntries(result.file.entries) } : { ok: true, kind: 'packs', result };
      }
      if (result.problem === 'rejected') {
        const { text, details } = troubleOf(result.error);
        return { ok: false, trouble: { problem: 'rejected', text, detail: details[0] ?? '' } };
      }
      return { ok: false, trouble: { problem: result.problem, detail: result.detail } };
    } catch (error) { return { ok: false, trouble: troubleIn(error) }; }
  }
  const now = (path: string) => get().feed?.files?.find((f) => f.path === path);

  async function receiveOne(file: FeedFile): Promise<void> {
    if (!store.feed || get().receive.busy) return;
    const { path } = file;
    const { [path]: _old, ...done } = get().receive.done;
    const title = rowsOf(get().feed).find((r) => r.file.path === path)?.title ?? file.name;
    set({ busy: path, done });
    hold(true);
    const release = keepAwake();
    let end = await take(file);
    // 목록과 다르거나 그 파일만 없으면 목록을 본 뒤에 새로 올라온 것일 수 있다: 목록을 다시 보고, 바뀌었으면 한 번 더 받는다.
    // 이미 보고 있던 것은 그 파일이 올라오기 전의 답일 수 있어, 기다린 후에 다시 본다
    if (!end.ok && (end.trouble.problem === 'broken' || end.trouble.problem === 'not-found') && (await running?.end, await look())) {
      const fresh = now(path);
      if (fresh && fresh.sha !== file.sha) end = await take(fresh);
      if (!end.ok && end.trouble.problem === 'not-found') end = { ok: false, trouble: { ...end.trouble, problem: 'gone' } };
    }
    release();
    if (now(path)) set({ busy: null, done: { ...get().receive.done, [path]: end }, ...(!end.ok && end.trouble.problem === 'bad-key' && { trouble: end.trouble }) });
    else set({ busy: null, gone: [...get().receive.gone, title] });
    hold(false);
  }

  return {
    /** 앱을 열 때. 저장된 열쇠의 끝 네 글자 */
    async start(): Promise<void> {
      set({ hint: (await store.secrets?.hints().catch(() => null))?.github ?? null });
    },
    /** 하루 한 번 목록만 본다. 스스로 받지는 않는다. isFixed: 열쇠를 고치고 돌아왔으면 오늘 봤어도 본다 */
    async lookToday(isSeenToday: (ms: number) => boolean, isFixed: boolean): Promise<void> {
      const { receive: { hint }, feed } = get();
      if (hint && (isFixed || (navigator.onLine !== false && !(feed?.seenAt && isSeenToday(feed.seenAt))))) await look();
    },
    look,
    /** 설정을 열 때와, 설정이나 막힌 열쇠의 화면이 다시 보일 때. 방금 봤으면 다시 묻지 않는다 */
    glance(): void {
      const { receive: { hint, trouble }, feed } = get();
      if (hint && (trouble || Date.now() - (feed?.seenAt ?? 0) > LOOK_AGAIN_MS)) void look();
    },
    /**
     * 열쇠를 넣고 그 자리에서 확인한다. 먼저 물어보고 저장한다: 틀린 열쇠는 저장하지 않고, 쓰던 열쇠가 열리는 동안에는
     * 목록을 연 열쇠만 그것을 바꾼다(GitHub은 열쇠를 한 번만 보여 주어 앞의 것을 다시 넣을 수 없다)
     */
    async enter(text: string): Promise<void> {
      const key = text.trim();
      const tried = { hint: key.slice(-4), trouble: null };
      const { receive: { hint, trouble }, feed } = get();
      const isWorking = hint !== null && !isKeyTrouble(trouble);
      set({ tried });
      const before = keyTurn;
      const answer = await source.list(placeOf(feed), key);
      // 그 사이에 저장된 열쇠를 지웠거나 다른 열쇠를 넣었으면 이 답은 쓸 데가 없다. 화면만 떠났으면 맞는 열쇠는 저장한다
      const shown = get().receive.tried;
      if (before !== keyTurn || (shown !== null && shown !== tried) || (!answer.ok && shown === null)) return;
      if (!answer.ok && (answer.problem === 'bad-key' || isWorking)) return set({ tried: { ...tried, trouble: { problem: answer.problem, detail: answer.detail } } });
      try {
        await store.secrets?.set('github', key);
      } catch (error) { return set({ tried: { ...tried, trouble: troubleIn(error) } }); }
      keyTurn++;
      // 앞 열쇠의 만료일은 저장소가 함께 지운다
      const { keyExpires: _expires, ...left } = get().feed ?? { got: {} };
      onList(left);
      leaveForKey(null);
      set({ hint: tried.hint, tried: null, trouble: null });
      await look();
    },
    /** 저장하지 않은 열쇠의 말은 그 화면을 떠나면 없어진다 */
    leaveTried(): void { set({ tried: null }); },
    /** 지우지 못했으면 열쇠는 그대로 보인다 */
    async forget(): Promise<void> {
      try {
        await store.secrets?.set('github', null);
      } catch { return set({ trouble: { problem: 'kept', detail: '' } }); }
      keyTurn++;
      set({ hint: null, isLooking: false, trouble: null, tried: null, gone: [], done: {} });
    },
    async receive(file: FeedFile): Promise<void> {
      if (get().receive.busy) return;
      set({ gone: [] });
      await receiveOne(file);
    },
    async receiveAll(): Promise<void> {
      if (get().receive.busy) return;
      set({ gone: [] });
      const rows = rowsOf(get().feed).filter((r) => r.state === 'new');
      for (const { file, title } of rows) {
        // 받는 사이에 목록을 다시 봤을 수 있다
        const row = rowsOf(get().feed).find((r) => r.file.path === file.path);
        if (!row) set({ gone: [...get().receive.gone, title] });
        else if (row.state === 'new') await receiveOne(row.file);
      }
    },
    /** 받은 결과는 설정을 떠날 때까지 보인다 */
    clear(): void { if (!get().receive.busy) set({ done: {}, gone: [] }); },
  };
}
