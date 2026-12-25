// 복습 화면 하나. 하루의 복습과 표현장의 연습이 함께 쓴다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { Card, Item, ReviewScreen, ReviewTarget, Sentence } from '../../engine/index.ts';
import { statusOf } from '../../engine/index.ts';
import { dayText, farText, langName, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { DueRow, type DueNote } from '../parts/Due.tsx';
import { Frame, Progress, Title, TopBar } from '../parts/Frame.tsx';
import { Gloss, nextNote, openPiece, type Opened } from '../parts/Gloss.tsx';
import type { Mark } from '../parts/pieces.ts';
import { Results } from '../parts/Results.tsx';
import { Slow } from '../parts/Turns.tsx';
import { Wave } from '../parts/Wave.tsx';
import { AiMark } from '../parts/Attrs.tsx';
import { Words } from '../parts/Words.tsx';
import { sound, soundTrouble, useSound, type SoundState } from '../sound.ts';
import { FixButton } from '../sheets/FixSheet.tsx';

export type Timing = { revealMs: number; plays: number };
export type Produced = 'missed' | 'partly' | 'known' | 'other';

type Props = {
  screen: ReviewScreen;
  index: number;
  total: number;
  today: number;
  mode: 'day' | 'practice';
  items: Record<string, Item>;
  /** 뜻을 연 표현이 언제 나오는지 보여 줄 카드. 연습에서는 뜻을 열어도 기록하지 않는다 */
  cards?: Record<string, Card>;
  /** AI가 쓴 예문 */
  isAi?: boolean;
  onRecognise: (missed: string[], replayed: boolean, t: Timing) => void;
  onProduce: (result: Produced, t: Timing) => void;
  onLookup?: (itemId: string, pos: number) => void;
  /** 방금 연 뜻을 되돌림 */
  onUndo?: (itemIds: string[]) => void;
  onFlag: () => void;
  onMore: (itemId: string) => void;
  onLeave: () => void;
};

export function Review(props: Props) {
  const { screen, index, total, mode, onLeave } = props;
  const [isOpen, setOpen] = useState(false);
  const top = (
    <TopBar leave={{ label: mode === 'day' ? '홈으로' : '연습 그만', onPress: onLeave }} end={<span className="count">{index + 1} / {total}</span>}>
      <Progress index={index} total={total} label={mode === 'day' ? '복습' : '연습'} />
    </TopBar>
  );
  const Side = screen.dir === 'produce' ? Produce : Recognise;
  return <Side {...props} top={top} isOpen={isOpen} open={() => setOpen(true)} />;
}

type SideProps = Props & { top: React.ReactNode; isOpen: boolean; open: () => void };

/** 앞면을 본 시간과 들은 횟수 */
function useTiming(isOpen: boolean) {
  const [from] = useState(() => performance.now());
  const [revealMs, setRevealMs] = useState(0);
  useEffect(() => { if (isOpen) setRevealMs(Math.round(performance.now() - from)); }, [isOpen, from]);
  return revealMs;
}

function Recognise({ screen, today, mode, items, cards, isAi, onRecognise, onLookup, onUndo, onFlag, onMore, top, isOpen, open }: SideProps) {
  const { sentence, targets, dir } = screen;
  const key = `review:${screen.id}`;
  const heard = useSound(key);
  const announce = useAnnounce();
  const revealMs = useTiming(isOpen);
  const [plays, setPlays] = useState(dir === 'listen' ? 1 : 0);
  // 앞에서 한 번 끝까지 들은 후 다시 들었으면 '알았음'이 '겨우'가 된다. 소리가 나지 않아 다시 누른 것은 세지 않는다.
  const [replayed, setReplayed] = useState(false);
  const [missed, setMissed] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<Opened | null>(null);
  const trouble = soundTrouble(heard, langName(sentence.lang));

  const play = () => {
    if (!isOpen && heard.heard > 0) setReplayed(true);
    setPlays((n) => n + 1);
    sound.play(key, sentence.text, sentence.lang);
  };
  // 답을 열기 전의 느리게는 다시 들은 것과 같다. 소리가 나지 않던 기기에서 눌러 본 것은 세지 않는다.
  const playSlow = () => {
    if (!isOpen && (heard.heard > 0 || !trouble)) setReplayed(true);
    setPlays((n) => n + 1);
    sound.slow(key, sentence.text, sentence.lang);
  };
  const noteOf = (t: ReviewTarget) => dueNote(t, missed.has(t.item.id) ? 'missed' : replayed ? 'partly' : 'known', today, mode);
  const toggle = (t: ReviewTarget) => {
    const next = new Set(missed);
    const now = !next.delete(t.item.id);
    if (now) next.add(t.item.id);
    setMissed(next);
    const note = dueNote(t, now ? 'missed' : replayed ? 'partly' : 'known', today, mode);
    announce(`${now ? '몰랐음' : '알았음'} ${t.item.lemma} ${note.label} ${note.day ?? ''}`);
  };
  const marks = useMemo<Mark[]>(() => {
    const own = targets.flatMap((t) => sentence.spans.filter((sp) => sp.item === t.item.id).map((sp): Mark => ({
      key: `${t.item.id}:${sp.r[0]![0]}`, ranges: sp.r, state: missed.has(t.item.id) ? 'missed' : 'due',
    })));
    return opened ? [{ ...opened.mark, ranges: opened.mark.ranges }, ...own] : own;
  }, [sentence, targets, missed, opened]);
  const targetOf = (markKey: string | undefined) => targets.find((t) => markKey?.startsWith(`${t.item.id}:`));

  if (!isOpen) return <Front step={`${screen.id}:front`} top={top} sentence={sentence} marks={marks} dir={dir === 'read' ? 'read' : 'listen'} heard={heard} onPlay={play} onSlow={playSlow} onOpen={open} />;

  return (
    <Frame
      step={`${screen.id}:back`} top={top}
      foot={<Button label="다음" size="lg" variant="primary" width="100%" onClick={() => onRecognise([...missed], replayed, { revealMs, plays })} />}
    >
      <Title isHidden>답</Title>
      <div className="answer">
        <Words
          sentence={sentence} marks={marks} hasRead={sentence.read !== undefined}
          press={({ mark, pieces }) => {
            const t = targetOf(mark?.key);
            const name = pieces.map((p) => p.text).join('');
            if (t) return { label: `${name} ${t.item.ko}`, pressed: missed.has(t.item.id), onPress: () => { setOpened(null); toggle(t); } };
            const found = openPiece(sentence, pieces[0]!, items);
            if (!found) return null;
            const isShown = opened?.itemId === found.itemId && opened.pos === found.pos;
            return {
              label: `${name} 뜻`, expanded: isShown,
              onPress: () => {
                setOpened(isShown ? null : found);
                if (!isShown && !targets.some((x) => x.item.id === found.itemId)) onLookup?.(found.itemId, found.pos);
              },
            };
          }}
        />
        <div className="answer-ko">
          <div className="ko-row">
            <p className="ko"><span data-learn>{sentence.ko}</span>{isAi && <AiMark />}</p>
            <FixButton target={{ ref: sentence.ref, itemIds: [...(opened ? [opened.itemId] : []), ...targets.map((t) => t.item.id)] }} />
          </div>
          {opened && <Gloss opened={opened} lang={sentence.lang} note={cards && ((item) => nextNote(item, dir === 'read' ? 'read' : 'listen', cards, today))} undo={onUndo && { dir, run: onUndo }} />}
        </div>
      </div>
      <div className="pick">
        <div className="pick-head">
          <h2 className="label">{targets.length ? '몰랐던 표현' : ''}</h2>
          <FlagButton onFlag={onFlag} />
          <Slow onPlay={playSlow} />
          <IconButton label="문장 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={play} />
        </div>
        {trouble && <p className="note" role="status">{trouble}</p>}
        <ul className="due-list" data-dense={targets.length > 4 || undefined}>
          {targets.map((t) => (
            <DueRow key={t.item.id} item={t.item} lang={sentence.lang} note={noteOf(t)} isMissed={missed.has(t.item.id)} onToggle={() => toggle(t)} onMore={() => onMore(t.item.id)} />
          ))}
        </ul>
      </div>
    </Frame>
  );
}

type FrontProps = { step: string; top: React.ReactNode; sentence: Sentence; marks: Mark[]; dir: 'listen' | 'read'; heard: SoundState; onPlay: () => void; onSlow: () => void; onOpen: () => void };

/** 앞면: 글자나 소리만 주고 뜻을 떠올리게 한다. 단어 확인도 이것을 쓴다 */
export function Front({ step, top, sentence, marks, dir, heard, onPlay, onSlow, onOpen }: FrontProps) {
  const canRead = dir === 'read' || heard.end === 'no-voice' || heard.end === 'unsupported';
  const trouble = soundTrouble(heard, langName(sentence.lang));
  return (
    <Frame step={step} top={top} foot={<Button label="답 보기" size="lg" variant="primary" width="100%" onClick={onOpen} />}>
      <Title>{canRead ? '글자만 보고 뜻 떠올리기' : '소리만 듣고 뜻 떠올리기'}</Title>
      <div className="hero">
        {canRead
          ? <Words sentence={sentence} hasRead={false} marks={dir === 'read' ? marks : []} />
          : <Wave text={sentence.text} lang={sentence.lang} now={heard} />}
      </div>
      {dir === 'listen' && (
        <div className="hero-act">
          <div className="round-pair">
            <button type="button" className="round" onClick={onPlay} aria-label="다시 듣기"><Icon name="replay" size={30} /></button>
            <button type="button" className="round" onClick={onSlow} aria-label="느리게"><b aria-hidden="true">0.75×</b></button>
            <span className="round-label" aria-hidden="true">다시 듣기</span>
            <span className="round-label" aria-hidden="true">느리게</span>
          </div>
          <div className="recorder-more">{trouble && <p className="note" role="status">{trouble}</p>}</div>
        </div>
      )}
    </Frame>
  );
}

/** 단어의 힌트: 첫 글자. 한 글자이면 읽기의 첫 글자 */
const firstOf = ({ lemma, read = '' }: Item): string => { const all = [...lemma]; return all.length > 1 ? `${all[0]}${'＿'.repeat(all.length - 1)}` : `${read[0] ?? ''}…`; };

function Produce({ screen, today, mode, isAi, onProduce, onFlag, onMore, top, isOpen, open }: SideProps) {
  const { sentence, targets, cue, hinted } = screen;
  const key = `review:${screen.id}`;
  const heard = useSound(key);
  const revealMs = useTiming(isOpen);
  const [plays, setPlays] = useState(0);
  const target = targets[0];
  const trouble = soundTrouble(heard, langName(sentence.lang));
  const play = () => {
    setPlays((n) => n + 1);
    sound.play(key, sentence.text, sentence.lang);
  };
  const playSlow = () => {
    setPlays((n) => n + 1);
    sound.slow(key, sentence.text, sentence.lang);
  };
  const reveal = () => {
    play();
    open();
  };
  const give = (result: Produced) => () => onProduce(result, { revealMs, plays });
  const when = (grade: Exclude<Produced, 'other'>) => {
    if (!target) return undefined;
    const note = dueNote(target, grade, today, mode);
    return note.tone !== 'quiet' && note.day ? dayText(dayOf(target, grade) ?? today, today) : note.label;
  };
  const otherwise = mode === 'day' || (target && statusOf(target.card, today) === 'due') ? '내일' : target?.card.status === 'active' ? '기한 그대로' : '기록만';
  /** 자료실의 단어: 상황 문구가 없어 예문의 번역을 보고 말한다. 판정하는 것은 그 단어이므로 어느 단어인지 앞면에서 알린다 */
  const isWord = target?.item.by === 'library';
  const isFirst = isWord && target.card.reps === 0;
  const marks: Mark[] = target ? sentence.spans.filter((sp) => sp.item === target.item.id).map((sp) => ({ key: target.item.id, ranges: sp.r, state: 'key' })) : [];
  return (
    <Frame
      step={screen.id} isOpen={isOpen} top={top}
      foot={!isOpen ? <Button label="답 보기" size="lg" variant="primary" width="100%" onClick={reveal} />
        : target ? (
          <Results
            list={[{ label: '몰랐음', when: when('missed'), onPress: give('missed') }, { label: '겨우', when: when('partly'), onPress: give('partly') }, { label: '알았음', when: when('known'), onPress: give('known') }]}
            extra={{ label: '다른 말로 함', when: otherwise, onPress: give('other') }}
          />
        ) : <Button label="다음" size="lg" variant="primary" width="100%" onClick={give('known')} />}
    >
      {isFirst && <p className="note first-say"><b>처음 말하기</b> 듣기로 익힌 단어</p>}
      <Title className="cue"><span data-learn>{cue}</span></Title>
      {(hinted || isWord) && target && (
        <p className="hint">
          <span className="hint-tag">{isWord ? '단어' : '힌트'}</span> <span data-learn>{target.item.ko}</span>
          {isWord && hinted && <> <span className="hint-tag">힌트</span> <span lang={langTag(sentence.lang)} data-learn>{firstOf(target.item)}</span></>}
        </p>
      )}
      <SpokenAnswer isOpen={isOpen} prompt={isWord ? `${langName(sentence.lang)}로 소리 내어 말하기` : undefined}>
        <div className="card-top">
          <Words sentence={sentence} marks={marks} hasRead={sentence.read !== undefined} />
          <IconButton label="문장 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={play} />
        </div>
        <div className="card-ko"><p className="ko ko-soft">{cue !== sentence.ko && <span data-learn>{sentence.ko}</span>}{isAi && <AiMark />}</p><Slow onPlay={playSlow} /></div>
      </SpokenAnswer>
      {isOpen && (
        <div className="card-acts">
          {target && <Button label="표현 자세히" variant="ghost" size="sm" onClick={() => onMore(target.item.id)} />}
          <FixButton target={{ ref: sentence.ref, itemIds: targets.map((t) => t.item.id) }} />
          <FlagButton onFlag={onFlag} />
          {trouble && <p className="note" role="status">{trouble}</p>}
        </div>
      )}
    </Frame>
  );
}

/** 제외한 문장은 다시 나오지 않는다. 문장이 하나뿐인 표현은 복습에서 빠지므로 한 번 확인한다. 되돌리는 곳은 자세히다 */
function FlagButton({ onFlag }: { onFlag: () => void }) {
  const [isAsking, setAsking] = useState(false);
  return (
    <>
      <Button label="문장 제외" variant="ghost" size="sm" onClick={() => setAsking(true)} />
      <AlertDialog
        isOpen={isAsking} onOpenChange={(open) => { setAsking(open); }} title="문장 제외" description="이번 판정은 기록 안 함 · 자세히에서 되돌리기"
        actionLabel="제외" cancelLabel="취소" onAction={() => { setAsking(false); onFlag(); }}
      />
    </>
  );
}

/** 말하기의 답. 답의 자리를 처음부터 비워 두어 열 때 화면이 움직이지 않는다 */
export function SpokenAnswer({ isOpen, prompt = '소리 내어 말하기', children }: { isOpen: boolean; prompt?: string; children: React.ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  // 누른 단추가 사라지므로 초점을 답으로 옮긴다. 큰 글자에서는 답이 화면 아래에 있을 수 있어 보이는 곳까지 올린다.
  useEffect(() => {
    if (!isOpen || !card.current) return;
    answer.current?.focus({ preventScroll: true });
    const room = card.current.closest('.frame-main')!.clientHeight;
    void card.current.scrollIntoView({ block: card.current.offsetHeight > room ? 'start' : 'nearest' });
  }, [isOpen]);
  return (
    <div className="spoken" data-open={isOpen || undefined} ref={card}>
      <div className="spoken-answer" ref={answer} tabIndex={-1} inert={!isOpen} aria-hidden={!isOpen}>{children}</div>
      {!isOpen && <p className="spoken-wait"><Icon name="mic" size={24} />{prompt}</p>}
    </div>
  );
}

function dayOf(t: ReviewTarget, grade: Exclude<Produced, 'other'>): number | null {
  return grade === 'missed' ? t.ifMissed : grade === 'partly' ? t.ifPartly : t.ifKnown;
}

/** 판정에 따른 다음 날짜. 연습에서는 기한이 된 표현만 오늘 복습으로 기록된다 */
export function dueNote(t: ReviewTarget, grade: Exclude<Produced, 'other'>, today: number, mode: 'day' | 'practice'): DueNote {
  const day = dayOf(t, grade);
  // '몰랐음'이 이어지면 날짜 없이 쉬어 간다(5.9)
  if (grade === 'missed' && t.heldIfMissed) return { label: '보류', day: null, tone: 'missed' };
  if (day === null) return { label: t.card.evidenceAt.length ? '대기' : '복습 밖', day: null, tone: grade === 'missed' ? 'missed' : 'quiet' };
  if (grade === 'missed') return { label: '내일 다시', day: farText(day, today), tone: 'missed' };
  if (mode === 'day') return { label: '다음 기한', day: farText(day, today), tone: 'plain' };
  return statusOf(t.card, today) === 'due' ? { label: '오늘 복습', day: farText(day, today), tone: 'plain' } : { label: '기한 그대로', day: farText(day, today), tone: 'quiet' };
}
