// 말의 고치기(0.11.0): 말 하나의 모든 칸. 채워진 칸은 종이 서식처럼 줄 위의 값이고, 빈 칸은 이름만 맨 끝에 모인다. 한 번에 한 줄만 그 자리에서 열린다.
// 자료의 값과 다른 칸에는 옆에 줄이 서고, 한 번 누르면 자료의 값으로 돌아간다. 칸의 목록은 cells.ts, 고치는 규칙은 엔진(fixes.ts)에 있다.
import { type FormEvent, type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@astryxdesign/core/Button';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Switch } from '@astryxdesign/core/Switch';
import type { Item, Lang, LibEntry, Snapshot } from '../../engine/index.ts';
import { isSure, markItem, prefsOf } from '../../engine/index.ts';
import { clock, todayIn, useApp, useAppState } from '../app.ts';
import { attrAt, type Cell, type CellId, cellsOf, errorIn, joinError, joinMany, joinPieces, manyIn, markOf, piecesIn } from '../cells.ts';
import { canRename, cellAt, countFix, type Draft, hasFix, isOut, placesOf, revived, sentencesOf, withCell, wordIn } from '../fix.ts';
import { dayText, itemLang, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { keepSheet, sheetDraft } from '../memory.ts';
import { Reading } from '../parts/Reading.tsx';
import { cutAt } from '../parts/Uses.tsx';
import { FixButton } from './FixSheet.tsx';
import { Sheet } from './Sheet.tsx';
import { Tags } from './TagSheet.tsx';
import { NotSaved, SentenceButton } from './WordSheet.tsx';

/** 빈 칸의 이름을 처음에 이만큼 보인다. 나머지는 '그 밖' */
const NAMES_FIRST = 6;
/** 목록의 칸에 적는 중인 조각. at: 고치는 조각의 자리, 없으면 더하는 것 */
type Typing = { id: CellId; at: number | null; text: string };

export function EditSheet({ itemId, entry, near, isOpen, onClose }: { itemId: string; entry?: LibEntry; /** 먼저 보일 예문 */ near?: string; isOpen: boolean; onClose: () => void }) {
  const app = useApp();
  const announce = useAnnounce();
  const { snapshot: s, now } = useAppState();
  /** 저장하지 않고 닫으면 남겨 두었다가 같은 말을 다시 열 때 잇는다 */
  const key = `fix:${itemId}`;
  const [blank] = useState<Draft>({ ...(entry && { entry }), items: {} });
  const [draft, setDraft] = useState(() => revived(s, blank, sheetDraft<Draft>(key)));
  const [isKept, setKept] = useState(() => draft !== blank);
  const [open, setOpen] = useState<CellId | null>(null);
  const [typing, setTyping] = useState<Typing | null>(null);
  /** 빈 칸 가운데 이름을 눌러 꺼낸 것 */
  const [asked, setAsked] = useState<ReadonlySet<CellId>>(new Set());
  const [hasAll, setAll] = useState(false);
  const [isWrong, setWrong] = useState(false);
  const [refused, setRefused] = useState<Exclude<ReturnType<typeof app.fix>, Promise<boolean>> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const item = wordIn(s, draft, itemId);
  const cells = useMemo(() => (item ? cellsOf(item, s.uploads ?? [], canRename(s, itemId, clock())) : { lines: [], table: [] }), [item, s, itemId]);
  useEffect(() => { void app.recount(); }, [app]);
  if (!item) return null;
  const lang = itemLang(item);
  const hasTags = prefsOf(s.settings).show.tags || (markOf(s, itemId)?.tags?.length ?? 0) > 0;
  const mark = markOf(s, itemId);

  const change = (next: Draft) => {
    setRefused(null);
    setDraft(next);
    const { entry: _e, ...rest } = next;
    keepSheet(key, hasFix(s, next) ? rest : null);
  };
  /** 적는 중인 조각을 칸에 넣은 것 */
  const typed = (d: Draft): Draft => {
    if (!typing) return d;
    const list = piecesIn(cellAt(s, d, item, typing.id).now);
    const fresh = piecesIn(typing.text).filter((t, i, all) => all.indexOf(t) === i && (typing.at !== null || !list.includes(t)));
    const next = typing.at === null ? [...list, ...fresh] : [...list.slice(0, typing.at), ...fresh, ...list.slice(typing.at + 1)];
    return withCell(s, d, itemId, typing.id, joinPieces(next));
  };
  /** 한 번에 한 줄만 연다. 적다 만 조각은 버리지 않고 넣는다 */
  const turn = (id: CellId | null) => {
    if (typing && typing.id !== id) { change(typed(draft)); setTyping(null); }
    setWrong(false);
    setOpen(id);
  };
  const put = (id: CellId, value: string) => change(withCell(s, draft, itemId, id, value));
  /** 아이폰은 누른 순간에만 자판을 연다: 칸을 그 자리에서 그리고 곧 초점을 준다 */
  const focus = (id: CellId) => box.current?.querySelector<HTMLElement>(`[data-cell="${id}"] :is(textarea, input)`)?.focus();
  const ask = (cell: Cell) => {
    flushSync(() => { setAsked(new Set([...asked, cell.id])); turn(cell.id); if (cell.kind === 'list') setTyping({ id: cell.id, at: null, text: '' }); });
    focus(cell.id);
  };
  const type = (id: CellId, at: number | null, text: string) => {
    flushSync(() => { turn(id); setTyping({ id, at, text }); });
    focus(id);
  };

  const at = (id: CellId) => cellAt(s, draft, item, id);
  const isShown = (c: Cell) => { const { now: value, source } = at(c.id); return c.id === 'ko' || c.id === 'tw' || c.id === 'lemma' || value !== '' || source !== '' || asked.has(c.id); };
  const table = cells.table.filter((c) => (c.id === 'tw' ? !item.extra?.tw && item.attrs?.tw?.v !== 'other' : isShown(c)));
  const lines = cells.lines.filter(isShown);
  const empty = [...cells.lines, ...cells.table].filter((c) => c.id !== 'tw' && !isShown(c));
  const names = hasAll || empty.length <= NAMES_FIRST + 1 ? empty : empty.slice(0, NAMES_FIRST);
  const changed = [...cells.lines, ...cells.table].filter((c) => at(c.id).isChanged);
  const count = countFix(s, typed(draft));
  const undo = (c: Cell) => { if (typing?.id === c.id) setTyping(null); put(c.id, at(c.id).source); };
  const undoAll = () => { setTyping(null); change(changed.reduce((d, c) => withCell(s, d, itemId, c.id, cellAt(s, d, item, c.id).source), draft)); };
  const drop = () => { change(blank); setKept(false); setTyping(null); setOpen(null); };
  const save = () => {
    const how = app.fix(typed(draft));
    if (typeof how === 'string') return setRefused(how);
    // 저장하지 못했으면 남아 있다가 다시 열 때 나온다
    void how.then((isSaved) => { if (isSaved) keepSheet(key, null); });
    announce('고침');
    onClose();
  };
  const close = () => { const next = typed(draft); if (next !== draft) change(next); onClose(); };

  const rowOf = (c: Cell): ReactNode => {
    const { now: value, source, isChanged } = at(c.id);
    const tag = c.isWord ? (c.id === 'x.simp' ? 'zh-Hans' : langTag(lang)) : undefined;
    const isError = c.kind === 'error' && errorIn(value) !== null;
    return (
      <Line key={c.id} id={c.id} name={c.kind === 'error' && !isError ? '참고' : c.name} old={isChanged ? (c.kind === 'error' && errorIn(source) ? [errorIn(source)!.wrong, errorIn(source)!.right].filter(Boolean).join(' → ') : source) : null} tag={tag} isOpen={open === c.id} onUndo={isChanged ? () => undo(c) : undefined}
        value={<>
        {c.kind === 'list' ? (
          <Pieces
            name={c.name} value={value} source={source} tag={tag} word={c.id === 'x.colloc' && lang === 'en' ? item.lemma : undefined} typing={typing?.id === c.id ? typing : null}
            onPick={(i, text) => type(c.id, i, text)} onRemove={(next) => put(c.id, next)}
          />
        ) : c.kind === 'read' ? (
          <button type="button" className="ed-read" aria-expanded={open === c.id} aria-label={`읽기 ${value}`} onClick={() => turn(open === c.id ? null : c.id)}><span data-learn>{value}</span><Icon name="next" size={18} /></button>
        ) : isError ? <Wrong value={value} tag={tag} onChange={(v) => put(c.id, v)} />
          : <Line1 name={c.name} value={value} tag={tag} onFocus={() => turn(null)} onChange={(v) => put(c.id, v)} />}
        </>}
      >
        {typing?.id === c.id && <Adder name={c.name} lang={lang} typing={typing} hasFinds={c.id !== 'x.colloc' && c.id !== 'x.measure'} onType={(text) => setTyping({ ...typing, text })} onAdd={(text) => { const list = piecesIn(value); change(withCell(s, draft, itemId, c.id, joinPieces(typing.at === null ? [...list.filter((t) => t !== text), text] : list.map((t, i) => (i === typing.at ? text : t))))); type(c.id, null, ''); }} />}
        {c.kind === 'read' && open === c.id && (
          <div className="ed-wide">
            <Reading text={item.lemma} was={item.read ?? ''} read={value} extra={item.extra?.readCN} onChange={(v) => put('read', v)} onWrong={setWrong}>
              {placesOf(s, draft).filter((p) => p.text === item.lemma).map((p) => <Switch key={p.text} label={`같은 말의 다른 문장 ${p.refs.length}`} labelPosition="start" labelSpacing="spread" width="100%" value={p.isOn} onChange={(on) => change({ ...draft, also: { ...draft.also, [p.text]: on } })} />)}
            </Reading>
          </div>
        )}
      </Line>
    );
  };
  const isHead = (c: Cell) => c.id === 'lemma' || c.id === 'ko' || c.id === 'read';
  const [first, rest] = [lines.filter(isHead), lines.filter((c) => !isHead(c))];
  return (
    <Sheet
      isOpen={isOpen} onClose={close} label={`${item.lemma} 고치기`} height="tall"
      head={<h2 className="item-word" data-learn><span lang={langTag(lang)}>{item.lemma}</span> <span className="item-read">{at('read').now}</span></h2>}
      headEnd={!entry && <IconButton label="북마크" aria-pressed={mark?.star === true} variant="ghost" size="sm" icon={<Icon name="star" filled={mark?.star === true} />} onClick={() => app.outside((x, c) => markItem(x, itemId, { star: !mark?.star }, c))} />}
      foot={
        <>
          {refused === 'busy' && <NotSaved />}
          {refused === 'taken' && <p className="fix-wrong" role="alert">같은 단어 있음 · 저장 안 됨</p>}
          <div className="ed-foot">
            {changed.length > 0 && <Button label="모두 되돌리기" variant="ghost" size="md" onClick={undoAll} />}
            <Button label={count ? `저장 ${count}칸` : '저장'} size="lg" variant="primary" width="100%" isDisabled={!count || isWrong} onClick={save} />
          </div>
        </>
      }
    >
      <div className="edit" ref={box}>
        <Stats s={s} itemId={itemId} today={todayIn(s, now)} isOwn={item.by === 'user'} />
        {isKept && count > 0 && <p className="note fix-kept">저장하지 않은 고침 <Button label="버리기" variant="ghost" size="sm" onClick={drop} /></p>}
        {first.map(rowOf)}
        <Examples s={s} item={item} entry={entry} near={near} />
        {!entry && hasTags && <section className="ed-line"><h3 className="ed-name">태그</h3><Tags itemId={itemId} /></section>}
        {table.length > 0 && <Table cells={table} at={at} item={item} s={s} open={open} onOpen={(id) => turn(open === id ? null : id)} onPut={put} />}
        {rest.map(rowOf)}
        {(empty.length > 0 || !entry) && (
          <section className="ed-empty">
            <h3 className="ed-name">빈 칸</h3>
            <div>
              {!entry && item.kind !== 'pattern' && <SentenceButton item={item} lang={lang} look="cell" />}
              {names.map((c) => <button key={c.id} type="button" className="ed-add" aria-label={`${c.name} 더하기`} onClick={() => ask(c)}><Icon name="plus" size={15} />{c.name}</button>)}
              {names.length < empty.length && <button type="button" className="ed-add" onClick={() => setAll(true)}>그 밖 {empty.length - names.length}</button>}
            </div>
          </section>
        )}
      </div>
    </Sheet>
  );
}

/** 옛 편집 창에 함께 있던 것: 몇 번 복습했고, 얼마나 맞혔고, 언제 다시 묻는지 */
function Stats({ s, itemId, today, isOwn }: { s: Snapshot; itemId: string; today: number; isOwn: boolean }) {
  const cards = s.cards.filter((c) => c.itemId === itemId);
  const tally = s.tally?.[itemId];
  const reps = tally?.n ?? cards.reduce((n, c) => n + c.reps, 0);
  const next = Math.min(...cards.filter((c) => c.status === 'active').map((c) => Math.min(c.dueDay ?? Infinity, c.checkDay ?? Infinity)));
  return (
    <p className="ed-stats">
      {isOwn && <span>직접 넣음</span>}
      <span>복습 <b className="num">{reps}</b></span>
      {tally && tally.n > 0 && <span>맞힘 <b className="num">{Math.round((100 * (tally.n - tally.miss)) / tally.n)}%</b></span>}
      {next < Infinity && <span>다음 <b className="num">{dayText(next, today)}</b></span>}
    </p>
  );
}

/** 이름, 줄 위의 값, 되돌리기 */
function Line({ id, name, old, tag, isOpen, onUndo, value, children }: { id: CellId; name: string; /** 자료의 값. 다를 때만 */ old: string | null; tag?: string; isOpen: boolean; onUndo?: () => void; value: ReactNode; /** 연 줄의 아래에 나오는 것 */ children?: ReactNode }) {
  return (
    <section className="ed-line" data-cell={id} data-changed={onUndo ? '' : undefined} data-open={isOpen || undefined}>
      <h3 className="ed-name">{name}</h3>
      {value}
      {onUndo && <span className="ed-undo"><IconButton label={`${name} 되돌리기`} icon={<Icon name="undo" size={19} />} variant="ghost" size="sm" onClick={onUndo} /></span>}
      {old && <p className="ed-old">전 <del lang={tag} data-learn>{old}</del></p>}
      {children}
    </section>
  );
}

/** 줄 위에 그대로 적는 글 */
function Line1({ name, value, tag, onFocus, onChange }: { name: string; value: string; tag?: string; onFocus?: () => void; onChange: (v: string) => void }) {
  return <textarea className="ed-text" rows={1} aria-label={name} lang={tag} value={value} onFocus={onFocus} onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))} enterKeyHint="done" onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); } }} autoCapitalize="off" spellCheck={false} data-learn />;
}

function Wrong({ value, tag, onChange }: { value: string; tag?: string; onChange: (v: string) => void }) {
  const [now, setNow] = useState(() => errorIn(value) ?? { wrong: '', right: '' });
  // 되돌리기로 값이 밖에서 바뀌었을 때
  if (joinError(now) !== value && errorIn(value) && (value !== '' || now.wrong.trim())) setNow(errorIn(value)!);
  const put = (patch: Partial<typeof now>) => { const next = { ...now, ...patch }; setNow(next); onChange(joinError(next)); };
  return (
    <div className="ed-wrong">
      <Icon name="wrong" size={18} /><Line1 name="틀린 꼴" value={now.wrong} tag={tag} onChange={(wrong) => put({ wrong })} />
      <Icon name="right" size={18} /><Line1 name="맞는 꼴" value={now.right} tag={tag} onChange={(right) => put({ right })} />
    </div>
  );
}

function Pieces({ name, value, source, tag, word, typing, onPick, onRemove }: { name: string; value: string; source: string; tag?: string; /** 연어 속의 그 단어는 ~로 줄인다 */ word?: string; typing: Typing | null; onPick: (at: number | null, text: string) => void; onRemove: (next: string) => void }) {
  const list = piecesIn(value);
  const had = new Set(piecesIn(source));
  const short = (t: string) => { const cut = word ? cutAt(t, word) : null; return cut ? [cut[0], '~', cut[2]].filter(Boolean).join(' ') : t; };
  return (
    <div className="ed-pieces">
      {list.map((t, i) => (
        <span key={t} className="ed-piece" data-new={!had.has(t) || undefined} data-typing={typing?.at === i || undefined}>
          <button type="button" aria-label={`${t} 고치기`} lang={tag} onClick={() => onPick(i, t)} data-learn>{short(t)}</button>
          <button type="button" aria-label={`${t} 빼기`} onClick={() => onRemove(joinPieces(list.filter((_, k) => k !== i)))} data-learn><Icon name="close" size={14} /></button>
        </span>
      ))}
      {typing?.at !== null && <button type="button" className="ed-plus" aria-label={`${name} 더하기`} onClick={() => onPick(null, '')}><Icon name="plus" size={18} /></button>}
    </div>
  );
}

/** 조각 하나를 적는 칸. 비슷한 말과 반대말은 단어 자료에서 찾아 뜻과 함께 보인다 */
function Adder({ name, lang, typing, hasFinds, onType, onAdd }: { name: string; lang: Lang; typing: Typing; hasFinds: boolean; onType: (text: string) => void; onAdd: (text: string) => void }) {
  const app = useApp();
  const [finds, setFinds] = useState<LibEntry[]>([]);
  const q = useDeferredValue(typing.text.trim());
  useEffect(() => {
    if (!hasFinds || !q || typing.at !== null) return setFinds([]);
    let here = true;
    app.library.search(lang, q, 3).then((rows) => { if (here) setFinds(rows.filter((r) => r.lemma !== q || r.ko)); }, () => {});
    return () => { here = false; };
  }, [app, lang, q, hasFinds, typing.at]);
  const submit = (e: FormEvent) => { e.preventDefault(); if (typing.text.trim()) onAdd(typing.text.trim()); };
  return (
    <form className="ed-wide ed-adder" onSubmit={submit}>
      <input aria-label={`${name} ${typing.at === null ? '더하기' : '고치기'}`} lang={langTag(lang)} value={typing.text} onChange={(e) => onType(e.target.value)} enterKeyHint="done" autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false} data-learn />
      <Button label="넣기" type="submit" variant="ghost" size="sm" isDisabled={!typing.text.trim()} />
      {finds.length > 0 && <ul>{finds.map((r) => <li key={r.id}><button type="button" onClick={() => onAdd(r.lemma)} data-learn><span lang={langTag(lang)}>{r.lemma}</span><small>{r.ko}</small></button></li>)}</ul>}
    </form>
  );
}

function Table({ cells, at, item, s, open, onOpen, onPut }: { cells: Cell[]; at: (id: CellId) => ReturnType<typeof cellAt>; item: Item; s: Snapshot; open: CellId | null; onOpen: (id: CellId) => void; onPut: (id: CellId, value: string) => void }) {
  const mark = markOf(s, item.id);
  const nameOf = (c: Cell, value: string) => manyIn(c.kind === 'many' ? c.id : 'a.', value).map((v) => c.values?.find((x) => x.v === v)?.name ?? v).join(' · ') || (c.values?.find((x) => x.v === '')?.name ?? '–');
  const shown = cells.findIndex((c) => c.id === open);
  const cell = shown < 0 ? undefined : cells[shown];
  const tile = (c: Cell) => {
    const { now, source, isChanged } = at(c.id);
    const attr = attrAt(item, mark, c.id);
    return (
      <button key={c.id} type="button" className="ed-tile" data-cell={c.id} data-changed={isChanged || undefined} aria-expanded={open === c.id} onClick={() => onOpen(c.id)}>
        <small>{c.name}</small><b data-learn>{nameOf(c, now)}{attr && !isChanged && !isSure(attr.by) && <i>?<span className="vh"> 추정</span></i>}</b>{isChanged && source && <del data-learn>{nameOf(c, source)}</del>}
      </button>
    );
  };
  /** 연 칸이 있는 줄의 아래에 값이 나온다 */
  const end = shown < 0 ? 0 : Math.min(cells.length, (Math.floor(shown / 3) + 1) * 3);
  return (
    <div className="ed-table">
      {cells.slice(0, end).map(tile)}
      {cell && <Choices cell={cell} now={at(cell.id).now} source={at(cell.id).source} onPut={(v) => onPut(cell.id, v)} />}
      {cells.slice(end).map(tile)}
    </div>
  );
}

function Choices({ cell, now, source, onPut }: { cell: Cell; now: string; source: string; onPut: (v: string) => void }) {
  const isMany = cell.kind === 'many';
  const [on, had] = [isMany ? manyIn(cell.id, now) : [now], isMany ? manyIn(cell.id, source) : [source]];
  // 자료에만 있는 값도 다시 선택할 수 있게 남긴다
  const extra = [...new Set([...had, ...on])].filter((v) => v && !cell.values?.some((x) => x.v === v)).map((v) => ({ v, name: v }));
  const values = [...(cell.values ?? []), ...extra];
  const press = (v: string) => {
    if (isMany) return onPut(joinMany(cell.id, on.includes(v) ? on.filter((x) => x !== v) : values.map((x) => x.v).filter((x) => x === v || on.includes(x))));
    onPut(v === now ? source : v);
  };
  return (
    <div className="ed-choices" role="group" aria-label={cell.name}>
      {values.map(({ v, name }) => <button key={v} type="button" aria-pressed={on.includes(v)} onClick={() => press(v)} data-learn>{name}{had.includes(v) && v !== '' && !on.includes(v) && <small>전</small>}</button>)}
    </div>
  );
}

/** 예문은 문장의 고치기로 연다: 글, 번역, 조각마다의 읽기 */
function Examples({ s, item, entry, near }: { s: Snapshot; item: Item; entry?: LibEntry; near?: string }) {
  // 제외한 문장과 셋째부터는 자세히에 있다
  const list = sentencesOf(s, item, entry).filter((x) => !isOut(s, x.ref)).sort((a, b) => Number(b.ref === near) - Number(a.ref === near)).slice(0, 2);
  return (
    <>
      {list.map((x, i) => (
        <section className="ed-line" key={x.ref}>
          <h3 className="ed-name">예문{list.length > 1 && ` ${i + 1}`}</h3>
          <FixButton target={{ ref: x.ref, itemIds: [], entry }}>
            <span lang={langTag(x.lang)} data-learn>{x.text}</span>{x.ko && <small data-learn>{x.ko}</small>}
          </FixButton>
        </section>
      ))}
    </>
  );
}
