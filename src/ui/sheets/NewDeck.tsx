// 새 덱: 처음에는 담을 것, 이름, 목표일만. 나머지 조건과 순서는 한 번 더 누르면 나온다.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Switch } from '@astryxdesign/core/Switch';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import type { DeckQuery, Lang } from '../../engine/index.ts';
import { deckQuery, deckStatus, makeDeck, tagList } from '../../engine/index.ts';
import { todayIn, useApp, useAppState } from '../app.ts';
import { groupsOf, GROUPS_FIRST, type Counts } from '../attrs.ts';
import { deckName, presetsOf, queryLabel, sortsOf, type Preset } from '../decks.ts';
import type { Members } from '../feed.ts';
import { farText, langName, num } from '../format.ts';
import { DateField } from '../parts/DateField.tsx';
import { Leader } from '../parts/Leader.tsx';
import { SheetTitle } from './DeckSheet.tsx';
import { Sheet } from './Sheet.tsx';

type Draft = { key: string | null; query: Omit<DeckQuery, 'lang'>; sort: string[]; /** 무작위로 뽑아 고정할 수. 없으면 모두 */ pick?: number };
/** 뽑는 수 */
const PICKS = [20, 50, 100, 200];
type Props = { isOpen: boolean; lang?: Lang; onBack: () => void; onClose: () => void };

export function NewDeck({ isOpen, lang: first, onBack, onClose }: Props) {
  const app = useApp();
  const { snapshot, now } = useAppState();
  const uploads = snapshot.uploads ?? [];
  const langs = useMemo(() => [...new Set(uploads.map((u) => u.lang))].sort(), [uploads]);
  const [lang, setLang] = useState<Lang>(first ?? langs[0] ?? 'en');
  const base = useCounts({ lang });
  const presets = useMemo(() => (base ? presetsOf(lang, base, uploads) : []), [base, lang, uploads]);
  const [picked, setPicked] = useState<Draft | null>(null);
  const draft: Draft | null = picked ?? (presets[0] ? draftOf(presets[0]) : null);
  const [name, setName] = useState<string | null>(null);
  const [target, setTarget] = useState<number | undefined>(undefined);
  const [isMore, setMore] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const today = todayIn(snapshot, now);

  const query = useMemo(() => (draft ? deckQuery({ lang, ...draft.query }) : null), [lang, draft?.query]);
  /** 무작위 덱의 씨앗: 이 시트가 열려 있는 동안 같은 차례라, 본 수가 그대로 덱이 된다 */
  const [seed] = useState(() => Date.now() % 2147483647);
  const isRandom = draft?.sort[0] === 'random';
  const { members, isSlow } = useCount(query, draft?.sort, isRandom ? { seed, pick: draft?.pick } : NOT_RANDOM);
  // 언어를 바꾼 직후에는 앞 언어의 수가 남아 있지 않게 한다.
  const total = draft ? members?.ids.length ?? null : null;
  const own = presets.find((p) => p.key === draft?.key);
  const shownName = name ?? deckName(lang, own?.label ?? queryLabel(draft?.query ?? {}, uploads));
  const status = useMemo(() => {
    if (!members || !query) return null;
    return deckStatus(snapshot, { id: 'new', name: '', kind: 'words', on: true, order: 0, createdDay: today, query, ...(target !== undefined && { targetDay: target }) }, members, now);
  }, [members, query, target, snapshot, today, now]);

  const make = async () => {
    if (!draft || !query) return;
    setSaving(true);
    setFailed(false);
    try {
      if (!await app.changeDecks((s, c) => makeDeck(s, { name: shownName, kind: 'words', on: true, query, sort: draft.sort, ...(isRandom && { seed, ...(draft.pick && members && { pick: draft.pick, picked: members.ids }) }), ...(target !== undefined && { targetDay: target }) }, c))) throw new Error('stale');
      onBack();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  if (isMore && draft && query) {
    return (
      <Conditions
        isOpen={isOpen} lang={lang} draft={draft} total={total} isSlow={isSlow} onClose={onClose} onBack={() => setMore(false)}
        onChange={(next) => setPicked({ ...draft, key: null, ...next })}
      />
    );
  }
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="새 덱" height="tall" head={<SheetTitle onBack={{ label: '덱 목록', onPress: onBack }}>새 덱</SheetTitle>}
      foot={<Button label="만들기" size="lg" variant="primary" width="100%" isDisabled={!total || !shownName.trim()} isLoading={isSaving} onClick={() => { void make(); }} />}
    >
      {langs.length > 1 && (
        <SegmentedControl label="언어" value={lang} onChange={(v) => { setLang(v as Lang); setPicked(null); }} layout="fill" size="md">
          {langs.map((l) => <SegmentedControlItem key={l} value={l} label={langName(l)} />)}
        </SegmentedControl>
      )}
      <section className="group" role="group" aria-label="담을 것">
        <h3>담을 것</h3>
        {!base && <p className="import-wait" role="status"><Spinner size="sm" /> 자료 읽는 중</p>}
        <div className="group-chips">
          {presets.map((p) => <ToggleButton key={p.key} label={p.label} size="sm" isPressed={draft?.key === p.key} onPressedChange={() => setPicked(draftOf(p))} />)}
          {draft?.key === null && <ToggleButton label="직접 정함" size="sm" isPressed onPressedChange={() => setMore(true)} />}
        </div>
      </section>
      <Leader label={<span className="deck-count" role="status">{total === null ? '세는 중' : total ? `${num(total)}개` : '맞는 단어 없음'}{isSlow && <Spinner size="sm" />}</span>} value="조건과 순서" onPress={() => setMore(true)} />
      <div className="deck-form">
        <TextInput label="이름" value={shownName} onChange={setName} width="100%" autoCapitalize="off" hasAutoCorrect={false} data-learn />
        <DateField label="목표일" value={target} min={today + 1} today={today} onChange={setTarget} />
        <p className="deck-when" data-late={(status?.lateDays ?? 0) > 0 || undefined} role="status">
          {status && total ? status.finishDay === null ? '모두 만난 단어' : <>예상 {farText(status.finishDay, today)} · 하루 {status.quota}개{status.lateDays > 0 && <b> {status.lateDays}일 늦음</b>}</> : '\u00a0'}
        </p>
        {failed && <p className="note" role="alert">덱 저장 안 됨</p>}
      </div>
    </Sheet>
  );
}

const draftOf = ({ key, query, sort }: Preset): Draft => ({ key, query, sort });

type MoreProps = { isOpen: boolean; lang: Lang; draft: Draft; total: number | null; isSlow: boolean; onChange: (next: Partial<Draft>) => void; onBack: () => void; onClose: () => void };

function Conditions({ isOpen, lang, draft, total, isSlow, onChange, onBack, onClose }: MoreProps) {
  const { snapshot } = useAppState();
  const uploads = snapshot.uploads ?? [];
  const { query, sort } = draft;
  const counts = useCounts(deckQuery({ lang, ...query }));
  const [isAll, setAll] = useState(false);
  const groups = useMemo(() => (counts ? groupsOf(counts, uploads, { kind: query.kind, sheet: query.sheet, ...query.attrs }) : []), [counts, uploads, query]);
  const chosen = (name: string): string[] => (name === 'kind' ? query.kind : name === 'sheet' ? query.sheet : query.attrs?.[name]) ?? [];
  const toggle = (name: string, v: string) => {
    const list = chosen(name);
    const next = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
    if (name === 'kind') onChange({ query: { ...query, kind: next as DeckQuery['kind'] } });
    else if (name === 'sheet') onChange({ query: { ...query, sheet: next } });
    else onChange({ query: { ...query, attrs: { ...query.attrs, [name]: next } } });
  };
  const tags = useMemo(() => tagList(snapshot).filter((t) => t.n > 0 || query.tags?.includes(t.tag)), [snapshot, query.tags]);
  const sorts = counts ? sortsOf(lang, counts, sort) : [];
  const shown = isAll ? groups : groups.slice(0, GROUPS_FIRST);
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="조건과 순서" height="tall" head={<SheetTitle onBack={{ label: '새 덱', onPress: onBack }}>조건과 순서</SheetTitle>}
      foot={<Button label={total === null ? '세는 중' : total ? `${num(total)}개 적용` : '맞는 단어 없음'} size="lg" variant="primary" width="100%" isLoading={isSlow} isDisabled={!total} onClick={onBack} />}
    >
      {!counts && <p className="import-wait" role="status"><Spinner size="sm" /> 조건 읽는 중</p>}
      {shown.map((g) => (
        <section key={g.name} className="group" role="group" aria-label={g.label}>
          <h3>{g.label}</h3>
          <div className="group-chips">
            {g.values.map(({ v, label, all, sure }) => {
              const n = query.sure ? sure : all;
              return <ToggleButton key={v} label={`${label} ${num(n)}`} size="sm" isPressed={chosen(g.name).includes(v)} onPressedChange={() => toggle(g.name, v)}><span className="quick-in">{label}<span className="num chip-n">{num(n)}</span></span></ToggleButton>;
            })}
          </div>
        </section>
      ))}
      {tags.length > 0 && (
        <section className="group" role="group" aria-label="태그">
          <h3>태그</h3>
          <div className="group-chips">{tags.map(({ tag, n }) => <ToggleButton key={tag} label={`${tag} ${num(n)}`} size="sm" isPressed={query.tags?.includes(tag) ?? false} onPressedChange={(on) => onChange({ query: { ...query, tags: on ? [...(query.tags ?? []), tag] : query.tags?.filter((t) => t !== tag) } })} data-learn><span className="quick-in">{tag}<span className="num chip-n">{num(n)}</span></span></ToggleButton>)}</div>
        </section>
      )}
      {groups.length > shown.length && <Button label="더 보기" variant="ghost" size="md" width="100%" onClick={() => setAll(true)} />}
      {counts && (
        <>
          <section className="group">
            <Switch label="확인된 값만" labelPosition="start" labelSpacing="spread" width="100%" value={query.sure === true} onChange={(on) => onChange({ query: { ...query, sure: on || undefined } })} />
          </section>
          <section className="group">
            <h3>순서</h3>
            <SegmentedControl label="순서" value={sort[0] ?? 'file'} onChange={(v) => onChange({ sort: [v] })} layout="fill" size="sm">
              {sorts.map((s) => <SegmentedControlItem key={s.value} value={s.value} label={s.label} />)}
            </SegmentedControl>
          </section>
          {sort[0] === 'random' && (
            <section className="group">
              <h3>뽑을 수</h3>
              <SegmentedControl label="뽑을 수" value={String(draft.pick ?? 0)} onChange={(v) => onChange({ pick: Number(v) || undefined })} layout="fill" size="sm">
                <SegmentedControlItem value="0" label="모두" />{PICKS.map((n) => <SegmentedControlItem key={n} value={String(n)} label={String(n)} />)}
              </SegmentedControl>
            </section>
          )}
        </>
      )}
    </Sheet>
  );
}

const NOT_RANDOM = {};
/** 이보다 오래 걸리면 도는 표시를 둔다 */
const SLOW_MS = 200;

/** 조건에 맞는 단어. 새 조건을 세는 동안에는 앞의 수가 남아 있다 */
function useCount(query: DeckQuery | null, sort: string[] | undefined, random: { seed?: number; pick?: number }): { members: Members | null; isSlow: boolean } {
  const app = useApp();
  const [members, setMembers] = useState<Members | null>(null);
  const [isSlow, setSlow] = useState(false);
  const key = JSON.stringify([query, sort, random]);
  useEffect(() => {
    if (!query) return;
    let here = true;
    const timer = setTimeout(setSlow, SLOW_MS, true);
    const done = (m: Members | null) => {
      clearTimeout(timer);
      if (!here) return;
      setSlow(false);
      if (m) setMembers(m);
    };
    app.members({ query, sort, ...random }).then(done, () => done(null));
    return () => { here = false; clearTimeout(timer); };
  }, [app, key]);
  return { members, isSlow };
}

/** 조건의 값마다 맞는 수 */
function useCounts(query: DeckQuery): Counts | null {
  const app = useApp();
  const [counts, setCounts] = useState<{ lang: Lang; counts: Counts } | null>(null);
  const key = JSON.stringify(deckQuery(query));
  useEffect(() => {
    let here = true;
    const q = JSON.parse(key) as DeckQuery;
    app.library.facets(q).then((c) => { if (here) setCounts({ lang: q.lang, counts: c }); }, () => {});
    return () => { here = false; };
  }, [app, key]);
  return counts?.lang === query.lang ? counts.counts : null;
}
