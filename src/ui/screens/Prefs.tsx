// 설정의 갈래: 하루, 순서, 소리와 글자, 보이는 것. 값은 엔진의 prefsOf, 바꾸기는 setPrefs(prefs.ts)다.
// 기본과 다른 값에는 옆에 줄이 서고(말의 고치기와 같은 표시), 위의 [처음으로]가 그 갈래만 되돌린다.
import { type ReactNode, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Switch } from '@astryxdesign/core/Switch';
import type { Order, Prefs, PrefsPatch, Preset } from '../../engine/index.ts';
import { PREFS, PRESETS, prefsOf, wordDecks } from '../../engine/index.ts';
import { hasVoice } from '../../device/index.ts';
import { accents, colors } from '../../theme/tokens.ts';
import { useApp, useAppState } from '../app.ts';
import { num } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Choose } from '../parts/Choose.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { DeckSheet } from '../sheets/DeckSheet.tsx';
import { MinutesControl } from './FirstRun.tsx';

export const PRESET_NAME: Record<Preset, string> = { simple: '간단', normal: '보통', all: '모두' };
export type Part = 'day' | 'order' | 'look' | 'show';
export const PART_NAME: Record<Part, string> = { day: '하루', order: '순서', look: '소리와 글자', show: '보이는 것' };

type Options<T extends string> = [value: T, name: string, isOff?: boolean][];
export const PRACTICE_ORDER: Options<Order['practice']> = [['random', '무작위'], ['urgent', '급한 것부터'], ['weak', '약한 것부터'], ['added', '넣은 차례']];
export const DIRS: Options<Order['dir']> = [['toKo', '단어 → 뜻'], ['fromKo', '뜻 → 단어'], ['mixed', '두 방향 섞기']];
const REVIEW_ORDER: Options<Order['review']> = [['mixed', '섞어서'], ['urgent', '급한 것부터']];
const WORDS_ORDER: Options<Order['words']> = [['deck', '덱의 순서'], ['random', '무작위'], ['newest', '나중에 넣은 것부터']];
const SENTENCE: Options<Order['sentence']> = [['random', '무작위'], ['oldest', '오래 안 나온 것']];
const RATES = [[0.7, '아주 느리게'], [0.85, '조금 느리게'], [1, '그대로'], [1.2, '빠르게']] as const;
const ACCENTS: Options<Prefs['look']['accent']> = [['green', '초록'], ['blue', '파랑'], ['brown', '갈색'], ['gray', '회색']];
const swatch = (v: Prefs['look']['accent']) => { const [light, dark] = v === 'green' ? colors.green : accents[v].green; return `light-dark(${light}, ${dark})`; };
/** 새 단어의 수를 한 번에 바꾸는 만큼 */
const STEP = 5;

/** 저장된 것이 하나도 없을 때의 값 */
const PLAIN = prefsOf({ courses: [], minutes: 20, levels: {} });
const nameIn = <T extends string>(options: Options<T>, v: T) => options.find(([x]) => x === v)?.[1] ?? v;

/** 갈래마다 기본과 다른 값의 이름 */
export function changedIn(p: Prefs, part: Part): string[] {
  const from = <T extends object>(now: T, was: T) => (Object.keys(was) as (keyof T & string)[]).filter((k) => now[k] !== was[k]);
  if (part === 'order') return [...from(p.order, PLAIN.order), ...(p.recentFirst ? ['recentFirst'] : [])];
  if (part === 'look') return [...from(p.sound, PLAIN.sound), ...from(p.look, PLAIN.look)];
  if (part === 'show') return p.show.tags === PRESETS[p.preset].show.tags ? [] : ['tags'];
  return p.newPerDay === PLAIN.newPerDay ? [] : ['newPerDay'];
}

/** 갈래의 한 줄 */
export function useSummary(): Record<Part, string> {
  const { snapshot } = useAppState();
  const p = prefsOf(snapshot.settings);
  const decks = wordDecks(snapshot);
  return {
    day: [`${snapshot.settings.minutes}분`, `새 단어 ${p.newPerDay}`, decks.length ? `덱 ${decks.length}` : '덱 없음'].join(' · '),
    order: `복습 ${nameIn(REVIEW_ORDER, p.order.review)} · 연습 ${nameIn(PRACTICE_ORDER, p.order.practice)}`,
    look: `빠르기 ${RATES.find(([r]) => r === p.sound.rate)?.[1] ?? '그대로'} · ${{ always: '병음 언제나', after: '병음 답 뒤', hidden: '병음 숨김' }[p.look.pinyin]}`,
    show: p.show.tags ? '태그' : '태그 숨김',
  };
}

const RESET: Record<Part, PrefsPatch> = { day: { newPerDay: PLAIN.newPerDay }, order: { order: PLAIN.order, recentFirst: false }, look: { sound: PLAIN.sound, look: PLAIN.look }, show: {} };

export function PrefsPart({ part, onClose, soundCheck }: { part: Part; onClose: () => void; /** 소리 확인으로 가는 줄 */ soundCheck: ReactNode }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const p = prefsOf(snapshot.settings);
  const changed = new Set(changedIn(p, part));
  const isChanged = (k: string) => changed.has(k);
  const body = { day: <DayPart p={p} />, order: <OrderPart p={p} isChanged={isChanged} />, look: <LookPart p={p} isChanged={isChanged} soundCheck={soundCheck} />, show: <ShowPart p={p} /> }[part];
  return (
    <Frame
      step={`settings-${part}`} className="frame-settings"
      top={<TopBar leave={{ label: '설정으로', icon: 'back', onPress: onClose }} end={changed.size > 0 && part !== 'show' && <Button label="처음으로" variant="ghost" size="sm" onClick={() => app.prefer(RESET[part])} />}><Title className="step-title">{PART_NAME[part]}</Title></TopBar>}
    >
      {body}
    </Frame>
  );
}

const Card = ({ name, children }: { name?: string; children: ReactNode }) => <section className="set">{name && <h2>{name}</h2>}<div className="prefs">{children}</div></section>;
/** 이름과 지금 값. 누르면 목록이 뜬다 */
function Pick<T extends string>({ name, value, options, isChanged, onChange }: { name: string; value: T; options: Options<T>; isChanged: boolean; onChange: (v: T) => void }) {
  return <div className="pref" data-changed={isChanged || undefined}><span>{name}</span><Choose label={name} value={value} options={options} alignment="end" onChange={onChange} /></div>;
}
const Toggle = ({ name, value, isChanged, onChange }: { name: string; value: boolean; isChanged: boolean; onChange: (on: boolean) => void }) => (
  <div className="pref" data-changed={isChanged || undefined}><Switch label={name} labelPosition="start" labelSpacing="spread" width="100%" value={value} onChange={onChange} /></div>
);
/** 값이 셋이라 모두 보이는 것 */
function Row<T extends string>({ name, value, options, isChanged, onChange }: { name: string; value: T; options: Options<T>; isChanged: boolean; onChange: (v: T) => void }) {
  return (
    <div className="pref pref-wide" data-changed={isChanged || undefined}>
      <span>{name}</span>
      <SegmentedControl label={name} value={value} onChange={(v) => onChange(v as T)} layout="fill" size="sm">{options.map(([v, label]) => <SegmentedControlItem key={v} value={v} label={label} />)}</SegmentedControl>
    </div>
  );
}

function DayPart({ p }: { p: Prefs }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [isDecks, setDecks] = useState(false);
  const decks = wordDecks(snapshot);
  const put = (n: number) => app.prefer({ newPerDay: Math.max(PREFS.newMin, Math.min(PREFS.newMax, n)) });
  return (
    <>
      <section className="set"><h2>시간</h2><MinutesControl value={snapshot.settings.minutes} onChange={(m) => app.saveSettings({ minutes: m })} /></section>
      <Card name="새 단어">
        <div className="pref" data-changed={p.newPerDay !== PLAIN.newPerDay || undefined}>
          <span>하루에 많아야</span>
          <span className="stepper" role="group" aria-label="하루 새 단어">
            <button type="button" aria-label={`${STEP}개 적게`} disabled={p.newPerDay <= PREFS.newMin} onClick={() => put(p.newPerDay - STEP)}><Icon name="minus" size={20} /></button>
            <b className="num" role="status">{p.newPerDay}</b>
            <button type="button" aria-label={`${STEP}개 많게`} disabled={p.newPerDay >= PREFS.newMax} onClick={() => put(p.newPerDay + STEP)}><Icon name="plus" size={20} /></button>
          </span>
        </div>
        {/* 하루 시간과 대화, 복습이 먼저라 덱이 실제로 받는 수는 이보다 적을 수 있다: 받는 수를 그대로 적는다 */}
        {decks.map((d) => { const st = snapshot.status?.[d.id]; return <div key={d.id} className="pref"><span data-learn>{d.name}</span><span className="note">{st ? `하루 ${num(st.quota)}개` : '세는 중'}</span></div>; })}
        <button type="button" className="pref pref-go" onClick={() => setDecks(true)}><span>덱</span><span className="note">{decks.length ? `켠 덱 ${decks.length}` : '켠 덱 없음'}</span><Icon name="next" size={18} /></button>
      </Card>
      <DeckSheet isOpen={isDecks} onClose={() => setDecks(false)} onImport={() => app.show('settings')} />
    </>
  );
}

function OrderPart({ p, isChanged }: { p: Prefs; isChanged: (k: string) => boolean }) {
  const app = useApp();
  const put = (order: Partial<Order>) => app.prefer({ order });
  return (
    <>
      <Card>
        <Pick name="복습" value={p.order.review} options={REVIEW_ORDER} isChanged={isChanged('review')} onChange={(review) => put({ review })} />
        <Pick name="연습" value={p.order.practice} options={PRACTICE_ORDER} isChanged={isChanged('practice')} onChange={(practice) => put({ practice })} />
        <Pick name="새 단어" value={p.order.words} options={WORDS_ORDER} isChanged={isChanged('words')} onChange={(words) => put({ words })} />
        <Pick name="카드 방향" value={p.order.dir} options={DIRS} isChanged={isChanged('dir')} onChange={(dir) => put({ dir })} />
        <Pick name="예문" value={p.order.sentence} options={SENTENCE} isChanged={isChanged('sentence')} onChange={(sentence) => put({ sentence })} />
      </Card>
      <Card><Toggle name="연습에 새로 넣은 말 먼저" value={p.recentFirst} isChanged={isChanged('recentFirst')} onChange={(recentFirst) => app.prefer({ recentFirst })} /></Card>
      <p className="note">복습의 순서는 다음 날부터</p>
    </>
  );
}

function LookPart({ p, isChanged, soundCheck }: { p: Prefs; isChanged: (k: string) => boolean; soundCheck: ReactNode }) {
  const app = useApp();
  /** 기기에 음성이 없는 지역은 누를 수 없다. 기본 지역은 언제나 남긴다 */
  const voices = <T extends string>(lang: string, options: Options<T>): Options<T> => options.map(([v, name], i) => (i === 0 || hasVoice(`${lang}-${v}`) ? [v, name] : [v, `${name} · 음성 없음`, true]));
  return (
    <>
      <Card name="소리">
        <Pick name="빠르기" value={String(p.sound.rate)} options={RATES.map(([r, name]) => [String(r), name])} isChanged={isChanged('rate')} onChange={(r) => app.prefer({ sound: { rate: Number(r) as Prefs['sound']['rate'] } })} />
        <Pick name="영어" value={p.sound.en} options={voices<Prefs['sound']['en']>('en', [['US', '미국'], ['GB', '영국'], ['AU', '호주']])} isChanged={isChanged('en')} onChange={(en) => app.prefer({ sound: { en } })} />
        <Pick name="중국어" value={p.sound.zh} options={voices<Prefs['sound']['zh']>('zh', [['TW', '대만'], ['CN', '중국']])} isChanged={isChanged('zh')} onChange={(zh) => app.prefer({ sound: { zh } })} />
        <Toggle name="플래시카드 단어 저절로 읽기" value={p.sound.auto} isChanged={isChanged('auto')} onChange={(auto) => app.prefer({ sound: { auto } })} />
        {soundCheck}
      </Card>
      <p className="note">무음 모드에서는 읽는 소리 없음</p>
      <Card name="글자">
        <Row name="병음" value={p.look.pinyin} options={[['always', '언제나'], ['after', '답 뒤'], ['hidden', '숨김']]} isChanged={isChanged('pinyin')} onChange={(pinyin) => app.prefer({ look: { pinyin } })} />
        <Row name="한자" value={p.look.font} options={[['kai', '손글씨체'], ['sans', '고딕']]} isChanged={isChanged('font')} onChange={(font) => app.prefer({ look: { font } })} />
        <p className="pref-sample" lang="zh-Hant-TW" data-learn>我想學中文。</p>
        <Row name="크기" value={String(p.look.size)} options={[['1', '작게'], ['2', '그대로'], ['3', '크게']]} isChanged={isChanged('size')} onChange={(v) => app.prefer({ look: { size: Number(v) as 1 | 2 | 3 } })} />
      </Card>
      <Card name="화면">
        <Row name="밝기" value={p.look.theme} options={[['auto', '아이폰'], ['light', '밝게'], ['dark', '어둡게']]} isChanged={isChanged('theme')} onChange={(theme) => app.prefer({ look: { theme } })} />
        <div className="pref pref-wide" data-changed={isChanged('accent') || undefined}>
          <span>색</span>
          <div className="accents" role="radiogroup" aria-label="색">{ACCENTS.map(([v, name]) => <button key={v} type="button" role="radio" aria-checked={p.look.accent === v} data-accent={v} onClick={() => app.prefer({ look: { accent: v } })}><i aria-hidden="true" style={{ ['--swatch' as string]: swatch(v) }}>{p.look.accent === v && <Icon name="check" size={18} />}</i>{name}</button>)}</div>
        </div>
      </Card>
    </>
  );
}

function ShowPart({ p }: { p: Prefs }) {
  const app = useApp();
  return <Card><Toggle name="태그" value={p.show.tags} isChanged={false} onChange={(tags) => app.prefer({ show: { tags } })} /></Card>;
}
