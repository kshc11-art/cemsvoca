// 홈: 오늘의 대화를 그 상황의 물건으로, 그 아래 오늘 할 분량과 시작 단추 하나.
import { useMemo } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { Snapshot } from '../../engine/index.ts';
import { courseOf, homeSummary, stepOf } from '../../engine/index.ts';
import { isOpen, isUnderway, todayIn, useApp, useAppState } from '../app.ts';
import { courseName, dateText, weekdayText } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame, Title } from '../parts/Frame.tsx';
import { Leader } from '../parts/Leader.tsx';
import { Scene } from '../scenes/Scene.tsx';

const NAMES = { review: '복습', text: '대화', tryout: '써 보기' } as const;
const STEP = { review: '복습', listen: '듣기', questions: '질문', lines: '줄 보기', shadow: '따라 말하기', role: '역할 말하기', tryout: '새 상황', done: '' } as const;

export function Home() {
  const app = useApp();
  const { snapshot, day, now } = useAppState();
  const today = todayIn(snapshot, now);
  const home = useMemo(() => homeSummary(snapshot, now), [snapshot, now]);
  const open = isOpen(day) ? day : null;
  const record = snapshot.days.find((r) => r.day === today);
  const isDone = !open && home.doneToday;
  const isGoing = isUnderway({ day, snapshot, now });
  const pack = snapshot.packs.find((p) => p.id === (isDone ? day?.touched[0] ?? home.pack?.id : home.pack?.id));
  const nth = snapshot.days.filter((r) => r.course === home.course && r.day < today).length + 1;
  // 한 날에는 실제로 한 시간, 하기 전에는 계획한 시간
  const parts = isDone && record
    ? { review: Math.round(record.secs.review / 60), text: Math.round(record.secs.text / 60), tryout: Math.round(record.secs.tryout / 60) }
    : home.minutes;
  const total = parts.review + parts.text + parts.tryout;
  const step = open ? stepOf(open) : null;
  const end = isDone && day ? stepOf(day) : null;
  const ahead = end?.kind === 'done' ? end.summary.forecast[0]?.count ?? 0 : null;

  return (
    <Frame
      step="home" tone="scene" className="frame-home"
      foot={
        <div className="foot-stack">
          {isDone ? <Button label={day ? '오늘 기록' : '더 하기'} size="lg" variant="secondary" width="100%" onClick={() => app.openDay()} />
            : <Button label={isGoing ? '이어 하기' : '오늘 시작'} size="lg" variant="primary" width="100%" isDisabled={!home.course} onClick={() => app.openDay()} />}
          {open && <Button label="오늘은 여기까지" size="md" variant="ghost" width="100%" onClick={() => app.endDay(open.seq)} />}
        </div>
      }
    >
      <section className="home-scene">
        <header className="home-head">
          <div>
            <Title><span className="home-date">{dateText(today)}</span> <span className="home-week">{weekdayText(today)}</span></Title>
            {home.course && <p>{courseName(home.course)} {nth}일째</p>}
          </div>
          <IconButton label="설정" icon={<Icon name="settings" />} size="sm" variant="on-scene-quiet" onClick={() => app.show('settings')} />
        </header>
        <Scene
          scene={pack?.scene}
          label={pack ? { lang: pack.lang, title: pack.title, titleKo: pack.titleKo ?? null, left: isDone ? doneDays(snapshot, pack.id) : home.pack ? `${home.pack.studyDay}일째` : null, right: isDone ? null : step && step.kind !== 'review' ? STEP[step.kind] : home.pack?.stepLabel ?? null } : null}
          stamp={isDone ? dateText(today) : null}
        />
      </section>
      <section className="home-plan" aria-label="오늘 분량">
        <div className="home-sum">
          <h2>{isDone ? '오늘 완료' : isGoing ? '남은 시간' : '오늘'}{total > 0 && ` ${total}분`}</h2>
          <Counts list={ahead !== null ? [['내일 기한', ahead], ['대기', waiting(snapshot, today + 1)]] : [['오늘 기한', home.notebook.due], ['새 표현', isDone ? 0 : waiting(snapshot, today)]]} isEmpty={home.notebook.all === 0} />
        </div>
        <ul className="timebar">
          {(Object.keys(NAMES) as (keyof typeof NAMES)[]).map((k) => (
            <li key={k} data-part={k} data-empty={parts[k] === 0 || undefined} style={{ flexGrow: Math.max(1, parts[k]) }}>
              <i aria-hidden="true" /><b>{NAMES[k]}</b><span>{parts[k] === 0 ? '없음' : `${parts[k]}분`}</span>
            </li>
          ))}
        </ul>
        <Leader label="표현장" value={home.notebook.all || '없음'} onPress={() => app.show('notebook')} />
        {isExhausted(snapshot, home.course) && <Leader label="새 대화 없음" value="자료 가져오기" onPress={() => app.show('settings')} />}
      </section>
    </Frame>
  );
}

const doneDays = (s: Snapshot, packId: string) => {
  const days = s.progress.find((p) => p.packId === packId)?.days;
  return days ? `${days}일째` : null;
};

/** 그날 처음 물을 수 있는 표현: 그 전날까지 뜻을 열어 본 것 */
const waiting = (s: Snapshot, day: number) => new Set(s.cards.filter((c) => c.status === 'candidate' && Math.min(...c.evidenceAt) < day).map((c) => c.itemId)).size;

/** 0은 빼고 보인다. 모두 0이면 첫째만 남긴다 */
function Counts({ list, isEmpty }: { list: [name: string, n: number][]; isEmpty: boolean }) {
  if (isEmpty) return null;
  const some = list.filter(([, n]) => n > 0);
  return <p>{(some.length ? some : list.slice(0, 1)).map(([name, n]) => <span key={name}>{name} <b>{n}</b></span>)}</p>;
}

function isExhausted(s: Snapshot, course: string | null): boolean {
  const mine = s.packs.filter((p) => courseOf(p) === course && !p.heldOut && !p.draft);
  return mine.length > 0 && mine.every((p) => s.progress.some((x) => x.packId === p.id && x.status !== 'new' && x.status !== 'active'));
}
