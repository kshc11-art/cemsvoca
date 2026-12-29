// 플래시카드: 단어를 보거나 듣고 뜻을, 뜻을 보고 단어를. 뒤에는 예문과 쓰임 줄이 있다. 앞은 누르면 넘어가고, 답은 복습과 같은 자리의 단추 넷이다.
// 끝에는 몰랐던 단어를 모아 보이고, 아직 복습에 없는 것을 한 번에 넣는다.
import { type PointerEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Switch } from '@astryxdesign/core/Switch';
import type { Flash as Card, FlashState, Grade, Use } from '../../engine/index.ts';
import { flashAgain, flashEnd, flashMissed, flashNext, flashOf, groupOf, markItem, prefsOf } from '../../engine/index.ts';
import { keepAwake } from '../../device/index.ts';
import { clock, dirOf, FLASH_SOUND, frontOf, isFlash, useApp, useAppState } from '../app.ts';
import { isAiSentence } from '../attrs.ts';
import { dayText, GROUP, langName, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { recall, remember } from '../memory.ts';
import { AiMark } from '../parts/Attrs.tsx';
import { Frame, Progress, Title, TopBar } from '../parts/Frame.tsx';
import { Grades } from '../parts/Results.tsx';
import { Slow } from '../parts/Turns.tsx';
import { useLines, usePartners, Uses } from '../parts/Uses.tsx';
import { Marked } from '../parts/Words.tsx';
import { FixButton } from '../sheets/FixSheet.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { Tags } from '../sheets/TagSheet.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';

export function Flash() {
  const { practice } = useAppState();
  useEffect(() => keepAwake(), []);
  const round = practice && isFlash(practice) ? practice : null;
  // 장마다 다시 찾지 않게 판의 단어가 바뀔 때만
  const ids = round?.flash.map((x) => x.itemId).join(' ');
  usePartners(useMemo(() => round?.flash.flatMap((x) => round.items[x.itemId] ?? round.fresh[x.itemId] ?? []) ?? [], [ids]));
  if (!practice || !isFlash(practice)) return null;
  const card = flashOf(practice);
  return card ? <Side key={`${practice.logBase}:${practice.seq}`} p={practice} card={card} /> : <Over p={practice} />;
}

const PINYIN = 'cems.pinyin';
const LINE_SOUND = `${FLASH_SOUND}:line`;

function Side({ p, card }: { p: FlashState; card: Card }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [isOpen, setOpen] = useState(false);
  const [hasPinyin, setPinyin] = useState(() => recall<boolean>(PINYIN) === true);
  /** 소리가 앞면인 장: 글자가 보이는지와, 답하기 전에 한 번이라도 보았는지 */
  const [isShown, setShown] = useState(false);
  const [saw, setSaw] = useState(false);
  const [isMore, setMore] = useState(false);
  const [from] = useState(() => performance.now());
  const [revealMs, setRevealMs] = useState(0);
  const isZh = card.lang !== 'en';
  const isFromKo = dirOf(p, card) === 'fromKo';
  const tag = langTag(card.lang);
  const [word, line] = [useSound(FLASH_SOUND), useSound(LINE_SOUND)];
  const trouble = soundTrouble(word, langName(card.lang)) ?? soundTrouble(line, langName(card.lang));
  // 음성이 없으면 소리 대신 글자가 앞면이다. 이때 글자를 본 것은 도움이 아니다
  const front = frontOf(p, card) === 'sound' && word.end !== 'no-voice' && word.end !== 'unsupported' ? 'sound' : isFromKo ? 'ko' : 'word';
  const hear = () => sound.play(FLASH_SOUND, card.word, card.lang);
  // 아이폰은 누른 순간에만 소리를 낸다: 뒤집는 누름이 그 단어를 읽는다
  const flip = () => { setOpen(true); setRevealMs(Math.round(performance.now() - from)); hear(); };
  const answer = (grade: Grade) => { sound.stop(); app.answerFlash(p.seq, grade, { revealMs, ...(saw && { saw }) }); };
  const item = p.items[card.itemId];
  const row = p.fresh[card.itemId];
  const lines = useLines(card.uses ?? NONE, card.itemId, 'ok');
  const isAi = isAiSentence(snapshot, card.sentence.ref) || row?.ex[Number(card.sentence.ref.split(':').at(-1)) - 1]?.ai === true;
  const turnName = isFromKo ? '뜻 → 단어' : '단어 → 뜻';
  const next = useMemo(() => flashNext(p), [p]);
  // 맞혀도 날이 바뀌지 않는 장(간격의 절반이 안 됨, 오늘 이미 답함)은 바뀌는 날만 적고 까닭을 위에 둔다
  const when = (day: number | null) => (day !== null && (next.moves || day !== next[3]) ? dayText(day, p.day) : undefined);
  const note = next.moves ? undefined : next[3] === null ? '복습에 없는 단어' : next[1] === next[3] ? '오늘 이미 답함' : '맞히면 기한 그대로';
  const isStar = snapshot.marks.some((m) => m.itemId === card.itemId && m.star);
  const { look, show: { tags: hasTags }, practice: { swipe } } = prefsOf(snapshot.settings);
  const group = groupOf(item ?? row!);
  const split = { ...item?.extra, ...row?.extra }.separable;
  return (
    <>
      <Frame
        step={`flash:${p.seq}:${isOpen}`} isOpen={isOpen} className="frame-flash"
        top={<TopBar leave={{ label: '연습 닫기', onPress: () => { sound.stop(); app.leavePick(); } }} end={<span className="count num">{p.at + 1} / {p.flash.length}</span>}><Progress index={p.at} total={p.flash.length} label="플래시카드" /></TopBar>}
        foot={isOpen ? (
          <Grades
            when={{ 1: next.held ? '보류' : when(next[1]), 2: when(next[2]), 3: when(next[3]), 4: when(next[4]) }}
            note={note} {...(saw && { most: 2, why: '글자 봄' })} onGrade={answer}
          />
        ) : (
          <div className="foot-stack">
            <div className="flash-set">
              <Button label={`방향 ${turnName}`} variant="ghost" size="md" icon={<Icon name="swap" size={18} />} onClick={() => app.turnFlash(isFromKo ? 'toKo' : 'fromKo')}>{turnName}</Button>
              {p.at > 0 && p.lastLog !== undefined && <Button label="앞 장 다시" variant="ghost" size="md" onClick={() => app.backFlash()} />}
              {isZh && front === 'word' && look.pinyin === 'always' && <Switch label="병음" labelPosition="start" value={hasPinyin} onChange={(on) => { setPinyin(on); remember(PINYIN, on); }} />}
            </div>
            {front === 'sound' ? (
              <div className="flash-open">
                <Button label={isShown ? '글자 가리기' : '글자 보기'} size="lg" variant="secondary" width="100%" onClick={() => { setShown(!isShown); setSaw(true); }} />
                <Button label="뜻 보기" size="lg" variant="primary" width="100%" onClick={flip} />
              </div>
            ) : <Button label={isFromKo ? '단어 보기' : '뜻 보기'} size="lg" variant="primary" width="100%" onClick={flip} />}
          </div>
        )}
      >
        {isOpen ? (
          <Swipe isOn={swipe} yes={[saw ? '어려움' : '알았음', when(next[saw ? 2 : 3])]} no={['몰랐음', next.held ? '보류' : when(next[1])]} onAnswer={answer}>
            <Title isHidden>답</Title>
            <div className="flash-head">
              <div className="flash-top">
                <p className="flash-word" lang={tag} data-learn>{card.word}</p>
                {card.read && look.pinyin !== 'hidden' && <p className="flash-read" data-learn>{card.read}</p>}
                <IconButton label={word.playing ? '멈춤' : '단어 듣기'} icon={<Icon name={word.playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(FLASH_SOUND, card.word, card.lang)} />
              </div>
              <p className="flash-ko"><span data-learn>{card.ko}</span>{group === 'phrasal' && <small>{[GROUP.phrasal, split && `분리 ${split}`].filter(Boolean).join(' · ')}</small>}</p>
            </div>
            <div className="flash-line">
              <p className="use-text" lang={tag} data-learn><Marked text={card.sentence.text} at={card.sentence.r} /></p>
              <div className="flash-under">
                <p className="use-ko"><span data-learn>{card.sentence.ko}</span>{isAi && <AiMark />}</p>
                <IconButton label={line.playing ? '멈춤' : '문장 듣기'} icon={<Icon name={line.playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(LINE_SOUND, card.sentence.text, card.lang)} />
              </div>
              {trouble && <p className="note" role="status">{trouble}</p>}
            </div>
            <Uses lines={lines} of={card} />
            <div className="flash-end">
              <IconButton label="북마크" aria-pressed={isStar} variant="ghost" size="sm" icon={<Icon name="star" size={20} filled={isStar} />} onClick={() => app.outside((s, c) => markItem(s, card.itemId, { star: !isStar }, c))} />
              {hasTags && <Tags itemId={card.itemId} look="button" />}
              <FixButton target={{ itemIds: [card.itemId], near: card.sentence.ref, ...(row && { entry: row }) }} />
              <Button label="자세히" variant="ghost" size="sm" onClick={() => setMore(true)} />
            </div>
          </Swipe>
        ) : front === 'sound' ? (
          <div className="flash" data-front>
            <Title isHidden>소리</Title>
            <button type="button" className="flash-sound" aria-label="단어 듣기" data-on={word.playing || undefined} onClick={hear}><Icon name="sound" size={56} /></button>
            <Slow onPlay={() => sound.slow(FLASH_SOUND, card.word, card.lang)} />
            <p className="flash-word" lang={tag} data-learn data-hidden={!isShown || undefined} aria-hidden={!isShown}>{isShown ? card.word : '\u00a0'}</p>
            {trouble && <p className="note" role="status">{trouble}</p>}
          </div>
        ) : (
          // 카드 어디를 눌러도 넘어간다. 이름과 글쇠는 아래의 단추가 갖는다
          <div className="flash" data-front onClick={flip}>
            <Title isHidden>{isFromKo ? '뜻' : '단어'}</Title>
            {isFromKo ? <p className="flash-ko" data-learn>{card.ko}</p> : <p className="flash-word" lang={tag} data-learn>{card.word}</p>}
            {isFromKo ? <p className="note">{GROUP[group]}</p> : isZh && hasPinyin && look.pinyin === 'always' && <p className="flash-read" data-learn>{card.read}</p>}
            {word.end && trouble && <p className="note" role="status">{trouble}</p>}
          </div>
        )}
      </Frame>
      <ItemSheet itemId={isMore ? card.itemId : null} entry={isMore ? row : null} onClose={() => setMore(false)} />
    </>
  );
}
const NONE: Use[] = [];

/** 이만큼 밀면 답이다. 덜 밀고 놓으면 제자리로 */
const SWIPE = 96;
/** 가로인지 세로인지 정하기까지. 세로로 읽어 내리는 것은 끝까지 답이 되지 않는다 */
const LEAN = 12;
const SWIPED = 'cems.swiped';

/** 카드의 뒷면을 밀어서 답하기(설정): 오른쪽은 언제나 알았음, 왼쪽은 몰랐음. 어느 쪽이 무엇인지는 양옆의 끝이 처음부터 말하고, 처음 한 번만 카드가 살짝 움직인다 */
function Swipe({ isOn, yes, no, onAnswer, children }: { isOn: boolean; yes: [name: string, when?: string]; no: [name: string, when?: string]; onAnswer: (grade: Grade) => void; children: ReactNode }) {
  const from = useRef<{ id: number; x: number; y: number; side: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const [isFirst] = useState(() => isOn && recall<boolean>(SWIPED) !== true);
  useEffect(() => { if (isFirst) remember(SWIPED, true); }, [isFirst]);
  if (!isOn) return <div className="flash" data-back>{children}</div>;
  const down = (e: PointerEvent<HTMLDivElement>) => { if (e.isPrimary && e.button === 0) from.current = { id: e.pointerId, x: e.clientX, y: e.clientY, side: false }; };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const f = from.current;
    if (!f || f.id !== e.pointerId) return;
    const [x, y] = [e.clientX - f.x, e.clientY - f.y];
    if (!f.side) {
      if (Math.max(Math.abs(x), Math.abs(y)) < LEAN) return;
      if (Math.abs(x) < Math.abs(y) * 1.5) { from.current = null; return; }
      f.side = true;
      // 단추에서 밀기 시작했어도 그 단추가 눌리지 않는다
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDx(x);
  };
  const up = () => { const f = from.current; from.current = null; if (!f?.side) return; if (Math.abs(dx) >= SWIPE) onAnswer(dx > 0 ? 3 : 1); else setDx(0); };
  const off = () => { from.current = null; setDx(0); };
  const said = dx > 0 ? yes : no;
  return (
    <div className="swipe" data-move={dx !== 0 || undefined}>
      <i className="swipe-edge" data-side="no" aria-hidden="true"><Icon name="close" size={16} /></i><i className="swipe-edge" data-side="yes" aria-hidden="true"><Icon name="check" size={16} /></i>
      {dx !== 0 && <p className="swipe-say" data-side={dx > 0 ? 'yes' : 'no'} data-ready={Math.abs(dx) >= SWIPE || undefined} aria-hidden="true">{said[0]}<small className="num">{said[1]}</small></p>}
      <div className="flash" data-back data-first={isFirst || undefined} style={dx ? { transform: `translateX(${dx}px) rotate(${dx / 28}deg)` } : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={off}>{children}</div>
    </div>
  );
}

/** 다음에 묻는 날의 묶음: 내일, 일주일 안, 한 달 안, 그 뒤 */
const SPANS: [name: string, to: number][] = [['내일', 1], ['일주일 안', 7], ['한 달 안', 30], ['그 뒤', Infinity]];

/** 한 판이 복습에 한 일: 단어마다 점 하나가 다음에 묻는 날 위에 선다. 점의 모양은 답의 등급이다 */
function Days({ p, cards }: { p: FlashState; cards: ReturnType<typeof flashEnd>['cards'] }) {
  const spans = SPANS.map(([name, to], i) => ({ name, list: cards.filter((k) => k.next !== null && k.next - p.day <= to && (i === 0 || k.next - p.day > SPANS[i - 1]![1])).sort((a, b) => b.grade - a.grade) }));
  return (
    <section className="flash-days">
      <h2 className="label">다음에 묻는 날</h2>
      <ul>
        {spans.map(({ name, list }) => (
          <li key={name}>
            <span aria-hidden="true">{list.map((k) => <i key={k.itemId} data-grade={k.grade} />)}</span>
            <p><b className="num">{list.length}</b><small>{name}</small></p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Over({ p }: { p: FlashState }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const end = useMemo(() => flashEnd(snapshot, p, clock()), [snapshot, p]);
  const inReview = end.cards.filter((k) => k.next !== null);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const missed = p.flash.filter((_, i) => p.known[i] === false);
  const open = new Set(flashMissed(p).map((x) => x.itemId));
  const added = new Set(p.added);
  const ids = [...open].filter((id) => !off.has(id));
  const again = flashAgain(p, clock());
  const flip = (id: string) => { const next = new Set(off); if (!next.delete(id)) next.add(id); setOff(next); };
  const known = p.known.filter(Boolean).length;
  const [item, setItem] = useState<string | null>(null);
  const done = <Button label="닫기" size="lg" variant={ids.length ? 'ghost' : 'primary'} width="100%" onClick={app.closePractice} />;
  return (
    <>
    <Frame
      step="flash-done" className="frame-flash-done" top={<TopBar leave={{ label: '닫기', onPress: app.closePractice }} />}
      foot={
        <div className="foot-stack">
          {again && <Button label={`틀린 ${missed.length}장 다시`} size="md" variant="ghost" width="100%" onClick={() => app.againFlash()} />}
          {ids.length > 0 ? <Button label={`${ids.length}개 복습에 넣기`} size="lg" variant="primary" width="100%" onClick={() => app.addFlash(ids)} /> : done}
        </div>
      }
    >
      <Title>{`${p.flash.length}장 완료`}</Title>
      <p className="note">{[`${Math.max(1, Math.round(p.secs / 60))}분`, `맞힘 ${known}`, added.size > 0 && `복습에 넣음 ${added.size}`].filter(Boolean).join(' · ')}</p>
      {inReview.length > 0 && <Days p={p} cards={inReview} />}
      {end.left.before > end.left.after && <p className="flash-left"><span>오늘 남은 복습</span><span className="num">{end.left.before} <span aria-hidden="true">→</span><span className="vh">에서</span> <b>{end.left.after}</b></span></p>}
      {missed.length > 0 && (
        <section className="flash-missed">
          <h2 className="label">몰랐음 <span className="num">{missed.length}</span></h2>
          <ul className="nb-list">{missed.map((c) => {
            const row = <><span className="nb-word" data-learn><span lang={langTag(c.lang)}>{c.word}</span> {c.read && <span className="nb-read">{c.read}</span>}</span><span className="nb-ko"><span data-learn>{c.ko}</span></span></>;
            return (
              <li key={c.itemId} className="nb-row">
                {open.has(c.itemId)
                  ? <button type="button" className="ready" aria-pressed={!off.has(c.itemId)} onClick={() => flip(c.itemId)}><span className="tick" aria-hidden="true">{!off.has(c.itemId) && <Icon name="check" size={18} />}</span>{row}</button>
                  : <button type="button" className="flash-in" onClick={() => setItem(c.itemId)}>{row}<span className="note">{added.has(c.itemId) || inReview.some((k) => k.itemId === c.itemId && k.next === p.day + 1) ? '내일' : '복습 중'}</span></button>}
                {open.has(c.itemId) && <IconButton label={`${c.word} 자세히`} icon={<Icon name="more" size={20} />} variant="ghost" size="sm" onClick={() => setItem(c.itemId)} data-learn />}
              </li>
            );
          })}</ul>
        </section>
      )}
    </Frame>
    <ItemSheet itemId={item} entry={item ? p.fresh[item] : null} onClose={() => setItem(null)} />
    </>
  );
}
