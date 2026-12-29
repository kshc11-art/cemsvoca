// 새 단어: 덱에서 아직 만나지 않은 단어를 한 장씩 본다(0.13.0). 앞과 뒤가 같은 종이이고, 앞에서는 읽기와 뜻과 번역의 자리가 비어 있다.
// 답은 넷이다: 몰랐음, 어려움, 알았음(몇 주 뒤에 한 번 확인), 쉬움(복습 없음). 무엇이 되는지는 엔진(deckday.ts)이 정한다.
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { CheckStep, DayState, Deck, FlagWhy, Grade, Item, LibEntry } from '../../engine/index.ts';
import { attrsOf, groupOf, markItem, partOf, prefsOf, sortBack, sortPage, sortWords } from '../../engine/index.ts';
import { checkSound, isHeard, leftIn, useApp, useAppState } from '../app.ts';
import { answerParts } from '../attrs.ts';
import { dayText, GROUP, langName, langTag, num, partName, posName } from '../format.ts';
import { Icon } from '../icons.tsx';
import { AiMark, AttrLine, Cautions } from '../parts/Attrs.tsx';
import { Frame, Progress, Title, TopBar } from '../parts/Frame.tsx';
import type { Mark } from '../parts/pieces.ts';
import { GRADE, Grades } from '../parts/Results.tsx';
import { Slow } from '../parts/Turns.tsx';
import { useLines, Uses } from '../parts/Uses.tsx';
import { Marked, Words } from '../parts/Words.tsx';
import { FixButton } from '../sheets/FixSheet.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { Tags } from '../sheets/TagSheet.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { FlagButton } from './Review.tsx';

type Props = { day: DayState; step: CheckStep; onAnswer: (g: Grade) => void; onBack: () => void; /** 이 문장을 제외: 같은 단어가 다음 예문으로 남는다 */ onFlag: (why: FlagWhy) => void; onLeave: () => void };

export function Check({ day, step, onAnswer, onBack, onFlag, onLeave }: Props) {
  const app = useApp();
  const state = useAppState();
  const { snapshot } = state;
  const { item, entry, sentence, deck, next, uses, more, canBack } = step;
  const { show, look } = prefsOf(snapshot.settings);
  const [isOpen, setOpen] = useState(show.koFirst);
  const [isDetail, setDetail] = useState(false);
  const isZh = entry.lang !== 'en';
  const tag = langTag(entry.lang);
  const [wordKey, lineKey] = checkSound(entry);
  const [word, line] = [useSound(wordKey), useSound(lineKey)];
  const trouble = soundTrouble(word, langName(entry.lang)) ?? soundTrouble(line, langName(entry.lang));
  const mean = useRef<HTMLParagraphElement>(null);
  const open = () => {
    setOpen(true);
    // 소리로 만나는 말은 뒤에서 문장을 듣는다. 아이폰은 누른 순간에만 소리를 낸다
    if (isHeard(step)) sound.play(lineKey, sentence.text, sentence.lang);
  };
  // 누른 단추가 없어진다: 초점은 나온 뜻으로
  useEffect(() => { if (isOpen && !show.koFirst) mean.current?.focus({ preventScroll: true }); }, [isOpen, show.koFirst]);
  const marks = useMemo<Mark[]>(() => sentence.spans.map((sp) => ({ key: item.id, ranges: sp.r, state: 'key' })), [sentence, item.id]);
  const hasRead = isZh && sentence.read !== undefined && look.pinyin !== 'hidden';
  const lines = useLines(uses, item.id, 'ok');
  const isStar = snapshot.marks.some((m) => m.itemId === item.id && m.star);
  const back = backName(day);
  const isAi = entry.ex.find((x) => x.text === sentence.text)?.ai === true;
  const { learned, total } = goalOf(day);
  const left = leftIn(state, deck.id);
  const today = day.day;
  return (
    <>
      <Frame
        step={`check:${entry.id}`} isOpen={isOpen} className="frame-new"
        top={
          <>
            <TopBar leave={{ label: '홈으로', onPress: onLeave }} end={<span className="count num" aria-label={`새 단어 ${total} 중 ${learned}`}>{learned} / {total}</span>}><Progress index={learned - 1} total={total} label="새 단어" /></TopBar>
            <p className="new-far"><span data-learn>{deck.name}</span>{left !== undefined && <span>덱에 <b className="num">{num(left)}</b> 남음</span>}</p>
          </>
        }
        foot={isOpen
          ? <Grades when={{ 1: dayText(next[1], today), 2: dayText(next[2], today), 3: `${dayText(next[3], today)} 한 번`, 4: '복습 없음' }} onGrade={onAnswer} />
          : <Button label="뜻 보기" size="lg" variant="primary" width="100%" onClick={open} />}
      >
        <div className="paper" data-more={isOpen || undefined}>
          <div className="paper-in">
            <Title isHidden>단어</Title>
            <div className="new-top">
              <div>
                <p className="new-word" lang={tag} data-learn>{item.lemma}</p>
                {item.read && look.pinyin !== 'hidden' && <Hidden className="new-read" isOpen={isOpen}>{item.read}</Hidden>}
                <p className="new-ko" ref={mean} tabIndex={-1} data-hid={!isOpen || undefined}><span data-learn>{item.ko}</span></p>
                <p className="new-kind">{kindOf(item, entry)}<AttrLine parts={answerParts(attrsOf(item), snapshot.uploads ?? [])} /></p>
              </div>
              <Hear label="단어 듣기" isOn={word.playing} onPress={() => sound.toggle(wordKey, item.lemma, entry.lang)} />
            </div>
            <div className="new-line">
              {isZh ? <Words sentence={sentence} marks={marks} size="card" hasRead={hasRead} when={isOpen ? 'answer' : 'front'} /> : <p className="new-say" lang={tag} data-learn><Marked text={sentence.text} at={sentence.spans.flatMap((sp) => sp.r)} /></p>}
              {(sentence.ko || isAi) && <Hidden className="new-under" isOpen={isOpen} isNone={!sentence.ko}>{sentence.ko}{isAi && <AiMark />}</Hidden>}
              <div className="new-says">
                <Hear label="문장 듣기" isOn={line.playing} onPress={() => sound.toggle(lineKey, sentence.text, sentence.lang)} />
                <Slow onPlay={() => sound.slow(lineKey, sentence.text, sentence.lang)} />
                {isOpen && <FlagButton onFlag={onFlag} />}
              </div>
            </div>
            {isOpen && <Cautions item={item} />}
            {trouble && <p className="note" role="status">{trouble}</p>}
            {isOpen && <Uses lines={lines} of={{ word: item.lemma, ko: item.ko, lang: entry.lang }} />}
            {isOpen && more.length > 0 && <More list={more} lang={entry.lang} isFirst={!sentence.ko} />}
          </div>
          {(isOpen || canBack) && (
            <div className="new-acts">
              {canBack && (isOpen ? <IconButton label={back} icon={<Icon name="undo" size={20} />} variant="ghost" size="sm" onClick={onBack} />
                : <Button label={back} icon={<Icon name="undo" size={18} />} variant="ghost" size="sm" onClick={onBack} />)}
              {isOpen && (
                <>
                  <IconButton label="북마크" aria-pressed={isStar} variant="ghost" size="sm" icon={<Icon name="star" size={20} filled={isStar} />} onClick={() => app.outside((s, c) => markItem(s, item.id, { star: !isStar }, c))} />
                  {show.tags && <Tags itemId={item.id} look="button" />}
                  <FixButton target={{ ref: sentence.ref, itemIds: [item.id], entry }} />
                  <Button label="자세히" variant="ghost" size="sm" onClick={() => setDetail(true)} />
                </>
              )}
            </div>
          )}
        </div>
      </Frame>
      <ItemSheet itemId={isDetail ? item.id : null} entry={isDetail ? entry : null} isAsking onClose={() => setDetail(false)} />
    </>
  );
}

/** 거두는 단추의 이름. 거둘 것이 문장 제외이면 그 문장이 돌아온다 */
const backName = ({ check }: DayState): string => (check?.undo?.flag ? '제외한 문장 다시' : '앞 단어 다시');

/** 이 자리의 일: 오늘 새로 배운 수(몰랐음과 어려움)와, 그 수가 닿으면 오늘의 새 단어가 다 되는 수 */
function goalOf(day: DayState): { learned: number; total: number } {
  const k = day.check!;
  const learned = sortOf(day).filter((x) => x.g <= 2).length;
  return { learned, total: learned + Math.min(Math.max(1, (k.limit ?? 2 * Math.max(1, k.quota)) - k.pending), Math.max(1, k.feed.length - k.at)) };
}

/** 단어, 구동사, 표현이나 품사. 뜻을 알려 주지 않으므로 앞에도 있다 */
function kindOf(item: Item, entry: LibEntry): string {
  const group = groupOf(entry);
  const split = item.extra?.separable;
  return [group === 'word' ? posName(item) : GROUP[group], split && `분리 ${split}`].filter(Boolean).join(' · ');
}

/** 뒤에서 채워질 자리. 글자가 자리를 그대로 차지하고 있어 채워질 때 아무것도 움직이지 않는다 */
function Hidden({ isOpen, isNone = false, className, children }: { isOpen: boolean; isNone?: boolean; className?: string; children: ReactNode }) {
  return <p className={className} data-hid={(!isOpen && !isNone) || undefined}><span data-learn>{children}</span></p>;
}

function Hear({ label, isOn, onPress }: { label: string; isOn: boolean; onPress: () => void }) {
  return <IconButton label={isOn ? '멈춤' : label} icon={<Icon name={isOn ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={onPress} />;
}

/** 다른 예문. 첫 문장에 번역이 없으면 펼쳐져 있다 */
function More({ list, lang, isFirst }: { list: CheckStep['more']; lang: LibEntry['lang']; isFirst: boolean }) {
  const [isAll, setAll] = useState(isFirst);
  if (!isAll) return <button type="button" className="new-open" onClick={() => setAll(true)}>예문 {list.length}개 더<Icon name="down" size={18} /></button>;
  return (
    <ul className="new-more">
      {list.map((x) => (
        <li key={x.text}>
          <div>
            <p className="use-text" lang={langTag(lang)} data-learn>{x.text}</p>
            {x.ko && <p className="use-ko" data-learn>{x.ko}</p>}
            {x.other && <p className="note">다른 뜻{x.otherKo && <span data-learn> · {x.otherKo}</span>}</p>}
          </div>
          <OtherSound text={x.text} lang={lang} />
        </li>
      ))}
    </ul>
  );
}
function OtherSound({ text, lang }: { text: string; lang: string }) {
  const key = `check:more:${text}`;
  return <Hear label="예문 듣기" isOn={useSound(key).playing} onPress={() => sound.toggle(key, text, lang)} />;
}

type Sorted = { entry: LibEntry; g: Grade; day: number | null };
/** 이 자리에서 지나온 단어와 그 답. 쓸 예문을 모두 제외해 지나간 단어는 답이 없다. 남은 카드의 모양이 답이다: 후보는 몰랐음, 확인의 카드는 알았음, 카드가 없으면 쉬움 */
function sortOf({ check, cards, day }: DayState): Sorted[] {
  const skipped = ({ id, ex }: LibEntry) => check?.out !== undefined && ex.every((x, i) => x.bad || check.out!.includes(`v:${id}:${i + 1}`));
  return (check?.feed.slice(0, check.at) ?? []).filter((e) => !skipped(e)).map((entry) => {
    const card = cards[`${entry.id}|listen`] ?? cards[`${entry.id}|read`];
    if (!card) return { entry, g: 4, day: null };
    return card.status === 'candidate' ? { entry, g: 1, day: day + 1 } : { entry, g: card.probe === undefined ? 2 : 3, day: card.dueDay ?? null };
  });
}

/** 점은 이만큼까지. 수는 아래에 적혀 있다 */
const DOTS = 24;

/** 한 자리를 마친 화면: 답마다의 수와 다음에 묻는 날, 덱에 남은 수, 오늘 새로 배운 단어 */
export function Checked({ day, canBack, onNext, onBack, onLeave }: { day: DayState; canBack: boolean; onNext: () => void; onBack: () => void; onLeave: () => void }) {
  const app = useApp();
  const state = useAppState();
  const [item, setItem] = useState<LibEntry | null>(null);
  const check = day.check!;
  const rows = sortOf(day);
  const learned = rows.filter((x) => x.g <= 2);
  const left = leftIn(state, check.deck.id);
  const met = check.feed.slice(0, check.at).reduce((n, e) => n + 1 + (check.twins?.[e.id]?.length ?? 0), 0);
  // 넘긴 뒤의 하루가 다음에 할 것
  const next = app.after({ type: 'next' });
  const part = next && partOf(next);
  const isOver = !next || (next.phase === 'done' && next.parts?.only !== undefined);
  const name = isOver ? '닫기' : part ? `${partName(part)}로` : '오늘 완료';
  const go = <Button label={name} size={learned.length ? 'md' : 'lg'} variant={learned.length ? 'ghost' : 'primary'} width="100%" onClick={onNext} />;
  const when = (g: Grade): string => {
    const days = rows.flatMap((x) => (x.g === g && x.day !== null ? [x.day] : [])).sort((a, b) => a - b);
    const [from, to] = [days[0], days.at(-1)];
    if (from === undefined || to === undefined) return g === 4 ? '복습 없음' : '';
    return to > from ? `${dayText(from, day.day)}부터` : `${dayText(from, day.day)}${g === 3 ? ' 한 번' : ''}`;
  };
  return (
    <>
      <Frame
        step="checked" className="frame-flash-done" top={<TopBar leave={{ label: '홈으로', onPress: onLeave }} />}
        foot={<div className="foot-stack">{go}{learned.length > 0 && <Button label={`${Math.min(30, learned.length)}장 한 번 더`} size="lg" variant="primary" width="100%" onClick={() => app.flashThese(learned.map((x) => x.entry.id), check.lang)} />}</div>}
      >
        <div className="new-end">
          <Title className="new-n"><b className="num">{learned.length}</b> <span>새로 배움 · {Math.max(1, Math.round(check.secs / 60))}분</span></Title>
          {canBack && <Button label={backName(day)} icon={<Icon name="undo" size={18} />} variant="ghost" size="sm" onClick={onBack} />}
        </div>
        <div className="flash-days">
          <ul>{([1, 2, 3, 4] as Grade[]).map((g) => {
            const n = rows.filter((x) => x.g === g).length;
            return <li key={g}><span aria-hidden="true">{Array.from({ length: Math.min(n, DOTS) }, (_, i) => <i key={i} data-grade={g} />)}</span><p><b>{GRADE[g]} <span className="num">{n}</span></b><small>{when(g)}</small></p></li>;
          })}</ul>
        </div>
        {left !== undefined && <p className="flash-left"><span>덱에 남은 단어</span><span className="num">{num(left + met)} <span aria-hidden="true">→</span><span className="vh">에서</span> <b>{num(left)}</b></span></p>}
        {learned.length > 0 && (
          <section className="over">
            <h2>한 번 더 볼 단어<span className="num">{learned.length}</span></h2>
            <ul>{learned.map((x) => (
              <li key={x.entry.id}>
                <button type="button" className="over-row" onClick={() => setItem(x.entry)}>
                  <i className="grade-dot" data-grade={x.g} aria-hidden="true" /><span data-learn><b lang={langTag(x.entry.lang)}>{x.entry.lemma}</b><small>{x.entry.ko}</small></span><em>{GRADE[x.g]}</em>
                </button>
              </li>
            ))}</ul>
          </section>
        )}
      </Frame>
      <ItemSheet itemId={item?.id ?? null} entry={item} onClose={() => setItem(null)} />
    </>
  );
}

const PAGE = 20;
/** 한 쪽에 센 시간은 여기까지(초). 켜 둔 채 자리를 비운 것은 세지 않는다 */
const PAGE_SECS = 180;
type Page = { rows: LibEntry[]; on: ReadonlySet<string> };

/** 아는 단어 먼저 빼기: 스무 개씩 보고 모르는 것만 누른다. 누르면 뜻이 보이고 새 단어로 남는다. 누르지 않은 것은 카드 없이 넘어간다 */
export function Scan({ deck, onClose }: { deck: Pick<Deck, 'id'>; onClose: () => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const next = () => sortPage(app.get().snapshot, deck.id, PAGE);
  const [page, setPage] = useState<Page>(() => ({ rows: next(), on: new Set() }));
  /** 앞의 쪽. 하나만 되돌린다 */
  const [last, setLast] = useState<Page | null>(null);
  /** 이번에 지나온 수와 그 가운데 새 단어로 남긴 수 */
  const [seen, setSeen] = useState({ n: 0, fresh: 0 });
  const from = useRef(performance.now());
  const { rows, on } = page;
  const first = snapshot.decks?.find((d) => d.id === deck.id)?.first?.length ?? 0;
  /** 이 쪽 다음에 남은 수 */
  const rest = Math.max(0, (snapshot.status?.[deck.id]?.unseen ?? 0) - first - rows.length);
  // 다음 단어를 읽는 동안 빈 쪽이었으면 읽은 뒤에 채운다
  useEffect(() => { if (!rows.length) { const more = sortPage(snapshot, deck.id, PAGE); if (more.length) setPage({ rows: more, on: new Set() }); } }, [snapshot, deck.id, rows.length]);
  const flip = (id: string) => { const to = new Set(on); if (!to.delete(id)) to.add(id); setPage({ rows, on: to }); };
  const ids = ({ rows: list }: Page) => list.map((e) => e.id);
  const go = () => {
    const secs = Math.min(PAGE_SECS, Math.round((performance.now() - from.current) / 1000));
    if (!app.outside((s, c) => sortWords(s, deck.id, ids(page), [...on], c, secs))) return;
    setLast(page);
    setSeen({ n: seen.n + rows.length, fresh: seen.fresh + on.size });
    setPage({ rows: next(), on: new Set() });
    from.current = performance.now();
  };
  const back = () => {
    if (!last || !app.outside((s, c) => sortBack(s, deck.id, ids(last), [...last.on], c))) return;
    setPage(last);
    setSeen({ n: seen.n - last.rows.length, fresh: seen.fresh - last.on.size });
    setLast(null);
    from.current = performance.now();
  };
  const isOver = !rows.length && !rest;
  const sum = { n: seen.n + rows.length, fresh: seen.fresh + on.size };
  return (
    <Frame
      step={`scan:${seen.n}:${isOver}`} className="frame-scan"
      top={<TopBar leave={{ label: '닫기', onPress: onClose }} end={rows.length > 0 && <span className="count num">{seen.n + 1}~{sum.n}</span>}><Title className="step-title">{isOver ? '모두 봄' : '모르는 것만 누르기'}</Title></TopBar>}
      foot={
        <div className="foot-stack">
          <p className="scan-sum" role="status"><span>아는 것 <b className="num">{num(sum.n - sum.fresh)}</b></span><span>새 단어로 <b className="num">{num(sum.fresh)}</b></span></p>
          <div className="scan-foot">
            <IconButton label="앞의 쪽 다시" icon={<Icon name="undo" />} variant="secondary" size="lg" isDisabled={!last} onClick={back} />
            {isOver ? <Button label="닫기" size="lg" variant="primary" width="100%" onClick={onClose} /> : <Button label={rest ? `다음 ${Math.min(PAGE, rest)}개` : '완료'} size="lg" variant="primary" width="100%" isDisabled={!rows.length} onClick={go} />}
          </div>
        </div>
      }
    >
      <div className="scan" role="group" aria-label="단어">
        {rows.map((e) => {
          const isOn = on.has(e.id);
          return <button key={e.id} type="button" aria-pressed={isOn} onClick={() => flip(e.id)} data-learn><b lang={langTag(e.lang)}>{e.lemma}</b><small>{isOn && [e.read, e.ko].filter(Boolean).join(' ')}</small></button>;
        })}
      </div>
    </Frame>
  );
}
