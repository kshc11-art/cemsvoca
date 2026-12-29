// 무엇을 할지 정하는 두 화면(0.9.0). 연습: 언어와 구분, 빠른 선택, 종류, 양. 새 단어: 언어와 구분, 덱.
// 연습은 마지막에 한 것이 선택된 채 열려, 같은 것을 다시 하면 [시작]만 누르면 된다.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Switch } from '@astryxdesign/core/Switch';
import type { Drill, Group, HomeRow, Lang, LibEntry, Quick, QuizKind, Round, Select, Settings } from '../../engine/index.ts';
import { drillCount, flashCount, home, notebook, practicePreview, prefsOf, quizCount, selectCounts, selectFilter } from '../../engine/index.ts';
import { isOpen, isQuizMode, type PracticeChoice, roundOf, useApp, useAppState } from '../app.ts';
import { queryText } from '../decks.ts';
import { chipsOf } from '../filters.ts';
import { GROUP, langName, num, QUICK } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Choose } from '../parts/Choose.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { Leader } from '../parts/Leader.tsx';
import { DeckSheet } from '../sheets/DeckSheet.tsx';
import { DIRS, PRACTICE_ORDER } from './Prefs.tsx';

const LANGS: Lang[] = ['en', 'zh-TW'];
/** 중국어에는 구동사가 없다 */
const groupsOf = (lang: Lang): Group[] => (lang === 'en' ? ['word', 'phrasal', 'expr'] : ['word', 'expr']);
const QUICKS: Quick[] = ['due', 'weak', 'missed', 'star', 'today'];
const ROUNDS: Round[] = [10, 20, 30];

type Kind = PracticeChoice['kind'];
type Of = { kind: Kind; name: string; /** 하나의 시간 */ secs: number; langs: Lang[] };
/** 갈래마다 한 줄. 낼 것이 있는 종류만 보인다. 새 종류(엔진의 QUIZ_KINDS)는 설정에서 켠 것만 */
const FAMILIES: { name: string; kinds: Of[] }[] = [
  { name: '카드', kinds: [{ kind: 'flash', name: '플래시카드', secs: 8, langs: LANGS }, { kind: 'recall', name: '뜻 떠올리기', secs: 12, langs: LANGS }] },
  { name: '고르기', kinds: [{ kind: 'pickKo', name: '뜻', secs: 6, langs: LANGS }, { kind: 'pickWord', name: '단어', secs: 6, langs: LANGS }, { kind: 'pickBlank', name: '빈칸', secs: 10, langs: LANGS }, { kind: 'pickHear', name: '듣고', secs: 7, langs: LANGS }] },
  { name: '쳐 넣기', kinds: [{ kind: 'spell', name: '철자', secs: 14, langs: ['en'] }, { kind: 'pinyin', name: '병음', secs: 14, langs: ['zh-TW'] }, { kind: 'dictate', name: '받아쓰기', secs: 14, langs: LANGS }] },
  { name: '짝', kinds: [{ kind: 'colloc', name: '연어', secs: 8, langs: LANGS }, { kind: 'particle', name: '불변화사', secs: 7, langs: ['en'] }, { kind: 'measure', name: '양사', secs: 6, langs: ['zh-TW'] }, { kind: 'script', name: '간체', secs: 6, langs: ['zh-TW'] }] },
  { name: '그 밖', kinds: [{ kind: 'tone', name: '성조', secs: 6, langs: ['zh-TW'] }, { kind: 'order', name: '문장 순서', secs: 25, langs: LANGS }, { kind: 'cloze', name: '내 글의 빈칸', secs: 25, langs: ['en'] }] },
];
const MIX: Of = { kind: 'mix', name: '섞어서', secs: 10, langs: LANGS };
/** 갈래까지 적은 이름: 통계와 홈처럼 갈래가 곁에 없는 곳에서 쓴다 */
export const KIND_NAMES = Object.fromEntries([[MIX.kind, MIX.name], ...FAMILIES.flatMap((f) => f.kinds.map(({ kind, name }) => [kind, f.name === '고르기' ? { pickBlank: '빈칸 고르기', pickHear: '듣고 고르기' }[kind as string] ?? `${name} 고르기` : name]))]) as Record<Kind, string>;

/** 새 종류를 하나라도 켰는지 */
const on0 = (settings: Settings) => prefsOf(settings).practice.kinds.length > 0;

export function PickPractice() {
  const app = useApp();
  const { snapshot, recent, now, practice } = useAppState();
  const last = snapshot.settings.practice;
  const [choice, setChoice] = useState<PracticeChoice>(() => last ?? { kind: on0(snapshot.settings) ? 'mix' : 'flash', size: 20, select: { lang: snapshot.settings.courses[0]?.startsWith('zh') ? 'zh-TW' : 'en' } });
  const { select, size } = choice;
  const { lang } = select;
  const [group] = select.group ?? [];
  const change = (patch: Partial<Select>) => setChoice({ ...choice, select: { ...select, ...patch } });

  const counts = useMemo(() => selectCounts(snapshot, recent, lang, now), [snapshot, recent, lang, now]);
  const of = (g: Group | undefined) => counts.filter((c) => !g || c.group === g);
  const all = (g?: Group) => of(g).reduce((n, c) => n + c.all, 0);
  const quickOf = (q: Quick) => of(group).reduce((n, c) => n + c.quick[q], 0);
  const met: Select = { ...select, fresh: undefined };
  const filter = useMemo(() => selectFilter(met), [JSON.stringify(met)]);
  const { order, practice: { kinds: on } } = prefsOf(snapshot.settings);
  const families = FAMILIES.map((f) => ({ ...f, kinds: f.kinds.filter((k) => k.langs.includes(lang) && (!isQuizMode(k.kind) || on.includes(k.kind as QuizKind))) }));
  const quizzes = families.flatMap((f) => f.kinds).map((k) => k.kind).filter(isQuizMode);
  const pool = usePool(quizzes.length ? lang : null);
  const has = useMemo(() => {
    const count = (kind: Kind): number => (kind === 'flash' ? flashCount(snapshot, recent, met, now) : kind === 'recall' ? practicePreview(snapshot, recent, filter, now).items : isQuizMode(kind) ? quizCount(snapshot, recent, met, kind, now, pool) : drillCount(snapshot, recent, filter, kind as Drill['kind'], now));
    return Object.fromEntries([...(quizzes.length ? ['mix' as const] : []), ...families.flatMap((f) => f.kinds.map((k) => k.kind))].map((kind) => [kind, count(kind)])) as Partial<Record<Kind, number>>;
  }, [snapshot, recent, filter, now, lang, quizzes.join(), pool]);
  const fresh = sumOf(useFresh(lang), group);
  const kinds = [...(quizzes.length ? [MIX] : []), ...families.flatMap((f) => f.kinds)];
  const wanted = kinds.find((k) => k.kind === choice.kind) ?? kinds[0]!;
  const isFresh = select.fresh === true && wanted.kind === 'flash';
  // 고른 종류에 낼 것이 없으면 낼 것이 있는 첫 종류
  const kind = isFresh || has[wanted.kind] ? wanted : kinds.find((k) => has[k.kind]) ?? wanted;
  const n = Math.min(size, isFresh ? fresh : has[kind.kind] ?? 0);
  /** 대상의 수: 이보다 적은 종류에만 수를 적는다 */
  const most = Math.max(0, ...Object.values(has));
  const [isBusy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    const isOn = await app.startRound({ ...choice, kind: kind.kind, select: { ...select, fresh: isFresh || undefined } });
    if (!isOn) setBusy(false);
  };
  const chips = select.filter ? chipsOf(select.filter, notebook(snapshot, recent, {}, 'due', now).facets, snapshot.uploads, snapshot.decks) : [];
  const going = practice && `${Math.min(practice.at + 1, roundOf(practice))} / ${roundOf(practice)}`;

  return (
    <Frame
      step="pick" className="frame-pick" top={<TopBar leave={{ label: '뒤로', icon: 'back', onPress: app.leavePick }}><Title className="step-title">연습</Title></TopBar>}
      foot={
        <div className="foot-stack">
          {going && <Button label={`이어 하기 ${going}`} size="md" variant="secondary" width="100%" onClick={() => app.openPractice()} />}
          <div className="pick-order">
            <Choose label="순서" value={order.practice} options={PRACTICE_ORDER} icon={order.practice === 'random' ? 'shuffle' : undefined} onChange={(practice) => app.prefer({ order: { practice } })} />
            {kind.kind === 'flash' && <Choose label="방향" value={order.dir} options={DIRS} icon="swap" alignment="end" onChange={(dir) => app.prefer({ order: { dir } })} />}
          </div>
          <div className="pick-start">
            <SegmentedControl label="한 판의 양" value={String(size)} onChange={(v) => setChoice({ ...choice, size: Number(v) as Round })} layout="fill" size="md">
              {ROUNDS.map((r) => <SegmentedControlItem key={r} value={String(r)} label={String(r)} />)}
            </SegmentedControl>
            <Button label={n ? `시작 약 ${Math.max(1, Math.round((n * kind.secs) / 60))}분` : '시작'} size="lg" variant="primary" width="100%" isDisabled={!n} isLoading={isBusy} onClick={() => { void start(); }} />
          </div>
        </div>
      }
    >
      <LangTabs lang={lang} onChange={(next) => setChoice({ ...choice, select: { lang: next, quick: select.quick } })} />
      <div className="who">
        <div className="pick-groups" role="group" aria-label="구분">
          {groupsOf(lang).map((g) => (
            <button key={g} type="button" aria-pressed={group === g} onClick={() => change({ group: group === g ? undefined : [g] })}>
              <b>{GROUP[g]}</b><span className="num">{num(all(g))}</span>
            </button>
          ))}
        </div>
        {select.filter ? (
          <div className="nb-chips"><Button label="표현장의 조건 지우기" size="sm" variant="filter-on" endContent={<Icon name="close" size={16} />} onClick={() => change({ filter: undefined })}>{chips.map((c) => c.label).join(' · ') || '표현장'}</Button></div>
        ) : (
          <div className="pick-quick" role="group" aria-label="빠른 선택">
            <button type="button" className="chip" aria-pressed={!select.quick} onClick={() => change({ quick: undefined })}>전체<small className="num">{num(all(group))}</small></button>
            {QUICKS.filter((q) => quickOf(q) || select.quick === q).map((q) => <button key={q} type="button" className="chip" aria-pressed={select.quick === q} onClick={() => change({ quick: q })}>{QUICK[q]}<small className="num">{num(quickOf(q))}</small></button>)}
          </div>
        )}
      </div>
      <div className="menu" role="radiogroup" aria-label="연습의 종류">
        {quizzes.length > 0 && (has.mix ?? 0) > 0 && (
          <button type="button" role="radio" className="menu-mix" aria-checked={kind.kind === 'mix'} onClick={() => setChoice({ ...choice, kind: 'mix' })}>
            <Icon name="shuffle" size={24} /><span><b>{MIX.name}</b><small>말마다 맞는 종류로</small></span><span className="num">{num(has.mix!)}</span>
          </button>
        )}
        {families.map((f) => {
          const list = f.kinds.filter((k) => has[k.kind] || (k.kind === 'flash' && (fresh > 0 || !most)));
          return list.length > 0 && (
            <section key={f.name} className="menu-row">
              <h3>{f.name}</h3>
              <div>
                {list.map((k) => {
                  const n = has[k.kind] ?? 0;
                  // 수는 대상의 모두가 문제가 되지 않을 때만 적는다: 줄마다 같은 수가 서면 벽이 된다
                  return <button key={k.kind} type="button" role="radio" className="chip" aria-checked={k.kind === kind.kind} aria-label={`${k.name} ${num(n)}`} disabled={!n && !fresh} onClick={() => setChoice({ ...choice, kind: k.kind })}>{k.name}{n !== most && <small className="num">{num(n)}</small>}</button>;
                })}
                {f.name === '카드' && kind.kind === 'flash' && !select.quick && !select.filter && fresh > 0 && (
                  <Switch label={`안 배운 ${group ? GROUP[group] : '것'}${group === 'word' || group === 'phrasal' ? '로' : '으로'} ${num(fresh)}`} labelPosition="start" labelSpacing="spread" width="100%" value={isFresh} onChange={(on) => change({ fresh: on || undefined })} />
                )}
              </div>
            </section>
          );
        })}
        {!most && !fresh && <p className="note">예문이 있는 단어를 만나면 연습</p>}
      </div>
    </Frame>
  );
}

/** 보기의 재료: 만난 말이 적어도 낱말 파일의 말로 문제가 된다. 읽는 동안은 만난 말만 */
function usePool(lang: Lang | null): LibEntry[] {
  const app = useApp();
  const { snapshot: { items, uploads } } = useAppState();
  const [found, setFound] = useState<{ lang: Lang; rows: LibEntry[] } | null>(null);
  useEffect(() => { let here = true; if (lang) void app.quizPool(lang).then((rows) => { if (here) setFound({ lang, rows }); }); return () => { here = false; }; }, [app, lang, items, uploads]);
  return useMemo(() => (found && found.lang === lang ? found.rows : []), [found, lang]);
}

function LangTabs({ lang, onChange, note }: { lang: Lang; onChange: (lang: Lang) => void; note?: (lang: Lang) => string }) {
  return (
    <SegmentedControl label="언어" value={lang} onChange={(v) => onChange(v as Lang)} layout="fill" size="md">
      {LANGS.map((l) => <SegmentedControlItem key={l} value={l} label={`${langName(l)}${note?.(l) ?? ''}`} />)}
    </SegmentedControl>
  );
}

/** 구분마다, 아직 만나지 않은 단어의 수(예문이 있는 것). deck이 있으면 그 덱 안에서. 저장 층이 다 셀 때까지 null */
function useFresh(lang: Lang, deck?: string): Partial<Record<Group, number>> | null {
  const app = useApp();
  const { snapshot: { items, uploads, decks } } = useAppState();
  const key = `${lang}:${deck ?? ''}`;
  const [found, setFound] = useState<{ key: string; left: Partial<Record<Group, number>> } | null>(null);
  useEffect(() => {
    let here = true;
    void Promise.all(groupsOf(lang).map(async (g) => [g, await app.countFresh({ lang, group: [g], deck, fresh: true })] as const))
      .then((list) => { if (here) setFound({ key, left: Object.fromEntries(list) }); }, () => {});
    return () => { here = false; };
  }, [app, key, lang, deck, items, uploads, decks]);
  return found?.key === key ? found.left : null;
}
const sumOf = (left: Partial<Record<Group, number>> | null, g?: Group): number => (left ? Object.entries(left).reduce((n, [k, v]) => n + (!g || k === g ? v : 0), 0) : 0);

type WordsRow = Extract<HomeRow, { part: 'words' }>;

export function PickWords() {
  const app = useApp();
  const { snapshot, recent, now, day } = useAppState();
  const rows = useMemo(() => home(snapshot, isOpen(day) ? day : null, recent, now).rows.filter((r): r is WordsRow => r.part === 'words'), [snapshot, recent, now, day]);
  const [lang, setLang] = useState<Lang>(() => (rows.find((r) => r.state === 'begun') ?? rows.find((r) => r.count > 0) ?? rows[0])?.lang ?? 'en');
  const [isDecks, setDecks] = useState(false);
  const row = rows.find((r) => r.lang === lang);
  const [group] = snapshot.settings.groups?.[lang] ?? [];
  const deck = snapshot.decks?.find((d) => d.id === row?.deck?.id);
  const left = useFresh(lang, deck?.id);
  const status = deck && snapshot.status?.[deck.id];
  const n = Math.min(row?.count ?? 0, sumOf(left, group));
  const choose = (g: Group | undefined) => app.saveSettings({ groups: { ...snapshot.settings.groups, [lang]: g ? [g] : undefined } });
  const foot = !deck ? <Button label="덱 켜기" size="lg" variant="primary" width="100%" onClick={() => setDecks(true)} />
    : row?.blocked ? <Button label="복습 시작" size="lg" variant="primary" width="100%" onClick={() => app.startPart('review')} />
      : <Button label={n ? `${group ? `${GROUP[group]} ` : ''}${n}개 시작` : '오늘 할 것 없음'} size="lg" variant="primary" width="100%" isDisabled={!n} onClick={() => app.startPart(`words:${lang}`, group)} />;
  return (
    <>
      <Frame step="new" className="frame-pick" top={<TopBar leave={{ label: '홈으로', icon: 'back', onPress: () => app.show('home') }}><Title className="step-title">새 단어</Title></TopBar>} foot={foot}>
        <LangTabs lang={lang} onChange={setLang} note={(l) => { const r = rows.find((x) => x.lang === l); return r?.count ? ` ${r.count}` : ''; }} />
        {deck && row ? (
          <>
            <div className="kinds" role="radiogroup" aria-label="구분">
              <GroupRow name="모두" none="이 덱은 다 배움" isOn={!group} met={row.groups.reduce((sum, g) => sum + g.learned, 0)} all={row.groups.reduce((sum, g) => sum + g.total, 0)} left={left && sumOf(left)} onPress={() => choose(undefined)} />
              {row.groups.map((g) => <GroupRow key={g.group} name={GROUP[g.group]} none={`${GROUP[g.group]}${g.group === 'expr' ? '이' : '가'} 든 덱을 켜면`} isOn={group === g.group} met={g.learned} all={g.total} left={left && sumOf(left, g.group)} onPress={() => choose(g.group)} />)}
            </div>
            {row.blocked !== undefined && <p className="note" role="status">복습 {row.blocked}개가 먼저</p>}
            <Leader label="덱" value={<span data-learn>{deck.name}</span>} note={status?.total === 0 ? '자료 없음' : status?.lateDays ? `${status.lateDays}일 늦음` : undefined} onPress={() => setDecks(true)} />
            <p className="note pick-deck">{queryText(deck, snapshot.uploads ?? [])}</p>
          </>
        ) : <div className="empty"><h2>켠 덱 없음</h2></div>}
      </Frame>
      <DeckSheet isOpen={isDecks} onClose={() => setDecks(false)} onImport={() => app.show('settings')} />
    </>
  );
}

/** met / all: 단어 자료 전체에서. left: 켠 덱에 남은 수. null이면 세는 중 */
function GroupRow({ name, none, isOn, met, all, left, onPress }: { name: string; /** 덱에 남은 것이 없을 때 */ none: string; isOn: boolean; met: number; all: number; left: number | null; onPress: () => void }) {
  return (
    <button type="button" role="radio" className="kind" aria-checked={isOn} disabled={left === 0 && !isOn} onClick={onPress}>
      <i aria-hidden="true" /><span><b>{name}</b><small>{left === 0 ? none : `배운 것 ${num(met)} / ${num(all)}`}</small></span><span className="num">{left === null ? '' : num(left)}</span>
    </button>
  );
}
