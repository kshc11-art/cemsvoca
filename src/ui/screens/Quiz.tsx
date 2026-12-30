// 고르기와 쳐 넣기(0.12.0): 문제 하나의 화면과 판의 끝. 문제와 채점은 엔진(quiz.ts, quizmark.ts, quizrun.ts)이 정한다.
// 답한 뒤에 아무것도 움직이지 않는다: 보기는 제자리에서 제 짝을 말하고, [모름]의 자리가 [다음]이 된다.
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { IconButton } from '@astryxdesign/core/IconButton';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { ChoiceQuiz, FlagWhy, Lang, LibEntry, Quiz as Asked, QuizAnswer, QuizResult, QuizState, Select, TypedQuiz, Use } from '../../engine/index.ts';
import { answerParts, isRetry, prefsOf, quizCount, quizEnd, quizOf } from '../../engine/index.ts';
import { keepAwake } from '../../device/index.ts';
import { isQuiz, QUIZ_SOUND, useApp, useAppState } from '../app.ts';
import { type FixSentence, sentenceAt } from '../fix.ts';
import { dayText, langName, langTag, num } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame, Progress, Title, TopBar } from '../parts/Frame.tsx';
import { Slow } from '../parts/Turns.tsx';
import { useLines, usePartners, Uses } from '../parts/Uses.tsx';
import { FLAG_WHY } from './Review.tsx';
import { Typed, TypedAnswer, WriteBoth } from './Typed.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';

/** 답한 문제. 엔진은 이미 다음 문제에 가 있고, 화면은 [다음]으로 따라간다 */
type Answered = { quiz: Asked; answer: QuizAnswer; result: QuizResult; uses: Use[]; at: number; isAgain: boolean };

/** 쳐 넣는 문제면 칸에 초점을 준다. 자판은 누른 그 순간에만 열리므로 화면을 그 자리에서 그린(flushSync) 바로 뒤에 부른다 */
export const focusField = (): void => { document.querySelector<HTMLInputElement>('[data-quiz-input]')?.focus({ preventScroll: true }); };

/** 보기의 재료를 미리 읽어 둔다: 만난 말이 적어도 낱말 파일의 말로 문제가 되고, [시작]이 기다리지 않는다. 읽는 동안은 null */
export function usePool(select: Select | null): LibEntry[] | null {
  const app = useApp();
  const { snapshot: { items, uploads } } = useAppState();
  const key = select && JSON.stringify(select);
  const [found, setFound] = useState<{ key: string; rows: LibEntry[] } | null>(null);
  useEffect(() => {
    let here = true;
    if (key) void app.quizPool(JSON.parse(key) as Select).then((rows) => { if (here) setFound({ key, rows }); });
    return () => { here = false; };
  }, [app, key, items, uploads]);
  return found && found.key === key ? found.rows : null;
}

export function Quiz() {
  const app = useApp();
  const { practice, snapshot } = useAppState();
  const p = practice && isQuiz(practice) ? practice : null;
  const [shown, setShown] = useState<Answered | null>(null);
  const [turn, setTurn] = useState(0);
  const [more, setMore] = useState<string | null>(null);
  /** 더 보기를 연 문제: 저절로 넘어가지 않는다 */
  const [heldAt, setHeldAt] = useState<number | null>(null);
  const announce = useAnnounce({ hasReplace: true });
  const from = useRef(performance.now());
  useEffect(() => keepAwake(), []);
  const ids = p && Object.keys(p.items).join(' ');
  usePartners(useMemo(() => (p ? Object.values(p.items) : []), [ids]));
  const quiz = shown?.quiz ?? (p && quizOf(p));
  const at = shown?.at ?? p?.at ?? 0;
  useEffect(() => { from.current = performance.now(); }, [at, turn]);
  /** 맞힌 고르기는 정한 만큼 뒤에 저절로 넘어간다(기본은 끔). 무엇이든 열면 멈춘다 */
  const { auto } = prefsOf(snapshot.settings).practice;
  const isAuto = shown !== null && shown.result.ok && shown.quiz.form === 'choice' && auto > 0 && more === null && heldAt !== at;
  const goOn = useRef(() => {});
  useEffect(() => { if (!isAuto) return; const timer = setTimeout(() => goOn.current(), auto * 1000); return () => clearTimeout(timer); }, [isAuto, auto, at]);
  if (!p) return null;
  if (!quiz) return <QuizOver p={p} />;

  const isAgain = shown?.isAgain ?? isRetry(p);
  /** 자판은 누른 그 순간에만 열린다: 다음 화면을 그 자리에서 그리고 칸에 초점을 준다 */
  const go = (change: () => void) => {
    flushSync(change);
    const now = app.get().practice;
    const next = now && isQuiz(now) ? quizOf(now) : null;
    if (next?.show.say) sound.play(QUIZ_SOUND, next.show.say, next.lang); else sound.stop();
    focusField();
  };
  goOn.current = () => go(() => setShown(null));
  const answer = (a: QuizAnswer) => {
    const ms = Math.round(performance.now() - from.current);
    const [asked, uses] = [p.at, p.uses[p.at] ?? []];
    const done = app.answerQuiz(p.seq, { ...a, ms });
    const result = done?.results[asked];
    if (!result) return;
    setShown({ quiz, answer: a, result, uses, at: asked, isAgain });
    announce(quiz.kind === 'write' && !result.ok && !result.tone ? `원래 문장과 다름 · ${result.right}` : result.ok ? (result.near ? `한 글자 다름 · ${result.right}` : '맞음') : result.tone ? `성조만 다름 · ${result.right}` : `틀림 · ${result.right}`);
    // 듣는 문제는 이미 들었다. 그 밖은 답한 말을 읽는다
    const word = p.items[quiz.itemId]?.lemma;
    if (word && !quiz.show.say) sound.play(QUIZ_SOUND, word, quiz.lang);
  };
  const back = () => go(() => { app.backQuiz(); setShown(null); setTurn(turn + 1); });
  const flag = (why: FlagWhy) => { app.flagQuiz(why); announce('문제 뺌'); go(() => { setShown(null); setTurn(turn + 1); }); };
  const undo = <IconButton label="앞의 답 거두기" icon={<Icon name="undo" />} variant="secondary" size="lg" isDisabled={!p.lastLog} onClick={back} />;
  const foot = shown ? (
    <div className="quiz-foot">
      <Counted p={p} shown={shown} />
      <div>{undo}<Button label="다음" size="lg" variant="primary" width="100%" onClick={() => goOn.current()} /></div>
    </div>
  ) : quiz.form === 'choice' ? (
    <div className="quiz-foot"><p /><div>{undo}<Button label="모름" size="lg" variant="secondary" width="100%" onClick={() => answer({ form: 'choice', pick: -1 })} /></div></div>
  ) : null;
  const n = isAgain ? `다시 ${at - p.first + 1} / ${p.quiz.length - p.first}` : `${at + 1} / ${p.first}`;
  const menu = shown && (
    <span onPointerDown={() => setHeldAt(at)}><DropdownMenu
      button={{ label: '더 보기', isIconOnly: true, icon: <Icon name="more" size={20} />, variant: 'ghost', size: 'sm', children: null }} hasChevron={false} presentation="popover" alignment="end"
      items={[{ label: '자세히', onClick: () => setMore(quiz.itemId) }, { type: 'divider' }, ...FLAG_WHY.map(([why, label]) => ({ label, onClick: () => flag(why) }))]}
    /></span>
  );
  const shared: Shared = { p, quiz, shown, answer, menu };
  return (
    <>
      <Frame
        step={`quiz:${at}:${turn}`} isOpen={shown !== null} className="frame-quiz" foot={foot}
        top={<TopBar leave={{ label: '연습 닫기', onPress: () => { sound.stop(); app.leavePick(); } }} end={<span className="count num">{n}</span>}><Progress index={Math.min(at, p.quiz.length - 1)} total={p.quiz.length} label="연습" /></TopBar>}
      >
        {quiz.form === 'choice' ? <Choice key={`${at}:${turn}`} {...shared} quiz={quiz} /> : <Typing key={`${at}:${turn}`} {...shared} quiz={quiz} undo={undo} />}
      </Frame>
      <ItemSheet itemId={more} onClose={() => setMore(null)} />
    </>
  );
}
type Shared = { p: QuizState; quiz: Asked; shown: Answered | null; answer: (a: QuizAnswer) => void; menu: ReactNode };

/** 이 답이 일정에 한 일. 날은 저장된 카드의 것이다 */
function Counted({ p, shown: { quiz: { kind }, answer, result, isAgain } }: { p: QuizState; shown: Answered }) {
  const when = result.next === undefined ? '' : ` ${dayText(result.next, p.day)}`;
  const why = result.near ? '한 글자 다름' : answer.form === 'typed' && answer.hinted ? '힌트 봄' : '';
  switch (result.counted) {
    case 'miss': return <p data-miss>몰랐음<b className="num">{when} 다시</b></p>;
    case 'right': return <p>알았음<b className="num">{when}</b></p>;
    case 'hard': return <p>{why}<b className="num">어려움{when}</b></p>;
    case 'block': return <p data-miss>{result.tone ? '성조만 다름' : '병음 다름'}<b className="num">말하기{when || '에 넣음'}</b></p>;
    default: return <p>{isAgain ? '다시 낸 문제 · 기록만' : [kind === 'write' && !result.ok && !result.tone && '원래 문장과 다름',result.near && '한 글자 다름', result.tone && '성조만 다름', '기록만'].filter(Boolean).join(' · ')}</p>;
  }
}

// ── 고르기 ──

/**
 * 보기의 모양: 뜻은 줄, 짧은 한자는 칸, 빈칸에 들어갈 말은 조각, 한두 글자의 짝은 한 줄에 다섯.
 * 답한 뒤에 보일 글(뜻, 읽기)까지 그 칸에 들어가는 것만 칸과 조각으로 하고, 하나라도 길면 줄로 한다
 */
function lookOf(q: ChoiceQuiz): 'rows' | 'grid' | 'chips' | 'tiles' {
  const isShort = (n: number, other: number) => q.options.every((o) => [...o.text].length <= n && [...(o.other?.text ?? '')].length <= other);
  if (q.kind === 'pickKo' || q.kind === 'pickHear') return 'rows';
  if (q.kind === 'measure' || q.kind === 'particle') return isShort(7, 0) ? 'tiles' : 'chips';
  if (q.lang !== 'en') return isShort(3, 9) ? 'grid' : 'rows';
  return q.kind !== 'pickWord' && isShort(14, 14) ? 'chips' : 'rows';
}
/** 보기의 글이 우리말인가 */
const isKo = (q: ChoiceQuiz) => q.kind === 'pickKo' || q.kind === 'pickHear';

function Choice({ p, quiz, shown, answer, menu }: Shared & { quiz: ChoiceQuiz }) {
  const look = lookOf(quiz);
  const tag = langTag(quiz.lang);
  const pick = shown?.answer.form === 'choice' ? shown.answer.pick : null;
  const stateOf = (i: number) => (!shown ? undefined : quiz.right.includes(i) ? 'right' : i === pick ? 'wrong' : undefined);
  return (
    <>
      <Ask p={p} quiz={quiz} shown={shown} menu={menu} />
      <div className="opts" data-look={look} data-done={shown !== null || undefined} role="group" aria-label="보기">
        {quiz.options.map((o, i) => {
          const is = stateOf(i);
          // 답한 뒤에 보기마다 제가 무엇인지 말한다: 뜻이면 그 단어와 읽기, 단어면 읽기와 그 뜻. 자리는 처음부터 있고 글만 나중에 보인다
          const [read, other] = look === 'rows' ? [undefined, o.other && (isKo(quiz) ? <>{o.other.text}{o.other.read && <i>{o.other.read}</i>}</> : [o.read, o.other.text].filter(Boolean).join(' · '))] : [o.read, o.other?.text];
          return (
            <button key={o.text} type="button" className="opt" lang={isKo(quiz) ? undefined : tag} data-is={is} disabled={shown !== null} aria-label={is ? `${o.text} ${is === 'right' ? '맞음' : '틀림'}` : undefined} onClick={() => answer({ form: 'choice', pick: i })} data-learn>
              {read && <small className="opt-read">{read}</small>}
              <span>{is && look === 'rows' && <i className="opt-mark" aria-hidden="true"><Icon name={is === 'right' ? 'check' : 'close'} size={16} /></i>}{o.text}</span>
              {other && <small lang={isKo(quiz) ? tag : undefined}>{other}</small>}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** 물음의 종이. 답하면 같은 자리에서 답의 종이가 된다 */
function Ask({ p, quiz, shown, menu }: { p: QuizState; quiz: ChoiceQuiz; shown: Answered | null; menu: ReactNode }) {
  const { word, read, ko, before, after, lineKo, say } = quiz.show;
  const tag = langTag(quiz.lang);
  const { snapshot } = useAppState();
  const { pinyin } = prefsOf(snapshot.settings).look;
  const item = p.items[quiz.itemId];
  const right = shown?.result.right;
  const picked = shown?.answer.form === 'choice' ? quiz.options[shown.answer.pick]?.text : undefined;
  const wrong = shown && !shown.result.ok ? picked : undefined;
  /** 틀리게 누른 말은 첫 빈칸의 위에만. 간체는 위에 물은 글자가 있어 적지 않는다(보기에 표시된다) */
  const hole = (filled?: string, isFirst = quiz.kind !== 'script') => (shown ? <span className="gap" data-ok data-no={wrong !== undefined || undefined}>{wrong !== undefined && isFirst && <del>{wrong}</del>}{filled ?? right}</span> : <span className="gap"><span className="vh">빈칸</span></span>);
  switch (quiz.kind) {
    case 'pickBlank': {
      const line = shown && quiz.show.ref ? sentenceAt(snapshot, quiz.show.ref) : null;
      // 보기는 기본형이고, 답한 뒤에는 문장에 쓰인 꼴이 들어간다
      const used = line ? line.text.slice(before!.length, line.text.length - after!.length) : undefined;
      return <Paper><Title isHidden>빈칸</Title>{menu && <div className="ask-menu"><Hear text={line?.text ?? ''} lang={quiz.lang} />{menu}</div>}<p className="ask-big" lang={tag} data-learn>{before}{hole(used)}{after}</p>{shown && <p className="ask-lineko" data-learn>{lineKo || ko}</p>}</Paper>;
    }
    case 'colloc': {
      const lines = quiz.show.lines ?? [{ before: before!, after: after! }];
      return <Paper><Title isHidden>연어의 빈칸</Title>{menu && <div className="ask-menu"><Hear text={item?.lemma ?? ''} lang={quiz.lang} />{menu}</div>}<ul className="spine" lang={tag} data-learn>{lines.map((l, i) => <li key={l.before + l.after}><span>{l.before.trim()}</span>{hole(undefined, !i)}<span>{l.after.trim()}</span></li>)}</ul>{shown && <p className="ask-ko" data-learn>{ko}</p>}</Paper>;
    }
    case 'particle': return <Paper><Title isHidden>불변화사</Title>{menu && <div className="ask-menu"><Hear text={item?.lemma ?? ''} lang={quiz.lang} />{menu}</div>}<p className="slot" lang={tag} data-learn>{before} {hole()}{after}</p><p className="ask-ko" data-learn>{ko}</p>{shown && <Line p={p} quiz={quiz} />}</Paper>;
    case 'measure': return <Paper><Title isHidden>양사</Title>{menu && <div className="ask-menu"><Hear text={`一${right}${word}`} lang={quiz.lang} />{menu}</div>}<p className="slot" lang={tag} data-learn>一{hole()}{word}</p>{shown ? <p className="ask-ko" data-learn>{read && `${read} · `}{ko}</p> : <p className="ask-lineko" data-learn>{ko}</p>}</Paper>;
    case 'script': return <Paper><Title className="note">간체</Title>{menu && <div className="ask-menu"><Hear text={item?.lemma ?? ''} lang={quiz.lang} />{menu}</div>}<p className="slot" lang="zh-Hans" data-learn>{word}</p><Icon name="down" size={24} /><p className="slot" lang={tag} data-learn>{hole()}</p>{shown && <p className="ask-ko" data-learn>{item?.read && `${item.read} · `}{ko}</p>}</Paper>;
    default: break;
  }
  if (shown) return <Paper isDone><Title isHidden>답</Title><Answer p={p} quiz={quiz} uses={shown.uses} isOk={shown.result.ok} menu={menu} /></Paper>;
  if (say) return <Paper><Title isHidden>소리</Title><Ring text={say} lang={quiz.lang} /></Paper>;
  return (
    <Paper>
      <Title isHidden>{word ? '단어' : '뜻'}</Title>
      {word ? <><p className="ask-word" lang={tag} data-learn>{word}</p>{read && pinyin === 'always' && <p className="flash-read" data-learn>{read}</p>}<Hear text={word} lang={quiz.lang} /></> : <p className="ask-word" data-ko data-learn>{ko}</p>}
    </Paper>
  );
}
const Paper = ({ isDone, children }: { isDone?: boolean; children: ReactNode }) => <div className="ask" data-done={isDone || undefined}>{children}</div>;

/** 큰 소리 단추와 [느리게] */
export function Ring({ text, lang, size }: { text: string; lang: Lang; size?: 'sm' }) {
  const now = useSound(QUIZ_SOUND);
  const trouble = soundTrouble(now, langName(lang));
  return (
    <div className="ring-box" data-size={size}>
      <button type="button" className="flash-sound" aria-label={now.playing ? '멈춤' : '다시 듣기'} data-on={now.playing || undefined} onClick={() => sound.toggle(QUIZ_SOUND, text, lang)}><Icon name="sound" size={size ? 34 : 46} /></button>
      <Slow onPlay={() => sound.slow(QUIZ_SOUND, text, lang)} />
      {trouble && <p className="note" role="status">{trouble}</p>}
    </div>
  );
}
export function Hear({ text, lang }: { text: string; lang: Lang }) {
  const { playing } = useSound(QUIZ_SOUND);
  return <IconButton label={playing ? '멈춤' : '듣기'} icon={<Icon name={playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(QUIZ_SOUND, text, lang)} />;
}

/** 그 말의 예문. 빈칸이 아닌 문제에는 엔진이 적어 둔 첫 문장 */
export function lineOf(p: QuizState, quiz: Asked, s: ReturnType<typeof useAppState>['snapshot']): (FixSentence & { r: [number, number][] }) | null {
  const ref = quiz.show.ref ?? p.refs[quiz.itemId];
  const line = ref ? sentenceAt(s, ref) : null;
  return line && { ...line, r: line.spans.find((x) => x.item === quiz.itemId)?.r ?? line.spans[0]?.r ?? [] };
}
export function Line({ p, quiz }: { p: QuizState; quiz: Asked }) {
  const { snapshot } = useAppState();
  const line = lineOf(p, quiz, snapshot);
  if (!line) return null;
  const cuts = [...line.r].sort((a, b) => a[0] - b[0]);
  return (
    <div>
      <p className="ask-line" lang={langTag(quiz.lang)} data-learn>{cuts.map(([from, to], i) => <span key={from}>{line.text.slice(cuts[i - 1]?.[1] ?? 0, from)}<b>{line.text.slice(from, to)}</b></span>)}{line.text.slice(cuts.at(-1)?.[1] ?? 0)}</p>
      {line.ko && <p className="ask-lineko" data-learn>{line.ko}</p>}
    </div>
  );
}

/** 답의 종이: 말, 뜻, 예문, 자리가 되는 만큼의 쓰임 줄. 잘린 줄은 보이지 않는다 */
export function Answer({ p, quiz, uses, isOk, menu, hasWord = true }: { p: QuizState; quiz: Asked; uses: Use[]; isOk: boolean; menu: ReactNode; hasWord?: boolean }) {
  const { snapshot } = useAppState();
  const { pinyin } = prefsOf(snapshot.settings).look;
  const item = p.items[quiz.itemId]!;
  const lines = useLines(uses, quiz.itemId, isOk ? 'ok' : 'miss');
  const [n, setN] = useState(lines.length);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => setN(lines.length), [lines.length]);
  // 글자가 크면 종이가 스스로 밀리므로 줄이지 않는다
  useLayoutEffect(() => { const el = box.current?.parentElement; if (el && n > 0 && document.documentElement.dataset.text !== 'large' && el.scrollHeight > el.clientHeight + 1) setN(n - 1); });
  const of = { word: item.lemma, ko: item.ko, lang: quiz.lang };
  return (
    <div className="ask-answer" ref={box}>
      <div className="ask-top">{hasWord ? <p><b lang={langTag(quiz.lang)} data-learn>{item.lemma}</b>{item.read && pinyin !== 'hidden' && <span data-learn>{item.read}</span>}</p> : <p className="ask-ko" data-learn>{item.ko}</p>}<Hear text={item.lemma} lang={quiz.lang} />{menu}</div>
      {hasWord && <p className="ask-ko" data-learn>{item.ko}</p>}
      {quiz.kind !== 'write' && <Line p={p} quiz={quiz} />}
      <Uses lines={lines.slice(0, n)} of={of} />
    </div>
  );
}

// ── 쳐 넣기 ──

const TYPING: Partial<Record<Asked['kind'], string>> = { write: '문장 쓰기', collocType: '연어 쓰기', dictate: '받아쓰기' };

function Typing({ p, quiz, shown, answer, menu, undo }: Shared & { quiz: TypedQuiz; undo: ReactNode }) {
  const { snapshot } = useAppState();
  const line = quiz.kind === 'spell' ? lineOf(p, quiz, snapshot) : null;
  const { say, ko, lines } = quiz.show;
  const tag = langTag(quiz.lang);
  const isWrite = quiz.kind === 'write';
  const done = shown?.answer.form === 'typed' ? { text: shown.answer.text, result: shown.result } : null;
  const item = p.items[quiz.itemId]!;
  const [whole] = isWrite && quiz.lang !== 'en' ? answerParts(quiz) : [quiz.answer];
  return (
    <>
      <Title isHidden>{TYPING[quiz.kind] ?? (quiz.lang === 'en' ? '철자' : '병음')}</Title>
      <div className="type-ask">
        {say ? <Ring text={say} lang={quiz.lang} size="sm" />
          : isWrite ? <p className="type-line-ko" data-learn>{ko}</p>
          : quiz.kind === 'collocType' ? <><p className="type-ko" data-learn>{ko}</p><ul className="spine" lang={tag} data-learn>{lines!.map((l, i) => <li key={i}><span>{l.before}</span><span className="gap" data-ok={done ? true : undefined}><span {...(!done && { className: 'gap-room', 'aria-hidden': true })}>{item.lemma}</span></span><span>{l.after}</span></li>)}</ul></>
          : quiz.kind === 'spell' && <><p className="type-ko" data-learn>{ko}</p>{line && line.r[0] && <p className="ask-line" lang={langTag(quiz.lang)} data-learn>{line.text.slice(0, line.r[0][0])}<span className="gap"><span className="vh">빈칸</span></span>{line.text.slice(line.r.at(-1)![1])}</p>}</>}
      </div>
      {done ? (
        <>
          {isWrite && quiz.lang === 'en' ? <WriteBoth quiz={quiz} text={done.text} diff={done.result.diff} end={<Hear text={whole} lang={quiz.lang} />} /> : <TypedAnswer quiz={quiz} text={done.text} result={done.result} item={item} />}
          {isWrite && quiz.lang !== 'en' && <div className="order-both"><section><h2>원래 문장<span><Hear text={whole} lang={quiz.lang} /></span></h2><p lang={tag} data-learn>{whole}</p></section></div>}
          <Paper isDone><Answer p={p} quiz={quiz} uses={shown!.uses} isOk={done.result.ok} menu={menu} hasWord={isWrite} /></Paper>
        </>
      ) : <Typed quiz={quiz} hasHint={prefsOf(snapshot.settings).practice.hint} undo={undo} onAnswer={(text, hinted) => answer({ form: 'typed', text, ...(hinted && { hinted }) })} />}
    </>
  );
}

// ── 판의 끝 ──

const DONE = { miss: ['1', '몰랐음'], block: ['1', '말하기에서 막힘'], hard: ['2', '어려움'], right: ['3', '알았음'] } as const;

function QuizOver({ p }: { p: QuizState }) {
  const app = useApp();
  const { snapshot, recent, now, pick } = useAppState();
  const end = quizEnd(p);
  const [item, setItem] = useState<string | null>(null);
  /** 문장 쓰기는 다른 말로 써도 되는 때가 있다: 다른 것을 틀림으로 세지 않고, 복습에 넣는 것도 켜 두지 않는다 */
  const isWrite = p.mode === 'write';
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set(isWrite ? end.missedNoCard.map((x) => x.itemId) : []));
  const ids = end.missedNoCard.map((x) => x.itemId).filter((id) => !off.has(id));
  const rows = p.quiz.slice(0, Math.min(p.first, p.results.length)).map((quiz, i) => ({ quiz, result: p.results[i]!, item: p.items[quiz.itemId]! }));
  const counted = rows.flatMap((r) => (r.result.counted === 'none' ? [] : [{ ...r, how: r.result.counted }]));
  const only = rows.filter((r) => r.result.counted === 'none');
  /** 틀렸다가 판 끝에 다시 맞힌 말(섞어서는 다른 종류로 다시 묻는다. 한 판에 한 말은 한 번이다) */
  const fixed = new Set(p.quiz.slice(p.first).flatMap((q, i) => (p.results[p.first + i]?.ok ? [q.itemId] : [])));
  const isFixed = ({ quiz, result }: (typeof rows)[number]) => !result.ok && fixed.has(quiz.itemId);
  const again = rows.filter(isFixed).length;
  const last = pick ?? snapshot.settings.practice;
  const pool = usePool(last?.select ?? null);
  const hasMore = useMemo(() => !last || !pool || quizCount(snapshot, recent, last.select, p.mode, now, pool) > 0, [last, pool, snapshot, recent, p.mode, now]);
  const goAgain = () => { if (last && pool) { flushSync(() => { void app.startRound({ ...last, kind: p.mode }, pool); }); focusField(); } };
  const flip = (id: string) => { const next = new Set(off); if (!next.delete(id)) next.add(id); setOff(next); };
  const close = <Button label="닫기" size="lg" variant="primary" width="100%" onClick={app.closePractice} />;
  return (
    <>
    <Frame
      step="quiz-done" className="frame-flash-done" top={<TopBar leave={{ label: '연습 닫기', onPress: app.closePractice }} />}
      foot={<div className="foot-stack">{last && hasMore && <Button label="한 판 더" size="md" variant="ghost" width="100%" isDisabled={!pool} onClick={goAgain} />}{ids.length ? <Button label={`${ids.length}개 복습에 넣기`} size="lg" variant="primary" width="100%" onClick={() => app.addQuiz(ids)} /> : close}</div>}
    >
      <Title className="over-n"><b className="num">{isWrite ? end.asked : end.right}</b> <span>{isWrite ? `문장 · 원래와 같음 ${end.right}` : `/ ${end.asked} 맞힘${again > 0 ? ` · 다시 맞힘 ${again}` : ''}`} · {Math.max(1, Math.round(end.secs / 60))}분</span></Title>
      {counted.length > 0 && (
        <section className="over">
          <h2>복습에 반영<span className="num">{counted.length}</span></h2>
          <ul>{counted.map(({ quiz, item, how, result }) => (
            <li key={`${quiz.kind}:${quiz.itemId}`}><button type="button" className="over-row" onClick={() => setItem(quiz.itemId)}><i className="grade-dot" data-grade={DONE[how][0]} aria-hidden="true" /><span data-learn><b lang={langTag(quiz.lang)}>{item.lemma}</b><small>{item.ko}</small></span><em>{result.next !== undefined && <b className="num">{dayText(result.next, p.day)}</b>}{result.near ? '한 글자 다름' : result.tone ? '성조만 다름' : DONE[how][1]}</em></button></li>
          ))}</ul>
        </section>
      )}
      {only.length > 0 && (
        <section className="over">
          <h2>기록만<span className="num">{only.length}</span></h2>
          <p className="over-words" data-learn>{only.map((r) => <button type="button" key={`${r.quiz.kind}:${r.quiz.itemId}`} onClick={() => setItem(r.quiz.itemId)} lang={langTag(r.quiz.lang)} data-x={(!r.result.ok && !isWrite) || undefined}>{!r.result.ok && !isWrite && <Icon name={isFixed(r) ? 'replay' : 'close'} size={14} />}{r.item.lemma}</button>)}</p>
        </section>
      )}
      {end.missedNoCard.length > 0 && (
        <section className="over">
          <h2>복습에 없는 말<span className="num">{!isWrite && '틀림 '}{num(end.missedNoCard.length)}</span></h2>
          <ul className="nb-list">{end.missedNoCard.map((m) => <li key={m.itemId} className="nb-row"><button type="button" className="ready" aria-pressed={!off.has(m.itemId)} onClick={() => flip(m.itemId)}><span className="tick" aria-hidden="true">{!off.has(m.itemId) && <Icon name="check" size={18} />}</span><span className="nb-word" data-learn><span lang={langTag(p.quiz.find((q) => q.itemId === m.itemId)!.lang)}>{m.word}</span></span><span className="nb-ko" data-learn>{m.ko}</span></button><IconButton label={`${m.word} 자세히`} icon={<Icon name="more" size={20} />} variant="ghost" size="sm" onClick={() => setItem(m.itemId)} data-learn /></li>)}</ul>
        </section>
      )}
      {p.added.length > 0 && <p className="note" role="status">복습에 넣음 {p.added.length} · 내일부터</p>}
    </Frame>
    <ItemSheet itemId={item} onClose={() => setItem(null)} />
    </>
  );
}
