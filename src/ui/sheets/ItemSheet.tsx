// 표현 자세히: 뜻과 쓰임, 다음 기한과 기억 곡선, 쓰인 문장, 메모, 복습에 넣고 빼기.
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { Card, Dir, Item, Lang, LibEntry, LogEntry, Sentence, Snapshot, Status, Variant } from '../../engine/index.ts';
import { addToReview, aliasId, attrsOf, fixEntry, holdItem, idsOf, libKey, markItem, memoryOf, prefsOf, promote, removeSentence, removeWord, restartWord, resumeItem, returnDay, sentenceId, tagsAt, unflag, unmergeWord } from '../../engine/index.ts';
import { clock, todayIn, useApp, useAppState } from '../app.ts';
import { partsOf } from '../attrs.ts';
import { isOut, outPhrases, sentencesOf } from '../fix.ts';
import { dateText, DIR, farText, itemLang, langName, langTag, posName, STATUS } from '../format.ts';
import { Icon, type IconName } from '../icons.tsx';
import { NO_CHANGES } from '../changes.ts';
import { keepSheet, sheetDraft } from '../memory.ts';
import { AiMark, AttrButtons, Cautions } from '../parts/Attrs.tsx';
import { Curve, Intervals } from '../parts/Curve.tsx';
import { Fact, Facts } from '../parts/Facts.tsx';
import { Put } from '../parts/Put.tsx';
import { Slow } from '../parts/Turns.tsx';
import { useAllLines, Uses } from '../parts/Uses.tsx';
import { Words } from '../parts/Words.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { addedWhen, takeEntry } from '../words.ts';
import { FixButton } from './FixSheet.tsx';
import { SameWord } from './MergeSheet.tsx';
import { Sheet } from './Sheet.tsx';
import { Tags } from './TagSheet.tsx';
import { SentenceButton } from './WordSheet.tsx';

const NOTE_MAX = 200;

/** entry: 아직 만나지 않은 자료실의 단어를 볼 때. isAsking: 새 단어의 답을 하는 중이라 복습에 넣는 것은 그 화면의 단추가 한다 */
export function ItemSheet({ itemId, entry, dir, isAsking, onClose }: { itemId: string | null; entry?: LibEntry | null; dir?: Dir; isAsking?: boolean; onClose: () => void }) {
  const { snapshot } = useAppState();
  const asked = itemId ?? entry?.id ?? null;
  // 닫히는 동안에도 내용이 남아 있게 마지막 것을 둔다.
  const [kept, setKept] = useState<{ id: string; entry?: LibEntry | null } | null>(asked ? { id: asked, entry } : null);
  if (asked && asked !== kept?.id) setKept({ id: asked, entry });
  const found = useMemo(() => (kept ? find(snapshot, kept.id) ?? (kept.entry ? unmet(snapshot, kept.entry) : null) : null), [snapshot, kept]);
  if (!found || !kept) return null;
  return <Body key={kept.id} {...found} isOpen={asked !== null} dir={dir} isAsking={isAsking} snapshot={snapshot} onClose={onClose} />;
}

type Found = { item: Item; lang: string; packs: { id: string; title: string }[]; variants: Variant[]; /** 만나지 않은 자료실의 행 */ entry?: LibEntry };

function find(s: Snapshot, itemId: string): Found | null {
  // 기본형을 고쳤거나 다른 말에 합친 말은 이어받은 말을 보인다
  const to = aliasId(s.items.find((it) => it.id === itemId));
  if (to) return find(s, to);
  const packs = s.packs.filter((p) => p.items.some((it) => it.id === itemId));
  const item = packs[0]?.items.find((it) => it.id === itemId) ?? s.items.find((it) => it.id === itemId);
  const started = packs.filter((p) => s.progress.some((x) => x.packId === p.id && x.status !== 'new'));
  return item ? { item, lang: packs[0]?.lang ?? itemLang(item), packs: (started.length ? started : packs).map(({ id, title }) => ({ id, title })), variants: s.variants.filter((v) => idsOf(s, itemId).includes(v.item)) } : null;
}

/** 아직 만나지 않은 행. 연 뒤에 고친 것도 입힌다 */
function unmet(s: Snapshot, row: LibEntry): Found {
  const entry = fixEntry(row, { mark: s.marks.find((m) => m.itemId === row.id), flags: s.flags.filter((f) => f.sentenceRef.startsWith(`v:${row.id}:`)) });
  const src = s.uploads?.find((u) => u.id === entry.upload)?.name ?? '';
  return { ...promote(entry, src), lang: entry.lang, packs: [], entry };
}

/** 같은 글자의 다른 뜻. 첫 뜻이 없고 둘째 뜻부터 있는 단어도 있다 */
function useOthers(item: Item, lang: string, isOpen: boolean): LibEntry[] {
  const app = useApp();
  const [rows, setRows] = useState<LibEntry[]>([]);
  useEffect(() => {
    if (!isOpen || item.kind === 'pattern') return;
    let here = true;
    app.library.lookup(lang as LibEntry['lang'], [libKey(lang as LibEntry['lang'], item.lemma)]).then((list) => { if (here) setRows(list); }, () => {});
    return () => { here = false; };
  }, [app, item, lang, isOpen]);
  return rows.filter((r) => r.id !== item.id && r.ko !== item.ko);
}

/** 쓰임 줄에 들지 않는 짧은 풀이 */
const EXTRA: [key: string, name: string][] = [['koAlt', '다른 번역'], ['koSuggest', '사전의 뜻'], ['simp', '간체'], ['readCN', '중국 발음'], ['separable', '목적어 끼우기'], ['origin', '유래']];
const extrasOf = ({ extra = {} }: Item): [name: string, value: string][] => EXTRA.flatMap(([key, name]): [string, string][] => (extra[key] ? [[name, extra[key]]] : []));

function Body({ item, lang, packs, variants, entry, isOpen, dir, isAsking, snapshot, onClose }: Found & { isOpen: boolean; dir?: Dir; isAsking?: boolean; snapshot: Snapshot; onClose: () => void }) {
  const app = useApp();
  const { now } = useAppState();
  const today = todayIn(snapshot, now);
  const cards = snapshot.cards.filter((c) => c.itemId === item.id);
  const mark = snapshot.marks.find((m) => m.itemId === item.id);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [side, setSide] = useState<Dir | undefined>(dir && cards.some((c) => c.dir === dir) ? dir : soonest(cards)?.dir);
  /** 저장하지 못한 메모는 이 기기에 남아 있다가 다시 열 때 나온다 */
  const noteKey = `note:${item.id}`;
  const [note, setNote] = useState(() => sheetDraft<string>(noteKey) ?? mark?.note ?? '');
  const [isAdded, setAdded] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    let here = true;
    app.itemLog(item.id).then((list) => { if (here) setLog(list); }, () => {});
    return () => { here = false; };
  }, [app, item.id, isOpen, snapshot.cards]);

  const memory = useMemo(() => memoryOf(item.id, snapshot, log, now, side), [item.id, snapshot, log, now, side]);
  const isSaving = useRef(false);
  const saveNote = () => {
    // 화면의 기록은 저장보다 먼저 바뀐다: 저장하는 중에는 같아 보여도 잊지 않는다
    if (isSaving.current) return;
    if (note.trim() === (mark?.note ?? '')) return keepSheet(noteKey, null);
    keepSheet(noteKey, note);
    const saving = app.outside((s, c) => markItem(s, item.id, { note }, c));
    isSaving.current = saving !== null;
    void saving?.then((isSaved) => { isSaving.current = false; if (isSaved) keepSheet(noteKey, null); });
  };
  const close = () => {
    saveNote();
    sound.stop();
    onClose();
  };

  // 상태는 엔진이 오늘의 눈으로 본 것이다. 쉬던 표현이 돌아올 날이면 저장된 카드가 보류여도 오늘 기한이다.
  const dirs = memory?.dirs ?? [];
  const shown = dirs.find((d) => d.dir === side) ?? dirs[0];
  const held = cards.filter((c) => dirs.some((d) => d.dir === c.dir && d.status === 'held'));
  const hasActive = dirs.some((d) => d.status !== 'held' && d.status !== 'empty');
  const all = sentencesOf(snapshot, item, entry);
  const outs = new Set(all.flatMap((s) => (isOut(snapshot, s.ref) ? [s.ref] : [])));
  const sentences = memory?.sentences.length ? memory.sentences : all.filter((s) => !outs.has(s.ref));
  const excluded = [...all.filter((s) => outs.has(s.ref)).map(({ ref, text, ko }) => ({ ref, text, ko })), ...outPhrases(snapshot, item).map((x) => ({ ...x, ko: '' }))];
  const back = held.flatMap((c) => returnDay(c, today) ?? [])[0];
  const others = useOthers(item, lang, isOpen);
  const extras = extrasOf(item);
  const uses = useAllLines(item, lang as Lang);
  const parts = partsOf(attrsOf(item, mark), snapshot.uploads ?? []);
  const alwaysRight = (memory?.reviews ?? []).every((r) => r.grade !== 1);

  return (
    <Sheet
      isOpen={isOpen} onClose={close} label={`${item.lemma} 자세히`} height="tall"
      head={<h2 className="item-word" data-learn><span lang={langTag(lang)}>{item.lemma}</span> <span className="item-read">{item.read}</span></h2>}
      headEnd={!entry &&
        <IconButton
          label="북마크" aria-pressed={mark?.star === true} variant="ghost" size="sm" icon={<Icon name="star" filled={mark?.star === true} />}
          onClick={() => app.outside((s, c) => markItem(s, item.id, { star: !mark?.star }, c))}
        />
      }
    >
      <div className="item-mean"><p className="item-ko" data-learn>{item.ko}</p><FixButton target={{ itemIds: [item.id], entry }} /></div>
      <p className="item-from">{posName(item)}{packs.map((p) => <span key={p.id} lang={langTag(lang)} data-learn> · {p.title}</span>)}</p>
      <Cautions item={item} />
      {item.note && <p className="item-note" data-learn>{item.note}</p>}
      <Uses lines={uses} of={{ word: item.lemma, ko: item.ko, lang: lang as Lang }} isAll />
      {extras.length > 0 && <div className="item-extra"><Facts>{extras.map(([name, value]) => <Fact key={name} name={name} value={<span lang={name === '간체' ? 'zh-Hans' : langTag(lang)} data-learn>{value}</span>} />)}</Facts></div>}
      <AttrButtons parts={parts} />
      {!entry && (prefsOf(snapshot.settings).show.tags || tagsAt(snapshot, item.id).length > 0) && <Tags itemId={item.id} />}

      {!entry && <h3 className="item-when">{headline(shown?.status ?? 'none', shown?.dueDay, today)}</h3>}
      {held.length > 0 && (
        <div className="item-held">
          <p className="note">{held.some((c) => c.heldBy === 'misses') ? `자주 틀려 보류${back === undefined ? '' : ` · ${dateText(back)} 다시`}` : '직접 뺌'}</p>
          <Button label="다시 복습" variant="secondary" size="sm" onClick={() => app.outside((s, c) => resumeItem(s, item.id, c))} />
        </div>
      )}
      {memory && memory.curve.length > 0 && hasActive && shown?.status !== 'held' && <p className="note">{(memory.dueDay ?? 0) >= today ? '기억 확률 90% 지점' : '기한 지남'}</p>}
      {memory && memory.curve.length > 0 ? <Curve memory={memory} today={today} /> : <p className="note">{hasActive ? '첫 복습 후 기억 곡선 표시' : ''}</p>}

      {dirs.length > 1 && (
        <ul className="item-dirs">
          {dirs.map((d) => (
            <li key={d.dir}>
              <button type="button" aria-pressed={d.dir === shown?.dir} onClick={() => setSide(d.dir)}>
                {DIR[d.dir]}<i className="dots" aria-hidden="true" /><b data-status={d.status}>{d.dueDay === undefined ? STATUS[d.status] : d.dueDay <= today ? '오늘' : farText(d.dueDay, today)}</b>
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

      {others.length > 0 && (
        <section className="item-part">
          <h3>다른 뜻</h3>
          <ul className="item-others" data-learn>{others.map((r) => <li key={r.id}><span>{r.read && r.read !== item.read && <span className="nb-read">{r.read} </span>}{r.ko}</span><Put name={`${r.lemma} ${r.ko}`} added={addedWhen(snapshot, r.id)} onPress={() => app.outside((s, c) => takeEntry(s, r, c))} /></li>)}</ul>
        </section>
      )}
      {(sentences.length > 0 || !entry) && (
        <section className="item-part">
          <h3>{entry ? '예문' : '쓰인 문장'}</h3>
          <ul className="uses">{sentences.map((s) => <Use key={s.ref} sentence={s} from={packs.find((p) => s.ref.startsWith(`${p.id}/`))?.title ?? null} isExample={item.by === 'library'} isAi={variants.find((v) => v.id === s.ref)?.origin === 'ai'} isLast={sentences.length === 1} entry={entry} />)}</ul>
          {!entry && item.kind !== 'pattern' && <SentenceButton item={item} lang={lang} />}
        </section>
      )}
      {excluded.length > 0 && (
        <section className="item-part">
          <h3>{excluded.every((s) => s.ref.startsWith('c:')) ? '제외한 연어' : '제외한 문장'}</h3>
          <ul className="uses">{excluded.map((s) => (
            <li key={s.ref}>
              <div><p className="use-text" lang={langTag(lang)} data-learn>{s.text}</p>{s.ko && <p className="use-ko" data-learn>{s.ko}</p>}</div>
              <Button label="되돌리기" variant="secondary" size="sm" onClick={() => app.outside((snap) => unflag(snap, s.ref))} />
            </li>
          ))}</ul>
        </section>
      )}
      {!entry && (
        <section className="item-part">
          <TextArea label="메모" value={note} onChange={(v) => setNote([...v].slice(0, NOTE_MAX).join(''))} onBlur={saveNote} rows={2} width="100%" />
        </section>
      )}

      {!isAsking && <div className="item-acts">
        {!cards.length && (sentences.length > 0 || item.by !== 'library' || entry) && <Button label="복습에 넣기" variant={entry ? 'primary' : 'secondary'} size="lg" width="100%" onClick={() => { app.outside((s, c) => (entry ? takeEntry(s, entry, c) : addToReview(s, [item.id], c))); setAdded(true); }} />}
        {!cards.length && !all.length && item.by === 'library' && !entry && <p className="note">예문 없어 복습 제외</p>}
        {isAdded && cards.some((c) => c.status === 'candidate' && c.srcRef !== undefined) && <p className="note" role="status">내일부터 복습</p>}
        {hasActive && <Button label="복습에서 빼기" variant="ghost" size="lg" width="100%" onClick={() => app.outside((s, c) => holdItem(s, item.id, c))} />}
      </div>}
      <Merged s={snapshot} itemId={item.id} />
      <Acts item={item} entry={entry} sentence={sentences[0]} cards={cards} isOpen={isOpen} onErased={onClose} />
    </Sheet>
  );
}

const nextOf = (c: Card) => Math.min(c.dueDay ?? Infinity, c.checkDay ?? Infinity);
/** 먼저 물을 카드의 곡선을 먼저 보인다 */
const soonest = (cards: Card[]) => [...cards].sort((a, b) => nextOf(a) - nextOf(b))[0];

function headline(status: Status, day: number | undefined, today: number): string {
  if (status === 'none') return '복습 밖';
  if (status === 'held' || status === 'empty') return STATUS[status];
  if (status === 'waiting') return '복습 대기';
  return day === undefined || day <= today ? '오늘 다시 확인' : `${farText(day, today)} 다시 확인`;
}

function Use({ sentence, from, isExample, isAi, isLast, entry }: { sentence: Sentence; from: string | null; /** 자료실의 예문 */ isExample: boolean; isAi: boolean; isLast: boolean; entry?: LibEntry }) {
  /** 사용자가 더했거나 받은 답에서 온 문장: 원본이 없어 지울 수 있다 */
  const isOwn = sentenceId(sentence.ref).kind === 'own';
  const where = from ? <span lang={langTag(sentence.lang)} data-learn>{from}</span> : isOwn ? (isAi ? '받은 답' : '더한 문장') : !isExample && '바꾼 문장';
  const key = `use:${sentence.ref}`;
  const now = useSound(key);
  const trouble = soundTrouble(now, langName(sentence.lang));
  return (
    <li>
      <div>
        {sentence.read ? <Words sentence={sentence} size="row" /> : <p className="use-text" lang={langTag(sentence.lang)} data-learn>{sentence.text}</p>}
        {(sentence.ko || isAi) && <p className="use-ko"><span data-learn>{sentence.ko}</span>{isAi && <AiMark />}</p>}
        {(where || trouble) && <p className="use-from">{where}{trouble && ` · ${trouble}`}</p>}
      </div>
      <div className="speak" data-down>
        <IconButton label={now.playing ? '멈춤' : '문장 듣기'} icon={<Icon name={now.playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(key, sentence.text, sentence.lang)} />
        <Slow onPlay={() => sound.slow(key, sentence.text, sentence.lang)} />
        <FixButton target={{ ref: sentence.ref, itemIds: [], entry }} />
        {isOwn && <EraseButton sentence={sentence} isLast={isLast} />}
      </div>
    </li>
  );
}

/** 이 말에 합친 말들. 풀면 합치기 전으로 돌아간다 */
function Merged({ s, itemId }: { s: Snapshot; itemId: string }) {
  const app = useApp();
  const list = s.marks.filter((m) => m.merged?.into === itemId).flatMap((m) => s.items.find((it) => it.id === m.itemId && aliasId(it) === itemId) ?? []);
  if (!list.length) return null;
  return (
    <section className="item-part">
      <h3>합친 단어</h3>
      <ul className="item-others">
        {list.map((it) => (
          <li key={it.id}><span data-learn>{it.read && <span className="nb-read">{it.read} </span>}{it.ko}</span><Button label={`${it.ko} 풀기`} variant="secondary" size="sm" onClick={() => app.outside((x, c) => { const ch = unmergeWord(x, it.id, c); return 'refused' in ch ? NO_CHANGES : ch; })}>풀기</Button></li>
        ))}
      </ul>
    </section>
  );
}

/** 이 말에 할 수 있는 나머지 일 */
function Acts({ item, entry, sentence, cards, isOpen, onErased }: { item: Item; entry?: LibEntry; sentence?: Sentence; cards: Card[]; isOpen: boolean; onErased: () => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [asking, setAsking] = useState<'erase' | 'restart' | null>(null);
  const [isCopied, setCopied] = useState(false);
  const isMine = useMemo(() => Boolean(removeWord(snapshot, item.id, clock()).erased), [snapshot, item.id]);
  const text = [[item.lemma, item.read].filter(Boolean).join(' '), item.ko, ...(sentence ? ['', sentence.text, sentence.ko] : [])].filter((x) => x !== undefined).join('\n').trim();
  const reps = cards.reduce((n, k) => n + k.reps, 0);
  const row = (icon: IconName, label: ReactNode, onPress: () => void, isRed = false) => <li><button type="button" className="act" data-red={isRed || undefined} onClick={onPress}><Icon name={icon} size={20} />{label}</button></li>;
  const ask = asking === 'restart'
    ? { title: '기록 지우고 새로', description: `복습 ${reps}번의 기억 지움 · 단어와 예문은 그대로`, actionLabel: '새로', onAction: () => { app.outside((s, c) => restartWord(s, item.id, c)); } }
    : { title: `${item.lemma} 지우기`, description: isMine ? '문장과 복습도 지움' : '목록, 덱, 연습에서 숨김 · 필터의 숨긴 말에서 되살리기', actionLabel: '지우기', onAction: () => { sound.stop(); if (app.erase([item.id], item.lemma, entry)) onErased(); } };
  return (
    <ul className="acts">
      {'share' in navigator && row('share', '공유', () => { void navigator.share({ text }).catch(() => {}); })}
      {row('copy', isCopied ? '복사됨' : '복사', () => { void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {}); })}
      {!entry && isOpen && <SameWord itemId={item.id}>{(open, n) => row('merge', <>같은 단어 합치기 <span className="num">{n}</span></>, open)}</SameWord>}
      {cards.some((k) => k.s !== undefined) && row('undo', '기록 지우고 새로', () => setAsking('restart'))}
      {row('trash', '단어 지우기', () => setAsking('erase'), true)}
      <AlertDialog isOpen={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null); }} title={ask.title} description={ask.description} actionLabel={ask.actionLabel} cancelLabel="취소" onAction={() => { setAsking(null); ask.onAction(); }} />
    </ul>
  );
}

function EraseButton({ sentence, isLast }: { sentence: Sentence; isLast: boolean }) {
  const app = useApp();
  const [isAsking, setAsking] = useState(false);
  return (
    <>
      <Button className="fix-open erase" label="지우기" variant="ghost" size="sm" onClick={() => setAsking(true)} />
      <AlertDialog
        isOpen={isAsking} onOpenChange={(open) => { setAsking(open); }} title="문장 지우기" description={isLast ? '남는 문장 없음 · 복습 대기' : '되돌리기 없음'} actionLabel="지우기" cancelLabel="취소"
        onAction={() => { setAsking(false); sound.stop(); app.outside((s, c) => removeSentence(s, sentence.ref, c)); }}
      />
    </>
  );
}
