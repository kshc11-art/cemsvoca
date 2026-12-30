// 필터 시트: 값마다 누를 때 포함, 뺌, 해제로 돈다. 이름을 붙여 둔 필터가 맨 위에 있고, 아래 단추에 결과의 수가 보인다.
import { type FormEvent, type ReactNode, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Switch } from '@astryxdesign/core/Switch';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Dir, Facets, Filter, Group as Kind, Snapshot, Status } from '../../engine/index.ts';
import { dropFilter, saveFilter, tagList } from '../../engine/index.ts';
import { useApp } from '../app.ts';
import { groupsOf, GROUPS_FIRST } from '../attrs.ts';
import { type Atom, atomsOf, isPlain, sameFilter, stateOf, tidy, turn } from '../filters.ts';
import { courseName, DIR, GROUP, num, STATUS, titleTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Sheet } from './Sheet.tsx';

type Props = { isOpen: boolean; filter: Filter; facets: Facets; snapshot: Snapshot; count: (filter: Filter) => number; onDone: (filter: Filter) => void; onClose: () => void };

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

/** 속성에서 온 켠 값: 맞는 것이 없어도 끌 수 있게 남긴다 */
const chosenOf = (f: Filter): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  for (const a of [...atomsOf(f), ...atomsOf(f.not ?? {})]) if (a.key === 'attrs') (out[a.name] ??= []).push(a.v);
  return out;
};

function Draft({ isOpen, filter: start, facets, snapshot, count, onDone, onClose }: Props) {
  const app = useApp();
  const uploads = snapshot.uploads ?? [];
  const [base, setBase] = useState(start);
  /** 값을 하나도 켜지 않은 때에도 켜 둘 수 있게 필터와 갈라 둔다 */
  const [sure, setSure] = useState(start.sure === true);
  const f = useMemo(() => tidy({ ...base, sure, ...(base.not && { not: { ...base.not, sure } }) }), [base, sure]);
  const [isAll, setAll] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const groups = useMemo(() => groupsOf(facets.attrs ?? {}, uploads, chosenOf(f)), [facets.attrs, uploads, f]);
  const saved = snapshot.settings.filters ?? [];
  const mine = saved.find((x) => sameFilter(x.filter, f));
  const some = useMemo(() => (isOpen ? { empty: count({ status: ['empty'] }), off: count({ off: true }), passed: count({ passed: true }), dup: count({ dup: true }), pattern: count({ kind: ['pattern'] }), phrasal: count({ group: ['phrasal'] }) } : null), [isOpen]);
  const kept = useRef(0);
  if (isOpen) kept.current = count(f);
  const n = kept.current;
  const [ins, outs] = [atomsOf(f).length, atomsOf(f.not ?? {}).length];
  const chip = (label: string, a: Atom, o: { isLearn?: boolean; n?: number } = {}) => {
    const state = stateOf(f, a);
    return (
      <button key={label} type="button" className="chip" data-state={state ?? undefined} aria-pressed={state === 'in'} aria-label={[label, o.n !== undefined && num(o.n), state === 'out' && '뺌'].filter(Boolean).join(' ')} onClick={() => setBase(turn(f, a))} {...(o.isLearn && { 'data-learn': true, lang: titleTag(label) })}>
        {state === 'in' && <Icon name="check" size={15} />}<span>{label}</span>{o.n !== undefined && <small className="num">{num(o.n)}</small>}
      </button>
    );
  };
  const name1 = (e: FormEvent) => { e.preventDefault(); if (!name?.trim()) return; app.outside((s, c) => saveFilter(s, name, f, c)); setName(null); };
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="필터" height="tall"
      head={<h2>필터{ins + outs > 0 && <small className="filter-n">포함 <b className="num">{ins}</b>{outs > 0 && <> 뺌 <b className="num" data-out>{outs}</b></>}</small>}</h2>}
      headEnd={<Button label="지우기" variant="ghost" size="sm" onClick={() => { setBase({}); setSure(false); }} />}
      foot={name === null ? (
        <div className="ed-foot">
          {!isPlain(f) && (mine ? <Button label="이름 지우기" variant="ghost" size="md" onClick={() => app.outside((s, c) => dropFilter(s, mine.id, c))} /> : <Button label="이름 붙이기" variant="ghost" size="md" onClick={() => setName('')} />)}
          <Button label={n ? `${num(n)}개 보기` : '해당 표현 없음'} size="lg" variant="primary" width="100%" isDisabled={!n} onClick={() => onDone(f)} />
        </div>
      ) : (
        <form className="filter-name" onSubmit={name1}>
          <TextInput label="필터 이름" isLabelHidden placeholder="필터 이름" value={name} onChange={setName} width="100%" enterKeyHint="done" autoComplete="off" hasAutoFocus data-learn />
          <Button label="붙이기" type="submit" variant="primary" size="md" isDisabled={!name.trim()} />
          <Button label="취소" variant="ghost" size="md" onClick={() => setName(null)} />
        </form>
      )}
    >
      {saved.length > 0 && (
        <Group name="내 필터">{saved.map((x) => <button key={x.id} type="button" className="chip" aria-pressed={x === mine} onClick={() => { setBase(x === mine ? {} : x.filter); setSure(x !== mine && x.filter.sure === true); }}><span data-learn>{x.name}</span>{isOpen && <small className="num">{num(count(x.filter))}</small>}</button>)}</Group>
      )}
      <Group name="구분">{(Object.keys(GROUP) as Kind[]).filter((v) => v !== 'phrasal' || some?.phrasal || stateOf(f, { key: 'group', v })).map((v) => chip(GROUP[v], { key: 'group', v }))}{(some?.pattern || stateOf(f, { key: 'kind', v: 'pattern' })) && chip('문형', { key: 'kind', v: 'pattern' })}</Group>
      <Group name="상태">{(Object.keys(STATUS) as Status[]).filter((v) => v !== 'empty' || some?.empty || stateOf(f, { key: 'status', v })).map((v) => chip(STATUS[v], { key: 'status', v }))}</Group>
      <Group name="태그">{tagList(snapshot).filter((t) => t.n > 0 || stateOf(f, { key: 'tags', v: t.tag })).map((t) => chip(t.tag, { key: 'tags', v: t.tag }, { isLearn: true, n: t.n }))}{chip('태그 없음', { key: 'tags', v: 'none' })}</Group>
      <Group name="표시">
        {chip('북마크', { key: 'star' })}{chip('메모', { key: 'noted' })}{chip('오답노트', { key: 'wrong' })}{(some?.dup || stateOf(f, { key: 'dup' })) && chip('같은 단어', { key: 'dup' })}{chip('놓친 표현', { key: 'lost' })}
        {(some?.passed || stateOf(f, { key: 'passed' })) && chip('넘긴 말', { key: 'passed' })}{(some?.off || stateOf(f, { key: 'off' })) && chip('숨긴 말', { key: 'off' })}
      </Group>
      {(isAll ? groups : groups.slice(0, GROUPS_FIRST)).map((g) => (
        <Group key={g.name} name={g.label}>
          {g.values.map(({ v, label, all, sure: known }) => chip(label, { key: 'attrs', name: g.name, v }, { n: sure ? known : all }))}
          {chip('미지정', { key: 'attrs', name: g.name, v: 'none' })}
        </Group>
      ))}
      {!isAll && groups.length > GROUPS_FIRST && <Button label="더 보기" variant="ghost" size="md" width="100%" onClick={() => setAll(true)} />}
      {groups.length > 0 && (
        <section className="group">
          <Switch label="확인된 값만" labelPosition="start" labelSpacing="spread" width="100%" value={sure} onChange={setSure} />
        </section>
      )}
      <Group name="넣은 날">{([['today', '오늘'], ['7', '7일'], ['30', '30일']] as const).map(([v, label]) => chip(label, { key: 'added', v }))}</Group>
      <Group name="최근 틀림">{chip('틀림 7일', { key: 'recent', v: 'missed' })}</Group>
      <Group name="방향">{(Object.keys(DIR) as Dir[]).map((v) => chip(DIR[v], { key: 'dir', v }))}</Group>
      {facets.courses.length > 1 && <Group name="과정">{facets.courses.map((v) => chip(courseName(v), { key: 'course', v }))}</Group>}
      {facets.packs.length > 0 && <Group name="대화·글">{facets.packs.map((p) => chip(p.title, { key: 'packs', v: p.id }, { isLearn: true }))}</Group>}
      {facets.levels.length > 1 && <Group name="수준">{facets.levels.map((v) => chip(String(v), { key: 'level', v }))}</Group>}
    </Sheet>
  );
}

const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <section className="group" role="group" aria-label={name}><h3>{name}</h3><div className="group-chips">{children}</div></section>
);
