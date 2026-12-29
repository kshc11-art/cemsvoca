// 켜진 단어 덱(언어마다 하나)의 다음 단어와 덱의 수. 자료실의 행은 Snapshot에 없으므로 홈을 그리고 하루를 시작하기 전에 읽어 싣는다.
// 덱 시트, 홈, 하루가 모두 같은 deckStatus를 쓴다.
import type { Clock, Deck, LibraryStore, Snapshot } from '../engine/index.ts';
import { deckStatus, nextUnseen, wordDecks, WORDS, wordsOrder } from '../engine/index.ts';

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
        // 목록에서 모른다고 누른 말(Deck.first)은 새 단어로 남아 덱의 앞에 쌓인다. 그것만으로 차지 않게, 그 말들과 아직 보지 않은 말을 제 몫만큼씩 읽는다
        const first = deck.first ?? [];
        const [tapped, ids] = [new Set(first), nextUnseen(s, deck, m, WORDS.feed + first.length)];
        const unseen = new Set(ids);
        out.feed![deck.id] = await library.entries([...first.filter((id) => unseen.has(id)).slice(0, WORDS.feed), ...ids.filter((id) => !tapped.has(id))]);
        out.status![deck.id] = deckStatus(s, deck, m, c);
      }
      return out;
    },
  };
}
