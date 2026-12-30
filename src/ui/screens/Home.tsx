// 홈(0.9.0): 오늘의 물건 앞에 놓인 주문서. 점선 위는 [오늘 시작]이 차례로 할 것과 오늘 마친 것, 아래는 그 밖에 따로 할 수 있는 것이다.
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { Clock, Home as Today, HomeRow, Pack, PartId, Settings, Snapshot } from '../../engine/index.ts';
import { courseOf, dueOn, goalOf, home, prefsOf, statsOf, stepLabel } from '../../engine/index.ts';
import { isOpen, isUnderway, READING, roundOf, todayIn, useApp, useAppState } from '../app.ts';
import { dateText, GROUP, KIND_NAMES, langName, num, partName, titleTag, weekdayText } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Choose } from '../parts/Choose.tsx';
import { Frame, Title } from '../parts/Frame.tsx';
import { textsOf } from '../reading.ts';
import { hasArt, PageScene, SceneArt, Stamp } from '../scenes/Scene.tsx';
import { Sheet } from '../sheets/Sheet.tsx';

type PartRow = Exclude<HomeRow, { part: 'practice' }>;
type WordsRow = Extract<HomeRow, { part: 'words' }>;
/** 홈의 한 줄. 두 언어의 새 단어는 한 줄이다. ids: 그 줄의 부분들 */
type Line = { ids: PartId[]; name: string; count: number; /** 하루 목표: 오늘 한 것과 목표 */ goal?: [number, number]; /** 오늘의 대화나 글 */ title?: string; note: string; minutes: number; isDone: boolean; isBegun: boolean; act?: string; onPress: () => void };

export function Home() {
  const app = useApp();
  const { snapshot, recent, day, practice, now, isOutdated } = useAppState();
  const today = todayIn(snapshot, now);
  // 하루를 과정마다 짜 보는 일이라, 저장된 것이 바뀔 때만 센다
  const view = useMemo(() => home(snapshot, isOpen(day) ? day : null, recent, now), [snapshot, day, recent, now]);
  const [isMix, setMix] = useState(false);
  const lines = linesOf(view, snapshot, now, app);
  // 차례에 들어 있어도 할 것이 없는 부분(빈 덱, 글이 없는 읽기)은 세지 않는다
  const has = (id: PartId) => view.rows.some((r) => r.part !== 'practice' && r.id === id && (r.state === 'open' || r.state === 'begun'));
  const left = view.all.parts.filter(has);
  const above = lines.filter((l) => l.isDone || l.ids.some((id) => left.includes(id)));
  const below = lines.filter((l) => !above.includes(l));
  const isDone = left.length === 0 && above.some((l) => l.isDone);
  const isGoing = isUnderway({ day, snapshot, now });
  const open = isOpen(day) ? day : null;
  const some = above.some((l) => l.isDone);
  const texts = textsOf(snapshot).length;
  const met = view.rows.find((r) => r.part === 'practice')?.count ?? 0;
  const last = snapshot.settings.practice;
  const doing = practice ? `하던 것 ${Math.min(practice.at + 1, roundOf(practice))} / ${roundOf(practice)}` : last ? [KIND_NAMES[last.kind], last.select.group?.map((g) => GROUP[g]).join(', '), `${last.size}개`].filter(Boolean).join(' · ') : prefsOf(snapshot.settings).practice.kinds.length ? '섞어서 · 플래시카드 · 받아쓰기' : '플래시카드 · 성조 · 빈칸';
  const pack = scenePack(view, snapshot);
  const show = prefsOf(snapshot.settings).show;
  // 연속일은 하루의 기록만 본다: 답의 기록은 읽지 않는다
  const streak = useMemo(() => (show.streak ? statsOf(snapshot, [], 7, now).streak.now : 0), [show.streak, snapshot.days, today]);
  let n = 0;

  return (
    <>
      <Frame
        step="home" tone="scene" className="frame-home"
        foot={
          <div className="foot-stack">
            {isDone ? <Button label={day ? '오늘 기록' : '더 하기'} size="lg" variant="secondary" width="100%" isLoading={isOutdated} onClick={() => app.openDay()} />
              : <Button label={isGoing ? '이어 하기' : '오늘 시작'} size="lg" variant="primary" width="100%" isDisabled={!left.length && !open} isLoading={isOutdated} onClick={() => app.openDay()} />}
            {open && !open.parts?.only && <Button label="오늘은 여기까지" size="md" variant="ghost" width="100%" onClick={() => app.endDay(open.seq)} />}
          </div>
        }
      >
        <section className="home-scene">
          <header className="home-head">
            <div><Title><span className="home-date">{dateText(today)}</span> <span className="home-week">{weekdayText(today)}</span></Title>{streak > 1 && <Button label={`${streak}일째 통계`} size="sm" variant="on-scene-quiet" className="home-streak" onClick={app.openStats}><b className="num">{streak}일째</b></Button>}</div>
            <nav aria-label="목록과 설정">
              <Button label={`표현장 ${num(met)}`} size="sm" variant="on-scene-quiet" onClick={() => app.show('notebook')}>표현장 <b className="num">{num(met)}</b></Button>
              {texts > 0 && <Button label={`읽을 글 ${texts}`} size="sm" variant="on-scene-quiet" onClick={() => app.show('texts')}>글 <b className="num">{texts}</b></Button>}
              <IconButton label="설정" icon={<Icon name="settings" />} size="sm" variant="on-scene-quiet" onClick={() => app.show('settings')} />
            </nav>
          </header>
          <Behind pack={pack} days={pack && daysOf(snapshot, pack.id, today)} isHeard={snapshot.progress.some((x) => x.packId === pack?.id && x.days > 0)} />
        </section>
        <section className="today-box" aria-label="오늘">
          <div className="today">
            <ol>
              {above.map((l) => <li key={l.name}><Row line={l} mark={l.isDone ? <Icon name="right" size={20} /> : <span className="num" aria-hidden="true">{++n}</span>} /></li>)}
            </ol>
            <div className="today-sum">
              <h2>{isDone ? `오늘 ${view.used}분` : `${some ? '남은' : '차례로'} ${view.all.minutes}분`}</h2>
              <Button label={view.weekend ? '주말에 할 것' : '평일에 할 것'} variant="ghost" size="sm" endContent={<Icon name="next" size={16} />} onClick={() => setMix(true)} />
              {isDone && <Stamp day={dateText(today)} />}
            </div>
          </div>
        </section>
        <ul className="home-more" aria-label="그 밖에 할 것">
          {below.map((l) => <li key={l.name}><Row line={l} /></li>)}
          <li><Row line={{ ids: [], name: '연습', count: 0, note: doing, minutes: 0, isDone: false, isBegun: practice !== null, onPress: () => app.openPick() }} /></li>
        </ul>
      </Frame>
      <Mix isOpen={isMix} onClose={() => setMix(false)} rows={view.rows} />
    </>
  );
}

function Row({ line: l, mark }: { line: Line; mark?: React.ReactNode }) {
  return (
    <button type="button" className="today-row" data-done={l.isDone || undefined} data-begun={l.isBegun || undefined} onClick={l.onPress}>
      {mark}
      <span className="today-name"><b>{l.name}</b>{l.goal ? <span className="num">{num(l.goal[0])} / {num(l.goal[1])}</span> : l.count > 0 && <span className="num">{num(l.count)}</span>}<i aria-hidden="true" />{(l.title || l.note) && <small>{l.title && <span lang={titleTag(l.title)} data-learn>{l.title}</span>}{l.title && l.note && ' · '}{l.note}</small>}</span>
      <span className="today-end num">{l.act ?? (l.minutes ? `${l.minutes}분` : '')}{l.isDone && <span className="vh"> 마침</span>}</span><Icon name="next" size={16} />
    </button>
  );
}

const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ');

function linesOf(view: Today, s: Snapshot, now: Clock, app: ReturnType<typeof useApp>): Line[] {
  const inOrder = new Set(view.all.parts);
  const parts = view.rows.filter((r): r is PartRow => r.part !== 'practice');
  const base = (r: PartRow) => ({ ids: [r.id], minutes: r.minutes, isDone: r.state === 'done', isBegun: r.state === 'begun', onPress: () => { app.startPart(r.id); } });
  const out: Line[] = [];
  const words = parts.filter((r): r is WordsRow => r.part === 'words');
  for (const r of parts) {
    if (r.part === 'review') {
      // 물을 것이 없던 날에는 마쳤다고 적지 않는다
      if (r.state === 'done' && !r.done) continue;
      out.push({ ...base(r), name: '복습', count: r.state === 'done' ? r.done : r.count, note: r.state === 'done' ? join(r.count > 0 && `남은 기한 ${r.count}`, `내일 기한 ${dueOn(s, now, 1)}`) : join(r.overdueDays > 0 && `가장 오래 ${r.overdueDays}일 밀림`, r.speak > 0 && `말하기 ${r.speak}`) || (r.waiting > 0 ? `대기 ${r.waiting}` : '') });
    } else if (r.part === 'words') {
      if (r !== words[0]) continue;
      // 두 언어를 한 줄로. 차례에 든 언어가 이 줄의 수와 시간이고, 다른 언어는 곁에 적는다
      const main = words.find((x) => inOrder.has(x.id)) ?? words.find((x) => x.state === 'done') ?? words.find((x) => x.count > 0) ?? r;
      const late = (main.deck && s.status?.[main.deck.id]?.lateDays) || 0;
      const other = words.find((x) => x !== main && x.count > 0);
      // 목표가 켜져 있으면 두 언어를 합해 오늘 확인한 수와 목표
      const goal = goalOf(s, now);
      const aim = goal.length ? { goal: [goal.reduce((a, g) => a + g.done, 0), goal.reduce((a, g) => a + g.goal, 0)] as [number, number] } : {};
      out.push({ ...base(main), ...aim, ids: words.map((x) => x.id), name: '새 단어', count: main.state === 'done' ? main.done : main.count, note: main.blocked ? `복습 ${main.blocked}개가 먼저` : join(langName(main.lang), other && `${langName(other.lang)} ${other.count}`, late > 0 && `${late}일 늦음`), onPress: () => app.show('new') });
    } else {
      const { pack } = r;
      const isText = r.course === READING;
      out.push({
        ...base(r), name: partName(r.id), count: 0, title: r.state === 'done' ? doneTitles(s, r.course, view.day) || pack?.title : pack?.title,
        note: pack && r.state !== 'done' ? join(daysOf(s, pack.id, view.day), pack.again ? (isText ? '다시 읽기' : '다시 듣기') : (pack.step && stepLabel(pack.step)) || (isText ? '처음 읽기' : '처음 듣기')) : '',
        ...(!pack && r.state !== 'done' && { act: isText ? '글 넣기' : '자료 가져오기', onPress: () => app.show(isText ? 'texts' : 'settings') }),
      });
    }
  }
  if (!words.length) out.splice(1, 0, { ids: [], name: '새 단어', count: 0, note: '', minutes: 0, isDone: false, isBegun: false, act: '덱 켜기', onPress: () => app.show('new') });
  if (!parts.some((r) => r.id === `text:${READING}`)) out.push({ ids: [`text:${READING}`], name: '영어 글', count: 0, note: '', minutes: 0, isDone: false, isBegun: false, act: '글 넣기', onPress: () => app.show('texts') });
  // 할 것이 없는 줄은 뺀다. 새 단어는 덱으로 가는 길이라 언제나 있다
  return out.filter((l) => l.isDone || l.isBegun || l.count > 0 || l.act || l.title || l.note || l.name === '새 단어');
}

/** 그 대화나 글을 하는 몇째 날인지. 첫날은 적지 않는다 */
function daysOf(s: Snapshot, packId: string, today: number): string | undefined {
  const p = s.progress.find((x) => x.packId === packId);
  const n = p ? p.days + (p.lastDay === today ? 0 : 1) : 1;
  return n > 1 ? `${n}일째` : undefined;
}
/** 오늘 한 대화나 글. 하나를 마치고 다음 것을 시작했으면 둘이다 */
const doneTitles = (s: Snapshot, course: string, today: number): string =>
  s.packs.filter((p) => courseOf(p) === course && s.progress.some((x) => x.packId === p.id && x.lastDay === today)).map((p) => p.title).join(', ');

/** 주문서 뒤에 보이는 것: 오늘 차례인 대화나 글, 없으면 다른 것, 그것도 없으면 단어 카드 */
function scenePack(view: Today, s: Snapshot): Pack | undefined {
  const rows = view.rows.filter((r) => r.part === 'text');
  const row = rows.find((r) => view.all.parts.includes(r.id)) ?? rows.find((r) => r.state === 'done') ?? rows.find((r) => r.pack);
  return s.packs.find((p) => p.id === row?.pack?.id);
}
/** isHeard: 한 날이라도 했는지. 그 전에는 대화의 글을 보이지 않는다 */
function Behind({ pack, days, isHeard }: { pack: Pack | undefined; days?: string; isHeard: boolean }) {
  if (!pack || hasArt(pack.scene)) return <div className="scene"><SceneArt scene={pack?.scene ?? 'cards'} /></div>;
  return <PageScene pack={pack} label={{ lang: titleTag(pack.title), title: pack.title, titleKo: pack.titleKo ?? null, left: days ?? null, right: null }} isHidden={pack.kind === 'dialogue' && !isHeard} stamp={null} />;
}

/** 복습과 새 단어에 쓸 분. 정하지 않으면 하루 시간의 몫 그대로. 글과 대화는 한 편이 단위라 분이 없다 */
const MINUTES: [value: string, name: string][] = [['0', '자동'], ...[5, 10, 15, 20, 30, 45].map((n): [string, string] => [String(n), `${n}분`])];

/** 내 조합: [오늘 시작]이 할 것을 평일과 주말마다. 누르는 대로 저장된다 */
function Mix({ isOpen: isShown, onClose, rows }: { isOpen: boolean; onClose: () => void; rows: HomeRow[] }) {
  const app = useApp();
  const { snapshot: { settings } } = useAppState();
  const parts = rows.filter((r): r is PartRow => r.part !== 'practice');
  const words = parts.filter((r) => r.part === 'words').map((r) => r.id);
  const list: { name: string; ids: PartId[] }[] = [
    { name: '복습', ids: ['review'] }, ...(words.length ? [{ name: '새 단어', ids: words }] : []), ...parts.filter((r) => r.part === 'text').map((r) => ({ name: partName(r.id), ids: [r.id] })),
  ];
  const all = list.flatMap((x) => x.ids);
  const mix = settings.mix ?? { weekday: all, weekend: all };
  const flip = (when: 'weekday' | 'weekend', ids: PartId[], isOn: boolean) => {
    const next = { ...mix, [when]: all.filter((id) => (ids.includes(id) ? !isOn : mix[when].includes(id))) };
    keep(next);
  };
  /** 모두 켜고 분도 정하지 않았으면 정한 것이 없는 것과 같다 */
  const keep = (next: NonNullable<Settings['mix']>) => app.saveSettings({ mix: !next.minutes && [next.weekday, next.weekend].every((x) => x.length === all.length) ? undefined : next } as Partial<Settings>);
  const setMinutes = (part: 'review' | 'words', v: string) => {
    const { minutes, ...rest } = mix as NonNullable<Settings['mix']>;
    const { [part]: _old, ...left } = minutes ?? {};
    const own = v === '0' ? left : { ...left, [part]: Number(v) };
    keep({ ...rest, ...(Object.keys(own).length && { minutes: own }) });
  };
  const texts = parts.filter((r) => r.part === 'text');
  return (
    <Sheet isOpen={isShown} onClose={onClose} label="오늘 시작에 넣을 것" head={<h2>오늘 시작에 넣을 것</h2>}>
      <table className="mix">
        <thead><tr><th><span className="vh">부분</span></th><th scope="col">평일</th><th scope="col">주말</th><th scope="col">시간</th></tr></thead>
        <tbody>
          {list.map(({ name, ids }) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {(['weekday', 'weekend'] as const).map((when) => {
                const isOn = ids.some((id) => mix[when].includes(id));
                const isLast = isOn && mix[when].every((id) => ids.includes(id));
                return <td key={when}><button type="button" role="checkbox" className="mix-tick" aria-checked={isOn} aria-label={`${when === 'weekday' ? '평일' : '주말'} ${name}`} disabled={isLast} onClick={() => flip(when, ids, isOn)}><span className="tick">{isOn && <Icon name="check" size={18} />}</span></button></td>;
              })}
              <td>{(ids[0] === 'review' || ids[0]!.startsWith('words:')) && <Choose label={`${name} 시간`} value={String((settings.mix?.minutes?.[ids[0] === 'review' ? 'review' : 'words'] ?? 0))} options={MINUTES} alignment="end" onChange={(v) => setMinutes(ids[0] === 'review' ? 'review' : 'words', v)} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {texts.length > 1 && <p className="note">대화와 글을 함께 켜면 하루씩 번갈아</p>}
    </Sheet>
  );
}
