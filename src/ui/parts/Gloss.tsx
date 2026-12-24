// 조각을 눌렀을 때의 뜻. 표현이나 문형이 먼저, 그 아래에 낱말.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { Button } from '@astryxdesign/core/Button';
import type { Card, Dir, Item, Sentence } from '../../engine/index.ts';
import { cardKey, gloss } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { dayText, langTag } from '../format.ts';
import type { Mark, Piece } from './pieces.ts';

export type Opened = { itemId: string; pos: number; entries: { item: Item; candidate: boolean }[]; mark: Mark };

/** 누른 조각의 항목: 그 자리와 똑같은 낱말, 없으면 그 자리를 포함하는 표현 */
export function openPiece(sentence: Sentence, piece: Piece, items: Record<string, Item>): Opened | null {
  const here = sentence.spans.filter((sp) => items[sp.item] && sp.r.some(([a, b]) => a < piece.to && piece.from < b));
  const span = here.find((sp) => items[sp.item]!.kind === 'word' && sp.r[0]![0] === piece.from) ?? here[0];
  if (!span) return null;
  const pos = span.r[0]![0];
  const entries = gloss(sentence, span.item, pos, items);
  const head = entries[0];
  if (!head) return null;
  const whole = here.find((sp) => sp.item === head.item.id) ?? span;
  return { itemId: span.item, pos, entries, mark: { key: head.item.id, ranges: whole.r, state: 'open' } };
}

/** 뜻을 연 표현이 다음에 나오는 때 */
export function nextNote(item: Item, dir: Dir, cards: Record<string, Card>, today: number): string | null {
  const card = cards[cardKey({ itemId: item.id, dir })];
  if (!card || card.status === 'suspended') return null;
  if (card.status === 'candidate') return '내일부터 복습';
  const next = Math.min(card.dueDay ?? Infinity, card.checkDay ?? Infinity);
  return Number.isFinite(next) ? `${dayText(next, today)} 다시` : null;
}

type Props = {
  opened: Opened; lang: string; note?: (item: Item) => string | null;
  /** 방금 연 것을 되돌림. 되돌릴 수 있는 것이 있을 때만 [취소]가 보인다 */
  undo?: { dir: Dir; run: (itemIds: string[]) => void };
};

export function Gloss({ opened, lang, note, undo }: Props) {
  const app = useApp();
  const announce = useAnnounce();
  const { day } = useAppState();
  const undoable = useMemo(() => (undo && day ? opened.entries.filter((e) => e.candidate && app.canMove({ type: 'undo', itemId: e.item.id, dir: undo.dir })).map((e) => e.item.id) : []), [app, day, opened, undo?.dir]);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  // 누른 조각이 마지막 줄에 있으면 그 가운데를 가리킨다.
  useLayoutEffect(() => {
    const mine = box.current?.getBoundingClientRect();
    const word = box.current?.closest('.answer, .turn-now')?.querySelector('.word[data-state="open"]')?.getBoundingClientRect();
    setAt(mine && word && mine.top - word.bottom < 24 ? word.left + word.width / 2 - mine.left : null);
  }, [opened]);
  const [head, ...rest] = opened.entries;
  if (!head) return null;
  const when = head.candidate ? note?.(head.item) : null;
  return (
    <div className="gloss" role="status" ref={box} tabIndex={-1} style={at === null ? undefined : { ['--at' as string]: `${at}px` }}>
      <div className="gloss-head">
        <span className="gloss-ko" data-learn>{head.item.ko}</span>
        {when && <span className="gloss-when">{when}</span>}
        {undoable.length > 0 && <Button label="취소" aria-label={`${head.item.lemma} 복습 취소`} size="sm" variant="on-scene-quiet" onClick={() => { undo!.run(undoable); announce('취소'); box.current?.focus({ preventScroll: true }); }} />}
      </div>
      <p className="gloss-word" data-learn><span lang={langTag(lang)}>{head.item.lemma}</span> {head.item.read}</p>
      {rest.length > 0 && (
        <ul className="gloss-parts" data-learn>
          {rest.map(({ item }) => <li key={item.id}><span lang={langTag(lang)}>{item.lemma}</span> {item.ko}</li>)}
        </ul>
      )}
    </div>
  );
}
