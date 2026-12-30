// 채점하는 연습(0.8.0): 성조, 문장 순서, 빈칸. 맞히면 저절로 다음 문제로 가고 틀렸을 때만 멈춘다. 잘못 누른 답은 다음 답을 하기 전까지 거둘 수 있다.
// 대화를 한 날의 끝의 성조 셋도 같은 화면이다.
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { DayState, Drill, DrillAnswer, DrillResult } from '../../engine/index.ts';
import { markDrill } from '../../engine/index.ts';
import { keepAwake } from '../../device/index.ts';
import { syllables, type Tone, withTone } from '../../lang/pinyin.ts';
import { DRILL_SOUND, isDrill, useApp, useAppState } from '../app.ts';
import { itemsOf } from '../fix.ts';
import { dateText, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame, Progress, Title, TopBar } from '../parts/Frame.tsx';
import { SlipUses, useFound } from '../parts/Gloss.tsx';
import { Cut, Entry, Receipt } from '../parts/Receipt.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';

type ToneOf = Extract<Drill, { kind: 'tone' }>;
type OrderOf = Extract<Drill, { kind: 'order' }>;
type ClozeOf = Extract<Drill, { kind: 'cloze' }>;

/** 문제 묶음 하나: 연습이거나 하루의 끝의 성조 */
type Round = {
  drills: Drill[]; at: number;
  /** 마지막 답을 거둘 수 있는지 */
  canBack: boolean;
  answer: (a: DrillAnswer) => void;
  back: () => void;
  leave: { label: string; onPress: () => void };
  /** 문제 위의 한 줄과, 답하지 않고 넘어가는 단추(하루의 끝) */
  head?: string; skip?: { label: string; onPress: () => void };
  /** 다 한 뒤 */
  over: ReactNode;
};

/** 답한 문제와 그 결과. 엔진은 이미 다음 문제에 가 있고, 화면은 저절로(맞힘) 또는 [다음]으로(틀림) 따라간다 */
type Answered = { drill: Drill; answer: DrillAnswer; result: DrillResult };
export type Done = Answered & { next: () => void; back: () => void };

/** 맞힌 뒤 소리가 끝나고 쉬는 동안과, 소리가 없을 때 보여 주는 동안, 소리가 끝나지 않아도 넘어가는 때 */
const REST_MS = 450;
const QUIET_MS = 1300;
const MOST_MS = 5000;
const GAP_MS = 750;

function RoundOf({ drills, at, canBack, answer, back, leave, head, skip, over }: Round) {
  const [shown, setShown] = useState<Answered | null>(null);
  /** 거둔 답: 배열과 빈칸은 하던 것에서 고친다 */
  const [kept, setKept] = useState<DrillAnswer | null>(null);
  const [turn, setTurn] = useState(0);
  const announce = useAnnounce({ hasReplace: true });
  useEffect(() => keepAwake(), []);
  const drill = shown?.drill ?? drills[at];
  const after = shown ? drills[at] : undefined;
  if (!drill) return over;

  const index = shown ? at - 1 : at;
  const give = (a: DrillAnswer) => {
    const result = markDrill(drill, a);
    answer(a);
    setKept(null);
    setShown({ drill, answer: a, result });
    announce(result.ok ? '맞음' : a.kind === 'order' ? '원래 문장과 다름' : `틀림 · ${result.right}`);
    return result;
  };
  const next = () => setShown(null);
  const goNext = () => {
    // 아이폰은 누른 순간에만 소리를 허용한다
    if (after?.kind === 'tone' && after.mode === 'hear') sound.play(DRILL_SOUND, after.word, 'zh-TW'); else sound.stop();
    next();
  };
  const undo = () => {
    const last = shown?.answer ?? null;
    const again = shown?.drill ?? drills[at - 1];
    back();
    setKept(last);
    setShown(null);
    setTurn(turn + 1);
    if (again?.kind === 'tone' && again.mode === 'hear') sound.play(DRILL_SOUND, again.word, 'zh-TW'); else sound.stop();
  };
  const done = shown && { ...shown, next: goNext, back: undo };
  const top = <TopBar leave={{ label: leave.label, onPress: leave.onPress }} end={<span className="count num">{index + 1} / {drills.length}</span>}><Progress index={index} total={drills.length} label="연습" /></TopBar>;
  const acts = !shown && (canBack || skip) ? (
    <div className="drill-acts">
      {canBack && <Button label="앞 문제 다시" variant="ghost" size="md" onClick={undo} />}
      {skip && <Button label={skip.label} variant="ghost" size="md" onClick={skip.onPress} />}
    </div>
  ) : null;
  const key = `${drill.kind === 'cloze' ? 'cloze' : index}:${turn}`;
  const shared = { done, auto: next, top, acts, head, step: `drill:${index}:${turn}` };
  if (drill.kind === 'tone') return <ToneDrill key={key} drill={drill} after={drills[index + 1]} give={give} {...shared} />;
  if (drill.kind === 'order') return <OrderDrill key={key} drill={drill} kept={kept?.kind === 'order' ? kept.order : []} give={give} {...shared} />;
  return <ClozeDrill key={key} drill={drill} kept={kept?.kind === 'cloze' ? kept.text : ''} give={give} {...shared} />;
}

type Shared = { done: Done | null; /** 저절로 다음으로 */ auto: () => void; top: ReactNode; acts: ReactNode; head?: string; step: string; give: (a: DrillAnswer) => DrillResult };

/** 맞힌 뒤: 소리가 끝나면 다음으로. chained: 다음 문제의 소리가 같은 재생에 이어져 있어 그것이 시작될 때 넘어간다 */
function useAuto(isOn: boolean, how: 'quiet' | 'sound' | 'chained', go: () => void) {
  const now = useSound(DRILL_SOUND);
  const run = useRef(go);
  run.current = go;
  const isOver = how === 'quiet' ? false : how === 'chained' ? (now.line ?? 0) > 0 || now.end !== null : now.end !== null;
  useEffect(() => {
    if (!isOn) return;
    const timer = setTimeout(() => run.current(), how === 'quiet' ? QUIET_MS : isOver ? (how === 'chained' ? 0 : REST_MS) : MOST_MS);
    return () => clearTimeout(timer);
  }, [isOn, how, isOver]);
}

/** 틀렸을 때의 단추 둘 */
const Stopped = ({ done, undo }: { done: Done; undo: string }) => (
  <div className="foot-stack">
    <Button label={undo} size="md" variant="ghost" width="100%" onClick={done.back} />
    <Button label="다음" size="lg" variant="primary" width="100%" onClick={done.next} />
  </div>
);
/** 틀린 뒤: 그 말의 뜻과 쓰임, 자세히. 답의 아래에 나와 위의 것이 움직이지 않는다 */
function Learn({ itemId, hasWord }: { itemId: string; /** 말과 뜻이 답에 없는 문제(문장의 순서) */ hasWord?: boolean }) {
  const { snapshot } = useAppState();
  const item = useMemo(() => itemsOf(snapshot).get(itemId) ?? null, [snapshot, itemId]);
  const lang = item?.lang ?? (itemId.startsWith('en') ? 'en' : 'zh-TW');
  const found = useFound(item, lang);
  const [isMore, setMore] = useState(false);
  if (!item || !found) return null;
  return (
    <div className="drill-learn">
      {hasWord && <p className="drill-word" data-learn><b lang={langTag(lang)}>{item.lemma}</b> {item.read} <span>{item.ko}</span></p>}
      <SlipUses item={item} lang={lang} found={found} onMore={() => setMore(true)} />
      <ItemSheet itemId={isMore ? itemId : null} onClose={() => setMore(false)} />
    </div>
  );
}
/** 맞힌 화면은 어디를 눌러도 다음이다 */
const Sooner = ({ done }: { done: Done }) => <button type="button" className="sooner" aria-label="다음" onClick={done.next} />;

// ── 성조 ──

const NAMES = ['1성', '2성', '3성', '4성', '경성'];
const LINES = ['M4 8H30', 'M5 22L29 5', 'M4 7L16 22L30 5', 'M5 5L29 22', 'M17 14h.01'];
const Glyph = ({ tone }: { tone: number }) => <svg className="tone-line" viewBox="0 0 34 28" aria-hidden="true"><path d={LINES[tone - 1]} data-dot={tone === 5 || undefined} /></svg>;
/** 부호 없는 음절에 성조를 붙인다 */
const toned = (syl: string, tone: number): string => { const list = syllables(syl); return list ? withTone(syl, list, 0, tone as Tone) : syl; };
/** 그 자리의 성조만 바꾸어도 맞는지: 소리 나는 대로 누른 것과 틀린 것을 가른다 */
const fits = (drill: ToneOf, i: number, tone: number) => markDrill(drill, { kind: 'tone', tones: drill.tones.map((t, k) => (k === i ? tone : t)) }).ok;

function ToneDrill({ drill, after, done, auto, top, acts, head, step, give }: Shared & { drill: ToneOf; after: Drill | undefined }) {
  const [tones, setTones] = useState<number[]>([]);
  const said = done?.answer.kind === 'tone' ? done.answer.tones : tones;
  const isHear = drill.mode === 'hear';
  /** 틀린 칸에 보일 맞는 음절: 듣고 누른 것은 소리 나는 대로, 보고 누른 것은 적힌 대로 */
  const spoken = isHear ? done?.result.spoken?.split(' ') : undefined;
  const rightAt = (i: number): string => spoken?.[i] ?? toned(drill.syllables[i]!, drill.tones[i]!);
  const rightTone = (i: number): number => (spoken?.[i] !== undefined ? syllables(spoken[i])?.[0]?.tone : undefined) ?? drill.tones[i]!;
  const isRight = done?.result.ok === true;
  const chained = after?.kind === 'tone' && after.mode === 'hear';
  const now = useSound(DRILL_SOUND);
  const trouble = soundTrouble(now, '중국어');
  // 소리를 낼 수 없는 기기에서는 듣는 문제도 글자를 보인다(복습의 앞면과 같다)
  const isMute = now.end === 'no-voice' || now.end === 'unsupported';
  useAuto(isRight, chained ? 'chained' : 'sound', auto);
  const press = (tone: number) => {
    const next = [...tones, tone];
    setTones(next);
    if (next.length < drill.tones.length) return;
    const { ok } = give({ kind: 'tone', tones: next });
    if (ok && chained) sound.play(DRILL_SOUND, [drill.word, after.word], 'zh-TW', { gapMs: GAP_MS });
    else sound.play(DRILL_SOUND, drill.word, 'zh-TW');
  };
  const hear = () => sound.play(DRILL_SOUND, drill.word, 'zh-TW');
  const isOpen = !isHear || isMute || done !== null;
  return (
    <Frame
      step={step} isOpen={done !== null} className="frame-drill frame-tone" top={top}
      foot={done && !isRight ? <Stopped done={done} undo="잘못 누름" /> : (
        <>
          {acts ?? <div className="drill-acts" />}
          <div className="tone-keys" role="group" aria-label="성조" inert={isRight}>
            {NAMES.map((name, i) => <button key={name} type="button" className="tone-key" aria-label={name} onClick={() => press(i + 1)}><Glyph tone={i + 1} /><span>{name}</span></button>)}
          </div>
        </>
      )}
    >
      {head && <p className="note drill-head">{head}</p>}
      <div className="tone-ask">
        {isOpen ? (
          <>
            <Title className="tone-word"><span lang="zh-Hant" data-learn>{drill.word}</span></Title>
            <p className="tone-ko" data-learn>{drill.ko}</p>
          </>
        ) : (
          <>
            <Title isHidden>듣고 성조 누르기</Title>
            <button type="button" className="round" onClick={hear} aria-label="다시 듣기"><Icon name="replay" size={30} /></button>
            <p className="note" aria-hidden="true">{trouble ?? '다시 듣기'}</p>
          </>
        )}
      </div>
      <div className="tone-slots" style={{ '--n': Math.min(drill.syllables.length, 5) } as React.CSSProperties}>
        {drill.syllables.map((syl, i) => {
          const tone = said[i];
          const isOk = tone !== undefined && done !== null && (isRight || fits(drill, i, tone));
          const isBad = done !== null && !isOk;
          return (
            <button
              key={i} type="button" className="tone-slot" data-state={isOk ? 'right' : isBad ? 'wrong' : i === tones.length ? 'now' : undefined} disabled={done !== null || tone === undefined}
              aria-label={`${i + 1}번째 음절${isOpen ? ` ${syl}` : ''}${tone ? ` ${NAMES[tone - 1]}` : ''}${isBad ? `, 맞는 성조 ${NAMES[rightTone(i) - 1]}` : ''}`} onClick={() => setTones(tones.slice(0, i))}
            >
              {isBad && tone && <del data-learn>{toned(syl, tone)}</del>}
              {isBad ? <b data-learn>{rightAt(i)}</b> : isOpen ? <span data-learn>{tone ? toned(syl, tone) : syl}</span> : tone ? <Glyph tone={tone} /> : null}
              {(tone || isBad) && <small>{NAMES[(isBad ? rightTone(i) : tone!) - 1]}</small>}
            </button>
          );
        })}
      </div>
      <div className="tone-said">
        {done && (
          <p>
            {isRight && <Icon name="right" size={20} />}
            {!isRight && <IconButton label="다시 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={hear} />}
            <b data-learn>{done.result.right}</b>{done.result.spoken && <span className="note">말할 때 <span data-learn>{done.result.spoken}</span></span>}
          </p>
        )}
        {done && !isRight && <Learn itemId={drill.itemId} />}
      </div>
      {isRight && done && <Sooner done={done} />}
    </Frame>
  );
}

// ── 문장 순서 ──

function OrderDrill({ drill, kept, done, auto, top, acts, step, give }: Shared & { drill: OrderOf; kept: number[] }) {
  const [order, setOrder] = useState<number[]>(kept);
  const isZh = drill.lang !== 'en';
  const isRight = done?.result.ok === true;
  const tag = langTag(drill.lang);
  useAuto(isRight, isZh ? 'sound' : 'quiet', auto);
  const whole = drill.right.join(isZh ? '' : ' ');
  const check = () => { give({ kind: 'order', order }); if (isZh) sound.play(DRILL_SOUND, whole, drill.lang); };
  const place = (i: number) => setOrder(order.includes(i) ? order.filter((x) => x !== i) : [...order, i]);
  const mine = done?.answer.kind === 'order' ? done.answer.order.map((i) => drill.pieces[i]!) : [];
  const at = done?.result.wrongAt;
  const line = (list: string[]) => list.map((x, i) => <span key={i} data-other={i === at || undefined}>{x}{!isZh && i < list.length - 1 && ' '}</span>);
  return (
    <Frame
      step={step} isOpen={done !== null} className="frame-drill" top={top}
      foot={done && !isRight ? <Stopped done={done} undo="다시 놓기" /> : <>{acts}<Button label="맞춰 보기" size="lg" variant="primary" width="100%" isDisabled={isRight || order.length < drill.pieces.length} onClick={check} /></>}
    >
      <Title className="cue">{drill.ko ? <span data-learn>{drill.ko}</span> : '긴 문장의 순서'}</Title>
      {done && !isRight ? (
        <div className="order-both">
          <section><h2>내 순서</h2><p lang={tag} data-learn>{line(mine)}</p></section>
          <section>
            <h2>원래 문장<IconButton label="문장 듣기" icon={<Icon name="sound" />} variant="ghost" size="sm" onClick={() => sound.toggle(DRILL_SOUND, whole, drill.lang)} /></h2>
            <p lang={tag} data-learn>{line(drill.right)}</p>
          </section>
          <p className="note">원래 문장과 다름{!done.result.broken && ' · 다른 순서도 되는 때가 있음'}</p>
          {drill.itemId && <Learn itemId={drill.itemId} hasWord />}
        </div>
      ) : (
        <div className="order" data-lang={isZh ? 'zh' : 'en'}>
          <div className="order-tray" role="group" aria-label="놓은 조각" data-right={isRight || undefined}>
            {order.map((i) => <button key={i} type="button" className="order-piece" lang={tag} aria-label={`${drill.pieces[i]} 빼기`} onClick={() => place(i)} data-learn>{drill.pieces[i]}</button>)}
          </div>
          <div className="order-bank" role="group" aria-label="남은 조각">
            {drill.pieces.map((x, i) => (isZh || !order.includes(i)) && <button key={i} type="button" className="order-piece" lang={tag} disabled={order.includes(i)} onClick={() => place(i)} data-learn>{x}</button>)}
          </div>
          <p className="order-says" role="status">{isRight && <><Icon name="right" size={20} /> 원래 문장과 같음</>}</p>
        </div>
      )}
      {isRight && done && <Sooner done={done} />}
    </Frame>
  );
}

// ── 빈칸 ──

/** 자판이 닫혔다 열리지 않게 문제가 바뀌어도 같은 칸을 쓴다 */
function ClozeDrill({ drill, kept, done, auto, top, acts, give }: Shared & { drill: ClozeOf; kept: string }) {
  const [text, setText] = useState(kept);
  const box = useRef<HTMLInputElement>(null);
  const isRight = done?.result.ok === true;
  // 한두 글자만 다른 것은 맞은 것이지만 멈춘다: 어디가 다른지 볼 틈이 있어야 한다
  const isNear = done?.result.near === true;
  const isWrong = done !== null && !isRight;
  const isStopped = isWrong || isNear;
  useAuto(isRight && !isNear, 'sound', () => { auto(); setText(''); });
  const answer = (said: string) => { give({ kind: 'cloze', text: said }); sound.play(DRILL_SOUND, drill.right[0]!, 'en'); };
  const onSubmit = (e: FormEvent) => { e.preventDefault(); if (text.trim() && !done) answer(text); };
  // 아이폰은 누른 순간에만 자판을 연다. 칸은 틀린 답을 보는 동안 숨어 있으므로 다음 문제를 그린 뒤에 초점을 준다
  const onNext = () => { flushSync(() => { done?.next(); setText(''); }); box.current?.focus(); };
  const words = drill.right[0]!.split(/\s+/).length;
  const mine = done?.answer.kind === 'cloze' ? done.answer.text.trim() : '';
  useEffect(() => { document.querySelector('.frame-main')?.scrollTo(0, 0); }, [drill.ref]);
  return (
    <Frame
      step="drill:cloze" isOpen={isStopped} className="frame-drill" top={top}
      foot={isStopped ? <Stopped done={{ ...done, next: onNext }} undo="다시 쓰기" /> : acts}
    >
      <Title isHidden>빈칸</Title>
      <p className="cloze" lang="en" data-learn>{drill.before}{done ? <b>{drill.right[0]}</b> : <span className="cloze-blank"><span className="vh">빈칸</span></span>}{drill.after}</p>
      <p className="cloze-ko"><span data-learn>{drill.ko}</span>{!done && words > 1 && ` · 단어 ${words}개`}</p>
      {isStopped && mine && <p className="cloze-mine">내 답 <del lang="en" data-learn>{mine}</del></p>}
      {isWrong && <Learn itemId={drill.itemId} />}
      <form className="cloze-form" onSubmit={onSubmit} hidden={isStopped}>
        <input ref={box} lang="en" aria-label="답" value={text} onChange={(e) => { if (!done) setText(e.target.value); }} enterKeyHint="done" autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false} data-learn />
        <Button label="확인" type="submit" variant="primary" size="lg" isDisabled={!text.trim() || done !== null} />
        <Button label="모름" variant="ghost" size="md" isDisabled={done !== null} onClick={() => answer('')} />
      </form>
      {isRight && <p className="order-says" role="status"><Icon name="right" size={20} /> {isNear ? '맞음 · 글자만 다름' : '맞음'}</p>}
      {isRight && !isNear && done && <Sooner done={{ ...done, next: onNext }} />}
    </Frame>
  );
}

// ── 연습과 그 완료 ──

const KIND: Record<Drill['kind'], string> = { tone: '성조', order: '문장 순서', cloze: '빈칸' };
export const drillName = (kind: Drill['kind']): string => KIND[kind];

export function Drills({ onMore }: { /** 같은 종류로 한 번 더. 만들 문제가 없으면 null */ onMore: (() => void) | null }) {
  const app = useApp();
  const { practice } = useAppState();
  const [item, setItem] = useState<string | null>(null);
  if (!practice || !isDrill(practice)) return null;
  const { drills, results, at, kind, day, logBase, lastMs, lastLog } = practice;
  const right = results.filter((r) => r.ok).length;
  const missed = drills.slice(0, at).flatMap((d, i) => (results[i]?.ok ? [] : [d]));
  const over = (
    <Frame
      step="drill-done" tone="scene" className="frame-receipt"
      foot={<div className="foot-stack"><Button label="닫기" size="lg" variant="on-scene" width="100%" onClick={app.closePractice} />{onMore && <Button label="한 번 더" size="md" variant="on-scene-quiet" width="100%" onClick={onMore} />}</div>}
    >
      <Receipt title={<Title>연습 완료</Title>} when={`${dateText(day)} ${Math.max(1, Math.round((practice.secs ?? (lastMs - logBase) / 1000) / 60))}분`}>
        <Cut />
        <dl className="entries"><Entry name={kind === 'order' ? '원래 문장과 같은 것' : `맞힌 ${KIND[kind]}`} value={`${right} / ${at}`} /></dl>
        {missed.length > 0 && kind !== 'order' && (
          <>
            <Cut />
            <h2 className="receipt-sub">틀린 것</h2>
            <ul className="drill-missed" data-learn>{missed.map((d, i) => <li key={i}><button type="button" className="receipt-word" onClick={() => setItem(d.itemId)}>{d.kind === 'tone' ? <><span lang="zh-Hant">{d.word}</span> {d.read}</> : d.kind === 'cloze' && <><span lang="en">{d.right[0]}</span> {d.ko}</>}</button></li>)}</ul>
          </>
        )}
      </Receipt>
    </Frame>
  );
  return (
    <>
    <RoundOf
      key={logBase} drills={drills} at={at} canBack={lastLog !== undefined && at > 0} over={over}
      answer={(a) => app.answerDrill(practice.seq, a)} back={() => app.backDrill()}
      leave={{ label: '연습 닫기', onPress: app.leavePick }}
    />
    <ItemSheet itemId={item} onClose={() => setItem(null)} />
    </>
  );
}

/** 대화를 한 날의 끝: 그 대화의 단어 셋까지. 답하지 않아도 하루는 마친 것이다 */
export function DayTones({ day, onSkip, over }: { day: DayState; onSkip: () => void; over: ReactNode }) {
  const app = useApp();
  const { drills, at, lastLog } = day.tones!;
  return (
    <RoundOf
      key={day.day} drills={drills} at={at} canBack={lastLog !== undefined && at > 0} over={over}
      answer={(a) => { if (a.kind === 'tone') app.move(day.seq, { type: 'tones', tones: a.tones }); }} back={() => { app.move(day.seq, { type: 'tones', tones: [], back: true }); }}
      leave={{ label: '홈으로', onPress: () => app.show('home') }} head={`오늘 대화의 성조 ${drills.length}개`} skip={{ label: '건너뛰기', onPress: onSkip }}
    />
  );
}
