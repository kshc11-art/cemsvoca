// 다른 것 하기: [오늘 시작]으로 온 대화나 글의 첫 화면에서 다른 부분으로 간다. 하던 것은 그 자리에 남아 다음에 잇는다.
import { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { DayState, HomeRow, PartId } from '../../engine/index.ts';
import { home, othersOf } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { partName } from '../format.ts';
import { Icon } from '../icons.tsx';
import { sound } from '../sound.ts';
import { Sheet } from './Sheet.tsx';

const isText = (part: PartId | null | undefined) => part?.startsWith('text:') === true;

export function OtherButton({ day }: { day: DayState }) {
  const app = useApp();
  const { snapshot, recent, now } = useAppState();
  const [isOpen, setOpen] = useState(false);
  const { parts } = day;
  const rows = useMemo(() => (isOpen ? home(snapshot, day, recent, now).rows : []), [isOpen, snapshot, day, recent, now]);
  // 이 부분만 하려고 연 날에는 X가 홈으로 간다
  if (!parts || parts.only || !isText(parts.at)) return null;
  const go = (act: () => void) => { sound.stop(); setOpen(false); act(); };
  const list = (isOpen ? othersOf(snapshot, day, now) : []).flatMap((id) => { const row = rows.find((r): r is Exclude<HomeRow, { part: 'practice' }> => r.part !== 'practice' && r.id === id); return row ? [{ id, row }] : []; });
  return (
    <>
      <Button className="other-open" label="다른 것 하기" variant="ghost" size="sm" onClick={() => setOpen(true)} />
      <Sheet isOpen={isOpen} onClose={() => setOpen(false)} label="다른 것 하기" head={<h2>다른 것 하기</h2>} foot={<Button label="홈으로" size="lg" variant="secondary" width="100%" onClick={() => go(app.leaveDay)} />}>
        <p className="note">{parts.at === 'text:en.reading' ? '이 글은' : '이 대화는'} 다음에 이어서</p>
        <ul className="others">
          {list.map(({ id, row }) => <li key={id}><PartButton name={partName(id)} note={row.part === 'text' ? row.pack?.title : row.count ? String(row.count) : undefined} minutes={row.minutes} onPress={() => go(() => app.startPart(id))} /></li>)}
          <li><PartButton name="연습" onPress={() => go(() => { app.leaveDay(); app.openPick(); })} /></li>
        </ul>
      </Sheet>
    </>
  );
}

function PartButton({ name, note, minutes, onPress }: { name: string; note?: string; minutes?: number; onPress: () => void }) {
  return (
    <button type="button" className="part-row" onClick={onPress}>
      <span><b>{name}</b>{note && <small data-learn>{note}</small>}</span>{!!minutes && <span className="num">{minutes}분</span>}<Icon name="next" size={18} />
    </button>
  );
}
