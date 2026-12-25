// 덱 시트: 무엇을 공부할지 켜고 끈다. 과정(대화)과 단어 덱의 목록, 켜진 단어 덱의 진행과 목표일, 이름 수정과 삭제, [새 덱].
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Switch } from '@astryxdesign/core/Switch';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Changes, Clock, Deck, DeckStatus, Lang, LevelRow, Snapshot } from '../../engine/index.ts';
import { deckQuery, deckStatus, homeSummary, levelTable, notebook, removeDeck, resumeItem, setDeck } from '../../engine/index.ts';
import { deckTurn, todayIn, useApp, useAppState } from '../app.ts';
import { attrName, valueName } from '../attrs.ts';
import { NO_CHANGES } from '../changes.ts';
import { queryText } from '../decks.ts';
import type { Members } from '../feed.ts';
import { courseName, farText, langName, num, STATUS } from '../format.ts';
import { Icon } from '../icons.tsx';
import { DateField } from '../parts/DateField.tsx';
import { Fact, Facts } from '../parts/Facts.tsx';
import { courseSize, coursesIn } from '../screens/Courses.tsx';
import { NewDeck } from './NewDeck.tsx';
import { Sheet } from './Sheet.tsx';

type Props = { isOpen: boolean; onClose: () => void; /** 새 덱부터 열기: 자료를 가져온 직후 */ newIn?: Lang; onImport: () => void };

export function DeckSheet(props: Props) {
  // 열 때마다 처음 화면에서 시작한다.
  const [opening, setOpening] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.isOpen);
  if (wasOpen !== props.isOpen) {
    setWasOpen(props.isOpen);
    if (props.isOpen) setOpening(opening + 1);
  }
  return <Body key={opening} {...props} />;
}

function Body({ isOpen, onClose, newIn, onImport }: Props) {
  const app = useApp();
  const { snapshot, day, now } = useAppState();
  const [isNew, setNew] = useState(newIn !== undefined);
  const [editing, setEditing] = useState<string | null>(null);
  const today = todayIn(snapshot, now);
  const decks = (snapshot.decks ?? []).filter((d) => d.kind === 'words').sort((a, b) => a.order - b.order);
  const courses = useMemo(() => coursesIn(snapshot.packs), [snapshot.packs]);
  const chosen = snapshot.settings.courses;
  const members = useMembers(isOpen ? decks : []);
  useWarm(isOpen);
  const [busy, setBusy] = useState<string | null>(null);
  const change = async (id: string, patch: Parameters<typeof setDeck>[2]) => {
    setBusy(id);
    await app.changeDecks((s, c) => setDeck(s, id, patch, c));
    setBusy(null);
  };
  const started = snapshot.days.find((r) => r.day === today && r.started);
  const courseNote = (id: string) => (!started ? '' : chosen.includes(id) ? (started.course === null ? ' · 내일부터' : '') : started.course === id ? ' · 오늘까지' : '');
  const ofToday = useMemo(() => (isOpen ? homeSummary(snapshot, now).words?.id : undefined), [isOpen, snapshot, now]);
  // 덱은 언어마다 하나씩 켠다. 언어별로 묶어 두면 어느 덱이 꺼지는지가 보인다.
  const byLang = [...new Set(decks.map((d) => d.query?.lang ?? 'en'))].map((lang) => ({ lang, list: decks.filter((d) => (d.query?.lang ?? 'en') === lang) }));

  if (isNew) return <NewDeck isOpen={isOpen} lang={newIn} onBack={() => setNew(false)} onClose={onClose} />;
  const edited = decks.find((d) => d.id === editing);
  if (edited) return <EditDeck isOpen={isOpen} deck={edited} onBack={() => setEditing(null)} onClose={onClose} />;
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="덱" height="tall" head={<SheetTitle>덱</SheetTitle>}
      foot={(snapshot.uploads ?? []).length > 0 && <Button label="새 덱" size="lg" variant="secondary" width="100%" onClick={() => setNew(true)} />}
    >
      <section className="group">
        <h3>대화·글</h3>
        <ul className="decks">
          {courses.map((course) => { const { id } = course; return (
            <li key={id} className="deck">
              <Switch
                label={courseName(id)} description={`${courseSize(course)}${courseNote(id)}`} labelPosition="start" labelSpacing="spread" width="100%" value={chosen.includes(id)}
                onChange={(on) => app.saveSettings({ courses: on ? [...chosen, id] : chosen.filter((c) => c !== id), levels: { [id]: 1, ...snapshot.settings.levels } })}
              />
            </li>
          ); })}
        </ul>
      </section>
      {(!byLang.length || !(snapshot.uploads ?? []).length) && (
        <section className="group">
          <h3>단어</h3>
          {(snapshot.uploads ?? []).length === 0
            ? <div className="deck deck-none"><p>단어 자료 없음</p><Button label="가져오기" variant="secondary" size="sm" onClick={onImport} /></div>
            : <p className="note">만든 덱 없음</p>}
        </section>
      )}
      {byLang.map(({ lang, list }) => (
        <section className="group" key={lang}>
          <h3>{langName(lang)} 단어</h3>
          <ul className="decks">
            {list.map((deck) => {
              const m = members.get(deck.id);
              const status = m ? deckStatus(snapshot, deck, m, now) : null;
              return (
                <li key={deck.id} className="deck" data-on={deck.on || undefined}>
                  <div className="deck-row" data-learn>
                    <Switch
                      label={deck.name} description={status ? `${num(status.total - status.unseen)} / ${num(status.total)}` : '세는 중'} labelPosition="start" labelSpacing="spread" width="100%"
                      value={deck.on} isLoading={busy === deck.id} onChange={(on) => { void change(deck.id, { on }); }}
                    />
                    <IconButton label={`${deck.name} 수정`} icon={<Icon name="more" size={20} />} variant="ghost" size="sm" onClick={() => setEditing(deck.id)} />
                  </div>
                  {deck.on && (status ? <Detail deck={deck} status={status} turn={deckTurn({ day, snapshot, now }, deck, ofToday)} today={today} isBusy={busy !== null} onChange={(patch) => { void change(deck.id, patch); }}>{m && <Levels deck={deck} members={m} onClose={onClose} />}</Detail> : <Spinner size="sm" />)}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </Sheet>
  );
}

type DetailProps = { deck: Deck; status: DeckStatus; turn: ReturnType<typeof deckTurn>; today: number; isBusy: boolean; onChange: (patch: Parameters<typeof setDeck>[2]) => void; children: ReactNode };

function Detail({ deck, status: st, turn, today, isBusy, onChange, children }: DetailProps) {
  const app = useApp();
  const { snapshot, recent, now } = useAppState();
  const { minutes, courses } = snapshot.settings;
  const heldIds = useMemo(() => (st.held ? notebook(snapshot, recent, { deck: deck.id, status: ['held'] }, 'due', now).rows.map((r) => r.item.id) : []), [st.held, snapshot, recent, deck.id, now]);
  const resume = () => app.outside((s, c) => ({ ...NO_CHANGES, cards: heldIds.flatMap((id) => resumeItem(s, id, c).cards) }));
  const isLate = st.lateDays > 0 && st.finishDay !== null;
  return (
    <div className="deck-more">
      <p className="deck-what">{queryText(deck, snapshot.uploads ?? [])}{turn === 'later' ? ' · 내일부터' : turn === 'rest' && ' · 오늘 쉼'}</p>
      <Facts>
        {st.cards > 0 && <Fact name="복습" value={num(st.cards)} />}
        {st.waiting > 0 && <Fact name="대기" value={num(st.waiting)} />}
        {st.held > 0 && <Fact name="보류" value={<span className="deck-held">{num(st.held)}<Button label="다시 복습" variant="secondary" size="sm" onClick={resume} /></span>} />}
        {st.empty > 0 && <Fact name="쓸 문장 없음" value={num(st.empty)} />}
        {st.noExample > 0 && <Fact name="예문 없어 제외" value={num(st.noExample)} />}
        {st.quota > 0 && <Fact name="하루" value={`새 단어 ${st.quota}개 · 복습 ${Math.round(st.reviewSecs / 60)}분`} />}
      </Facts>
      <DateField label="목표일" value={deck.targetDay} min={today + 1} today={today} isDisabled={isBusy} onChange={(targetDay) => onChange({ targetDay })} />
      {st.finishDay !== null && st.unseen + st.waiting > 0 && <p className="deck-when" data-late={isLate || undefined} role="status">예상 {farText(st.finishDay, today)}{isLate && <b> {st.lateDays}일 늦음</b>}</p>}
      {isLate && (
        <div className="deck-late">
          <Button label={`목표일 ${farText(st.finishDay!, today)}로`} variant="secondary" size="sm" isDisabled={isBusy} onClick={() => onChange({ targetDay: st.finishDay! })} />
          {minutes < 30 && <Button label="하루 30분으로" variant="secondary" size="sm" isDisabled={isBusy} onClick={() => app.saveSettings({ minutes: 30 })} />}
          {courses.length > 0 && <Button label="이 덱만 켜기" variant="secondary" size="sm" isDisabled={isBusy} onClick={() => app.saveSettings({ courses: [] })} />}
        </div>
      )}
      {children}
    </div>
  );
}

/** 막대의 칸, 왼쪽부터 */
const PARTS = ['stable', 'learning', 'weak', 'waiting'] as const;

/** 급수마다 한 줄: 어디까지 왔는지의 막대와 익힌 수. 누르면 그 급수의 표현장이 열린다. 만난 단어가 없는 급수는 열 것이 없다 */
function Levels({ deck, members, onClose }: { deck: Deck; members: Members; onClose: () => void }) {
  const app = useApp();
  const { snapshot, now } = useAppState();
  const table = useMemo(() => levelTable(snapshot, deck, members, now), [snapshot, deck, members, now]);
  const name = table.find((r) => r.level)?.level.split(':')[0];
  if (!name) return null;
  // 급수의 순서는 자료가 안다(TOCFL의 準備는 글자의 순서로는 入門의 뒤다). 급수 없는 것이 끝
  const order = (snapshot.uploads ?? []).flatMap((u) => (u.lang === deck.query?.lang ? u.attrs?.[name]?.values ?? [] : []));
  const at = ({ level }: LevelRow) => (level ? (order.indexOf(level.slice(name.length + 1)) + 1 || order.length + 1) : Infinity);
  const rows = [...table].sort((a, b) => at(a) - at(b));
  const nameOf = ({ level }: LevelRow) => (level ? valueName(name, level.slice(name.length + 1)) : '급수 없음');
  const open = ({ level }: LevelRow) => {
    app.saveSettings({ notebook: { sort: snapshot.settings.notebook?.sort ?? 'due', filter: { deck: deck.id, attrs: { [name]: [level ? level.slice(name.length + 1) : 'none'] } } } });
    onClose();
    app.show('notebook');
  };
  return (
    <section className="levels">
      <header><h4>{attrName(name, snapshot.uploads)}</h4><span>익힘 / 전체</span></header>
      <ul>
        {rows.map((row) => {
          const isMet = row.total > row.unseen;
          const says = [nameOf(row), `전체 ${row.total}`, ...PARTS.filter((k) => row[k] > 0).map((k) => `${STATUS[k]} ${row[k]}`)].join(', ');
          const inner = (
            <>
              <span className="level-name">{nameOf(row)}</span>
              <span className="level-bar">{PARTS.map((k) => row[k] > 0 && <i key={k} data-part={k} style={{ flexGrow: row[k] }} />)}<i style={{ flexGrow: row.unseen }} /></span>
              <span className="level-n"><b>{num(row.stable)}</b> / {num(row.total)}</span>
              {isMet && <Icon name="next" size={16} />}
            </>
          );
          return <li key={row.level}>{isMet ? <button type="button" className="level" aria-label={says} onClick={() => open(row)}>{inner}</button> : <div className="level">{inner}</div>}</li>;
        })}
      </ul>
      <p className="level-key" aria-hidden="true">{PARTS.map((k) => <span key={k}><i data-part={k} />{STATUS[k]}</span>)}</p>
    </section>
  );
}

/** 이름을 고치거나 덱을 지운다. 과정(대화)에는 이 화면이 없다 */
function EditDeck({ isOpen, deck, onBack, onClose }: { isOpen: boolean; deck: Deck; onBack: () => void; onClose: () => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [name, setName] = useState(deck.name);
  const [isAsking, setAsking] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const change = async (make: (s: Snapshot, c: Clock) => Changes) => {
    setBusy(true);
    const isSaved = await app.changeDecks(make);
    setBusy(false);
    if (isSaved) onBack();
  };
  const next = name.trim();
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="덱 수정" height="tall" head={<SheetTitle onBack={{ label: '덱 목록', onPress: onBack }}>덱 수정</SheetTitle>}
      foot={<Button label="저장" size="lg" variant="primary" width="100%" isLoading={isBusy} isDisabled={!next || next === deck.name} onClick={() => { void change((s, c) => setDeck(s, deck.id, { name: next }, c)); }} />}
    >
      <div className="deck-form">
        <TextInput label="이름" value={name} onChange={setName} width="100%" autoCapitalize="off" hasAutoCorrect={false} data-learn />
        <p className="deck-what">{queryText(deck, snapshot.uploads ?? [])}</p>
        <Button label="덱 삭제" variant="secondary" size="md" isDisabled={isBusy} onClick={() => setAsking(true)} />
      </div>
      <AlertDialog
        isOpen={isAsking} onOpenChange={(open) => { setAsking(open); }} title="덱 삭제" description="복습 중인 표현은 그대로" actionLabel="삭제" cancelLabel="취소"
        onAction={() => { setAsking(false); void change((s) => removeDeck(s, deck.id)); }}
      />
    </Sheet>
  );
}

/** 새 덱의 첫 화면이 쓸 수를 미리 센다. 자료실을 처음 셀 때는 1초쯤 든다 */
function useWarm(isOpen: boolean): void {
  const app = useApp();
  const { snapshot } = useAppState();
  const langs = [...new Set((snapshot.uploads ?? []).map((u) => u.lang))].sort().join();
  useEffect(() => {
    if (!isOpen || !langs) return;
    let here = true;
    void (async () => { for (const lang of langs.split(',') as Lang[]) if (here) await app.library.facets(deckQuery({ lang })).catch(() => null); })();
    return () => { here = false; };
  }, [app, isOpen, langs]);
}

/** 덱마다 조건에 맞는 단어. 다 읽은 덱부터 나온다 */
function useMembers(decks: Deck[]): Map<string, Members> {
  const app = useApp();
  const [all, setAll] = useState<Map<string, Members>>(new Map());
  const list = useRef(decks);
  list.current = decks;
  const key = decks.map((d) => d.id).join();
  useEffect(() => {
    let here = true;
    void (async () => {
      // 켜진 덱부터
      for (const deck of [...list.current].sort((a, b) => Number(b.on) - Number(a.on))) {
        const m = await app.members(deck).catch(() => null);
        if (!here) return;
        if (m) setAll((old) => new Map(old).set(deck.id, m));
      }
    })();
    return () => { here = false; };
  }, [app, key]);
  return all;
}

/** 시트 안에서 화면이 바뀌면 초점이 여기로 온다 */
export function SheetTitle({ children, onBack }: { children: ReactNode; onBack?: { label: string; onPress: () => void } }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="sheet-back">
      {onBack && <IconButton label={onBack.label} icon={<Icon name="back" />} variant="ghost" size="sm" onClick={onBack.onPress} />}
      <h2 ref={ref} tabIndex={-1}>{children}</h2>
    </div>
  );
}
