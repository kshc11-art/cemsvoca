// 설치된 묶음이 있는 과정의 목록. 첫 실행과 설정이 함께 쓴다.
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import type { Pack } from '../../engine/index.ts';
import { courseOf } from '../../engine/index.ts';
import { READING } from '../app.ts';
import { courseName, langTag } from '../format.ts';

export type Course = { id: string; packs: Pack[] };

/** 켤 수 있는 과정: 묶음이 있는 대화와, 넣은 글이 없어도 켤 수 있는 영어 읽기 */
export function coursesIn(packs: Pack[]): Course[] {
  const out = new Map<string, Pack[]>();
  for (const pack of [...packs].sort((a, b) => a.level - b.level || (a.order ?? 0) - (b.order ?? 0))) {
    if (pack.kind !== 'dialogue' || pack.heldOut || pack.draft) continue;
    out.set(courseOf(pack), [...(out.get(courseOf(pack)) ?? []), pack]);
  }
  const texts = packs.filter((p) => courseOf(p) === READING && p.source.type === 'pasted');
  return [...[...out].map(([id, list]) => ({ id, packs: list })), { id: READING, packs: texts }];
}

/** 과정에 든 것의 수 */
export const courseSize = ({ id, packs }: Course): string => (id === READING ? (packs.length ? `넣은 글 ${packs.length}편` : '내가 넣은 글') : `대화 ${packs.length}편`);

export function CourseList({ all, chosen, onChange }: { all: Course[]; chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <div className="courses" role="group" aria-label="과정">
      {all.map(({ id, packs }) => (
        <SelectableCard key={id} label={courseName(id)} isSelected={chosen.includes(id)} onChange={(on) => onChange(on ? [...chosen, id] : chosen.filter((c) => c !== id))} padding={3}>
          <span className="course">
            <b>{courseName(id)}</b><span>{courseSize({ id, packs })}</span>
            {packs[0] && <span className="course-titles" lang={langTag(packs[0].lang)} data-learn>{packs.slice(0, 4).map((p) => <span key={p.id}>{p.title}</span>)}</span>}
          </span>
        </SelectableCard>
      ))}
    </div>
  );
}
