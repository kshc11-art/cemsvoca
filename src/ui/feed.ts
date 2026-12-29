// 켜진 단어 덱(언어마다 하나)의 다음 단어와 덱의 수. 자료실의 행은 Snapshot에 없으므로 홈을 그리고 하루를 시작하기 전에 읽어 싣는다.
// 덱 시트, 홈, 하루가 모두 같은 deckStatus를 쓴다.
import type { Clock, Deck, LibraryStore, Snapshot } from '../engine/index.ts';
import { byFirst, deckStatus, nextUnseen, wordDecks, WORDS, wordsOrder } from '../engine/index.ts';

export type Members = Awaited<ReturnType<LibraryStore['members']>>;
export type Feed = Pick<Snapshot, 'feed' | 'status'>;

/** 읽은 것을 들고 있지 않는다: 덱에 드는 단어는 자료만이 아니라 표시(지움, 태그, 고친 분류)로도 바뀐다. 다시 읽는 데 0.05초면 되고, 무거운 것은 자료실이 들고 있다 */
export function createFeeder(library: LibraryStore) {
  return {
    members: (deck: Pick<Deck, 'query' | 'sort'>): Promise<Members> => library.members(deck as Deck),
    async load(s: Snapshot, c: Clock): Promise<Feed> {
      const decks = wordDecks(s);
      if (!decks.length) return { feed: undefined, status: undefined };
      const out: Required<Feed> = { feed: {}, status: {} };
      for (const deck of decks) {
        const m = await library.members({ ...deck, ...wordsOrder(deck, s.settings) });
        // 목록에서 모른다고 누른 말이 맨 앞이다. 덱의 뒤에 있어도 온다. 목록이 이어서 가를 다음 행은 그 뒤에 따로 싣는다
        const unseen = nextUnseen(s, deck, m, Infinity);
        const tapped = new Set(deck.first ?? []);
        const ahead = byFirst(unseen.filter((id) => tapped.has(id)).map((id) => ({ id })), deck.first).slice(0, WORDS.feed).map(({ id }) => id);
        out.feed![deck.id] = await library.entries([...ahead, ...unseen.filter((id) => !tapped.has(id)).slice(0, WORDS.feed)]);
        out.status![deck.id] = deckStatus(s, deck, m, c);
      }
      return out;
    },
  };
}
