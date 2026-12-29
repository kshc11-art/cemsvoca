// 첫 실행: 과정(대화, 영어 읽기)과 하루 시간.
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import type { Settings } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { Frame, Title } from '../parts/Frame.tsx';
import { Shelf } from '../scenes/Scene.tsx';
import { CourseList, coursesIn } from './Courses.tsx';

export const MINUTES: Settings['minutes'][] = [10, 20, 30, 45, 60];

export function FirstRun() {
  const app = useApp();
  const { snapshot } = useAppState();
  const all = useMemo(() => coursesIn(snapshot.packs), [snapshot.packs]);
  const [courses, setCourses] = useState(() => all.slice(0, 1).map((c) => c.id));
  const [minutes, setMinutes] = useState<Settings['minutes']>(20);
  const scenes = all.find((c) => courses.includes(c.id))?.packs.map((p) => p.scene) ?? [];
  return (
    <Frame
      step="first" tone="scene" className="frame-home"
      foot={
        <Button
          label="시작" size="lg" variant="primary" width="100%" isDisabled={!courses.length}
          onClick={() => app.saveSettings({ courses, minutes, levels: Object.fromEntries(courses.map((c) => [c, 1])) })}
        />
      }
    >
      <section className="home-scene first-scene">
        <header className="home-head"><Title>언어 학습</Title></header>
        <Shelf scenes={scenes} />
      </section>
      <section className="home-plan">
        <h2 className="label">과정</h2>
        <CourseList all={all} chosen={courses} onChange={setCourses} />
        <h2 className="label">하루 시간</h2>
        <MinutesControl value={minutes} onChange={setMinutes} />
      </section>
    </Frame>
  );
}

export function MinutesControl({ value, onChange }: { value: Settings['minutes']; onChange: (value: Settings['minutes']) => void }) {
  return (
    <SegmentedControl label="하루 시간" value={String(value)} onChange={(v) => onChange(Number(v) as Settings['minutes'])} layout="fill" size="md">
      {MINUTES.map((m) => <SegmentedControlItem key={m} value={String(m)} label={`${m}분`} />)}
    </SegmentedControl>
  );
}
