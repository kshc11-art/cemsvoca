// 고친 것의 목록: 원본이 바뀐 것이 먼저, 그다음 최근 것부터. 하나씩 버리거나, 새 자료와 내 것 가운데 하나를 남긴다.
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { FixRow, Snapshot } from '../../engine/index.ts';
import { readSplit, studyDay } from '../../engine/index.ts';
import { valueName } from '../attrs.ts';
import { cellName } from '../cells.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { sentenceAt } from '../fix.ts';
import { dateText, langTag } from '../format.ts';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';

const FIELD: Partial<Record<FixRow['field'], string>> = { ko: '뜻', read: '읽기', tw: '대만에서 쓰지 않는 말', 'ex.text': '문장', 'ex.ko': '번역', 'ex.read': '문장의 읽기', 'ex.removed': '제외한 문장', pos: '품사', tags: '태그', removed: '지운 단어' };
const keyOf = (r: FixRow) => `${r.ref ?? r.id} ${r.field}`;
/** 자료에서 없어진 말은 이름을 찾을 곳이 없어 ID에서 읽는다(en:ladder:uw1). 대화의 줄은 이름이 없다 */
const nameOf = (r: FixRow) => r.lemma || (/^(en|zh|zh-TW):/.test(r.id) ? r.id.split(':')[1]! : '');
/** 이 화면에서 버리거나 새 자료로 바꾼 것. 나갈 때까지 보이고 되돌릴 수 있다 */
type Gone = { row: FixRow; how: '버림' | '새 자료로 바꿈' | '되살림' };

export function Fixes({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [rows, setRows] = useState<FixRow[] | null>(null);
  const [gone, setGone] = useState<ReadonlyMap<string, Gone>>(new Map());
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => {
    let here = true;
    app.fixes().then((list) => {
      if (!here) return;
      setRows(list);
      // 처음의 차례를 지켜 눌러도 줄이 자리를 옮기지 않는다
      setOrder((old) => (old.length ? old : [...list].sort((a, b) => Number(b.changed ?? false) - Number(a.changed ?? false) || b.at - a.at).map(keyOf)));
    }, () => {});
    return () => { here = false; };
  }, [app, snapshot.marks, snapshot.flags]);
  const byKey = new Map([...[...gone.values()].map(({ row }) => [keyOf(row), row] as const), ...(rows ?? []).map((r) => [keyOf(r), r] as const)]);
  const list = [...new Set([...order, ...byKey.keys()])].flatMap((k) => byKey.get(k) ?? []);
  const have = new Set((rows ?? []).map(keyOf));

  const drop = (row: FixRow, how: Gone['how']) => { setGone(new Map(gone).set(keyOf(row), { row, how })); app.dropFix(row); };
  return (
    <Frame step="fixes" className="frame-settings" top={<TopBar leave={{ label: '설정으로', icon: 'back', onPress: onClose }}><Title className="step-title">고친 것</Title></TopBar>}>
      {rows && !list.length && <div className="empty"><h2>고친 것 없음</h2></div>}
      <ul className="fixes">
        {list.map((row) => {
          const past = have.has(keyOf(row)) ? undefined : gone.get(keyOf(row));
          const tag = past ? past.how : row.changed ? '원본이 바뀜' : row.gone ? '자료에 없음' : null;
          return (
            <li key={keyOf(row)} data-past={past !== undefined || undefined}>
              <p className="fixes-head">
                <span>{nameOf(row) && <><b lang={langTag(row.lang)} data-learn>{nameOf(row)}</b> </>}{FIELD[row.field] ?? cellName(row.field, snapshot.uploads ?? []) ?? row.field}</span>
                <span className="fixes-tag" data-changed={(!past && row.changed) || undefined} role="status">{tag ?? dateText(studyDay({ ...clock(), ms: row.at }))}</span>
              </p>
              <Change row={row} snapshot={snapshot} />
              {row.of && row.field !== 'ex.text' && row.field !== 'ex.removed' && <p className="note" lang={langTag(row.lang)} data-learn>{row.of}</p>}
              <div className="fixes-acts">
                {past ? (row.field !== 'ex.removed' && <Button label="되돌리기" variant="secondary" size="sm" onClick={() => app.redoFix(row)} />)
                  : row.changed ? (
                    <>
                      <Button label="내 것 그대로" variant="secondary" size="sm" onClick={() => app.redoFix(row)} />
                      <Button label="새 자료로" variant="secondary" size="sm" onClick={() => drop(row, '새 자료로 바꿈')} />
                    </>
                  ) : row.field === 'removed' ? <Button label="되살리기" variant="secondary" size="sm" onClick={() => drop(row, '되살림')} /> : <Button label={row.field === 'ex.removed' ? '다시 쓰기' : '버리기'} variant="secondary" size="sm" onClick={() => drop(row, '버림')} />}
              </div>
            </li>
          );
        })}
      </ul>
    </Frame>
  );
}

/** 자료의 값 → 고친 값. 문장의 읽기는 바뀐 단어만 */
function Change({ row, snapshot }: { row: FixRow; snapshot: Snapshot }) {
  if (row.field === 'tw' || row.field === 'removed') return null;
  if (row.field === 'ex.removed') return <p className="fix-change" lang={langTag(row.lang)} data-learn>{row.old}</p>;
  let [old, now] = [row.old, row.now];
  if (row.field === 'ex.read') {
    const [was, is] = [readSplit(row.old), readSplit(row.now)];
    const seg = row.ref === undefined ? undefined : sentenceAt(snapshot, row.ref)?.seg;
    const at = is.flatMap((r, i) => (r === was[i] ? [] : [i]));
    [old, now] = [at.map((i) => `${seg?.[i] ?? ''} ${was[i] ?? ''}`.trim()).join(', '), at.map((i) => is[i]).join(', ')];
  }
  const attr = row.field.startsWith('a.') ? row.field.slice(2) : null;
  if (attr) [old, now] = [old && valueName(attr, old), valueName(attr, now)];
  const lang = row.field === 'ex.text' ? langTag(row.lang) : undefined;
  return <p className="fix-change"><span lang={lang} data-learn>{old || '없음'}</span> <span aria-hidden="true">→</span><span className="vh">다음으로 고침</span> <b lang={lang} data-learn>{now}</b></p>;
}
