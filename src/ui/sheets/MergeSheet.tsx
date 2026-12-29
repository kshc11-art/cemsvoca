// 같은 단어 합치기: 글자가 같은 말을 나란히 놓고 남길 것 하나를 정한다. 문장, 태그, 메모는 저절로 따라가고, 뜻은 가져갈 것만 켠다.
// 읽기가 다른 말(長 cháng / zhǎng)은 다른 단어일 수 있어 꺼진 채 나온다. 규칙은 엔진(edits.ts)에 있고, 합친 것은 남은 말의 자세히에서 푼다.
import { type ReactNode, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useAnnounce } from '@astryxdesign/core/hooks';
import type { Changes, Clock, DupGroup, Row, Snapshot } from '../../engine/index.ts';
import { duplicates, fixItem, idsOf, mergeWords } from '../../engine/index.ts';
import { todayIn, useApp, useAppState } from '../app.ts';
import { chain, NO_CHANGES } from '../changes.ts';
import { sentencesOf } from '../fix.ts';
import { dayText, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Sheet } from './Sheet.tsx';

/** 낱말 파일, 사전, 직접 만든 말. 대화의 말은 남기기만 한다 */
const isLoose = (s: Snapshot, r: Row) => s.items.some((it) => it.id === r.item.id);
const readOf = (r: Row) => (r.item.read ?? '').replace(/[\s'’]/g, '').toLowerCase();
const meansOf = (ko: string) => ko.split(/[,;]/).map((t) => t.trim()).filter(Boolean);

/** 하나로 합치는 변경: 남은 말에 켠 뜻을 더한다 */
function mergeAll(s: Snapshot, into: string, from: string[], ko: string, c: Clock): Changes {
  return chain(s, [...from.map((id) => (x: Snapshot) => { const ch = mergeWords(x, id, into, c); return 'refused' in ch ? NO_CHANGES : ch; }), (x) => fixItem(x, into, { ko }, c)]);
}

export function MergeSheet({ groups, isOpen, onClose }: { groups: DupGroup[]; isOpen: boolean; onClose: () => void }) {
  // 여는 순간의 모둠을 차례로 본다: 하나를 합쳐도 뒤의 차례가 바뀌지 않는다
  const [opening, setOpening] = useState<{ n: number; list: DupGroup[] }>({ n: 0, list: groups });
  const [was, setWas] = useState(isOpen);
  const [at, setAt] = useState(0);
  if (was !== isOpen) { setWas(isOpen); if (isOpen) { setOpening({ n: opening.n + 1, list: groups }); setAt(0); } }
  const group = opening.list[at];
  if (!group) return null;
  const next = () => (at + 1 < opening.list.length ? setAt(at + 1) : onClose());
  return <One key={`${opening.n}:${group.key}`} group={group} count={opening.list.length > 1 ? [at + 1, opening.list.length] : null} isOpen={isOpen} onNext={next} onClose={onClose} />;
}

function One({ group, count, isOpen, onNext, onClose }: { group: DupGroup; count: [number, number] | null; isOpen: boolean; onNext: () => void; onClose: () => void }) {
  const app = useApp();
  const announce = useAnnounce();
  const { snapshot, now } = useAppState();
  const [s] = useState(snapshot);
  const today = todayIn(s, now);
  const { rows } = group;
  const tag = langTag(group.lang);
  /** 대화의 말이 있으면 그것이 남는다 */
  const isFixed = rows.some((r) => !isLoose(s, r));
  const [into, setInto] = useState(() => [...rows].sort((a, b) => Number(isLoose(s, a)) - Number(isLoose(s, b)) || (b.reps ?? 0) - (a.reps ?? 0))[0]!.item.id);
  const kept = rows.find((r) => r.item.id === into)!;
  const canGo = (r: Row) => r !== kept && isLoose(s, r);
  /** 켜고 끈 것. 누르지 않은 말은 읽기가 같을 때만 합친다 */
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const isGoing = (r: Row) => canGo(r) && (picked[r.item.id] ?? readOf(r) === readOf(kept));
  const going = rows.filter(isGoing);
  const base = meansOf(kept.item.ko);
  const more = [...new Set(going.flatMap((r) => meansOf(r.item.ko)))].filter((m) => !base.includes(m));
  const [offs, setOffs] = useState<ReadonlySet<string>>(new Set());
  const ko = more.some((m) => !offs.has(m)) ? [...base, ...more.filter((m) => !offs.has(m))].join(', ') : kept.item.ko;
  const lines = [kept, ...going].reduce((n, r) => n + sentencesOf(s, r.item).length, 0);
  /** 기억은 더 많이 복습한 쪽의 것이 남는다 */
  const strong = [kept, ...going].reduce((a, b) => ((b.reps ?? 0) > (a.reps ?? 0) ? b : a));
  const merge = () => { if (!app.outside((x, c) => mergeAll(x, into, going.map((r) => r.item.id), ko, c))) return; announce('합침'); onNext(); };
  const from = (r: Row) => (r.item.by === 'user' ? '직접 넣음' : isLoose(s, r) ? '단어 자료' : '대화·글');
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="같은 단어 합치기" height="tall"
      head={<h2 className="item-word"><span lang={tag} data-learn>{kept.item.lemma}</span></h2>}
      headEnd={count && <span className="count num">{count[0]} / {count[1]}</span>}
      foot={
        <div className="foot-stack">
          <Button label={going.length ? `${going.length + 1}개를 하나로` : '합칠 것 없음'} size="lg" variant="primary" width="100%" isDisabled={!going.length} onClick={merge} />
          {count && <Button label="다음 단어" size="md" variant="ghost" width="100%" onClick={onNext} />}
        </div>
      }
    >
      <div className="merge">
        <h3 className="ed-name">남길 것</h3>
        <ul className="merge-cards" data-many={rows.length > 2 || undefined}>
          {rows.map((r) => {
            const isKept = r === kept;
            const isOther = readOf(r) !== readOf(kept);
            return (
              <li key={r.item.id} data-kept={isKept || undefined} data-off={(!isKept && !isGoing(r)) || undefined}>
                <button type="button" className="merge-card" aria-pressed={isKept} disabled={isFixed && isLoose(s, r)} onClick={() => setInto(r.item.id)}>
                  <small>{from(r)}</small>
                  {r.item.read && <span className="merge-read" data-other={isOther || undefined} data-learn>{r.item.read}</span>}
                  <b data-learn>{r.item.ko}</b>
                  <span className="merge-facts">
                    <span>복습 <span className="num">{r.reps ?? 0}</span></span>
                    {r.nextDay !== undefined && <span>다음 {dayText(r.nextDay, today)}</span>}
                    <span>문장 <span className="num">{sentencesOf(s, r.item).length}</span></span>
                  </span>
                </button>
                {isKept ? <span className="merge-state"><Icon name="check" size={16} />남김</span> : canGo(r) ? (
                  <button type="button" className="merge-state" aria-pressed={isGoing(r)} onClick={() => setPicked({ ...picked, [r.item.id]: !isGoing(r) })}>{isGoing(r) ? <><Icon name="merge" size={16} />합침</> : isOther ? '읽기 다름' : '제외'}</button>
                ) : <span className="merge-state">대화의 말</span>}
              </li>
            );
          })}
        </ul>
        {more.length > 0 && (
          <>
            <h3 className="ed-name">함께 가져갈 뜻</h3>
            <div className="group-chips">{more.map((m) => <button key={m} type="button" className="chip" aria-pressed={!offs.has(m)} onClick={() => { const set = new Set(offs); if (!set.delete(m)) set.add(m); setOffs(set); }} data-learn>{m}</button>)}</div>
          </>
        )}
        <p className="merge-end"><b data-learn>{ko}</b><span className="note">문장 {lines}{strong.nextDay !== undefined && ` · 다음 ${dayText(strong.nextDay, today)}`}</span></p>
      </div>
    </Sheet>
  );
}

/** 자세히에서: 같은 단어가 있을 때만 그 줄과 시트 */
export function SameWord({ itemId, children }: { itemId: string; children: (open: () => void, n: number) => ReactNode }) {
  const { snapshot, recent, now } = useAppState();
  const [isOpen, setOpen] = useState(false);
  const group = useMemo(() => duplicates(snapshot, recent, now).find((g) => g.rows.some((r) => idsOf(snapshot, itemId).includes(r.item.id))), [snapshot, recent, now, itemId]);
  const [kept, setKept] = useState(group);
  if (group && group !== kept) setKept(group);
  if (!kept) return null;
  return <>{group && children(() => setOpen(true), group.rows.length)}<MergeSheet groups={[kept]} isOpen={isOpen} onClose={() => setOpen(false)} /></>;
}
