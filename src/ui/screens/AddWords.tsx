// 단어 넣기: 적거나 붙여 넣은 단어 여럿을 찾아 뜻을 정하고 한 번에 넣는다. 못 찾은 단어와 문장이 없는 단어는 바깥 AI에 묻고 그 답을 넣는다.
// 단어 하나는 표현장의 검색에서 넣는다. 적던 것은 앱이 닫혀도 남는다.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Switch } from '@astryxdesign/core/Switch';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { Answer, Changes, Clock, DictEntry, Item, LibEntry, MainlandReads, Row, Snapshot, WordChoice, WordHit, WordLine } from '../../engine/index.ts';
import { askFor, askLater, findWords, mainlandReads, notebook, parseWords, readAnswer, skippedWords, takeAnswers, takeWords, unknownWords } from '../../engine/index.ts';
import { clock, todayIn, useApp, useAppState } from '../app.ts';
import { applyChanges } from '../changes.ts';
import { langTag, num, whenOf } from '../format.ts';
import { Icon } from '../icons.tsx';
import { AiMark } from '../parts/Attrs.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { Leader } from '../parts/Leader.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { NotSaved, WordSheet } from '../sheets/WordSheet.tsx';
import { type Added, addedIn, backForAnswer, countPicks, formsOf, groupsIn, hintOf, isBlank, isHeld, keepWordDraft, leaveForAnswer, type Picks, picksOf, textOf, togglePick, type WordDraft, wordDraft } from '../words.ts';

type Go = (patch: Partial<WordDraft>) => void;
/** n: 누른 단추에 적힌 수 */
type Put = (n: number, make: (s: Snapshot, c: Clock) => Changes, patch: Partial<WordDraft>) => void;

/** at: 무엇을 하러 들어왔는지. 적거나, 모르는 단어를 물으러 */
export function AddWords({ at }: { at: 'write' | 'ask' }) {
  const app = useApp();
  const { snapshot } = useAppState();
  // 바깥 AI에 묻는 동안 앱이 닫혔다가 다시 열렸으면 답을 넣는 화면부터
  const [draft, setDraft] = useState((): WordDraft => (at === 'write' ? wordDraft() : { ...wordDraft(), step: backForAnswer() ? 'answer' : 'unknown' }));
  /** 방금 넣은 수. 있으면 넣은 후의 화면이다 */
  const [added, setAdded] = useState<(Added & { n: number }) | null>(null);
  /** 다시 읽는 중이라 받지 않았다 */
  const [isBusy, setBusy] = useState(false);
  const go: Go = useCallback((patch) => { setAdded(null); setBusy(false); setDraft((old) => ({ ...old, ...patch })); }, []);
  /** 이 기기에 적어 두는 것. 넣는 중에는 그대로 두었다가 정말 저장된 뒤에 치운다: 저장하지 못했으면 적은 것이 남아 있게 */
  const latest = useRef(draft);
  const isSaving = useRef(false);
  const keep = () => keepWordDraft(isBlank(latest.current) ? null : latest.current);
  useEffect(() => { latest.current = draft; if (!isSaving.current) keep(); }, [draft]);
  useEffect(() => () => { leaveForAnswer(false); }, []);
  const waiting = useMemo(() => unknownWords(snapshot), [snapshot]);
  const leave = () => app.show('notebook');
  /** 넣고, 그중 몇이 문장을 기다리는지 센다 */
  const put: Put = (n, make, patch) => {
    const before = app.get().snapshot;
    const saving = app.outside(make);
    setBusy(!saving);
    if (!saving) return;
    isSaving.current = true;
    setDraft({ ...draft, ...patch });
    setAdded({ n, ...addedIn(before, app.get().snapshot) });
    void saving.then((isSaved) => {
      isSaving.current = false;
      if (isSaved) return keep();
      setAdded(null);
      setDraft(draft);
    });
  };

  if (added !== null) return <AddedScreen {...added} left={parseWords(draft.text).length} waiting={waiting} go={go} onClose={leave} />;
  if (draft.step === 'found') return <Found draft={draft} isBusy={isBusy} go={go} onPut={put} />;
  if (draft.step === 'unknown') return <Unknown lines={waiting} hasAnswer={draft.answer.trim() !== ''} go={go} onClose={() => (at === 'write' && draft.text.trim() ? go({ step: 'write' }) : leave())} />;
  if (draft.step === 'answer') return <Answers draft={draft} asked={waiting} isBusy={isBusy} go={go} onPut={put} />;
  return <Write draft={draft} waiting={waiting} go={go} onClose={leave} />;
}

// ── 적기 ──

function Write({ draft, waiting, go, onClose }: { draft: WordDraft; waiting: WordLine[]; go: Go; onClose: () => void }) {
  const text = useDeferredValue(draft.text);
  const lines = useMemo(() => parseWords(text), [text]);
  const skipped = useMemo(() => skippedWords(text).length, [text]);
  const zh = lines.filter((l) => l.lang !== 'en').length;
  const says = [lines.length - zh > 0 && `영어 ${lines.length - zh}`, zh > 0 && `중국어 ${zh}`, skipped > 0 && `못 읽은 줄 ${skipped}`].filter(Boolean).join(' · ');
  return (
    <Frame
      step="words" className="frame-add" top={<TopBar leave={{ label: '표현장으로', icon: 'back', onPress: onClose }}><Title className="step-title">단어 넣기</Title></TopBar>}
      foot={<Button label={lines.length ? `찾기 ${lines.length}` : '찾기'} size="lg" variant="primary" width="100%" isDisabled={!lines.length || text !== draft.text} onClick={() => go({ step: 'found' })} />}
    >
      <div className="add-text">
        <TextArea label="단어" placeholder={'한 줄에 하나\n危險\nlook after\npace: 속도'} value={draft.text} onChange={(value) => go({ text: value })} rows={10} width="100%" hasSpellCheck={false} data-learn />
        <p className="note" role="status">{says || '뜻은 : 뒤에'}</p>
      </div>
      <Waiting lines={waiting} onOpen={() => go({ step: 'unknown' })} />
    </Frame>
  );
}

/** 바깥 AI에 물을 것의 수. 있을 때만 */
export function Waiting({ lines, onOpen }: { lines: WordLine[]; onOpen: () => void }) {
  const unknown = lines.filter((l) => !l.itemId).length;
  const bare = lines.length - unknown;
  return (
    <>
      {unknown > 0 && <Leader label="모르는 단어" note="AI에 묻기" value={num(unknown)} onPress={onOpen} />}
      {bare > 0 && <Leader label="문장 없는 단어" note="대기 · AI에 묻기" value={num(bare)} onPress={onOpen} />}
    </>
  );
}

// ── 찾은 것 ──

type Looked = { lib: LibEntry[]; dict: DictEntry[]; noDict?: boolean };

/** 적은 단어들을 찾은 것. 넣은 뒤에도 자료를 다시 읽지 않고 지금의 기록으로 다시 맞춘다 */
export function useFound(lines: WordLine[]): { hits: WordHit[] | null; noDict: boolean; again: () => void } {
  const app = useApp();
  const { snapshot } = useAppState();
  const [looked, setLooked] = useState<{ lines: WordLine[]; got: Looked } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!lines.length) return;
    let here = true;
    const put = (got: Looked) => { if (here) setLooked({ lines, got }); };
    app.lookupWords(lines).then(put, () => put({ lib: [], dict: [], noDict: true }));
    return () => { here = false; };
  }, [app, lines, turn, snapshot.uploads]);
  const hits = useMemo(() => (looked?.lines === lines ? findWords(lines, snapshot, looked.got.lib, looked.got.dict) : null), [looked, lines, snapshot]);
  return { hits, noDict: looked?.got.noDict === true, again: () => setTurn((n) => n + 1) };
}

function Found({ draft, isBusy, go, onPut }: { draft: WordDraft; isBusy: boolean; go: Go; onPut: Put }) {
  const lines = useMemo(() => parseWords(draft.text), [draft.text]);
  const { hits, noDict, again } = useFound(lines);
  const [writing, setWriting] = useState<WordLine | null>(null);
  const [item, setItem] = useState<string | null>(null);
  const [entry, setEntry] = useState<LibEntry | null>(null);
  const open = (c: WordChoice) => (c.from === 'library' ? setEntry(c.entry) : c.from === 'mine' && setItem(c.item.id));
  const { snapshot, now } = useAppState();
  const rows = useMemo(() => new Map(notebook(snapshot, [], {}, 'recent', now).rows.map((r) => [r.item.id, r])), [snapshot, now]);
  const { choose: ask, ready, have, unknown } = useMemo(() => groupsIn(hits ?? []), [hits]);
  const [choose, odd] = [ask.filter((h) => !h.line.doubt), ask.filter((h) => h.line.doubt)];
  const skipped = useMemo(() => skippedWords(draft.text), [draft.text]);
  /** 사전을 읽지 못한 때의 영어 단어는 모르는 단어가 아니다 */
  const blind = noDict ? unknown.filter((h) => h.line.lang === 'en') : [];
  const lost = unknown.filter((h) => !blind.includes(h));
  const n = countPicks(hits ?? [], draft.picks);
  const toggle = (hit: WordHit, i: number) => go({ picks: togglePick(hit, draft.picks, i) });
  const take = () => {
    const picks = [...ask, ...ready].flatMap((hit) => picksOf(hit, draft.picks).map((choice) => ({ hit, choice })));
    // 뜻을 정하지 않은 것, 사전 없이 찾지 못한 것, 읽지 못한 줄은 남겨 둔다
    const left = [...ask.filter((h) => draft.picks[h.line.word] === undefined), ...blind].map((h) => h.line);
    onPut(n, (s, c) => {
      const ask = askLater(s, lost.map((h) => h.line), true);
      const ch = takeWords(applyChanges(s, ask), picks, c);
      return { ...ch, settings: ch.settings ?? ask.settings };
    }, { step: 'write', text: textOf(left, lines, skipped.map((x) => x.raw)), picks: {} });
  };
  const label = n ? `${n}개 넣기` : lost.length ? `모르는 단어 ${lost.length}개 모으기` : '넣기';
  return (
    <>
      <Frame
        step="words:found" className="frame-found" top={<TopBar leave={{ label: '단어 고치기', icon: 'back', onPress: () => go({ step: 'write' }) }}><Title className="step-title">{`단어 ${lines.length}`}</Title></TopBar>}
        foot={<div className="foot-stack">{isBusy && <NotSaved />}<Button label={label} size="lg" variant="primary" width="100%" isDisabled={!hits || (!n && !lost.length)} onClick={take} /></div>}
      >
        {!hits ? <p className="import-wait" role="status"><Spinner size="md" /> 찾는 중</p> : (
          <>
            {choose.length > 0 && <Part title="뜻 선택" n={choose.length}>{choose.map((h) => <Choose key={h.line.word} hit={h} picks={draft.picks} onToggle={toggle} onOpen={open} />)}</Part>}
            {ready.length > 0 && <Part title="넣을 것" n={ready.length}>{ready.map((h) => <Ready key={h.line.word} hit={h} picks={draft.picks} onToggle={toggle} onOpen={open} />)}</Part>}
            {odd.length > 0 && <Part title="줄 확인" n={odd.length} act={<Button label="줄 고치기" variant="secondary" size="sm" onClick={() => go({ step: 'write' })} />}>{odd.map((h) => <Odd key={h.line.word} hit={h} picks={draft.picks} onToggle={toggle} onOpen={open} />)}</Part>}
            {lost.length > 0 && <Part title="모르는 단어" n={lost.length} note="모아서 AI에 묻기">{lost.map((h) => <Lost key={h.line.word} line={h.line} onWrite={setWriting} />)}</Part>}
            {blind.length > 0 && <Part title="사전 없이 못 찾음" n={blind.length} note="연결 후 다시 찾기" act={<Button label="다시 찾기" variant="secondary" size="sm" onClick={again} />}>{blind.map((h) => <Lost key={h.line.word} line={h.line} onWrite={setWriting} />)}</Part>}
            {skipped.length > 0 && <Part title="못 읽은 줄" n={skipped.length}>{skipped.map(({ raw, why }) => <li key={raw} className="words-row got"><p className="got-raw" data-learn>{raw}</p><p className="note" data-trouble>{why}</p></li>)}</Part>}
            {have.length > 0 && <Part title="이미 있음" n={have.length}>{have.map((h) => <Have key={h.line.word} hit={h} rows={rows} onOpen={setItem} />)}</Part>}
          </>
        )}
      </Frame>
      <WordSheet line={writing} onClose={() => setWriting(null)} />
      <ItemSheet itemId={item} entry={entry} onClose={() => { setItem(null); setEntry(null); }} />
    </>
  );
}

function Part({ title, n, note, act, children }: { title: string; n: number; note?: string; act?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="words-part">
      <header><h2 className="label">{title} <span className="num">{num(n)}</span></h2>{note && <p className="note">{note}</p>}{act}</header>
      <ul className="nb-list">{children}</ul>
    </section>
  );
}

const FROM: Record<WordChoice['from'], string> = { typed: '적은 뜻', mine: '내 것', library: '자료실', dict: '사전' };
const koOf = (c: WordChoice): string => (c.from === 'library' ? c.entry.ko : c.from === 'mine' ? c.item.ko : c.ko);
const readIn = (c: WordChoice | undefined, line: WordLine): string => (c?.from === 'library' ? c.entry.read : c?.from === 'mine' ? c.item.read : c?.from === 'typed' ? line.read : undefined) ?? '';

/** 적은 꼴. 다른 꼴로 찾았으면 그것도 */
function Word({ line, found, read }: { line: Pick<WordLine, 'lang' | 'word'>; found?: string | null; read?: string }) {
  const tag = langTag(line.lang);
  return <span className="nb-word" data-learn><span lang={tag}>{line.word}</span>{found && <span className="word-found"> → <span lang={tag}>{found}</span></span>} {read && <span className="nb-read">{read}</span>}</span>;
}

type RowProps = { hit: WordHit; picks: Picks; onToggle: (hit: WordHit, i: number) => void; /** 뜻 하나의 자세히 */ onOpen: (c: WordChoice) => void };
/** 자세히를 열 수 있는 뜻: 적은 뜻과 사전의 뜻에는 더 볼 것이 없다 */
const ofChoice = (c: WordChoice | undefined): Item | LibEntry | undefined => (c?.from === 'library' ? c.entry : c?.from === 'mine' ? c.item : undefined);

/** 뜻이 여럿: 뜻마다 켜고 끈다. 둘을 켜도 된다 */
function Choose({ hit, picks, onToggle, onOpen }: RowProps) {
  const on = picksOf(hit, picks);
  const { found, groups } = formsOf(hit);
  const reads = new Set(hit.choices.map((c) => readIn(c, hit.line)).filter(Boolean));
  /** 뜻마다 무엇인지 가르는 한 줄(풀이, 연어, 예문). 하나라도 있으면 뜻이 한 줄에 하나씩 선다 */
  const hints = hit.choices.map((c) => hintOf(ofChoice(c)));
  const isWide = hints.some(Boolean);
  return (
    <li className="words-row">
      <p className="words-head"><Word line={hit.line} found={found} read={reads.size === 1 ? [...reads][0] : undefined} /><span className="nb-from">{[...new Set(hit.choices.map((c) => FROM[c.from]))].join(' · ')}</span></p>
      {groups.map(({ lemma, at }, n) => (
        <div key={lemma} className="senses" data-wide={isWide || undefined} role="group" aria-label={`${lemma ?? hit.line.word} 뜻`}>
          {(lemma || n > 0) && <span className="sense-form" lang={langTag(hit.line.lang)} data-learn>{lemma ?? hit.line.word}</span>}
          {at.map((i) => {
            const c = hit.choices[i]!;
            const read = reads.size > 1 && readIn(c, hit.line);
            const body = <>{read && <span className="nb-read">{read} </span>}{koOf(c)}{hints[i] && <small lang={langTag(hit.line.lang)}>{hints[i]}</small>}</>;
            const pick = isHeld(c) ? <span key={i} className="sense-held" data-learn>{body} <span className="nb-from">· 복습 중</span></span> : <button key={i} type="button" className="sense-pick" aria-pressed={on.includes(i)} onClick={() => onToggle(hit, i)} data-learn>{body}</button>;
            return isWide ? <div key={i} className="sense-row">{pick}{ofChoice(c) && <IconButton label={`${koOf(c)} 자세히`} icon={<Icon name="more" size={20} />} variant="ghost" size="sm" onClick={() => onOpen(c)} data-learn />}</div> : pick;
          })}
        </div>
      ))}
    </li>
  );
}

/** 물을 것이 없는 줄: 켜진 채로 나온다. 다른 뜻이 더 있으면 펼쳐서 바꾼다 */
function Ready({ hit, picks, onToggle, onOpen }: RowProps) {
  const [isWide, setWide] = useState(false);
  const on = picksOf(hit, picks);
  const [first] = useState(() => on[0] ?? 0);
  if (isWide) return <Choose hit={hit} picks={picks} onToggle={onToggle} onOpen={onOpen} />;
  const c = hit.choices[first] ?? hit.choices[0]!;
  return (
    <li className="nb-row">
      <button type="button" className="ready" aria-pressed={on.length > 0} onClick={() => onToggle(hit, on[0] ?? first)}>
        <span className="tick" aria-hidden="true">{on.length > 0 && <Icon name="check" size={18} />}</span>
        <Word line={hit.line} found={formsOf(hit).found} read={readIn(c, hit.line)} />
        <span className="nb-ko"><span data-learn>{koOf(c)}</span> <span className="nb-from">· {FROM[c.from]}</span></span>
      </button>
      {hit.choices.length > 1 && <Button label={`${hit.line.word} 다른 뜻 ${hit.choices.length - 1}`} variant="ghost" size="sm" onClick={() => setWide(true)}>{`다른 뜻 ${hit.choices.length - 1}`}</Button>}
      {hit.choices.length === 1 && ofChoice(c) && <IconButton label={`${hit.line.word} 자세히`} icon={<Icon name="more" size={20} />} variant="ghost" size="sm" onClick={() => onOpen(c)} data-learn />}
    </li>
  );
}

/** 가르고도 병음이나 괄호가 남은 줄: 적은 그대로와, 읽은 대로 넣을 때의 단어와 뜻 */
function Odd({ hit, picks, onToggle, onOpen }: RowProps) {
  return <><li className="words-row got"><p className="got-raw" data-learn>{hit.line.raw}</p></li>{hit.choices.length > 0 && <Choose hit={hit} picks={picks} onToggle={onToggle} onOpen={onOpen} />}</>;
}
function Lost({ line, onWrite }: { line: WordLine; onWrite: (line: WordLine) => void }) {
  return <li className="words-row words-lost"><Word line={line} /><Button label={`${line.word} 뜻 적기`} variant="secondary" size="sm" onClick={() => onWrite(line)}>뜻 적기</Button></li>;
}

function Have({ hit, rows, onOpen }: { hit: WordHit; rows: Map<string, Row>; onOpen: (id: string) => void }) {
  const { snapshot, now } = useAppState();
  const mine = hit.choices.find((c) => c.from === 'mine' && c.card);
  if (mine?.from !== 'mine') return null;
  const { item } = mine;
  const row = rows.get(item.id);
  return (
    <li className="nb-row">
      <button type="button" onClick={() => onOpen(item.id)}>
        <Word line={hit.line} found={formsOf(hit).found} read={item.read} />
        <i className="dots" aria-hidden="true" />
        <span className="nb-when" data-status="none">{row && whenOf(row, todayIn(snapshot, now))}</span>
        <span className="nb-ko" data-learn>{item.ko}</span>
      </button>
    </li>
  );
}

// ── 넣은 후 ──

function AddedScreen({ n, ready, bare, woken, read, left, waiting, go, onClose }: Added & { n: number; left: number; waiting: WordLine[]; go: Go; onClose: () => void }) {
  return (
    <Frame step="words:added" className="frame-added" top={<TopBar leave={{ label: '표현장으로', icon: 'back', onPress: onClose }}><p className="step-title">단어 넣기</p></TopBar>} foot={<Button label="닫기" size="lg" variant="primary" width="100%" onClick={onClose} />}>
      <Title>{n ? `${n}개 넣음` : '모아 둠'}</Title>
      {woken + read > 0 && <p className="note">{[ready + bare > 0 && `새 단어 ${ready + bare}개`, woken > 0 && `문장을 더한 단어 ${woken}개`, read > 0 && `읽기를 더한 단어 ${read}개`].filter(Boolean).join(' · ')}</p>}
      {ready + bare + woken > 0 && <p className="note">{[ready + woken > 0 && `${ready + woken}개 내일부터 차례로 복습`, bare > 0 && `${bare}개 문장 기다림`].filter(Boolean).join(' · ')}</p>}
      <div className="added-more">
        {left > 0 && <Leader label="남은 단어" value={num(left)} onPress={() => go({ step: 'found' })} />}
        <Waiting lines={waiting} onOpen={() => go({ step: 'unknown' })} />
      </div>
    </Frame>
  );
}

// ── 바깥 AI에 묻기 ──

function Unknown({ lines, hasAnswer, go, onClose }: { lines: WordLine[]; /** 붙여 넣고 아직 넣지 않은 답 */ hasAnswer: boolean; go: Go; onClose: () => void }) {
  const app = useApp();
  const [isCopied, setCopied] = useState(false);
  const [writing, setWriting] = useState<WordLine | null>(null);
  const [item, setItem] = useState<string | null>(null);
  const text = useMemo(() => askFor(lines), [lines]);
  const unknown = lines.filter((l) => !l.itemId);
  const bare = lines.filter((l) => l.itemId);
  const copy = () => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); leaveForAnswer(true); go({ step: 'unknown' }); }, () => {}); };
  const drop = (line: WordLine) => { setCopied(false); app.outside((s) => askLater(s, [line], false)); };
  return (
    <>
      <Frame
        step="words:unknown" className="frame-ask" top={<TopBar leave={{ label: '뒤로', icon: 'back', onPress: onClose }}><Title className="step-title">AI에 묻기</Title></TopBar>}
        foot={lines.length > 0 && (
          <div className="foot-stack">
            <Button label={isCopied ? '복사됨' : '복사'} size="lg" variant={isCopied ? 'secondary' : 'primary'} width="100%" onClick={copy} />
            <Button label={hasAnswer ? '붙여 넣은 답 보기' : '답 붙여 넣기'} size="lg" variant={isCopied ? 'primary' : 'ghost'} width="100%" onClick={() => go({ step: 'answer' })} />
          </div>
        )}
      >
        {!lines.length ? <div className="empty"><h2>물을 단어 없음</h2></div> : (
          <>
            <section className="words-part">
              <header><h2 className="label">보낼 글</h2></header>
              <pre className="ask-text" data-learn>{text}</pre>
            </section>
            {unknown.length > 0 && <Part title="모르는 단어" n={unknown.length}>{unknown.map((l) => (
              <li key={l.word} className="words-row words-lost"><Word line={l} /><span className="words-acts"><Button label={`${l.word} 뜻 적기`} variant="secondary" size="sm" onClick={() => setWriting(l)}>뜻 적기</Button><Button label={`${l.word} 빼기`} variant="ghost" size="sm" onClick={() => drop(l)}>빼기</Button></span></li>
            ))}</Part>}
            {bare.length > 0 && <Part title="문장 없는 단어" n={bare.length}>{bare.map((l) => (
              <li key={l.itemId} className="nb-row"><button type="button" onClick={() => setItem(l.itemId!)}><Word line={l} /><span className="nb-ko" data-learn>{l.ko}</span></button></li>
            ))}</Part>}
          </>
        )}
      </Frame>
      <WordSheet line={writing} onClose={() => setWriting(null)} />
      <ItemSheet itemId={item} onClose={() => setItem(null)} />
    </>
  );
}

// ── 받은 답 ──

const DROPPED: Record<Answer['dropped'][number], string> = { 'ko: 다른 뜻': '다른 뜻', 'read: 음절 수': '읽기 제외 · 글자 수와 다름', 'read: 성조 없음': '읽기 제외 · 성조 없음', 'ex: 그 말 없음': '예문 제외 · 단어 없음', 'ex: 간체': '예문 제외 · 간체' };

function Answers({ draft, asked, isBusy, go, onPut }: { draft: WordDraft; asked: WordLine[]; isBusy: boolean; go: Go; onPut: Put }) {
  const text = useDeferredValue(draft.answer);
  // 답을 붙여 넣기 전에 읽어 둔다(1초까지). 늦으면 표시만 나중에 붙는다. 읽지 못해도 답은 넣을 수 있다
  const app = useApp();
  const [mainland, setMainland] = useState<MainlandReads>();
  useEffect(() => {
    if (asked.every((l) => l.lang === 'en')) return;
    let here = true;
    app.library.readingsOf(asked).then((rows) => { if (here) setMainland(mainlandReads(rows)); }, () => {});
    return () => { here = false; };
  }, [app, asked]);
  const { answers, missing, extra } = useMemo(() => readAnswer(text, asked, mainland), [text, asked, mainland]);
  const off = new Set(draft.off);
  /** 한 단어의 두 뜻이 함께 있을 수 있다 */
  const nameOf = ({ itemId, word }: { itemId?: string; word: string }) => itemId ?? word;
  /** 문장을 기다리던 단어인데 문장을 받지 못했으면 넣을 것이 없을 수 있다. 무엇을 받는지는 엔진이 안다 */
  const { snapshot } = useAppState();
  const isEmpty = (a: Answer) => {
    if (a.itemId === undefined || a.ex) return false;
    const ch = takeAnswers(snapshot, [a], clock());
    return !ch.items?.length && !ch.variants?.length && !ch.cards.length && !ch.marks.length;
  };
  const empty = answers.filter(isEmpty);
  const real = answers.filter((a) => !empty.includes(a));
  /** 다른 뜻으로 온 답은 꺼진 채 나온다: 그 문장이 사용자의 뜻에 붙지 않게 */
  const isOn = (a: Answer) => off.has(nameOf(a)) === (a.said !== undefined);
  const on = real.filter(isOn);
  const flip = (name: string) => go({ off: off.has(name) ? draft.off.filter((x) => x !== name) : [...draft.off, name] });
  const take = () => {
    leaveForAnswer(false);
    onPut(on.length, (s, c) => takeAnswers(s, on, c), { step: 'write', answer: '', off: [] });
  };
  return (
    <Frame
      step="words:answer" className="frame-add" top={<TopBar leave={{ label: '보낼 글로', icon: 'back', onPress: () => go({ step: 'unknown' }) }}><Title className="step-title">받은 답</Title></TopBar>}
      foot={<div className="foot-stack">{isBusy && <NotSaved />}<Button label={on.length ? `${on.length}개 넣기` : '넣기'} size="lg" variant="primary" width="100%" isDisabled={!on.length || text !== draft.answer} onClick={take} /></div>}
    >
      <div className="add-text">
        <TextArea label="답" placeholder="AI의 답 붙여 넣기" value={draft.answer} onChange={(value) => go({ answer: value })} rows={answers.length ? 3 : 8} width="100%" hasSpellCheck={false} data-learn />
        {text.trim() !== '' && !answers.length && <p className="note" role="status" data-trouble>넣을 수 있는 답 없음</p>}
      </div>
      {real.length > 0 && (
        <Part title="넣을 것" n={on.length}>
          {real.map((a) => (
            <li key={nameOf(a)} className="words-row got" data-off={!isOn(a) || undefined}>
              <div className="words-head"><Word line={a} read={a.read} /><Switch label={`${a.word} 넣기`} isLabelHidden value={isOn(a)} onChange={() => flip(nameOf(a))} /></div>
              <p className="got-ko" data-learn>{a.ko}</p>
              {a.twCheck && <p className="note">대만 읽기 확인 <span lang={langTag(a.lang)} data-learn>{a.twCheck}</span></p>}
              {a.ex && <p className="use-text" lang={langTag(a.lang)} data-learn>{a.ex.text}</p>}
              {a.ex && <p className="use-ko"><span data-learn>{a.ex.ko}</span><AiMark /></p>}
              {a.dropped.map((d) => <p key={d} className="note" data-trouble>{DROPPED[d]}{d === 'ko: 다른 뜻' && <> <span data-learn>{a.said}</span></>}</p>)}
            </li>
          ))}
        </Part>
      )}
      {answers.length > 0 && missing.length > 0 && <Part title="답 없음" n={missing.length}>{missing.map((l) => <li key={nameOf(l)} className="words-row words-lost"><Word line={l} />{l.ko && <span className="nb-ko" data-learn>{l.ko}</span>}</li>)}</Part>}
      {extra.length + empty.length > 0 && <Part title="못 넣는 줄" n={extra.length + empty.length}>{empty.map((a) => <li key={nameOf(a)} className="words-row got"><p><Word line={a} /> <span className="nb-ko" data-learn>{a.ko}</span></p><p className="note" data-trouble>{a.dropped.map((d) => DROPPED[d]).join(', ') || '예문 없음'}</p></li>)}{extra.map(({ raw, why }, i) => <li key={i} className="words-row got"><p className="got-raw" data-learn>{raw}</p><p className="note" data-trouble>{why}</p></li>)}</Part>}
    </Frame>
  );
}
