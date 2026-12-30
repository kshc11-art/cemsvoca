// 표현장: 만난 표현의 목록과 검색, 필터, 연습. 검색한 단어 하나는 여기서 넣고, 여럿은 [단어 넣기]에서 넣는다.
import { type ClipboardEvent, type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { DictEntry, DupGroup, Filter, Lang, LibEntry, Row, Snapshot, Sort, WordHit, WordLine } from '../../engine/index.ts';
import { addToReview, askLater, duplicates, findWords, finished, libKey, notebook, parseWords, peekItem, restoreLost, prefsOf, resumeItem, takeWord, unhideWord, unknownWords } from '../../engine/index.ts';
import { isUnderway, roundOf, todayIn, useApp, useAppState } from '../app.ts';
import { itemLang, LANGS, langTag, num, titleTag, whenOf } from '../format.ts';
import { chain } from '../changes.ts';
import { chipsOf, isPlain, sameFilter, SORTS, tidy } from '../filters.ts';
import { Icon, type IconName } from '../icons.tsx';
import { Choose } from '../parts/Choose.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { Leader } from '../parts/Leader.tsx';
import { Put } from '../parts/Put.tsx';
import { FilterSheet } from '../sheets/FilterSheet.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { MergeSheet } from '../sheets/MergeSheet.tsx';
import { DeckTag, TagSheet } from '../sheets/TagSheet.tsx';
import { WordSheet } from '../sheets/WordSheet.tsx';
import { addedWhen, keepWordDraft, takeEntry, wordDraft } from '../words.ts';
import { Waiting } from './AddWords.tsx';
import { Again } from './Again.tsx';
import { Bank, bankCount } from './Bank.tsx';

const HELD: Filter = { status: ['held'] };
const LOST: Filter = { lost: true };
const PASSED: Filter = { passed: true };

export function Notebook() {
  const app = useApp();
  const { snapshot, recent, day, practice, now } = useAppState();
  const today = todayIn(snapshot, now);
  const kept = snapshot.settings.notebook;
  const filter = kept?.filter ?? {};
  const sort: Sort = kept?.sort ?? 'due';
  const [q, setQ] = useState('');
  const typed = useDeferredValue(q.trim());
  const [sheet, setSheet] = useState<'filter' | 'merge' | null>(null);
  /** 무작위의 씨앗. 표현장이 열려 있는 동안 같은 차례이고, 무작위를 다시 누르면 새로 섞는다 */
  const [seed, setSeed] = useState(() => Date.now());
  /** 여러 줄을 선택하는 중이면 선택한 것 */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [item, setItem] = useState<string | null>(null);
  const [entry, setEntry] = useState<LibEntry | null>(null);
  const uploads = snapshot.uploads ?? [];
  const announce = useAnnounce({ hasReplace: true });

  const full: Filter = useMemo(() => tidy({ ...filter, q: typed }), [filter, typed]);
  const { rows: all, counts, facets } = useMemo(() => notebook(snapshot, recent, full, sort, now, seed), [snapshot, recent, full, sort, now, seed]);
  const missed = useMemo(() => notebook(snapshot, recent, { recent: 'missed' }, 'due', now).rows.length, [snapshot, recent, now]);
  const passed = useMemo(() => notebook(snapshot, recent, PASSED, 'due', now).rows.length, [snapshot, recent, now]);
  const [wide, setWide] = useState({ q: '', n: LIB_SHOWN });
  const limit = wide.q === typed ? wide.n : LIB_SHOWN;
  const found = useLibrary(uploads.length > 0 ? typed : '', limit);
  const line = useMemo(() => wordIn(typed), [typed]);
  const hit = useWord(line);
  const [writing, setWriting] = useState<WordLine | null>(null);
  const waiting = useMemo(() => unknownWords(snapshot), [snapshot]);
  const past = useMemo(() => finished(snapshot).length, [snapshot]);
  const [isAgain, setAgain] = useState(false);
  const [isBank, setBank] = useState(false);
  const langs = useMemo(() => new Map(snapshot.packs.flatMap((p) => p.items.map((it) => [it.id, p.lang] as const))), [snapshot.packs]);
  /** 찾은 자리에서 방금 넣은 것은 그 줄에 그대로 두고 위의 목록에는 올리지 않는다: 누른 줄이 손가락 아래에서 움직이지 않게 */
  const senses = useMemo(() => hit?.choices.flatMap((c, choice) => (c.from === 'dict' ? [{ id: c.newId, ko: c.ko, lemma: c.lemma, choice }] : [])) ?? [], [hit]);
  const rows = useMemo(() => {
    const here = new Set([...(found.list ?? []).map((e) => e.id), ...senses.map((x) => x.id)]);
    return here.size ? all.filter((r) => !here.has(r.item.id)) : all;
  }, [all, found.list, senses]);
  /** 방금 넣은 줄의 끝 */
  const addedAs = (id: string) => addedWhen(snapshot, id);
  const put = (hit: WordHit, choice: number) => { if (app.outside((s, c) => takeWord(s, hit, choice, c))) announce(`${hit.line.word} 넣음`); };
  const putEntry = (entry: LibEntry) => { if (app.outside((s, c) => takeEntry(s, entry, c))) announce(`${entry.lemma} 넣음`); };
  // 빈 표현장에 첫 단어를 넣어도 검색하는 동안에는 필터의 줄이 끼어들지 않는다
  const [hasRows, setHasRows] = useState(counts.all > 0);
  if (!typed && hasRows !== counts.all > 0) setHasRows(counts.all > 0);
  const isAsked = line !== null && unknownWords(snapshot).some((x) => !x.itemId && x.word === line.word);
  // 여러 줄을 검색 칸에 붙여 넣으면 줄이 사라지므로 단어 넣기로 넘긴다
  const onPaste = (e: ClipboardEvent) => {
    const text = e.clipboardData.getData('text');
    if (parseWords(text).length < 2) return;
    e.preventDefault();
    const draft = wordDraft();
    keepWordDraft({ ...draft, step: 'write', text: [draft.text.trim(), text.trim()].filter(Boolean).join('\n') });
    app.show('words');
  };
  const save = (next: Filter, nextSort: Sort = sort) => app.saveSettings({ notebook: { filter: tidy({ ...next, q: undefined }), sort: nextSort } });
  const chipRow = useRef<HTMLDivElement>(null);
  useEffect(() => { void chipRow.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, []);
  useEffect(() => { if (typed) announce(`표현 ${rows.length}개${found.list?.length ? `, 자료실 ${found.text}개` : ''}`); }, [typed, rows.length, found.list, found.text, announce]);

  const named = useMemo(() => (snapshot.settings.filters ?? []).map((x) => ({ label: x.name, n: notebook(snapshot, recent, x.filter, 'due', now).rows.length, filter: x.filter, isLearn: true })), [snapshot, recent, now]);
  const quick: { label: string; n: number; filter: Filter; isStar?: boolean; isLearn?: boolean }[] = [
    { label: '전체', n: counts.all, filter: {} },
    ...named,
    { label: '오늘 기한', n: counts.due, filter: { status: ['due'] } },
    { label: '약함', n: counts.weak, filter: { status: ['weak'] } },
    { label: '최근 틀림', n: missed, filter: { recent: 'missed' } },
    // 보류한 것이 있을 때만. 마지막 하나를 되돌린 직후에는 켜 둔 필터를 끌 수 있게 남긴다.
    ...(counts.held > 0 || sameFilter(filter, HELD) ? [{ label: '보류', n: counts.held, filter: HELD }] : []),
    // 뜻을 찾아봤지만 14학습일 동안 복습에 오지 못한 것. 있을 때만 나온다.
    ...(counts.lost > 0 || sameFilter(filter, LOST) ? [{ label: '놓친 표현', n: counts.lost, filter: LOST }] : []),
    // 목록에서 아는 말로 넘긴 것. 있을 때만 나온다
    ...(passed > 0 || sameFilter(filter, PASSED) ? [{ label: '넘긴 말', n: passed, filter: PASSED }] : []),
    { label: '북마크', n: counts.star, filter: { star: true }, isStar: true },
  ];
  const chips = quick.some((c) => sameFilter(c.filter, filter)) ? [] : chipsOf(filter, facets, uploads, snapshot.decks);
  const isGoing = isUnderway({ day, snapshot, now });
  const clear = () => {
    setQ('');
    save({});
  };

  // 보류한 표현과 쓸 문장이 없는 표현은 연습에서 묻지 않는다.
  const askable = rows.filter((row) => row.status !== 'held' && row.status !== 'empty').length;
  const resume = (row: Row) => {
    if (app.outside((s, c) => resumeItem(s, row.item.id, c))) announce(`${row.item.lemma} 내일 다시`);
  };
  /** ids가 없으면 모두. 되돌린 것은 복습에 올 때까지 다시 빠지지 않는다 */
  const restore = (ids?: string[]) => {
    if (app.outside((s, c) => restoreLost(s, c, ids))) announce(ids ? '내일부터 복습' : `${counts.lost}개 내일부터 복습`);
  };
  /** 지운(숨긴) 말을 되살린다 */
  const revive = (ids: string[]) => { if (app.outside((s, c) => chain(s, ids.map((id) => (x: Snapshot) => unhideWord(x, id, c))))) announce(`${ids.length}개 되살림`); };
  /** 줄 끝의 단추: 보류한 줄(보류 필터에서는 한 방향이라도 보류한 줄)과 놓친 표현 */
  const actOf = (row: Row): RowAct | null => {
    if (filter.off) return { label: '되살리기', onPress: () => revive([row.item.id]) };
    if (row.status === 'held' || (filter.status?.includes('held') && row.cards.some((c) => c.status === 'held'))) return { label: '다시 복습', onPress: () => resume(row) };
    if (row.passed !== undefined) return { label: '복습에 넣기', onPress: () => { if (app.outside((s, c) => addToReview(s, [row.item.id], c))) announce(`${row.item.lemma} 내일부터 복습`); } };
    return row.lost ? { label: '되돌리기', onPress: () => restore([row.item.id]) } : null;
  };
  /** 조건에 두 언어가 섞여 있으면 많은 쪽부터 */
  const mostLang = rows.filter((r) => (langs.get(r.item.id) ?? itemLang(r.item)) === 'en').length * 2 > rows.length ? 'en' : 'zh-TW';
  /** 예문 보관함: 적은 글이 우리말이면 보던 언어, 아니면 그 글의 언어 */
  const bankLang: Lang = /\p{Script=Han}/u.test(typed) ? 'zh-TW' : /^[a-z]/i.test(typed) && line?.lang === 'en' ? 'en' : mostLang;
  const sentences = useMemo(() => (typed ? bankCount(snapshot, bankLang, typed) : LANGS.reduce((n, l) => n + bankCount(snapshot, l), 0)), [snapshot, bankLang, typed]);
  const bank = sentences > 0 && <Leader label={typed ? '예문에서' : '예문 보관함'} value={num(sentences)} onPress={() => setBank(true)} />;
  const isLostView = filter.lost === true && rows.length > 0;

  const isEmpty = counts.all === 0 && !typed;
  /** 사전까지 찾은 뒤에만 없다고 한다. 없다고 했다가 뜻이 나오거나 단추가 바뀌면 누르던 손가락 아래가 달라진다 */
  const isNone = !isEmpty && !(line && !hit) && rows.length === 0 && !found.list?.length && !found.isSlow && !senses.length;
  const own = line && hit && (
    <div className="nb-own">
      <Button label="뜻 적기" variant="secondary" size="md" onClick={() => setWriting(line)} />
      <Button label={isAsked ? '모르는 단어에 모음' : '나중에 AI에 묻기'} variant="secondary" size="md" isDisabled={isAsked} onClick={() => { if (app.outside((s) => askLater(s, [line], true))) announce('모르는 단어에 모음'); }} />
    </div>
  );

  const groups = useMemo(() => (filter.dup || picked ? duplicates(snapshot, recent, now) : []), [filter.dup, picked, snapshot, recent, now]);
  if (isAgain) return <Again onClose={() => setAgain(false)} />;
  if (isBank) return <Bank q={typed} lang={bankLang} onClose={() => setBank(false)} />;

  const foot = counts.all === 0 && !filter.off ? null
    : isGoing ? <Button label="오늘 학습 이어 하기" size="lg" variant="primary" width="100%" onClick={() => app.openDay()} />
      : practice ? <Button label={`연습 이어 하기 ${practice.at + 1} / ${roundOf(practice)}`} size="lg" variant="primary" width="100%" onClick={() => app.openPractice()} />
        : filter.off && rows.length > 0 ? <Button label={`모두 되살리기 ${rows.length}`} size="lg" variant="primary" width="100%" onClick={() => revive(rows.map((r) => r.item.id))} />
        : filter.dup && groups.length > 0 ? <Button label={`같은 단어 합치기 ${groups.length}`} size="lg" variant="primary" width="100%" onClick={() => setSheet('merge')} />
        : isLostView ? <Button label={`모두 되돌리기 ${rows.length}`} size="lg" variant="primary" width="100%" onClick={() => restore(typed ? rows.map((r) => r.item.id) : undefined)} />
        : askable ? <Button label={`연습 ${askable}`} size="lg" variant="primary" width="100%" onClick={() => app.openPick({ filter: full, lang: mostLang })} />
          : null;

  if (picked) return <Picking rows={rows} picked={picked} groups={groups} onPick={setPicked} list={<Rows rows={rows} langs={langs} today={today} sort={sort} hasTags={prefsOf(snapshot.settings).show.tags} picked={picked} onOpen={(row) => { const next = new Set(picked); if (!next.delete(row.item.id)) next.add(row.item.id); setPicked(next); }} actOf={() => null} />} />;
  return (
    <>
      <Frame step="notebook" className="frame-notebook" top={<TopBar leave={{ label: '홈으로', icon: 'back', onPress: () => app.show('home') }} end={<Button label="단어 넣기" variant="ghost" size="sm" onClick={() => app.show('words')} />}><Title className="step-title">표현장</Title></TopBar>} foot={foot}>
        <div className="nb-tools">
          <TextInput type="search" label="검색" isLabelHidden placeholder="검색" value={q} onChange={setQ} hasClear onPaste={onPaste} startIcon="search" size="md" width="100%" enterKeyHint="search" autoCapitalize="off" hasAutoCorrect={false} />
          {hasRows && <div className="nb-quick" role="group" aria-label="빠른 필터" ref={chipRow}>
            <Button label="필터" icon={<Icon name="filter" size={18} />} size="sm" variant="secondary" className="pill" onClick={() => setSheet('filter')} />
            {quick.map((c) => (
              <ToggleButton key={c.label} label={`${c.label} ${c.n}`} size="sm" isPressed={sameFilter(c.filter, filter)} onPressedChange={() => save(c.filter)} {...(c.isLearn && { 'data-learn': true })}>
                <span className="quick-in">{c.isStar ? <Icon name="star" size={16} filled /> : c.label}<span className="num">{c.n}</span></span>
              </ToggleButton>
            ))}
          </div>}
          {chips.length > 0 && (
            <div className="nb-chips" role="group" aria-label="켠 필터">
              {chips.map((c) => (
                <Button key={c.key} label={`${c.label}${c.isOut ? ' 뺌' : ''} 지우기`} size="sm" variant="filter-on" className={c.isOut ? 'chip-out' : ''} endContent={<Icon name="close" size={16} />} onClick={() => save(c.without)} {...(c.isLearn && { 'data-learn': true })}>
                  <span lang={c.isLearn ? titleTag(c.label) : undefined}>{c.label}</span>
                </Button>
              ))}
            </div>
          )}
        </div>
        {!typed && past > 0 && <Leader label="마친 대화와 글" value={num(past)} onPress={() => setAgain(true)} />}
        {!typed && bank}
        {!typed && <Waiting lines={waiting} onOpen={() => app.show('ask')} />}
        {isNone ? (
          <div className="empty">
            <h2>해당 표현 없음</h2>
            {own}
            {!(own && isPlain(filter)) && <Button label={isPlain(filter) ? '전체 보기' : '필터 지우기'} variant="secondary" size="md" onClick={clear} />}
          </div>
        ) : isEmpty ? <div className="empty"><h2>만난 표현 없음</h2><p>{uploads.length ? '자료실은 검색으로 표시' : '오늘 학습 후 표시'}</p></div>
          : rows.length > 0 && (
            <>
              <div className="nb-bar">
                <span className="num">{num(rows.length)}개</span>
                <Button label="선택" variant="ghost" size="sm" onClick={() => setPicked(new Set())} />
                <Choose label="정렬" value={sort} options={Object.entries(SORTS) as [Sort, string][]} icon={sort === 'random' ? 'shuffle' : undefined} alignment="end" onChange={(v) => { if (v === 'random') setSeed(Date.now()); if (v !== sort) save(filter, v); }} />
              </div>
              <Rows rows={rows} langs={langs} today={today} sort={sort} hasTags={prefsOf(snapshot.settings).show.tags} onOpen={(row) => { if (row.hideKo) app.outside((s, c) => peekItem(s, row.item.id, c)); setItem(row.item.id); }} actOf={actOf} />
            </>
          )}
        {typed && bank}
        {found.isSlow && <p className="import-wait" role="status"><Spinner size="sm" /> 자료실 찾는 중</p>}
        {found.list && found.list.length > 0 && (
          <section className="nb-lib">
            <h2 className="label">자료실 <span className="num">{found.text}</span></h2>
            <ul className="nb-list">{found.list.map((e) => <LibRow key={e.id} entry={e} added={addedAs(e.id)} onAdd={() => putEntry(e)} onOpen={setEntry} />)}</ul>
            {found.hasMore && <Button label="50개 더 보기" variant="ghost" size="md" width="100%" onClick={() => setWide({ q: typed, n: limit + 50 })} />}
          </section>
        )}
        {hit && senses.length > 0 && (
          <section className="nb-lib">
            <h2 className="label">사전 <span lang="en" data-learn>{senses[0]!.lemma}</span></h2>
            <ul className="nb-list">{senses.map((x) => <li key={x.id} className="words-row words-lost"><span data-learn>{x.ko}</span><Put name={`${x.lemma} ${x.ko}`} added={addedAs(x.id)} onPress={() => put(hit, x.choice)} /></li>)}</ul>
          </section>
        )}
        {!isNone && own}
      </Frame>
      <WordSheet line={writing} onClose={() => setWriting(null)} />
      <FilterSheet isOpen={sheet === 'filter'} filter={filter} facets={facets} snapshot={snapshot} count={(f) => notebook(snapshot, recent, tidy({ ...f, q: typed }), 'due', now).rows.length} onDone={(f) => { save(f); setSheet(null); }} onClose={() => setSheet(null)} />
      <MergeSheet groups={groups} isOpen={sheet === 'merge'} onClose={() => setSheet(null)} />
      <ItemSheet itemId={item} entry={entry} onClose={() => { setItem(null); setEntry(null); }} />
    </>
  );
}

/** 여러 줄을 선택해 한 번에 하는 일. 검색과 필터는 들어오기 전의 것 그대로다 */
function Picking({ rows, picked, groups, onPick, list }: { rows: Row[]; picked: ReadonlySet<string>; groups: DupGroup[]; onPick: (next: ReadonlySet<string> | null) => void; list: ReactNode }) {
  const app = useApp();
  const [sheet, setSheet] = useState<'tag' | 'deck' | 'merge' | 'erase' | null>(null);
  const ids = rows.flatMap((r) => (picked.has(r.item.id) ? [r.item.id] : []));
  /** 카드가 없는 말만: 아는 말로 두었던 것을 몇 주 뒤에 한 번 묻는다 */
  const quiet = rows.flatMap((r) => (picked.has(r.item.id) && !r.cards.length && r.status !== 'empty' ? [r.item.id] : []));
  const same = groups.map((g) => ({ ...g, rows: g.rows.filter((r) => picked.has(r.item.id)) })).filter((g) => g.rows.length > 1);
  const act = (name: string, icon: IconName, what: typeof sheet, isOn = true) => <button type="button" disabled={!ids.length || !isOn} onClick={() => setSheet(what)}><Icon name={icon} size={22} />{name}</button>;
  return (
    <>
      <Frame
        step="notebook-pick" className="frame-notebook"
        top={<TopBar leave={{ label: '선택 취소', onPress: () => onPick(null) }} end={<Button label={ids.length === rows.length ? '모두 해제' : '모두'} variant="ghost" size="sm" onClick={() => onPick(new Set(ids.length === rows.length ? [] : rows.map((r) => r.item.id)))} />}><Title className="step-title">{`${num(ids.length)}개 선택`}</Title></TopBar>}
        foot={<div className="pick-acts" role="group" aria-label="선택한 말">{act('태그', 'tag', 'tag')}{act('덱에 넣기', 'layers', 'deck')}{act('합치기', 'merge', 'merge', same.length > 0)}<button type="button" aria-label="나중에 한 번 확인" disabled={!quiet.length} onClick={() => { if (app.probe(quiet)) onPick(null); }}><Icon name="replay" size={22} />한 번 확인</button>{act('지우기', 'trash', 'erase')}</div>}
      >
        {list}
      </Frame>
      <TagSheet itemIds={ids} isOpen={sheet === 'tag'} onClose={() => setSheet(null)} />
      <DeckTag itemIds={ids} isOpen={sheet === 'deck'} onClose={() => setSheet(null)} />
      <MergeSheet groups={same} isOpen={sheet === 'merge'} onClose={() => setSheet(null)} />
      <AlertDialog
        isOpen={sheet === 'erase'} onOpenChange={(open) => { if (!open) setSheet(null); }} title={`${num(ids.length)}개 지우기`} description="직접 넣은 말은 문장과 복습도 지움 · 나머지는 숨김" actionLabel="지우기" cancelLabel="취소"
        onAction={() => { setSheet(null); if (app.erase(ids, `${num(ids.length)}개`)) onPick(null); }}
      />
    </>
  );
}

type Look = { sort: Sort; hasTags: boolean; /** 선택하는 중이면 선택한 것 */ picked?: ReadonlySet<string> };
type RowsProps = Look & { rows: Row[]; langs: Map<string, string>; today: number; onOpen: (row: Row) => void; actOf: (row: Row) => RowAct | null };
type RowAct = { label: string; onPress: () => void };

/** 이보다 길면 보이는 줄만 그린다 */
const ALL_AT_ONCE = 200;
const SPARE = 8;

function Rows({ rows, langs, today, onOpen, actOf, ...look }: RowsProps) {
  const list = useRef<HTMLUListElement>(null);
  const isLong = rows.length > ALL_AT_ONCE;
  const [view, setView] = useState({ from: 0, to: 30, height: 64 });
  useEffect(() => {
    const el = list.current;
    const scroller = el?.closest('.frame-main');
    if (!isLong || !el || !scroller) return;
    const look = () => {
      // 줄의 높이는 모두 같다. 글자 크기를 따라가도록 그려진 줄에서 잰다.
      const height = el.querySelector('.nb-row')?.getBoundingClientRect().height || 64;
      const above = scroller.getBoundingClientRect().top - el.getBoundingClientRect().top;
      const from = Math.max(0, Math.floor(above / height) - SPARE);
      const to = Math.min(rows.length, Math.ceil((above + scroller.clientHeight) / height) + SPARE);
      setView((v) => (v.from === from && v.to === to && v.height === height ? v : { from, to, height }));
    };
    look();
    scroller.addEventListener('scroll', look, { passive: true });
    addEventListener('resize', look);
    return () => {
      scroller.removeEventListener('scroll', look);
      removeEventListener('resize', look);
    };
  }, [isLong, rows]);
  const shown = isLong ? rows.slice(view.from, view.to) : rows;
  return (
    <ul className="nb-list" data-long={isLong || undefined} ref={list} style={isLong ? { paddingBlockStart: view.from * view.height, paddingBlockEnd: Math.max(0, rows.length - view.to) * view.height } : undefined}>
      {shown.map((row, i) => <NotebookRow key={row.item.id} row={row} lang={langs.get(row.item.id) ?? itemLang(row.item)} today={today} onOpen={onOpen} act={look.picked ? null : actOf(row)} {...look} place={isLong ? [view.from + i + 1, rows.length] : undefined} />)}
    </ul>
  );
}

type RowProps = Look & { row: Row; lang: string; today: number; onOpen: (row: Row) => void; act: RowAct | null; place?: [number, number] };

/** 비율과 횟수로 정렬하면 줄 끝에 그 수가 선다 */
const endOf = (row: Row, sort: Sort, today: number): string => {
  const [n, miss] = [row.reps ?? 0, row.miss ?? 0];
  if (sort === 'reps') return `${n}번`;
  if (sort === 'missRate' || sort === 'hitRate') return n ? `${Math.round((100 * (sort === 'missRate' ? miss : n - miss)) / n)}%` : '없음';
  return whenOf(row, today);
};

function NotebookRow({ row, lang, today, onOpen, act, place, sort, hasTags, picked }: RowProps) {
  const { item, status, star, hideKo } = row;
  const isPicked = picked?.has(item.id);
  return (
    <li className="nb-row" aria-posinset={place?.[0]} aria-setsize={place?.[1]}>
      <button type="button" onClick={() => onOpen(row)} {...(picked && { role: 'checkbox', 'aria-checked': isPicked })}>
        {picked && <i className="nb-tick" aria-hidden="true">{isPicked && <Icon name="check" size={15} />}</i>}
        <span className="nb-word" data-learn><span lang={langTag(lang)}>{item.lemma}</span> <span className="nb-read">{item.read}</span>{hasTags && row.tags?.slice(0, 2).map((t) => <span key={t} className="word-tag">{t}</span>)}</span>
        <i className="dots" aria-hidden="true" />
        <span className="nb-when" data-status={status}>{endOf(row, sort, today)}</span>
        <span className="nb-ko">{hideKo ? <><span className="vh">뜻 가림</span><i className="nb-hidden" style={{ inlineSize: `${Math.min(12, [...item.ko].length)}em` }} aria-hidden="true" /></> : <span data-learn>{item.ko}</span>}</span>
        <span className="nb-mark">{status === 'weak' && '약함'}{star && <><span className="vh">북마크</span><Icon name="star" size={14} filled /></>}</span>
      </button>
      {act && <Button label={`${item.lemma} ${act.label}`} variant="secondary" size="sm" onClick={act.onPress}>{act.label}</Button>}
    </li>
  );
}

const LIB_SHOWN = 20;
const SLOW_MS = 200;

/** 자료실에서 찾은 단어. 이미 만난 말은 켠 필터와 관계없이 뺀다. 첫 검색은 자료실을 모두 읽어 0.3초를 넘을 수 있다 */
function useLibrary(q: string, limit: number): { list: LibEntry[] | null; text: string; isSlow: boolean; hasMore: boolean } {
  const app = useApp();
  const { snapshot } = useAppState();
  const [found, setFound] = useState<LibEntry[] | null>(null);
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    if (!q) return setFound(null);
    let here = true;
    const timer = setTimeout(setSlow, SLOW_MS, true);
    const done = (list: LibEntry[]) => {
      clearTimeout(timer);
      if (!here) return;
      setSlow(false);
      // 찾은 때의 기록으로 거른다. 그 후 여기서 넣은 단어는 제자리에 남는다
      const { snapshot: s, now } = app.get();
      const ids = new Set(s.items.map((it) => it.id));
      const words = new Set(notebook(s, [], {}, 'recent', now).rows.map((r) => libKey(itemLang(r.item), r.item.lemma)));
      setFound(list.filter((e) => !ids.has(e.id) && !words.has(e.key)));
    };
    app.library.search(null, q, limit * 2 + 1).then(done, () => done([]));
    return () => { here = false; clearTimeout(timer); setSlow(false); };
  }, [app, q, limit, snapshot.uploads, snapshot.marks]);
  return useMemo(() => (found ? { list: found.slice(0, limit), text: found.length > limit ? `${limit}+` : String(found.length), isSlow, hasMore: found.length > limit } : { list: null, text: '', isSlow, hasMore: false }), [found, isSlow, limit]);
}

/** 검색에 적은 것이 넣을 수 있는 단어 하나인가. 뜻(한글)으로 찾는 중이거나 로마자 한 글자를 막 쳤으면 아니다 */
function wordIn(typed: string): WordLine | null {
  if (!typed || typed.length > 60 || /[가-힣ㄱ-ㅎㅏ-ㅣ]|^[A-Za-z]$/.test(typed)) return null;
  return parseWords(typed)[0] ?? null;
}

/** 그 단어를 내 것, 자료실, 사전에서 찾은 것. 찾은 때의 기록으로 맞추고, 여기서 하나를 넣어도 줄이 바뀌지 않는다 */
function useWord(line: WordLine | null): WordHit | null {
  const app = useApp();
  const [found, setFound] = useState<{ line: WordLine; hit: WordHit } | null>(null);
  useEffect(() => {
    if (!line) return;
    let here = true;
    const put = (lib: LibEntry[], words: DictEntry[]) => {
      const [hit] = findWords([line], app.get().snapshot, lib, words);
      if (here && hit) setFound({ line, hit });
    };
    app.lookupWords([line]).then((got) => put(got.lib, got.dict), () => put([], []));
    return () => { here = false; };
  }, [app, line]);
  return found && found.line === line ? found.hit : null;
}

function LibRow({ entry, added, onAdd, onOpen }: { entry: LibEntry; added: string | null; onAdd: () => void; onOpen: (entry: LibEntry) => void }) {
  return (
    <li className="nb-row">
      <button type="button" onClick={() => onOpen(entry)}>
        <span className="nb-word" data-learn><span lang={langTag(entry.lang)}>{entry.lemma}</span> <span className="nb-read">{entry.read}</span></span>
        {!entry.ex.some((x) => !x.bad) && <><i className="dots" aria-hidden="true" /><span className="nb-when" data-status="none">예문 없음</span></>}
        <span className="nb-ko" data-learn>{entry.ko}</span>
      </button>
      <Put name={entry.lemma} added={added} onPress={onAdd} />
    </li>
  );
}
