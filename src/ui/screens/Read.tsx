// 읽기: 글 전체를 시간을 재며 읽고, 막힌 곳을 누르면 그 줄을 가리지 않는 쪽지에 뜻이 나온다. 끊어 읽기도 같은 쪽지를 쓴다.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { DayState, Item, Lookup, Pack, Range, ReadStep, Sense } from '../../engine/index.ts';
import { canTakeBack, cardKey, wordsOf } from '../../engine/index.ts';
import { type DayMove, useApp, useAppState } from '../app.ts';
import { langName, langTag, num, titleTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { nextNote } from '../parts/Gloss.tsx';
import { PlayIcon, Slow, SoundNote } from '../parts/Turns.tsx';
import { lastRead, type LineMark, type Look, markedPieces, savedPlace, savePlace } from '../reading.ts';
import { OtherButton } from '../sheets/OtherSheet.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { StepTop } from './StepTop.tsx';

type Send = (e: DayMove) => DayState | null;

// ── 글과 뜻 쪽지 ─────────────────────────────────────

/** 문단이나 덩어리 하나: 줄의 토막들 */
type Row = { key: string; className?: string; /** 아직 열지 않은 덩어리 */ isWaiting?: boolean; para?: number; parts: { line: number; from: number; to: number }[] };
type Opened = { line: number; at: number; r: Range[]; look: Lookup | null };

const GAP = 10;
/** 손가락이 글자를 살짝 비껴도 그 단어로 본다(px) */
const NEAR = 16;

/** 쪽지를 마지막으로 누른 자리와 때 */
let slipTap = { x: 0, y: 0, at: -Infinity };
const SECOND_MS = 500;
/** 쪽지의 단추를 두 번 누르면 쪽지는 첫 번째에 닫히고 두 번째는 그 뒤에 있던 것에 닿는다. 같은 자리를 바로 다시 누른 것은 받지 않는다 */
const isSecondTap = (e: MouseEvent): boolean => performance.now() - slipTap.at < SECOND_MS && Math.hypot(e.clientX - slipTap.x, e.clientY - slipTap.y) < NEAR;

/** 줄의 글자 위치 → 화면의 범위. 줄은 여러 토막으로 그려져 있을 수 있다 */
function rangeIn(box: HTMLElement, line: number, [from, to]: Range): globalThis.Range | null {
  const range = document.createRange();
  let isSet = false;
  for (const part of box.querySelectorAll<HTMLElement>(`[data-line="${line}"]`)) {
    let at = Number(part.dataset.from);
    const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode as Text;
      const end = at + node.length;
      if (!isSet && from < end && from >= at) { range.setStart(node, from - at); isSet = true; }
      if (isSet && to <= end && to > at) { range.setEnd(node, to - at); return range; }
      at = end;
    }
  }
  return null;
}
const rectsOf = (box: HTMLElement, line: number, r: Range[]) => r.flatMap((x) => [...(rangeIn(box, line, x)?.getClientRects() ?? [])]).filter((q) => q.width > 0);

/** 누른 자리에 있는 단어. 글자가 없는 곳이면 null */
function wordAt(box: HTMLElement, pack: Pack, x: number, y: number): { line: number; r: Range } | null {
  const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => globalThis.Range | null };
  const pos = doc.caretPositionFromPoint?.(x, y);
  const old = pos ? null : doc.caretRangeFromPoint?.(x, y);
  const [node, offset] = pos ? [pos.offsetNode, pos.offset] : [old?.startContainer, old?.startOffset ?? 0];
  const part = node && (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-line]');
  if (!node || !part || !box.contains(part)) return null;
  const head = document.createRange();
  head.setStart(part, 0);
  head.setEnd(node, offset);
  const line = Number(part.dataset.line);
  const at = Number(part.dataset.from) + head.toString().length;
  // 글자의 오른쪽 반을 누르면 자리는 그 글자의 다음이다
  const word = wordsOf(pack.lines[line]!.text).find((t) => at >= t.at && at <= t.end);
  if (!word) return null;
  const r: Range = [word.at, word.end];
  const isNear = rectsOf(box, line, [r]).some((q) => x >= q.left - NEAR && x <= q.right + NEAR && y >= q.top - NEAR && y <= q.bottom + NEAR);
  return isNear ? { line, r } : null;
}

type PassageProps = { day: DayState; pack: Pack; rows: Row[]; send: Send; children?: ReactNode; /** 쪽지가 열리고 닫힘: 열려 있는 동안은 읽은 시간이 아니다 */ onLook?: (isOpen: boolean) => void };

function Passage({ day, pack, rows, send, children, onLook }: PassageProps) {
  const app = useApp();
  const { snapshot } = useAppState();
  const box = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const announce = useAnnounce();
  const turn = useRef(0);
  /** 방금 누른 뜻을 엔진이 받지 않았다 */
  const [isRefused, setRefused] = useState(false);
  const close = useCallback(() => { turn.current++; setOpened(null); setRefused(false); }, []);
  const isOpened = opened !== null;
  useEffect(() => { onLook?.(isOpened); }, [isOpened, onLook]);
  // 글의 바깥(여백, 제목)을 눌러도 닫힌다.
  useEffect(() => {
    if (!isOpened) return;
    // 누른 단추가 이미 화면에서 사라졌을 수 있어 지나온 길로 본다.
    const onOut = (e: Event) => { if (!e.composedPath().includes(box.current!)) close(); };
    document.addEventListener('click', onOut);
    return () => document.removeEventListener('click', onOut);
  }, [isOpened, close]);

  // 전에 찾아봤지만 복습에 오지 못한 것도 '전에 찾아본 말'이다.
  const lost = useMemo(() => new Set(snapshot.marks.filter((m) => m.lost?.length).map((m) => m.itemId)), [snapshot.marks]);
  /** 오늘 넣어 오늘의 글이 된 글의 말은 카드가 하루에 실려 있지 않다. 그것은 저장된 카드로 본다 */
  const cards = useMemo(() => {
    const out = new Set(day.elsewhere);
    return out.size ? { ...Object.fromEntries(snapshot.cards.filter((c) => out.has(cardKey(c))).map((c) => [cardKey(c), c])), ...day.cards } : day.cards;
  }, [day.elsewhere, day.cards, snapshot.cards]);
  const { items } = snapshot;
  const marks = useMemo(() => {
    // 넣을 때 찾았고 아직 누르지 않은 표현은 글에 걸린 자리뿐이다: 저장된 항목이 없다(글은 항목을 들지 않는다)
    const kinds = new Map(items.map((it) => [it.id, it.kind]));
    const lookOf = (id: string): Look | null => {
      const card = cards[cardKey({ itemId: id, dir: 'read' })];
      if (day.acts?.some((a) => a.key === cardKey({ itemId: id, dir: 'read' }) && a.ref.startsWith(`${pack.id}/`)) || card?.srcRef?.startsWith(`${pack.id}/`)) return 'picked';
      return card || lost.has(id) ? 'met' : (kinds.get(id) ?? 'expr') === 'expr' ? 'found' : null;
    };
    const unknown = day.progress[pack.id]?.unknown ?? [];
    return pack.lines.map((line): LineMark[] => [
      ...line.spans.flatMap((sp): LineMark[] => { const look = lookOf(sp.item); return look ? [{ key: sp.item, r: sp.r, look }] : []; }),
      ...unknown.filter((u) => u.line === line.id).map((u): LineMark => ({ key: `?${u.r[0]}`, r: [u.r], look: 'unknown' })),
    ]);
  }, [pack, day.acts, cards, day.progress, lost, items]);

  const open = async (line: number, r: Range) => {
    if (opened && opened.line === line && opened.r.some(([a, b]) => a <= r[0] && r[1] <= b)) return close();
    const mine = ++turn.current;
    setRefused(false);
    // 누른 단어는 먼저 칠하고, 뜻을 찾은 후에 쪽지를 연다. 쪽지의 크기가 열린 후에 바뀌지 않는다.
    setOpened({ line, at: r[0], r: [r], look: null });
    // 선택하지 않고 닫아도 찾아본 것이다.
    send({ type: 'open', line, word: r });
    const look = await app.findSenses(pack, line, r[0]);
    if (mine === turn.current) setOpened({ line, at: r[0], r: look.senses[0]?.r ?? [r], look });
  };
  const onTap = (e: MouseEvent) => {
    const target = e.target as Element;
    if (target.closest('.slip')) slipTap = { x: e.clientX, y: e.clientY, at: performance.now() };
    if (target.closest('.slip, button') || isSecondTap(e)) return;
    const word = wordAt(box.current!, pack, e.clientX, e.clientY);
    if (word) void open(word.line, word.r);
    else close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
    const mark = (e.target as Element).closest<HTMLElement>('[data-mark]');
    if (!mark || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    const line = Number(mark.closest<HTMLElement>('[data-line]')!.dataset.line);
    const word = wordsOf(pack.lines[line]!.text).find((t) => t.end > Number(mark.dataset.mark));
    if (word) void open(line, [word.at, word.end]);
  };
  /** 엔진이 받았을 때만 기록되었다고 말하고 닫는다. 받지 않으면 하루가 그대로 돌아온다 */
  const put = (e: DayMove, said: string) => {
    const before = app.get().day;
    if (send(e) === before) {
      setRefused(true);
      return announce('기록 안 됨');
    }
    announce(said);
    close();
  };
  const pick = (sense: Sense, rank: number) => put({ type: 'pick', line: opened!.line, sense, rank }, `${sense.lemma} ${sense.ko} 내일부터 복습`);
  const undo = (word: Range) => put({ type: 'unpick', line: opened!.line, word }, '취소');
  const write = (r: Range, ko: string) => put({ type: 'gloss', line: opened!.line, r, lemma: '', ko }, ko ? `${ko} 내일부터 복습` : '표시');

  return (
    <div className="passage" ref={box} onClick={onTap} onKeyDown={onKey}>
      {rows.map((row) => (
        <p key={row.key} className={row.className} lang={langTag(pack.lang)} data-para={row.para} aria-hidden={row.isWaiting || undefined} data-learn>
          {row.parts.map(({ line, from, to }, i) => (
            <span key={`${line}:${from}`} data-line={line} data-from={from}>
              {markedPieces(pack.lines[line]!.text, marks[line]!, opened?.line === line ? opened.r : [], from, to).map((p) => (
                <span
                  key={p.from} className={p.look || p.isOpen ? 'mark' : undefined} data-look={p.look} data-open={p.isOpen || undefined}
                  {...(p.look && { 'data-mark': p.from, role: 'button', tabIndex: 0 })}
                >
                  {p.text}
                </span>
              ))}
              {i < row.parts.length - 1 && ' '}
            </span>
          ))}
        </p>
      ))}
      {children}
      {opened?.look && (
        <Slip
          key={`${opened.line}:${opened.at}`} box={box} line={opened.line} r={opened.r} word={wordRange(pack, opened)} look={opened.look} chosen={chosenAt(day, pack, opened)} isRefused={isRefused}
          noteOf={(s) => senseNote(s, day, cards, items)} onPick={pick} onUndo={undo} onWrite={write} onClose={close}
        />
      )}
    </div>
  );
}

const wordRange = (pack: Pack, { line, at }: Opened): Range => {
  const word = wordsOf(pack.lines[line]!.text).find((t) => at >= t.at && at < t.end)!;
  return [word.at, word.end];
};

type Chosen = { ids: Set<string>; undo: '선택 취소' | '표시 취소' | null };

/** 이 자리에서 선택한 뜻과 표시. 무엇이 이 자리의 선택인지는 엔진의 규칙(canTakeBack)을 항목마다 묻는다 */
function chosenAt(day: DayState, pack: Pack, opened: Opened): Chosen {
  const line = pack.lines[opened.line]!;
  const word = wordRange(pack, opened);
  const isHere = (spans: typeof line.spans) => canTakeBack(day, { ...pack, lines: pack.lines.with(opened.line, { ...line, spans }) }, opened.line, word);
  const ids = new Set(line.spans.filter((sp) => isHere([sp])).map((sp) => sp.item));
  const isMarked = (day.progress[pack.id]?.unknown ?? []).some((u) => u.line === line.id && u.r[0] === word[0]);
  return { ids, undo: ids.size ? '선택 취소' : isMarked ? '표시 취소' : null };
}

/** 이미 복습에 있는 뜻이면 다음에 나오는 때, 사전의 뜻이면 '사전' */
function senseNote(sense: Sense, day: DayState, cards: DayState['cards'], items: Item[]): string | null {
  const id = sense.itemId ?? sense.entry?.id ?? sense.newId;
  const item = id ? day.items[id] ?? items.find((it) => it.id === id) : undefined;
  const when = item && nextNote(item, 'read', cards, day.day);
  return when || (sense.from === 'dict' || sense.from === 'dict-base' ? '사전' : null);
}

type SlipProps = {
  box: React.RefObject<HTMLDivElement | null>; line: number; r: Range[]; word: Range; look: Lookup; chosen: Chosen; isRefused: boolean;
  noteOf: (sense: Sense) => string | null; onPick: (sense: Sense, rank: number) => void; onUndo: (word: Range) => void; onWrite: (r: Range, ko: string) => void; onClose: () => void;
};

/** 뜻 쪽지: 누른 줄의 아래에, 자리가 없으면 위에 놓는다. 어느 쪽이든 그 줄은 가리지 않고 글은 움직이지 않는다 */
function Slip({ box, line, r, word, look, chosen, isRefused, noteOf, onPick, onUndo, onWrite, onClose }: SlipProps) {
  const slip = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ isAbove: boolean; y: number; room: number } | null>(null);
  const [isAll, setAll] = useState(false);
  const [isWriting, setWriting] = useState(false);
  const [ko, setKo] = useState('');
  useLayoutEffect(() => {
    const art = box.current!;
    const rects = rectsOf(art, line, r);
    if (!rects.length) return;
    const around = art.closest('.frame-main')!.getBoundingClientRect();
    const own = art.getBoundingClientRect();
    const [top, bottom] = [Math.min(...rects.map((q) => q.top)), Math.max(...rects.map((q) => q.bottom))];
    const below = around.bottom - bottom - GAP * 2;
    const above = top - around.top - GAP * 2;
    const isAbove = slip.current!.offsetHeight > below && above > below;
    setPlace({ isAbove, y: isAbove ? own.bottom - top + GAP : bottom - own.top + GAP, room: Math.max(140, isAbove ? above : below) });
  }, [box, line, r]);
  // 자리가 정해져 보인 후에야 초점을 받는다. 닫으면 열기 전에 있던 곳으로 돌아간다
  const isPlaced = place !== null;
  useLayoutEffect(() => {
    if (!isPlaced) return;
    const paper = slip.current!;
    const from = document.activeElement as HTMLElement | null;
    paper.focus({ preventScroll: true });
    return () => { if (paper.contains(document.activeElement)) from?.focus({ preventScroll: true }); };
  }, [isPlaced]);

  const list = isAll ? [...look.senses, ...look.more] : look.senses;
  const head = list[0]?.lemma ?? look.word;
  const style = place ? { [place.isAbove ? 'insetBlockEnd' : 'insetBlockStart']: place.y, maxBlockSize: place.room } : { visibility: 'hidden' as const };
  return (
    <div className="slip" ref={slip} style={style} role="group" aria-label={`${look.word} 뜻`} tabIndex={-1}>
      <div className="slip-head">
        <span className="slip-word" lang="en" data-learn>{head}</span>
        <IconButton label="닫기" icon={<Icon name="close" size={18} />} variant="ghost" size="sm" onClick={onClose} />
      </div>
      {isRefused && <p className="slip-refused" role="alert">기록 안 됨</p>}
      {isWriting ? (
        <form className="slip-write" onSubmit={(e) => { e.preventDefault(); if (ko.trim()) onWrite(word, ko.trim()); }}>
          <TextInput label="뜻" isLabelHidden placeholder={`${look.word}의 뜻`} value={ko} onChange={setKo} width="100%" hasAutoFocus autoCapitalize="off" enterKeyHint="done" data-learn />
          <Button label="넣기" type="submit" variant="primary" size="md" isDisabled={!ko.trim()} />
        </form>
      ) : (
        <ul>
          {list.map((sense, i) => {
            const note = noteOf(sense);
            const isChosen = chosen.ids.has(sense.itemId ?? sense.entry?.id ?? '');
            return (
              <li key={`${sense.lemma}:${sense.ko}`}>
                <button type="button" className="sense" aria-pressed={isChosen || undefined} onClick={() => (isChosen ? onClose() : onPick(sense, i))}>
                  {isChosen && <Icon name="check" size={18} />}<b data-learn>{sense.ko}</b>{sense.lemma !== head && <span lang="en" data-learn>{sense.lemma}</span>}{note && <small>{note}</small>}
                </button>
              </li>
            );
          })}
          {!list.length && <li className="slip-none">뜻 없음</li>}
          <li className="slip-more">
            {!isAll && look.more.length > 0 ? <button type="button" className="sense" onClick={() => setAll(true)}>더 보기 {look.more.length}</button>
              : <button type="button" className="sense" onClick={() => setWriting(true)}>뜻 입력</button>}
            {chosen.undo ? <button type="button" className="sense" onClick={() => onUndo(word)}>{chosen.undo}</button>
              : !list.length && <button type="button" className="sense" onClick={() => onWrite(word, '')}>표시만</button>}
          </li>
        </ul>
      )}
    </div>
  );
}

// ── 읽기와 다시 읽기 ─────────────────────────────────

/** 읽은 시간: 화면을 떠난 동안과 쪽지가 열린 동안은 멈춘다 */
function useReadClock(from: number) {
  const run = useRef<{ ms: number; since: number | null }>({ ms: from, since: null });
  return useMemo(() => ({
    now: () => run.current.ms + (run.current.since === null ? 0 : performance.now() - run.current.since),
    go: (isOn: boolean) => {
      const { ms, since } = run.current;
      if (isOn === (since !== null)) return;
      run.current = isOn ? { ms, since: performance.now() } : { ms: ms + performance.now() - since!, since: null };
    },
  }), []);
}

type ReadProps = { day: DayState; step: Extract<ReadStep, { kind: 'read' }>; send: Send; onLeave: () => void };

export function Read({ day, step, send, onLeave }: ReadProps) {
  const { pack, again, para, words, lastWpm } = step;
  const id = `${pack.id}:${again ? `again${day.day}` : para}`;
  const [place] = useState(() => savedPlace(id));
  const clock = useReadClock(place?.ms ?? 0);
  const [isLooking, setLooking] = useState(false);
  const [minutes, setMinutes] = useState(() => Math.floor((place?.ms ?? 0) / 60_000));
  const [isOver, setOver] = useState(false);
  const isFinished = useRef(false);
  /** 글의 어디를 보고 있는지(0~1). 화면을 떠날 때는 이미 떼어 낸 뒤라 잴 수 없다 */
  const at = useRef(place?.at ?? 0);
  const page = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const main = () => page.current!.closest<HTMLElement>('.frame-main')!;

  useEffect(() => {
    const tune = () => clock.go(!isLooking && !document.hidden);
    tune();
    document.addEventListener('visibilitychange', tune);
    return () => { document.removeEventListener('visibilitychange', tune); clock.go(false); };
  }, [clock, isLooking]);

  // 읽던 곳, 또는 이어 읽을 문단에서 연다.
  useLayoutEffect(() => {
    const el = main();
    const next = page.current!.querySelector<HTMLElement>(`[data-para="${para}"]`);
    if (place) el.scrollTo(0, place.at * el.scrollHeight);
    else if (para > 1 && next) el.scrollBy(0, next.getBoundingClientRect().top - el.getBoundingClientRect().top - 12);
  }, []);

  useEffect(() => {
    const el = main();
    const draw = () => {
      const room = el.scrollHeight - el.clientHeight;
      at.current = el.scrollTop / Math.max(1, el.scrollHeight);
      if (bar.current) bar.current.style.transform = `scaleX(${room > 0 ? Math.min(1, el.scrollTop / room) : 1})`;
    };
    const keep = () => !isFinished.current && savePlace({ id, ms: Math.round(clock.now()), at: at.current });
    const tick = () => {
      setMinutes(Math.floor(clock.now() / 60_000));
      const { review, text, tryout } = day.record.secs;
      setOver(review + text + tryout + Math.max(0, Date.now() - day.lastMs) / 1000 >= day.total);
      keep();
    };
    draw();
    const timer = setInterval(tick, 5000);
    el.addEventListener('scroll', draw, { passive: true });
    document.addEventListener('visibilitychange', keep);
    return () => {
      clearInterval(timer);
      el.removeEventListener('scroll', draw);
      document.removeEventListener('visibilitychange', keep);
      keep();
    };
  }, [id, clock, day]);

  const finish = (upTo?: number) => {
    isFinished.current = true;
    savePlace(null);
    send({ type: 'read', activeMs: Math.round(clock.now()), upTo });
  };
  const paras = useMemo(() => {
    const out: Row[] = [];
    pack.lines.forEach((line, i) => {
      const n = line.para ?? 1;
      const part = { line: i, from: 0, to: line.text.length };
      if (out.at(-1)?.para === n) out.at(-1)!.parts.push(part);
      else out.push({ key: `p${n}`, para: n, className: n < para ? 'read-before' : undefined, parts: [part] });
    });
    return out;
  }, [pack, para]);
  const stopHere = () => {
    const line = main().getBoundingClientRect();
    const list = [...page.current!.querySelectorAll<HTMLElement>('[data-para]')].map((p) => ({ para: Number(p.dataset.para), bottom: p.getBoundingClientRect().bottom })).filter((p) => p.para >= para);
    finish(lastRead(list, line.top + line.height * 0.7));
  };
  const canStop = isOver && !again && !day.more && paras.length > 1;

  return (
    <Frame
      step={id} className="frame-read"
      top={
        <TopBar leave={{ label: '홈으로', onPress: onLeave }} end={<span className="count read-time" role="timer" aria-label="읽은 시간">{minutes}분</span>}>
          <span className="read-bar" aria-hidden="true"><i ref={bar} /></span>
        </TopBar>
      }
      foot={canStop && <Button label="여기까지" size="md" variant="ghost" width="100%" onClick={stopHere} />}
    >
      <div className="read" ref={page}>
        <Title className="read-title"><span lang={titleTag(pack.title)} data-learn>{pack.title}</span></Title>
        <p className="read-meta">{[again && '다시 읽기', `${num(words)}단어`, lastWpm && `지난번 분당 ${lastWpm}단어`].filter(Boolean).join(' · ')}</p>
        <OtherButton day={day} />
        <Passage day={day} pack={pack} rows={paras} send={send} onLook={setLooking} />
        <Button label="다 읽음" size="lg" variant="primary" width="100%" onClick={(e) => { if (!isSecondTap(e)) finish(); }} />
      </div>
    </Frame>
  );
}

// ── 끊어 읽기 ───────────────────────────────────────

type ChunkProps = { day: DayState; step: Extract<ReadStep, { kind: 'chunk' }>; send: Send; onLeave: () => void };

/** 긴 문장 하나를 앞에서부터 한 덩어리씩 연다. 자리는 처음부터 비워 두어 열어도 움직이지 않는다 */
export function Chunk({ day, step, send, onLeave }: ChunkProps) {
  const { pack, line, cuts, index, total } = step;
  const text = pack.lines[line]!.text;
  const [shown, setShown] = useState(1);
  const stops = [0, ...cuts, text.length];
  const size = stops.length - 1;
  const isAll = shown >= size;
  const key = `chunk:${pack.id}:${line}`;
  const now = useSound(key);
  const trouble = soundTrouble(now, langName(pack.lang));
  const last = useRef<HTMLDivElement>(null);
  useEffect(() => { void last.current?.querySelector(`.chunk:nth-child(${shown})`)?.scrollIntoView({ block: 'nearest' }); }, [shown]);
  const rows = stops.slice(1).map((to, i): Row => ({ key: `c${i}`, className: i < shown ? 'chunk' : 'chunk chunk-wait', isWaiting: i >= shown, parts: [{ line, from: stops[i]!, to: to - (text.slice(stops[i], to).length - text.slice(stops[i], to).trimEnd().length) }] }));
  return (
    <Frame
      step={key} className="frame-chunk" top={<StepTop pack={pack} name="끊어 읽기" at={[index + 1, total]} onLeave={onLeave} />}
      foot={
        <div className="foot-pair" data-slow>
          <IconButton label={now.playing ? '멈춤' : '문장 듣기'} icon={<PlayIcon isPlaying={now.playing} />} size="lg" variant="secondary" isDisabled={!isAll} onClick={() => sound.toggle(key, text, pack.lang)} />
          <Slow size="lg" isDisabled={!isAll} onPlay={() => sound.slow(key, text, pack.lang)} />
          <Button label={!isAll ? '다음 부분' : index + 1 < total ? '다음 문장' : '마침'} size="lg" variant="primary" width="100%" onClick={() => (isAll ? send({ type: 'next' }) : setShown(shown + 1))} />
        </div>
      }
    >
      <div className="chunks" ref={last}><Passage day={day} pack={pack} rows={rows} send={send} /></div>
      {trouble && <SoundNote>{trouble}</SoundNote>}
    </Frame>
  );
}
