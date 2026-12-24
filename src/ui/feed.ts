// 켜진 단어 덱의 다음 단어와 수. 자료실의 행은 Snapshot에 없으므로 홈을 그리고 하루를 시작하기 전에 읽어 싣는다.
import type { Clock, Deck, LibraryStore, Snapshot } from '../engine/index.ts';
import { deckStatus, nextUnseen, WORDS, wordsDeck } from '../engine/index.ts';

export type Members = Awaited<ReturnType<LibraryStore['members']>>;
export type Feed = Pick<Snapshot, 'feed' | 'counts'>;

/** 새 덱의 조건을 바꿔 보는 동안 들고 있을 것의 수 */
const KEEP = 12;

export function createFeeder(library: LibraryStore) {
  /** 조건이 같은 덱은 자료실이 바뀔 때까지 다시 읽지 않는다 */
  let held = new Map<string, Promise<Members>>();
  function members(deck: Pick<Deck, 'query' | 'sort'>): Promise<Members> {
    const key = JSON.stringify([deck.query, deck.sort]);
    const kept = held.get(key);
    if (kept) return kept;
    if (held.size >= KEEP) held = new Map();
    const read = library.members(deck as Deck);
    held.set(key, read);
    read.catch(() => held.delete(key));
    return read;
  }
  return {
    members,
    /** 자료실이 바뀌었을 때 */
    forget: () => { held = new Map(); },
    async load(s: Snapshot, c: Clock): Promise<Feed> {
      const deck = wordsDeck(s);
      if (!deck) return { feed: undefined, counts: undefined };
      const m = await members(deck);
      const { total, unseen } = deckStatus(s, deck, m, c);
      return { feed: { [deck.id]: await library.entries(nextUnseen(s, deck, m, WORDS.feed)) }, counts: { [deck.id]: { total, unseen } } };
    },
  };
}
