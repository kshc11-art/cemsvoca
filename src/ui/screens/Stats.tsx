// 통계(0.12.0): 기록에서 센 것을 물음의 차례로 보인다. 얼마나 기억하나, 무엇을 잃나, 앞으로 얼마인가. 세는 규칙은 엔진의 stats.ts다.
// 그림의 수에는 언제나 글이 곁에 있고, 누르면 그 수의 단어들이 열린다.
import { type PointerEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import type { Dir, Kept, Lang, Stats as Counted, StatsSpan } from '../../engine/index.ts';
import { prefsOf, statsOf, statsReport } from '../../engine/index.ts';
import { type PracticeChoice, todayIn, useApp, useAppState } from '../app.ts';
import { itemsOf } from '../fix.ts';
import { dateText, DIR, KIND_NAMES, LANGS, langName, langTag, num } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Choose } from '../parts/Choose.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { ItemSheet } from '../sheets/ItemSheet.tsx';
import { Sheet } from '../sheets/Sheet.tsx';

const SPANS: [value: string, name: string][] = [['7', '7일'], ['30', '30일'], ['90', '90일'], ['0', '전체']];
const SPAN_NAME: Record<StatsSpan, string> = { 7: '지난 7일', 30: '지난 30일', 90: '지난 90일', 0: '지금까지' };
/** 비율은 답이 이만큼 모인 뒤에만, 목표에 못 미친다는 색은 더 모인 뒤에만: 적은 답의 비율은 하루에도 크게 흔들린다 */
const SHARE_FROM = 20, RED_FROM = 50, RED_BELOW = 0.05;
const pct = (v: number) => Math.round(v * 100);
const timeText = (secs: number) => (secs >= 3600 ? `${(secs / 3600).toFixed(1).replace(/\.0$/, '')}시간` : `${Math.round(secs / 60)}분`);

/** 기록은 많으면 1초쯤 걸린다: 보이는 기간(과 견줄 앞 기간)을 먼저 그리고 나머지를 뒤에 읽는다 */
function useStats(span: StatsSpan, lang: Lang | undefined): { stats: Counted | null; isOld: boolean; trouble: boolean } {
  const app = useApp();
  const { snapshot, now } = useAppState();
  const [log, setLog] = useState<ReturnType<typeof app.openLog> | null>(null);
  useEffect(() => { const own = app.openLog(); setLog(own); return () => own.close(); }, [app]);
  const key = `${span}:${lang ?? ''}`;
  const [found, setFound] = useState<{ key: string; stats: Counted } | null>(null);
  const [trouble, setTrouble] = useState(false);
  useEffect(() => {
    if (!log) return;
    let here = true;
    const today = todayIn(snapshot, now);
    const read = async (from: number) => { const lines = await log.since(from); if (here) setFound({ key, stats: statsOf(snapshot, lines, span, now, lang) }); };
    void (async () => { if (span) await read(today - 2 * span + 1); if (here) await read(0); })().catch(() => { if (here) setTrouble(true); });
    return () => { here = false; };
  }, [log, key, snapshot, now]);
  return { stats: found?.stats ?? null, isOld: found !== null && found.key !== key, trouble };
}

export type Words = { title: string; ids: string[] };

export function Stats() {
  const app = useApp();
  const { snapshot } = useAppState();
  const [span, setSpan] = useState<StatsSpan>(30);
  const [lang, setLang] = useState<Lang | undefined>();
  const [words, setWords] = useState<Words | null>(null);
  const { stats: st, isOld, trouble } = useStats(span, lang);
  const isAll = prefsOf(snapshot.settings).show.stats === 'all';
  const practise = (kind: PracticeChoice['kind'], l: Lang) => app.openPick({ lang: l, kind });
  return (
    <>
      <Frame step="stats" className="frame-settings" top={<TopBar leave={{ label: '뒤로', icon: 'back', onPress: app.leaveStats }}><Title className="step-title">통계</Title></TopBar>}>
        <div className="st" data-old={isOld || undefined} aria-busy={!st || isOld}>
          <div className="st-top">
            <SegmentedControl label="언어" value={lang ?? 'all'} onChange={(v) => setLang(v === 'all' ? undefined : v as Lang)} layout="fill" size="md"><SegmentedControlItem value="all" label="모두" />{LANGS.map((l) => <SegmentedControlItem key={l} value={l} label={langName(l)} />)}</SegmentedControl>
            <Choose label="기간" value={String(span)} options={SPANS} alignment="end" onChange={(v) => setSpan(Number(v) as StatsSpan)} />
          </div>
          {trouble && <p className="note" role="status">기록 읽기 안 됨</p>}
          {st && (
            <>
              <Remembered kept={st.kept} />
              <Hard st={st} onWords={setWords} />
              <Ahead key={`${lang}`} st={st} onWords={setWords} />
              {isAll && (
                <>
                  <Tips st={st} lang={lang} onKind={practise} />
                  <Calendar st={st} />
                  <Studied st={st} />
                  <Sums st={st} />
                  <Kinds st={st} lang={lang} onKind={practise} />
                  <Spread st={st} onWords={setWords} />
                  <Rounds st={st} />
                  <Copy st={st} />
                </>
              )}
            </>
          )}
        </div>
      </Frame>
      <WordsSheet words={words} onClose={() => setWords(null)} />
    </>
  );
}

const Card = ({ name, end, children }: { name: string; end?: ReactNode; children: ReactNode }) => <section className="st-card"><h2>{name}{end && <span>{end}</span>}</h2>{children}</section>;

// ── 얼마나 기억하나 ──

function Remembered({ kept }: { kept: Kept[] }) {
  const want = kept[0]?.want;
  return (
    <Card name="복습에서 기억한 비율" end={want !== undefined && `목표 ${pct(want)}%`}>
      {kept.length ? kept.map((k) => <Meter key={k.dir} k={k} />) : <p className="note">기한에 한 복습 없음</p>}
    </Card>
  );
}
const GRADE_NAMES = ['몰랐음', '어려움', '알았음', '쉬움'];
function Meter({ k }: { k: Kept }) {
  const [isOpen, setOpen] = useState(false);
  const share = k.right / k.n;
  const name = DIR[k.dir as Dir];
  if (k.n < SHARE_FROM) return <p className="st-few"><span>{name}</span><span className="note">답 {k.n} · {SHARE_FROM}부터</span></p>;
  const isLow = k.n >= RED_FROM && share < k.want - RED_BELOW;
  return (
    <>
      <button type="button" className="meter" data-low={isLow || undefined} aria-expanded={isOpen} aria-label={`${name} ${pct(share)}% · 목표 ${pct(k.want)}%${isLow ? '에 못 미침' : ''} · 답 ${k.n}`} onClick={() => setOpen(!isOpen)}>
        <span>{name}</span><div aria-hidden="true"><i style={{ inlineSize: `${pct(share)}%` }} /><u style={{ insetInlineStart: `${pct(k.want)}%` }} /></div><b className="num">{pct(share)}<small>%</small></b><Icon name="down" size={16} />
      </button>
      {isOpen && <p className="st-grades">{GRADE_NAMES.map((g, i) => <span key={g}>{g} <b className="num">{num(k.grades[i]!)}</b></span>)}{k.guess !== null && <span>어림 <b className="num">{pct(k.guess)}%</b></span>}</p>}
    </>
  );
}

// ── 무엇을 잃나 ──

const HARD_SHOWN = 5;
function Hard({ st, onWords }: { st: Counted; onWords: (w: Words) => void }) {
  const app = useApp();
  const [item, setItem] = useState<string | null>(null);
  return (
    <Card name="자꾸 잊는 말" end={st.hard.length ? num(st.hard.length) : undefined}>
      {st.hard.length === 0 && <p className="note">없음</p>}
      {st.hard.slice(0, HARD_SHOWN).map((h) => (
        <button key={h.itemId} type="button" className="st-row" onClick={() => setItem(h.itemId)}>
          <span data-learn><b lang={langTag(h.lang)}>{h.lemma}</b><small>{h.ko}</small></span><span className="vh">틀림 {h.miss}</span><span className="xs" aria-hidden="true">{h.last.map((ok, i) => <i key={i} data-x={!ok || undefined} />)}</span><Icon name="next" size={16} />
        </button>
      ))}
      {st.hard.length > 0 && <Button label={`${st.hard.length}개 연습`} size="md" variant="secondary" width="100%" onClick={() => { const [lang, other] = [...new Set(st.hard.map((h) => h.lang))]; const ids = st.hard.map((h) => h.itemId); if (other) onWords({ title: '자꾸 잊는 말', ids }); else app.openPick({ lang: lang!, filter: { ids } }); }} />}
      <ItemSheet itemId={item} onClose={() => setItem(null)} />
    </Card>
  );
}

// ── 앞으로 얼마인가 ──

const W = 330, H = 92, CAP = 18, FOOT = 18;
/** 위쪽 모서리만 둥근 막대 */
const bar = (x: number, w: number, y: number, h: number) => { const r = Math.min(3, h, w / 2); return `M${x} ${y}v${r - h}q0-${r} ${r}-${r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`; };
function Ahead({ st, onWords }: { st: Counted; onWords: (w: Words) => void }) {
  const list = st.ahead;
  const [at, setAt] = useState<number | null>(null);
  // 첫 막대는 지금 기한인 것(밀린 것까지)
  const days = [{ day: st.to, n: st.overdue, secs: 0, ids: st.overdueIds }, ...list];
  const top = Math.max(1, ...days.map((d) => d.n));
  const w = W / days.length;
  const h = (n: number) => (n ? Math.max(2, (n / top) * (H - CAP)) : 0);
  const peak = days.findIndex((d) => d.n === top);
  const pick = (e: PointerEvent<SVGSVGElement>) => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(days.length - 1, Math.floor(((e.clientX - box.x) / box.width) * days.length)))); };
  const all = list.reduce((n, d) => n + d.n, 0);
  const secs = list.reduce((n, d) => n + d.secs, 0) / list.length;
  const now = days[at ?? 0]!;
  const name = (i: number) => (i === 0 ? '지금 기한' : i === 1 ? '내일' : dateText(days[i]!.day));
  const said = `${name(at ?? 0)} ${num(now.n)}개${now.secs >= 60 ? ` · ${timeText(now.secs)}` : ''}`;
  return (
    <Card name="앞으로 30일" end={[`하루 평균 ${Math.round(all / list.length)}개`, secs >= 60 && timeText(secs)].filter(Boolean).join(' · ')}>
      <svg className="st-plot" viewBox={`0 0 ${W} ${H + FOOT}`} aria-hidden="true" onPointerDown={pick} onPointerMove={(e) => { if (e.buttons || e.pointerType === 'mouse') pick(e); }}>
        {days.map((d, i) => d.n > 0 && <path key={d.day} d={bar(i * w + 1, w - 2, H, h(d.n))} data-today={i === 0 || undefined} data-on={i === at || undefined} />)}
        <path className="st-base" d={`M0 ${H + .5}H${W}`} />
        <text x={Math.max(10, Math.min(W - 10, peak * w + w / 2))} y={H - h(top) - 5} data-v textAnchor="middle">{num(top)}</text>
        {[0, 7, 14, 21].map((i) => <text key={i} x={i ? i * w + w / 2 : 0} y={H + 14} textAnchor={i ? 'middle' : 'start'}>{i ? dateText(days[i]!.day) : '오늘'}</text>)}
      </svg>
      <button type="button" className="st-row st-said" disabled={!now.n} onClick={() => onWords({ title: name(at ?? 0), ids: now.ids })}><span role="status">{said}</span><Icon name="next" size={16} /></button>
      <ul className="vh">{days.map((d, i) => d.n > 0 && <li key={d.day}>{name(i)} {d.n}개</li>)}</ul>
    </Card>
  );
}

// ── 그 밖 ──

function Tips({ st, lang, onKind }: { st: Counted; lang: Lang | undefined; onKind: (kind: PracticeChoice['kind'], lang: Lang) => void }) {
  const app = useApp();
  const rows = st.tips.flatMap((t): { key: string; text: string; act: string; go: () => void }[] => {
    if (t.tip === 'overdue') return [{ key: 'overdue', text: `기한이 된 복습 ${num(t.n)}`, act: '복습 시작', go: () => app.startPart('review') }];
    if (t.tip === 'kind') { const name = KIND_NAMES[t.kind as PracticeChoice['kind']] ?? ''; const of = st.kinds.find((k) => k.kind === t.kind); return name && of ? [{ key: t.kind, text: `${name} ${pct(t.share)}%`, act: `${name} 연습`, go: () => onKind(t.kind as PracticeChoice['kind'], of.lang) }] : []; }
    if (t.tip === 'gap') { const l = lang ?? 'en'; return [{ key: 'gap', text: `떠올리기 ${pct(t.recall)}% · 알아보기 ${pct(t.recognise)}%`, act: '쳐 넣기 연습', go: () => onKind(l === 'en' ? 'spell' : 'pinyin', l) }]; }
    // 목표에서 벗어난 비율은 맨 위의 막대가 이미 말한다
    return [];
  });
  return <>{rows.map((r) => <button key={r.key} type="button" className="tip" onClick={r.go}><span>{r.text}<b>{r.act}</b></span><Icon name="next" size={16} /></button>)}</>;
}

const WEEKS = 12;
/** 쓴 시간의 세 단계(분) */
const STEPS = [10, 30];
function Calendar({ st }: { st: Counted }) {
  const [at, setAt] = useState<number | null>(null);
  // 월요일에서 시작한다(학습일 0은 목요일)
  const monday = st.to - ((((st.to - 4) % 7) + 7) % 7);
  const from = monday - 7 * (WEEKS - 1);
  const secs = new Map(st.calendar.map((d) => [d.day, d.secs]));
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) => ({ day: from + i, secs: secs.get(from + i) ?? 0 }));
  const level = (d: { day: number; secs: number }) => (d.day > st.to ? '-' : d.secs === 0 ? 0 : d.secs < STEPS[0]! * 60 ? 1 : d.secs < STEPS[1]! * 60 ? 2 : 3);
  const done = cells.filter((d) => d.secs > 0).length;
  const now = at === null ? null : cells.find((d) => d.day === at);
  const pick = (e: PointerEvent<HTMLDivElement>) => { const cell = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.dataset.day; if (cell) setAt(Number(cell)); };
  return (
    <Card name="학습한 날" end={<>연속 <b className="num">{st.streak.now}일</b> · 가장 길게 {st.streak.best}일</>}>
      <div className="cal" role="img" aria-label={`지난 ${WEEKS}주에 공부한 날 ${done}일`} onPointerDown={pick}>
        {['월', '', '수', '', '금', '', '일'].map((name, r) => [
          <span key={`w${r}`}>{name}</span>,
          ...Array.from({ length: WEEKS }, (_, c) => { const d = cells[c * 7 + r]!; return <i key={d.day} data-day={d.day > st.to ? undefined : d.day} data-n={level(d)} data-now={d.day === st.to || undefined} data-on={d.day === at || undefined} />; }),
        ])}
      </div>
      <p className="key"><span role="status">{now ? `${dateText(now.day)} ${now.secs ? timeText(now.secs) : '안 함'}` : ''}</span>0분 <i data-n={0} /><i data-n={1} /><i data-n={2} /><i data-n={3} /> {STEPS[1]}분 넘음</p>
    </Card>
  );
}

/** 지난 열두 주나 여섯 달의 시간. 막대를 누르면 그 칸의 날과 시간 */
function Studied({ st }: { st: Counted }) {
  const [by, setBy] = useState<'weeks' | 'months'>('weeks');
  const [at, setAt] = useState<number | null>(null);
  const list = by === 'weeks' ? st.bars.weeks.map((x) => ({ key: x.from, name: `${dateText(x.from)}~${dateText(x.to)}`, foot: dateText(x.from), ...x })) : st.bars.months.map((x) => ({ key: x.ym, name: `${x.ym % 100}월`, foot: `${x.ym % 100}월`, ...x }));
  const top = Math.max(1, ...list.map((x) => x.secs));
  const w = W / list.length;
  const h = (secs: number) => (secs ? Math.max(2, (secs / top) * (H - CAP)) : 0);
  const peak = list.findIndex((x) => x.secs === top);
  const now = list[at ?? list.length - 1]!;
  const pick = (e: PointerEvent<SVGSVGElement>) => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(list.length - 1, Math.floor(((e.clientX - box.x) / box.width) * list.length)))); };
  if (!list.some((x) => x.secs)) return null;
  return (
    <Card name="공부한 시간">
      <SegmentedControl label="묶는 만큼" value={by} onChange={(v) => { setBy(v as typeof by); setAt(null); }} layout="fill" size="sm"><SegmentedControlItem value="weeks" label="주마다" /><SegmentedControlItem value="months" label="달마다" /></SegmentedControl>
      <svg className="st-plot" viewBox={`0 0 ${W} ${H + FOOT}`} aria-hidden="true" onPointerDown={pick} onPointerMove={(e) => { if (e.buttons || e.pointerType === 'mouse') pick(e); }}>
        {list.map((x, i) => x.secs > 0 && <path key={x.key} d={bar(i * w + 3, w - 6, H, h(x.secs))} data-today={i === list.length - 1 || undefined} data-on={i === at || undefined} />)}
        <path className="st-base" d={`M0 ${H + .5}H${W}`} />
        {peak >= 0 && <text x={Math.max(20, Math.min(W - 20, peak * w + w / 2))} y={H - h(top) - 5} data-v textAnchor="middle">{timeText(top)}</text>}
        {list.map((x, i) => (by === 'months' || i % 3 === 0) && <text key={x.key} x={i || by === 'months' ? i * w + w / 2 : 0} y={H + 14} textAnchor={i || by === 'months' ? 'middle' : 'start'}>{x.foot}</text>)}
      </svg>
      <p className="st-row st-said"><span role="status">{now.name} · {now.secs ? `${now.days}일 ${timeText(now.secs)} · 답 ${num(now.answers)}` : '안 함'}</span></p>
      <ul className="vh">{list.map((x) => <li key={x.key}>{x.name} {timeText(x.secs)}</li>)}</ul>
    </Card>
  );
}

/** 통계의 수를 글로 */
function Copy({ st }: { st: Counted }) {
  const [said, setSaid] = useState('');
  const text = statsReport(st).replace(/(?<=^- 연습 )\w+/gm, (kind) => KIND_NAMES[kind as PracticeChoice['kind']] ?? kind);
  const copy = () => { void navigator.clipboard.writeText(text).then(() => setSaid('복사됨'), () => setSaid('복사 안 됨')); };
  return <Button label={said || '글로 복사'} variant="secondary" size="lg" width="100%" onClick={copy} />;
}

function Sums({ st }: { st: Counted }) {
  const { sum, before } = st;
  const tell = (now: number, was: number | undefined, show: (n: number) => string) => (was === undefined || !before?.days || now === was ? null : <em data-up={now > was || undefined}><Icon name={now > was ? 'up' : 'down'} size={14} /><span className="vh">{now > was ? '앞보다 많음' : '앞보다 적음'} </span>{show(Math.abs(now - was))}</em>);
  const hours = sum.secs >= 3600;
  return (
    <Card name={SPAN_NAME[st.span]}>
      <div className="kpis">
        <p>공부한 날<b className="num">{num(sum.days)}<small>일</small></b>{tell(sum.days, before?.days, (n) => `${n}일`)}</p>
        <p>시간<b className="num">{hours ? (sum.secs / 3600).toFixed(1) : Math.round(sum.secs / 60)}<small>{hours ? '시간' : '분'}</small></b>{tell(sum.secs, before?.secs, timeText)}</p>
        <p>새 단어<b className="num">{num(sum.newCards)}</b>{tell(sum.newCards, before?.newCards, num)}</p>
      </div>
    </Card>
  );
}

const RECALLED = ['spell', 'pinyin', 'dictate', 'cloze', 'tone', 'write', 'collocType'];
function Kinds({ st, lang, onKind }: { st: Counted; lang: Lang | undefined; onKind: (kind: PracticeChoice['kind'], lang: Lang) => void }) {
  // 두 언어를 함께 볼 때는 같은 종류를 한 줄로
  const rows = [...new Set(st.kinds.map((k) => k.kind))].flatMap((kind) => {
    const own = st.kinds.filter((k) => k.kind === kind);
    const of = (f: 'n' | 'right' | 'secs') => own.reduce((n, k) => n + k[f], 0);
    const name = KIND_NAMES[kind as PracticeChoice['kind']];
    return name ? [{ kind: kind as PracticeChoice['kind'], name, lang: lang ?? own[0]!.lang, n: of('n'), share: pct(of('right') / of('n')), each: Math.round(of('secs') / of('n')) }] : [];
  });
  if (!rows.length) return null;
  return (
    <Card name="연습의 종류" end="맞힘 · 하나에">
      <div className="bars">
        {rows.map((r) => <button key={r.kind} type="button" data-pale={RECALLED.includes(r.kind) || undefined} aria-label={`${r.name} 맞힘 ${r.share}% · ${r.n}개`} onClick={() => onKind(r.kind, r.lang)}><span>{r.name}</span><div><i style={{ inlineSize: `${r.share}%` }} /></div><b className="num">{r.share}%</b><small className="num">{r.each}초</small></button>)}
      </div>
      <p className="key" data-start><i data-bar />알아보기{st.recognise !== null && ` ${pct(st.recognise)}%`}<i data-bar data-pale />떠올리기{st.recall !== null && ` ${pct(st.recall)}%`}</p>
    </Card>
  );
}

const GAPS = ['3일 안', '일주일 안', '한 달 안', '그 뒤'];
function Spread({ st, onWords }: { st: Counted; onWords: (w: Words) => void }) {
  const ids = GAPS.map((_, i) => st.spread.flatMap((l) => l.sIds[i]!));
  const all = ids.reduce((n, x) => n + x.length, 0);
  const top = Math.max(1, ...ids.map((x) => x.length));
  if (!all) return null;
  return (
    <Card name="다시 볼 때까지" end={`${num(all)}개`}>
      <div className="bars" data-count>{GAPS.map((name, i) => <button key={name} type="button" disabled={!ids[i]!.length} aria-label={`${name} ${ids[i]!.length}개`} onClick={() => onWords({ title: name, ids: ids[i]! })}><span>{name}</span><div><i style={{ inlineSize: `${(ids[i]!.length / top) * 100}%` }} /></div><b className="num">{num(ids[i]!.length)}</b></button>)}</div>
    </Card>
  );
}

function Rounds({ st }: { st: Counted }) {
  const { now } = useAppState();
  if (!st.rounds.length) return null;
  const dayOf = (ms: number) => Math.floor((ms + now.tz * 60_000) / 86_400_000);
  return (
    <Card name="최근 판">
      <ul>{st.rounds.map((r) => <li key={r.at} className="st-round"><small className="num">{dateText(dayOf(r.at))}</small><span>{KIND_NAMES[r.kind as PracticeChoice['kind']] ?? '연습'}</span><span className="num">{r.right} / {r.n}</span><small className="num">{timeText(Math.max(60, r.secs))}</small></li>)}</ul>
    </Card>
  );
}

/** 수를 누르면: 그 단어들(통계와 오늘 완료가 함께 쓴다). 줄을 누르면 그 단어, 아래 단추는 그 단어들로 연습 */
export function WordsSheet({ words, onClose }: { words: Words | null; onClose: () => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [kept, setKept] = useState(words);
  if (words && words !== kept) setKept(words);
  const items = useMemo(() => itemsOf(snapshot), [snapshot]);
  const langs = useMemo(() => new Map(snapshot.packs.flatMap((p) => p.items.map((it) => [it.id, p.lang] as const))), [snapshot.packs]);
  const list = (kept?.ids ?? []).flatMap((id) => { const it = items.get(id); return it ? [{ ...it, lang: it.lang ?? langs.get(id) ?? (id.startsWith('zh') ? 'zh-TW' as Lang : 'en' as Lang) }] : []; });
  const [item, setItem] = useState<string | null>(null);
  const by = LANGS.map((l) => ({ l, ids: list.filter((it) => it.lang === l).map((it) => it.id) })).filter((x) => x.ids.length);
  return (
    <>
      <Sheet
        isOpen={words !== null} onClose={onClose} label="단어들" head={<h2>{kept?.title} <span className="num">{num(list.length)}</span></h2>}
        foot={<div className="foot-stack">{by.map(({ l, ids }) => <Button key={l} label={`${by.length > 1 ? `${langName(l)} ` : ''}${num(ids.length)}개 연습`} size="lg" variant="primary" width="100%" onClick={() => { onClose(); app.openPick({ lang: l, filter: { ids } }); }} />)}</div>}
      >
        <ul className="nb-list">{list.map((it) => <li key={it.id} className="nb-row"><button type="button" onClick={() => setItem(it.id)}><span className="nb-word" data-learn><span lang={langTag(it.lang)}>{it.lemma}</span> {it.read && <span className="nb-read">{it.read}</span>}</span><span className="nb-ko" data-learn>{it.ko}</span></button></li>)}</ul>
      </Sheet>
      <ItemSheet itemId={item} onClose={() => setItem(null)} />
    </>
  );
}
