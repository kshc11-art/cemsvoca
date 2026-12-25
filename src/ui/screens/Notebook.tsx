// 표현장: 만난 표현의 목록과 검색, 필터, 연습.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { Filter, LibEntry, Row } from '../../engine/index.ts';
import { libKey, notebook, peekItem, restoreLost, resumeItem } from '../../engine/index.ts';
import { isUnderway, todayIn, useApp, useAppState } from '../app.ts';
import { farText, itemLang, langTag, STATUS, titleTag } from '../format.ts';
import { chipsOf, isPlain, sameFilter, tidy, type Sort } from '../filters.ts';
import { Icon } from '../icons.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { FilterSheet } from '../sheets/FilterSheet.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { PracticeSheet } from '../sheets/PracticeSheet.tsx';

const HELD: Filter = { status: ['held'] };
const LOST: Filter = { lost: true };

export function Notebook() {
  const app = useApp();
  const { snapshot, recent, day, practice, now } = useAppState();
  const today = todayIn(snapshot, now);
  const kept = snapshot.settings.notebook;
  const filter = kept?.filter ?? {};
  const sort: Sort = kept?.sort ?? 'due';
  const [q, setQ] = useState('');
  const typed = useDeferredValue(q.trim());
  const [sheet, setSheet] = useState<'filter' | 'practice' | null>(null);
  const [item, setItem] = useState<string | null>(null);
  const [entry, setEntry] = useState<LibEntry | null>(null);
  const uploads = snapshot.uploads ?? [];
  const announce = useAnnounce({ hasReplace: true });

  const full: Filter = useMemo(() => tidy({ ...filter, q: typed }), [filter, typed]);
  const { rows, counts, facets } = useMemo(() => notebook(snapshot, recent, full, sort, now), [snapshot, recent, full, sort, now]);
  const missed = useMemo(() => notebook(snapshot, recent, { recent: 'missed' }, 'due', now).rows.length, [snapshot, recent, now]);
  const found = useLibrary(uploads.length > 0 ? typed : '');
  const langs = useMemo(() => new Map(snapshot.packs.flatMap((p) => p.items.map((it) => [it.id, p.lang] as const))), [snapshot.packs]);
  const save = (next: Filter, nextSort: Sort = sort) => app.saveSettings({ notebook: { filter: tidy({ ...next, q: undefined }), sort: nextSort } });
  const chipRow = useRef<HTMLDivElement>(null);
  useEffect(() => { void chipRow.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, []);
  useEffect(() => { if (typed) announce(`표현 ${rows.length}개${found.list?.length ? `, 자료실 ${found.text}개` : ''}`); }, [typed, rows.length, found.list, found.text, announce]);

  const quick: { label: string; n: number; filter: Filter; isStar?: boolean }[] = [
    { label: '전체', n: counts.all, filter: {} },
    { label: '오늘 기한', n: counts.due, filter: { status: ['due'] } },
    { label: '약함', n: counts.weak, filter: { status: ['weak'] } },
    { label: '최근 틀림', n: missed, filter: { recent: 'missed' } },
    // 보류한 것이 있을 때만. 마지막 하나를 되돌린 직후에는 켜 둔 필터를 끌 수 있게 남긴다.
    ...(counts.held > 0 || sameFilter(filter, HELD) ? [{ label: '보류', n: counts.held, filter: HELD }] : []),
    // 뜻을 찾아봤지만 14학습일 동안 복습에 오지 못한 것. 있을 때만 나온다.
    ...(counts.lost > 0 || sameFilter(filter, LOST) ? [{ label: '놓친 표현', n: counts.lost, filter: LOST }] : []),
    { label: '북마크', n: counts.star, filter: { star: true }, isStar: true },
  ];
  const chips = quick.some((c) => sameFilter(c.filter, filter)) ? [] : chipsOf(filter, facets, uploads);
  const isGoing = isUnderway({ day, snapshot, now });
  const clear = () => {
    setQ('');
    save({});
  };

  // 보류한 표현과 쓸 문장이 없는 표현은 연습에서 묻지 않는다.
  const askable = rows.filter((row) => row.status !== 'held' && row.status !== 'empty').length;
  const resume = (row: Row) => {
    app.outside((s, c) => resumeItem(s, row.item.id, c));
    announce(`${row.item.lemma} 내일 다시`);
  };
  /** ids가 없으면 모두. 되돌린 것은 복습에 올 때까지 다시 빠지지 않는다 */
  const restore = (ids?: string[]) => {
    app.outside((s, c) => restoreLost(s, c, ids));
    announce(ids ? '내일부터 복습' : `${counts.lost}개 내일부터 복습`);
  };
  /** 줄 끝의 단추: 보류한 줄(보류 필터에서는 한 방향이라도 보류한 줄)과 놓친 표현 */
  const actOf = (row: Row): RowAct | null => {
    if (row.status === 'held' || (filter.status?.includes('held') && row.cards.some((c) => c.status === 'held'))) return { label: '다시 복습', onPress: () => resume(row) };
    return row.lost ? { label: '되돌리기', onPress: () => restore([row.item.id]) } : null;
  };
  const isLostView = filter.lost === true && rows.length > 0;

  const foot = counts.all === 0 ? null
    : isGoing ? <Button label="오늘 학습 이어 하기" size="lg" variant="primary" width="100%" onClick={() => app.openDay()} />
      : practice ? <Button label={`연습 이어 하기 ${practice.at + 1} / ${practice.limit}`} size="lg" variant="primary" width="100%" onClick={() => app.openPractice()} />
        : isLostView ? <Button label={`모두 되돌리기 ${rows.length}`} size="lg" variant="primary" width="100%" onClick={() => restore(typed ? rows.map((r) => r.item.id) : undefined)} />
        : askable ? <Button label={`연습 ${askable}`} size="lg" variant="primary" width="100%" onClick={() => setSheet('practice')} />
          : null;

  return (
    <>
      <Frame step="notebook" className="frame-notebook" top={<TopBar leave={{ label: '홈으로', icon: 'back', onPress: () => app.show('home') }}><Title className="step-title">표현장</Title></TopBar>} foot={foot}>
        {counts.all === 0 && !uploads.length ? <div className="empty"><h2>만난 표현 없음</h2><p>오늘 학습 후 표시</p></div> : (
          <>
            <div className="nb-tools">
              <TextInput type="search" label="검색" isLabelHidden placeholder="검색" value={q} onChange={setQ} hasClear startIcon="search" size="md" width="100%" enterKeyHint="search" autoCapitalize="off" hasAutoCorrect={false} />
              {counts.all > 0 && <div className="nb-quick" role="group" aria-label="빠른 필터" ref={chipRow}>
                <Button label="필터" icon={<Icon name="filter" size={18} />} size="sm" variant="secondary" className="pill" onClick={() => setSheet('filter')} />
                {quick.map((c) => (
                  <ToggleButton key={c.label} label={`${c.label} ${c.n}`} size="sm" isPressed={sameFilter(c.filter, filter)} onPressedChange={() => save(c.filter)}>
                    <span className="quick-in">{c.isStar ? <Icon name="star" size={16} filled /> : c.label}<span className="num">{c.n}</span></span>
                  </ToggleButton>
                ))}
              </div>}
              {chips.length > 0 && (
                <div className="nb-chips" role="group" aria-label="켠 필터">
                  {chips.map((c) => (
                    <Button key={c.key} label={`${c.label} 지우기`} size="sm" variant="filter-on" endContent={<Icon name="close" size={16} />} onClick={() => save(c.without)} {...(c.isLearn && { 'data-learn': true })}>
                      <span lang={c.isLearn ? titleTag(c.label) : undefined}>{c.label}</span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
            {rows.length === 0 && (found.list?.length || found.isSlow) ? null : rows.length ? <Rows rows={rows} langs={langs} today={today} onOpen={(row) => { if (row.hideKo) app.outside((s, c) => peekItem(s, row.item.id, c)); setItem(row.item.id); }} actOf={actOf} />
              : counts.all === 0 && !typed ? <div className="empty"><h2>만난 표현 없음</h2><p>자료실은 검색으로 표시</p></div>
              : <div className="empty"><h2>해당 표현 없음</h2><Button label={isPlain(filter) ? '전체 보기' : '필터 지우기'} variant="secondary" size="md" onClick={clear} /></div>}
            {found.isSlow && <p className="import-wait" role="status"><Spinner size="sm" /> 자료실 찾는 중</p>}
            {found.list && found.list.length > 0 && (
              <section className="nb-lib">
                <h2 className="label">자료실 <span className="num">{found.text}</span></h2>
                <ul className="nb-list">{found.list.map((e) => <LibRow key={e.id} entry={e} onOpen={setEntry} />)}</ul>
              </section>
            )}
          </>
        )}
      </Frame>
      <FilterSheet isOpen={sheet === 'filter'} filter={filter} sort={sort} facets={facets} uploads={uploads} count={(f) => notebook(snapshot, recent, tidy({ ...f, q: typed }), sort, now).rows.length} onDone={(f, s) => { save(f, s); setSheet(null); }} onClose={() => setSheet(null)} />
      <PracticeSheet isOpen={sheet === 'practice'} filter={full} count={askable} name={chipsOf(full, facets, uploads).map((c) => c.label).concat(typed ? [`검색 ${typed}`] : []).join(' · ') || '전체'} onClose={() => setSheet(null)} />
      <ItemSheet itemId={item} entry={entry} onClose={() => { setItem(null); setEntry(null); }} />
    </>
  );
}

type RowsProps = { rows: Row[]; langs: Map<string, string>; today: number; onOpen: (row: Row) => void; actOf: (row: Row) => RowAct | null };
type RowAct = { label: string; onPress: () => void };

/** 이보다 길면 보이는 줄만 그린다 */
const ALL_AT_ONCE = 200;
const SPARE = 8;

function Rows({ rows, langs, today, onOpen, actOf }: RowsProps) {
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
      {shown.map((row, i) => <NotebookRow key={row.item.id} row={row} lang={langs.get(row.item.id) ?? itemLang(row.item)} today={today} onOpen={onOpen} act={actOf(row)} place={isLong ? [view.from + i + 1, rows.length] : undefined} />)}
    </ul>
  );
}

type RowProps = { row: Row; lang: string; today: number; onOpen: (row: Row) => void; act: RowAct | null; place?: [number, number] };

function NotebookRow({ row, lang, today, onOpen, act, place }: RowProps) {
  const { item, status, nextDay, star, hideKo } = row;
  // 오늘 기한이면 '오늘', 날짜가 있으면 날짜, 없으면 상태의 이름
  const when = status === 'due' ? '오늘' : nextDay === undefined ? STATUS[status] : nextDay <= today ? '오늘' : farText(nextDay, today);
  return (
    <li className="nb-row" aria-posinset={place?.[0]} aria-setsize={place?.[1]}>
      <button type="button" onClick={() => onOpen(row)}>
        <span className="nb-word" data-learn><span lang={langTag(lang)}>{item.lemma}</span> <span className="nb-read">{item.read}</span></span>
        <i className="dots" aria-hidden="true" />
        <span className="nb-when" data-status={status}>{when}</span>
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
function useLibrary(q: string): { list: LibEntry[] | null; text: string; isSlow: boolean } {
  const app = useApp();
  const { snapshot, now } = useAppState();
  const isOn = q !== '';
  const met = useMemo(() => (isOn ? notebook(snapshot, [], {}, 'recent', now).rows : []), [isOn, snapshot, now]);
  const [found, setFound] = useState<{ q: string; list: LibEntry[] } | null>(null);
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    if (!q) return setFound(null);
    let here = true;
    const timer = setTimeout(setSlow, SLOW_MS, true);
    const done = (list: LibEntry[]) => {
      clearTimeout(timer);
      if (!here) return;
      setSlow(false);
      setFound({ q, list });
    };
    app.library.search(null, q, LIB_SHOWN * 2 + 1).then(done, () => done([]));
    return () => { here = false; clearTimeout(timer); setSlow(false); };
  }, [app, q, snapshot.uploads, snapshot.marks]);
  return useMemo(() => {
    if (!found) return { list: null, text: '', isSlow };
    const ids = new Set(snapshot.items.map((it) => it.id));
    const words = new Set(met.map((r) => libKey(itemLang(r.item), r.item.lemma)));
    const list = found.list.filter((e) => !ids.has(e.id) && !words.has(e.key));
    return { list: list.slice(0, LIB_SHOWN), text: list.length > LIB_SHOWN ? `${LIB_SHOWN}+` : String(list.length), isSlow };
  }, [found, snapshot.items, met, isSlow]);
}

function LibRow({ entry, onOpen }: { entry: LibEntry; onOpen: (entry: LibEntry) => void }) {
  return (
    <li className="nb-row">
      <button type="button" onClick={() => onOpen(entry)}>
        <span className="nb-word" data-learn><span lang={langTag(entry.lang)}>{entry.lemma}</span> <span className="nb-read">{entry.read}</span></span>
        {!entry.ex.length && <><i className="dots" aria-hidden="true" /><span className="nb-when" data-status="none">예문 없음</span></>}
        <span className="nb-ko" data-learn>{entry.ko}</span>
      </button>
    </li>
  );
}
