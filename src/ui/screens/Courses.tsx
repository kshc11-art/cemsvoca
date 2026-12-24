// 설치된 묶음이 있는 과정의 목록. 첫 실행과 설정이 함께 쓴다.
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import type { Pack } from '../../engine/index.ts';
import { courseOf } from '../../engine/index.ts';
import { courseName, langTag } from '../format.ts';

export type Course = { id: string; packs: Pack[] };

/** 이 판에서 할 수 있는 과정은 대화뿐이다. 읽기 묶음은 저장만 되고 여기에 나오지 않는다 */
export function coursesIn(packs: Pack[]): Course[] {
  const out = new Map<string, Pack[]>();
  for (const pack of [...packs].sort((a, b) => a.level - b.level || (a.order ?? 0) - (b.order ?? 0))) {
    if (pack.kind !== 'dialogue' || pack.heldOut || pack.draft) continue;
    out.set(courseOf(pack), [...(out.get(courseOf(pack)) ?? []), pack]);
  }
  return [...out].map(([id, list]) => ({ id, packs: list }));
}

export function CourseList({ all, chosen, onChange }: { all: Course[]; chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <div className="courses" role="group" aria-label="과정">
      {all.map(({ id, packs }) => (
        <SelectableCard key={id} label={courseName(id)} isSelected={chosen.includes(id)} onChange={(on) => onChange(on ? [...chosen, id] : chosen.filter((c) => c !== id))} padding={3}>
          <span className="course">
            <b>{courseName(id)}</b><span>대화 {packs.length}편</span>
            <span className="course-titles" lang={langTag(packs[0]!.lang)} data-learn>{packs.slice(0, 4).map((p) => <span key={p.id}>{p.title}</span>)}</span>
          </span>
        </SelectableCard>
      ))}
    </div>
  );
}
