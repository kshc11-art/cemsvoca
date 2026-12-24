// 필터 시트: 그룹마다 이름표를 켜고 끈다. 아래 단추에 결과의 수가 보인다.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Switch } from '@astryxdesign/core/Switch';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import type { Dir, Facets, Filter, Item, Status, Upload } from '../../engine/index.ts';
import { groupsOf, GROUPS_FIRST } from '../attrs.ts';
import { tidy, toggle, toggleAttr, type Sort } from '../filters.ts';
import { courseName, DIR, KIND_NAME, num, STATUS, titleTag } from '../format.ts';
import { Sheet } from './Sheet.tsx';

type Props = {
  isOpen: boolean; filter: Filter; sort: Sort; facets: Facets; uploads: Upload[];
  count: (filter: Filter) => number;
  onDone: (filter: Filter, sort: Sort) => void;
  onClose: () => void;
};

export function FilterSheet(props: Props) {
  // 열 때마다 지금 필터에서 시작한다.
  const [opening, setOpening] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.isOpen);
  if (wasOpen !== props.isOpen) {
    setWasOpen(props.isOpen);
    if (props.isOpen) setOpening(opening + 1);
  }
  return <Draft key={opening} {...props} />;
}

function Draft({ isOpen, filter: start, sort: startSort, facets, uploads, count, onDone, onClose }: Props) {
  const [f, setF] = useState(start);
  const [sort, setSort] = useState(startSort);
  const [isAll, setAll] = useState(false);
  const groups = useMemo(() => groupsOf(facets.attrs ?? {}, uploads, f.attrs), [facets.attrs, uploads, f.attrs]);
  const hasEmpty = useMemo(() => isOpen && count({ status: ['empty'] }) > 0, [isOpen]);
  const kept = useRef(0);
  if (isOpen) kept.current = count(f);
  const n = kept.current;
  const chip = (label: string, isOn: boolean, next: Filter, isLearn = false) => (
    <ToggleButton key={label} label={label} size="sm" isPressed={isOn} onPressedChange={() => setF(tidy(next))} {...(isLearn && { 'data-learn': true, lang: titleTag(label) })} />
  );
  const has = <T,>(list: T[] | undefined, value: T) => list?.includes(value) ?? false;
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="필터" height="tall" head={<h2>필터</h2>}
      headEnd={<Button label="지우기" variant="ghost" size="sm" onClick={() => setF({})} />}
      foot={<Button label={n ? `표현 ${n}개 보기` : '해당 표현 없음'} size="lg" variant="primary" width="100%" isDisabled={!n} onClick={() => onDone(f.attrs ? f : tidy({ ...f, sure: false }), sort)} />}
    >
      <Group name="상태">{(Object.keys(STATUS) as Status[]).filter((v) => v !== 'empty' || has(f.status, v) || hasEmpty).map((v) => chip(STATUS[v], has(f.status, v), toggle(f, 'status', v)))}</Group>
      <Group name="종류">{(Object.keys(KIND_NAME) as Item['kind'][]).map((v) => chip(KIND_NAME[v], has(f.kind, v), toggle(f, 'kind', v)))}</Group>
      <Group name="방향">{(Object.keys(DIR) as Dir[]).map((v) => chip(DIR[v], has(f.dir, v), toggle(f, 'dir', v)))}</Group>
      {facets.courses.length > 1 && <Group name="과정">{facets.courses.map((v) => chip(courseName(v), has(f.course, v), toggle(f, 'course', v)))}</Group>}
      {facets.packs.length > 0 && <Group name="대화·글">{facets.packs.map((p) => chip(p.title, has(f.packs, p.id), toggle(f, 'packs', p.id), true))}</Group>}
      {facets.levels.length > 1 && <Group name="수준">{facets.levels.map((v) => chip(String(v), has(f.level, v), toggle(f, 'level', v)))}</Group>}
      <Group name="표시">{chip('북마크', f.star === true, { ...f, star: !f.star })}{chip('메모', f.noted === true, { ...f, noted: !f.noted })}{chip('놓친 표현', f.lost === true, { ...f, lost: !f.lost })}</Group>
      <Group name="최근">{chip('만남 7일', f.recent === 'met', { ...f, recent: f.recent === 'met' ? undefined : 'met' })}{chip('틀림 7일', f.recent === 'missed', { ...f, recent: f.recent === 'missed' ? undefined : 'missed' })}</Group>
      {(isAll ? groups : groups.slice(0, GROUPS_FIRST)).map((g) => (
        <Group key={g.name} name={g.label}>
          {g.values.map(({ v, label, all, sure }) => {
            const n = f.sure ? sure : all;
            return (
              <ToggleButton key={v} label={`${label} ${num(n)}`} size="sm" isPressed={has(f.attrs?.[g.name], v)} onPressedChange={() => setF({ ...toggleAttr(f, g.name, v), sure: f.sure })}>
                <span className="quick-in">{label}<span className="num chip-n">{num(n)}</span></span>
              </ToggleButton>
            );
          })}
          <ToggleButton label="미지정" size="sm" isPressed={has(f.attrs?.[g.name], 'none')} onPressedChange={() => setF({ ...toggleAttr(f, g.name, 'none'), sure: f.sure })} />
        </Group>
      ))}
      {!isAll && groups.length > GROUPS_FIRST && <Button label="더 보기" variant="ghost" size="md" width="100%" onClick={() => setAll(true)} />}
      {groups.length > 0 && (
        <section className="group">
          <Switch label="확인된 값만" labelPosition="start" labelSpacing="spread" width="100%" value={f.sure === true} onChange={(on) => setF(tidy({ ...f, sure: on }))} />
        </section>
      )}
      <section className="group">
        <h3>정렬</h3>
        <SegmentedControl label="정렬" value={sort} onChange={(v) => setSort(v as Sort)} layout="fill" size="sm">
          <SegmentedControlItem value="due" label="기한순" /><SegmentedControlItem value="recent" label="최근순" />
        </SegmentedControl>
      </section>
    </Sheet>
  );
}

const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <section className="group" role="group" aria-label={name}><h3>{name}</h3><div className="group-chips">{children}</div></section>
);
