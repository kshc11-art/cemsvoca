// 표현 자세히: 뜻, 다음 기한과 기억 곡선, 쓰인 문장, 메모, 복습에 넣고 빼기.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { Card, Dir, Item, LogEntry, Sentence, Snapshot, Status } from '../../engine/index.ts';
import { addToReview, holdItem, lineSentence, markItem, memoryOf, resumeItem, statusOf } from '../../engine/index.ts';
import { todayIn, useApp, useAppState } from '../app.ts';
import { dateText, DIR, langName, langTag, posName, STATUS } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Curve, Intervals } from '../parts/Curve.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { Sheet } from './Sheet.tsx';

const NOTE_MAX = 200;

export function ItemSheet({ itemId, dir, onClose }: { itemId: string | null; dir?: Dir; onClose: () => void }) {
  const { snapshot } = useAppState();
  // 닫히는 동안에도 내용이 남아 있게 마지막 것을 둔다.
  const [kept, setKept] = useState(itemId);
  if (itemId && itemId !== kept) setKept(itemId);
  const found = useMemo(() => (kept ? find(snapshot, kept) : null), [snapshot, kept]);
  if (!found) return null;
  return <Body key={kept} {...found} isOpen={itemId !== null} dir={dir} snapshot={snapshot} onClose={onClose} />;
}

type Found = { item: Item; lang: string; packs: { id: string; title: string }[] };

function find(s: Snapshot, itemId: string): Found | null {
  const packs = s.packs.filter((p) => p.items.some((it) => it.id === itemId));
  const item = packs[0]?.items.find((it) => it.id === itemId) ?? s.items.find((it) => it.id === itemId);
  const started = packs.filter((p) => s.progress.some((x) => x.packId === p.id && x.status !== 'new'));
  return item ? { item, lang: packs[0]?.lang ?? 'zh-TW', packs: (started.length ? started : packs).map(({ id, title }) => ({ id, title })) } : null;
}

/** 카드가 없는 항목의 문장: 시작한 묶음의 줄과 바꾼 문장. 엔진의 memoryOf는 카드가 있을 때만 준다 */
function sentencesOf(s: Snapshot, itemId: string): Sentence[] {
  const started = s.packs.filter((p) => s.progress.some((x) => x.packId === p.id && x.status !== 'new'));
  return started.flatMap((p) => p.lines.filter((l) => l.spans.some((sp) => sp.item === itemId)).map((l) => lineSentence(p, l)));
}

function Body({ item, lang, packs, isOpen, dir, snapshot, onClose }: Found & { isOpen: boolean; dir?: Dir; snapshot: Snapshot; onClose: () => void }) {
  const app = useApp();
  const { now } = useAppState();
  const today = todayIn(snapshot, now);
  const cards = snapshot.cards.filter((c) => c.itemId === item.id);
  const mark = snapshot.marks.find((m) => m.itemId === item.id);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [side, setSide] = useState<Dir | undefined>(dir && cards.some((c) => c.dir === dir) ? dir : soonest(cards)?.dir);
  const [note, setNote] = useState(mark?.note ?? '');
  const [isAdded, setAdded] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    let here = true;
    app.itemLog(item.id).then((list) => { if (here) setLog(list); }, () => {});
    return () => { here = false; };
  }, [app, item.id, isOpen, snapshot.cards]);

  const memory = useMemo(() => memoryOf(item.id, snapshot, log, now, side), [item.id, snapshot, log, now, side]);
  const saveNote = () => { if (note.trim() !== (mark?.note ?? '')) app.outside((s, c) => markItem(s, item.id, { note }, c)); };
  const close = () => {
    saveNote();
    sound.stop();
    onClose();
  };

  const dirs = cards.map((c) => ({ dir: c.dir, status: statusOf(c, today), day: memory?.dirs.find((d) => d.dir === c.dir)?.dueDay }));
  const shown = dirs.find((d) => d.dir === side) ?? dirs[0];
  const held = cards.filter((c) => c.status === 'suspended');
  const hasActive = cards.some((c) => c.status !== 'suspended');
  const sentences = memory?.sentences.length ? memory.sentences : sentencesOf(snapshot, item.id);
  const alwaysRight = (memory?.reviews ?? []).every((r) => r.grade !== 1);

  return (
    <Sheet
      isOpen={isOpen} onClose={close} label={`${item.lemma} 자세히`} height="tall"
      head={<h2 className="item-word" data-learn><span lang={langTag(lang)}>{item.lemma}</span> <span className="item-read">{item.read}</span></h2>}
      headEnd={
        <IconButton
          label="북마크" aria-pressed={mark?.star === true} variant="ghost" size="sm" icon={<Icon name="star" filled={mark?.star === true} />}
          onClick={() => app.outside((s, c) => markItem(s, item.id, { star: !mark?.star }, c))}
        />
      }
    >
      <p className="item-ko" data-learn>{item.ko}</p>
      <p className="item-from">{posName(item)}{packs.map((p) => <span key={p.id} lang={langTag(lang)} data-learn> · {p.title}</span>)}</p>
      {item.note && <p className="item-note" data-learn>{item.note}</p>}

      <h3 className="item-when">{headline(shown?.status ?? 'none', shown?.day, today)}</h3>
      {held.length > 0 && (
        <div className="item-held">
          <p className="note">{held.some((c) => c.heldBy === 'misses') ? '자주 틀려 보류' : '직접 뺌'}</p>
          <Button label="다시 복습" variant="secondary" size="sm" onClick={() => app.outside((s, c) => resumeItem(s, item.id, c))} />
        </div>
      )}
      {memory && memory.curve.length > 0 && shown?.status !== 'held' && <p className="note">{(memory.dueDay ?? 0) >= today ? '기억 확률 90% 지점' : '기한 지남'}</p>}
      {memory && memory.curve.length > 0 ? <Curve memory={memory} today={today} /> : <p className="note">{hasActive ? '첫 복습 후 기억 곡선 표시' : ''}</p>}

      {dirs.length > 1 && (
        <ul className="item-dirs">
          {dirs.map((d) => (
            <li key={d.dir}>
              <button type="button" aria-pressed={d.dir === shown?.dir} onClick={() => setSide(d.dir)}>
                {DIR[d.dir]}<i className="dots" aria-hidden="true" /><b data-status={d.status}>{d.day === undefined ? STATUS[d.status] : d.day <= today ? '오늘' : dateText(d.day)}</b>
              </button>
            </li>
          ))}
        </ul>
      )}
      {memory && memory.intervals.length > 0 && (
        <section className="item-part">
          <h3>{alwaysRight ? '알았음 연속 시 간격' : '복습 간격'}</h3>
          <Intervals memory={memory} />
        </section>
      )}

      {sentences.length > 0 && (
        <section className="item-part">
          <h3>쓰인 문장</h3>
          <ul className="uses">{sentences.map((s) => <Use key={s.ref} sentence={s} from={packs.find((p) => s.ref.startsWith(`${p.id}/`))?.title ?? null} />)}</ul>
        </section>
      )}

      <section className="item-part">
        <TextArea label="메모" value={note} onChange={(v) => setNote([...v].slice(0, NOTE_MAX).join(''))} onBlur={saveNote} rows={2} width="100%" />
      </section>

      <div className="item-acts">
        {!cards.length && <Button label="복습에 넣기" variant="secondary" size="lg" width="100%" onClick={() => { app.outside((s, c) => addToReview(s, [item.id], c)); setAdded(true); }} />}
        {isAdded && cards.some((c) => c.status === 'candidate') && <p className="note" role="status">내일부터 복습</p>}
        {hasActive && <Button label="복습에서 빼기" variant="ghost" size="lg" width="100%" onClick={() => app.outside((s, c) => holdItem(s, item.id, c))} />}
      </div>
    </Sheet>
  );
}

const nextOf = (c: Card) => Math.min(c.dueDay ?? Infinity, c.checkDay ?? Infinity);
/** 먼저 물을 카드의 곡선을 먼저 보인다 */
const soonest = (cards: Card[]) => [...cards].sort((a, b) => nextOf(a) - nextOf(b))[0];

function headline(status: Status, day: number | undefined, today: number): string {
  if (status === 'none') return '복습 밖';
  if (status === 'held') return '보류';
  if (status === 'waiting') return '복습 대기';
  return day === undefined || day <= today ? '오늘 다시 확인' : `${dateText(day)} 다시 확인`;
}

function Use({ sentence, from }: { sentence: Sentence; from: string | null }) {
  const key = `use:${sentence.ref}`;
  const now = useSound(key);
  const trouble = soundTrouble(now, langName(sentence.lang));
  return (
    <li>
      <div>
        <p className="use-text" lang={langTag(sentence.lang)} data-learn>{sentence.text}</p>
        <p className="use-ko" data-learn>{sentence.ko}</p>
        <p className="use-from">{from ? <span lang={langTag(sentence.lang)} data-learn>{from}</span> : '바꾼 문장'}{trouble && ` · ${trouble}`}</p>
      </div>
      <IconButton label={now.playing ? '멈춤' : '문장 듣기'} icon={<Icon name={now.playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(key, sentence.text, sentence.lang)} />
    </li>
  );
}
