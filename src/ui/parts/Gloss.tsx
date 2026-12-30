// 조각을 눌렀을 때의 뜻. 표현이나 문형이 먼저, 그 아래에 낱말.
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { Card, Dir, Item, Lang, LibEntry, Pack, Range, Sentence, Use } from '../../engine/index.ts';
import { addToReview, cardKey, gloss, libKey, pickUses, prefsOf, usesOf, withKo } from '../../engine/index.ts';
import { plainOf } from '../../lang/pinyin.ts';
import { type App, useApp, useAppState } from '../app.ts';
import { itemsOf } from '../fix.ts';
import { dayText, itemLang, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { sound, useSound } from '../sound.ts';
import { hintOf, takeEntry } from '../words.ts';
import type { Mark, Piece } from './pieces.ts';
import { Uses } from './Uses.tsx';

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

// ── 쪽지: 글을 밀지 않고 누른 말의 곁에 뜬다. 대화, 복습의 답, 읽기가 함께 쓴다 ──

const GAP = 10;
type SlipProps = { /** 쪽지 안에서 그 말을 부를 이름 */ label: string; head: ReactNode; /** 누른 말의 자리들 */ rects: (box: HTMLElement) => DOMRect[]; onClose: () => void; /** 바깥을 눌러도 닫지 않는다(그 위에 시트가 열려 있음, 부르는 곳이 스스로 닫음) */ isKept?: boolean; /** 자리가 있으면 위에 놓는다: 지난 줄의 아래에는 지금 보는 줄이 있다 */ isUpper?: boolean; children?: ReactNode };

/** 누른 말의 줄 아래에, 자리가 없으면 위에 놓는다. 어느 쪽이든 그 줄은 가리지 않고 글은 움직이지 않는다 */
export function Slip({ label, head, rects, onClose, isKept, isUpper, children }: SlipProps) {
  const slip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isKept) return;
    // 여는 누름과, 위의 시트를 닫은 그 누름은 바깥을 누른 것이 아니다. 다른 말을 누르면 부르는 곳이 그 말의 쪽지로 바꾼다
    const since = performance.now();
    const onOut = (e: Event) => { if (e.timeStamp > since && !e.composedPath().some((x) => x instanceof Element && x.matches('.slip, button.word, .turn-text'))) onClose(); };
    document.addEventListener('click', onOut);
    return () => document.removeEventListener('click', onOut);
  }, [isKept, onClose]);
  const [place, setPlace] = useState<{ isAbove: boolean; y: number; room: number } | null>(null);
  useLayoutEffect(() => {
    const box = slip.current!.offsetParent as HTMLElement;
    const all = rects(box);
    if (!all.length) return;
    const around = box.closest('.frame-main')!.getBoundingClientRect();
    const own = box.getBoundingClientRect();
    const [top, bottom] = [Math.min(...all.map((q) => q.top)), Math.max(...all.map((q) => q.bottom))];
    const below = around.bottom - bottom - GAP * 2;
    const above = top - around.top - GAP * 2;
    const tall = slip.current!.offsetHeight;
    const isAbove = isUpper ? tall <= above || above > below : tall > below && above > below;
    setPlace({ isAbove, y: isAbove ? own.bottom - top + GAP : bottom - own.top + GAP, room: Math.max(140, isAbove ? above : below) });
  }, []);
  // 자리가 정해져 보인 후에야 초점을 받는다. 닫으면 열기 전에 있던 곳으로 돌아간다
  const isPlaced = place !== null;
  useLayoutEffect(() => {
    if (!isPlaced) return;
    const paper = slip.current!;
    const from = document.activeElement as HTMLElement | null;
    paper.focus({ preventScroll: true });
    return () => { if (paper.contains(document.activeElement)) from?.focus({ preventScroll: true }); };
  }, [isPlaced]);
  const style = place ? { [place.isAbove ? 'insetBlockEnd' : 'insetBlockStart']: place.y, maxBlockSize: place.room } : { visibility: 'hidden' as const };
  return (
    <div className="slip" ref={slip} style={style} role="group" aria-label={label} tabIndex={-1}>
      <div className="slip-head">{head}<IconButton label="닫기" icon={<Icon name="close" size={18} />} variant="ghost" size="sm" onClick={onClose} /></div>
      {children}
    </div>
  );
}

const SLIP_SOUND = 'slip';
/** 쪽지의 머리: 말, 읽는 소리, 듣기 */
export function SlipWord({ word, read, lang }: { word: string; read?: string; lang: Lang }) {
  const { playing } = useSound(SLIP_SOUND);
  const { pinyin } = prefsOf(useAppState().snapshot.settings).look;
  return (
    <>
      <span className="slip-word" data-learn><span lang={langTag(lang)}>{word}</span>{read && pinyin !== 'hidden' && <small>{read}</small>}</span>
      <IconButton label={playing ? '멈춤' : '단어 듣기'} icon={<Icon name={playing ? 'stop' : 'sound'} size={20} />} variant="ghost" size="sm" onClick={() => sound.toggle(SLIP_SOUND, word, lang)} />
    </>
  );
}

/** 쪽지에는 쓰임을 두 줄까지. 나머지는 자세히에 있다 */
const SHORT = 2;
/** 그 말의 쓰임과 자세히. 대화의 말에는 쓰임이 적혀 있지 않아 자료실의 같은 말에서 가져온다 */
export function SlipUses({ item, lang, found, onMore, children }: { item: Item | LibEntry; lang: Lang; found: Found; onMore: () => void; /** 자세히 곁의 다른 단추 */ children?: ReactNode }) {
  return (
    <>
      <Uses lines={found.uses} of={{ word: item.lemma, ko: item.ko, lang }} />
      <div className="slip-foot">{children}<button type="button" className="sense" onClick={onMore}>자세히</button></div>
    </>
  );
}

export type Found = { uses: Use[] };
const tokens = (ko: string) => ko.split(/[,;·/]/).map((t) => t.replace(/\(.*?\)/g, '').trim()).filter(Boolean);
const bare = (read = '') => plainOf(read).replace(/[^a-z\u00fc]/gi, '').toLowerCase();
/** 자료실의 같은 말. 읽기와 뜻이 맞는 것만: 다른 뜻의 쓰임을 보이지 않는다 */
const sameIn = (rows: LibEntry[], item: Item | LibEntry): LibEntry | undefined => rows.find((r) => (!item.read || bare(r.read) === bare(item.read)) && tokens(r.ko).some((t) => tokens(item.ko).includes(t)));

/** 쪽지에 보일 쓰임을 찾는다. 찾은 뒤에 쪽지를 열어 크기가 바뀌지 않는다. 자료실을 읽지 못하면 쓰임 없이 연다. null이면 찾는 중 */
export function useFound(item: Item | LibEntry | null, lang: Lang): Found | null {
  const app = useApp();
  const [out, setOut] = useState<{ id: string; found: Found } | null>(null);
  useEffect(() => {
    if (!item) return;
    let here = true;
    const find = async (): Promise<Use[]> => {
      const own = item.extra ? item : sameIn(await app.library.lookup(lang, [libKey(lang, item.lemma)]), item);
      if (!own) return [];
      const { id, lemma, ko, kind, extra } = own;
      return pickUses(withKo(usesOf(own, lang), (await app.library.partnersOf([{ id, lang, lemma, ko, kind, extra }]))[id]), 'ok').slice(0, SHORT);
    };
    void find().catch(() => []).then((uses) => { if (here) setOut({ id: item.id, found: { uses } }); });
    return () => { here = false; };
  }, [app, item, lang]);
  return out && out.id === item?.id ? out.found : null;
}

/** 누른 말의 뜻 하나. of: 자세히를 열 수 있는 것(사전의 뜻에는 없다) */
export type WordHere = { lemma: string; read?: string; ko: string; of: Item | LibEntry | null };
type Line = { lang: Lang; text: string };

/**
 * 복습도 하루도 아닌 문장(예문 보관함)에서 누른 말. 만난 것이 먼저, 그다음 자료실, 영어는 사전까지.
 * 영어는 읽기와 같은 찾기(여러 단어 표현과 어형)를 쓰고, 중국어는 그 조각과 글자와 읽기가 같은 것만이다
 */
export async function findWords(app: App, { lang, text }: Line, piece: Piece, spans: Sentence['spans']): Promise<{ words: WordHere[]; ranges: Range[] }> {
  const here: Range[] = [[piece.from, piece.to]];
  if (lang === 'en') {
    const { senses } = await app.findSenses({ id: '', lang, lines: [{ id: '', text, spans: [] }] } as unknown as Pack, 0, piece.from);
    return { words: senses.map((x) => ({ lemma: x.lemma, ko: x.ko, of: x.item ?? x.entry ?? null })), ranges: senses[0]?.r ?? here };
  }
  const items = itemsOf(app.get().snapshot);
  const at = spans.filter((sp) => items.has(sp.item) && sp.r.some(([a, b]) => a < piece.to && piece.from < b));
  const fits = (x: { read?: string }) => !piece.read || !x.read || bare(x.read) === bare(piece.read);
  const same = [...items.values()].filter((it) => itemLang(it) === lang && it.lemma === piece.text && fits(it));
  const rows = (await app.library.lookup(lang, [libKey(lang, piece.text)]).catch(() => [])).filter((e) => fits(e) && !items.has(e.id));
  const mine = [...new Map([...at.map((sp) => items.get(sp.item)!), ...same].map((it) => [it.id, it])).values()];
  const words = [...mine, ...rows].map((of): WordHere => ({ lemma: of.lemma, ...(of.read && { read: of.read }), ko: of.ko, of }));
  // 뜻이 같은 것은 하나만
  return { words: words.filter((w, i) => words.findIndex((x) => x.lemma === w.lemma && tokens(x.ko).some((t) => tokens(w.ko).includes(t))) === i), ranges: at[0]?.r ?? here };
}

/** 그 쪽지. 뜻이 하나면 쓰임까지, 여럿이면 뜻마다 한 줄이고 누르면 그 뜻의 자세히 */
export function WordSlip({ words, lang, onClose }: { words: WordHere[]; lang: Lang; onClose: () => void }) {
  const app = useApp();
  const announce = useAnnounce();
  const { snapshot } = useAppState();
  const [more, setMore] = useState<Item | LibEntry | null>(null);
  const head = words[0];
  const one = words.length === 1 ? head!.of : null;
  const found = useFound(one, lang);
  if (one && !found) return null;
  const row = more && 'ex' in more ? more : null;
  const add = (of: Item | LibEntry) => { if (app.outside((s, c) => ('ex' in of ? takeEntry(s, of, c) : addToReview(s, [of.id], c)))) announce('내일부터 복습'); };
  return (
    <>
      <Slip
        label={`${head?.lemma ?? '단어'} 뜻`} onClose={onClose} isKept={more !== null} head={<SlipWord word={head?.lemma ?? '뜻 없음'} read={head?.read} lang={head ? lang : 'ko' as Lang} />}
        rects={(box) => [...box.querySelectorAll('.word[data-state="open"]')].map((el) => el.getBoundingClientRect())}
      >
        {words.length === 1 ? (
          <div className="slip-mean">
            <p className="gloss-ko" data-learn>{head!.ko}</p>
            {one && !snapshot.cards.some((k) => k.itemId === one.id) && <Button label="복습에 넣기" size="sm" variant="ghost" onClick={() => add(one)} />}
          </div>
        ) : (
          <ul>{words.map((w) => {
            const hint = hintOf(w.of ?? undefined);
            return <li key={`${w.lemma}:${w.ko}`}><button type="button" className="sense" disabled={!w.of} onClick={() => setMore(w.of)}><b data-learn>{w.ko}</b>{w.lemma !== head!.lemma && <span lang={langTag(lang)} data-learn>{w.lemma}</span>}{hint && <em lang={langTag(lang)} data-learn>{hint}</em>}</button></li>;
          })}</ul>
        )}
        {one && found && <SlipUses item={one} lang={lang} found={found} onMore={() => setMore(one)} />}
      </Slip>
      <ItemSheet itemId={more?.id ?? null} entry={row} onClose={() => setMore(null)} />
    </>
  );
}

type Props = {
  opened: Opened; lang: Lang; note?: (item: Item) => string | null;
  /** 방금 연 것을 되돌림. 되돌릴 수 있는 것이 있을 때만 [취소]가 보인다 */
  undo?: { dir: Dir; run: (itemIds: string[]) => void };
  onClose: () => void;
};

/** 대화의 줄과 복습의 답에서 누른 말 */
export function Gloss({ opened, lang, note, undo, onClose }: Props) {
  const app = useApp();
  const announce = useAnnounce();
  const { day, snapshot } = useAppState();
  const undoable = useMemo(() => (undo && day ? opened.entries.filter((e) => e.candidate && app.canMove({ type: 'undo', itemId: e.item.id, dir: undo.dir })).map((e) => e.item.id) : []), [app, day, opened, undo?.dir]);
  const [isMore, setMore] = useState(false);
  const [head, ...rest] = opened.entries;
  const found = useFound(head?.item ?? null, lang);
  if (!head || !found) return null;
  const { item } = head;
  const when = head.candidate ? note?.(item) : null;
  const isMine = snapshot.cards.some((k) => k.itemId === item.id);
  return (
    <>
      <Slip
        key={`${opened.itemId}:${opened.pos}`} label={`${item.lemma} 뜻`} onClose={onClose} isKept={isMore} head={<SlipWord word={item.lemma} read={item.read} lang={lang} />}
        rects={(box) => [...box.querySelectorAll('.word[data-state="open"]')].map((el) => el.getBoundingClientRect())}
      >
        <div className="slip-mean">
          <p className="gloss-ko" data-learn>{item.ko}</p>
          {when && <span className="gloss-when">{when}</span>}
          {undoable.length > 0 && <Button label="취소" aria-label={`${item.lemma} 복습 취소`} size="sm" variant="ghost" onClick={(e) => { const paper = (e.currentTarget as HTMLElement).closest<HTMLElement>('.slip'); undo!.run(undoable); announce('취소'); paper?.focus({ preventScroll: true }); }} />}
          {!undo && !isMine && !item.name && <Button label="복습에 넣기" size="sm" variant="ghost" onClick={() => { app.outside((s, c) => addToReview(s, [item.id], c)); announce('내일부터 복습'); }} />}
        </div>
        {rest.length > 0 && (
          <ul className="gloss-parts" data-learn>
            {rest.map(({ item: it }) => <li key={it.id}><span lang={langTag(lang)}>{it.lemma}</span> {it.ko}</li>)}
          </ul>
        )}
        {!item.name && <SlipUses item={item} lang={lang} found={found} onMore={() => setMore(true)} />}
      </Slip>
      <ItemSheet itemId={isMore ? item.id : null} onClose={() => setMore(false)} />
    </>
  );
}
