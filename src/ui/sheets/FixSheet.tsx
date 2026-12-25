// 고치기: 보고 있는 문장과 그 표현의 틀린 곳을 그 자리에서 고친다. 병음은 단어를 누르고 성조 단추를 누른다. 저장하면 닫히고 하던 화면이 고친 값으로 바뀐다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { Switch } from '@astryxdesign/core/Switch';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Item, LibEntry, Mark, Snapshot } from '../../engine/index.ts';
import { attrsOf, libKey } from '../../engine/index.ts';
import { plainOf, retyped, syllables, withTone, type Tone } from '../../lang/pinyin.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { fixChanges, itemIn, itemsOf, placesOf, sentenceAt, withItemRead, withPiece, type Draft, type FixSentence } from '../fix.ts';
import { langTag } from '../format.ts';
import { NO_CHANGES } from '../changes.ts';
import { Icon } from '../icons.tsx';
import { piecesOf, type Mark as WordMark } from '../parts/pieces.ts';
import { Words } from '../parts/Words.tsx';
import { Sheet } from './Sheet.tsx';

/** ref: 고칠 문장. itemIds: 처음부터 보일 표현. entry: 아직 만나지 않은 자료실의 단어 */
export type FixTarget = { ref?: string; itemIds: string[]; entry?: LibEntry };

/** 고칠 것이 하나라도 있는지. 붙여 넣은 글의 문장은 고치지 않는다 */
export function canFix(s: Snapshot, { ref, itemIds, entry }: FixTarget): boolean {
  if (entry || (ref !== undefined && sentenceAt(s, ref))) return true;
  const items = itemsOf(s);
  return itemIds.some((id) => items.has(id));
}

/** 문장 곁의 [고치기]와 그 시트 */
export function FixButton({ target }: { target: FixTarget }) {
  const { snapshot } = useAppState();
  const [isOpen, setOpen] = useState(false);
  if (!isOpen && !canFix(snapshot, target)) return null;
  return (
    <>
      <Button className="fix-open" label="고치기" variant="ghost" size="sm" onClick={() => setOpen(true)} />
      <FixSheet target={isOpen ? target : null} onClose={() => setOpen(false)} />
    </>
  );
}

const CLOSED_MS = 500;

export function FixSheet({ target, onClose }: { target: FixTarget | null; onClose: () => void }) {
  // 닫히는 동안에는 내용이 남아 있고, 닫힌 뒤에 치운다. 열 때마다 새로 시작한다.
  const [kept, setKept] = useState<{ target: FixTarget; n: number } | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  const isOpen = target !== null;
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (target) setKept({ target, n: (kept?.n ?? 0) + 1 });
  }
  useEffect(() => {
    if (isOpen) return;
    const timer = setTimeout(setKept, CLOSED_MS, null);
    return () => clearTimeout(timer);
  }, [isOpen]);
  if (!kept) return null;
  return <Form key={kept.n} target={kept.target} isOpen={isOpen} onClose={onClose} />;
}

type Word = Pick<Item, 'id' | 'lemma' | 'read' | 'ko' | 'extra'>;
/** 시트를 여는 순간의 값으로 고친다. 저장한 뒤 닫히는 동안 칸이 바뀌지 않는다 */
function Form({ target, isOpen, onClose }: { target: FixTarget; isOpen: boolean; onClose: () => void }) {
  const app = useApp();
  const announce = useAnnounce();
  const [s] = useState(() => app.get().snapshot);
  const base = useMemo(() => (target.ref === undefined ? null : sentenceAt(s, target.ref, target.entry)), [s, target]);
  const [draft, setDraft] = useState<Draft>({ ...(base && { ref: base.ref }), ...(target.entry && { entry: target.entry }), items: {} });
  /** 성조 단추를 연 자리: 문장의 조각 번호나 표현 */
  const [open, setOpen] = useState<number | string | null>(null);
  /** 표현이 여럿이면 한 줄씩이고, 누른 것만 칸이 나온다 */
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [isWrong, setWrong] = useState(false);
  const [refused, setRefused] = useState<'word' | 'busy' | null>(null);
  const change = (next: Draft) => { setRefused(null); setDraft(next); };

  const ids = [...new Set([...target.itemIds, ...(base && typeof open === 'number' ? under(base, open) : []), ...Object.keys(draft.items)])];
  const words = ids.flatMap((id): Word[] => { const it = itemIn(s, draft, id); return it ? [it] : []; });
  const isZh = (base?.lang ?? target.entry?.lang ?? (words[0]?.id.startsWith('zh:') ? 'zh-TW' : 'en')) === 'zh-TW';
  const places = useMemo(() => placesOf(s, draft), [s, draft]);
  const isSame = useMemo(() => fixChanges(s, draft, clock()) === NO_CHANGES, [s, draft]);
  const placeOf = (text: string) => {
    const place = places.find((p) => p.text === text);
    return place && <Switch label={`같은 말의 다른 문장 ${place.refs.length}`} labelPosition="start" labelSpacing="spread" width="100%" value={place.isOn} onChange={(on) => change({ ...draft, also: { ...draft.also, [text]: on } })} />;
  };
  const toggle = (what: number | string) => { setWrong(false); setOpen(open === what ? null : what); };

  const save = () => {
    const how = app.fix(draft);
    if (how !== 'done') return setRefused(how);
    announce('고침');
    onClose();
  };
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="고치기" head={<h2>고치기</h2>}
      foot={
        <>
          {refused === 'busy' && <p className="note" role="alert">저장 안 됨 · 다시 누르기</p>}
          <Button label="저장" size="lg" variant="primary" width="100%" isDisabled={isSame || isWrong} onClick={save} />
        </>
      }
    >
      {base && (
        <section className="fix-part">
          {base.read && base.seg ? (
            <>
              <Pieces base={base} read={draft.read ?? base.read} open={typeof open === 'number' ? open : null} onOpen={toggle} />
              {open === null && <p className="note">읽기는 단어 누르기</p>}
              {typeof open === 'number' && (
                <Reading key={open} text={base.seg[open]!} was={base.read[open]!} read={(draft.read ?? base.read)[open]!} onChange={(v) => change(withPiece(s, draft, open, v))} onWrong={setWrong}>
                  {placeOf(base.seg[open]!)}
                </Reading>
              )}
            </>
          ) : base.isLine || isZh ? <p className="use-text" lang={langTag(base.lang)} data-learn>{base.text}</p> : (
            <>
              <TextArea label="문장" value={draft.text ?? base.text} onChange={(text) => change({ ...draft, text })} rows={2} width="100%" data-learn />
              {refused === 'word' && <p className="fix-wrong" role="alert">문장에 <span data-learn>{words[0]?.lemma}</span> 없음 · 저장 안 됨</p>}
            </>
          )}
          <TextArea label="번역" value={draft.ko ?? base.ko} onChange={(ko) => change({ ...draft, ko })} rows={1} width="100%" data-learn />
        </section>
      )}
      {words.map((it) => {
        const now = draft.items[it.id] ?? {};
        const put = (patch: typeof now) => change({ ...draft, items: { ...draft.items, [it.id]: { ...now, ...patch } } });
        const read = now.read ?? it.read ?? '';
        const isShown = words.length === 1 || shown.has(it.id);
        const name = <><span className="fix-lemma" lang={langTag(isZh ? 'zh-TW' : 'en')}>{it.lemma}</span> {it.read !== undefined && !(isShown && isZh) && <span className="item-read">{read}</span>}</>;
        return (
          <section className="fix-part" key={it.id}>
            {isShown ? <h3 data-learn>{name}</h3> : (
              <button type="button" className="fix-word" aria-expanded={false} data-changed={draft.items[it.id] !== undefined || undefined} onClick={() => setShown(new Set([...shown, it.id]))} data-learn>
                <span>{name}<span className="fix-mean">{now.ko ?? it.ko}</span></span><Icon name="next" size={18} />
              </button>
            )}
            {isShown && isZh && it.read !== undefined && (
              <>
                <button type="button" className="fix-read" aria-expanded={open === it.id} data-changed={now.read !== undefined || undefined} onClick={() => toggle(it.id)}>
                  <span className="fix-label">읽기</span><span data-learn>{read}</span><Icon name="next" size={18} />
                </button>
                {open === it.id && (
                  <Reading text={it.lemma} was={it.read} read={read} extra={it.extra?.readCN} onChange={(v) => change(withItemRead(s, draft, it.id, v))} onWrong={setWrong}>
                    {placeOf(it.lemma)}
                  </Reading>
                )}
              </>
            )}
            {isShown && <TextArea label="뜻" value={now.ko ?? it.ko} onChange={(ko) => put({ ko })} rows={1} width="100%" data-learn />}
            {isShown && isZh && <Taiwan word={it} mark={s.marks.find((m) => m.itemId === it.id)} value={now.tw} onChange={(tw) => put({ tw })} />}
          </section>
        );
      })}
    </Sheet>
  );
}

/** 누른 조각에 걸린 표현 */
function under(base: FixSentence, i: number): string[] {
  const from = base.seg!.slice(0, i).join('').length;
  const to = from + base.seg![i]!.length;
  return base.spans.filter((sp) => sp.r.some(([a, b]) => a < to && from < b)).map((sp) => sp.item);
}

function Pieces({ base, read, open, onOpen }: { base: FixSentence; read: string[]; open: number | null; onOpen: (i: number) => void }) {
  const sentence = { lang: base.lang, text: base.text, seg: base.seg!, read };
  const list = piecesOf(sentence);
  const at = (from: number) => list.find((p) => p.from === from)!.i;
  const marks = list.flatMap((p): WordMark[] => (p.i === open ? [{ key: 'open', ranges: [[p.from, p.to]], state: 'open' }] : read[p.i] !== base.read![p.i] ? [{ key: `${p.i}`, ranges: [[p.from, p.to]], state: 'key' }] : []));
  return (
    <Words
      sentence={sentence} size="card" marks={marks}
      press={({ pieces }) => { const p = pieces[0]!; return p.read ? { label: `${p.text} 읽기 ${p.read}`, expanded: at(p.from) === open, onPress: () => onOpen(at(p.from)) } : null; }}
    />
  );
}

const TONES: Tone[] = [1, 2, 3, 4, 5];
const TONE_NAME = ['1성', '2성', '3성', '4성', '경성'];
type ReadingProps = { text: string; /** 고치기 전의 읽기 */ was: string; read: string; /** 자료가 함께 준 중국 발음 */ extra?: string; onChange: (read: string) => void; onWrong: (isWrong: boolean) => void; children?: React.ReactNode };

/** 한 단어의 읽기: 글자마다 성조 다섯, 자료실이 아는 다른 읽기, 로마자를 직접 고치는 칸 */
function Reading({ text, was, read, extra, onChange, onWrong, children }: ReadingProps) {
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [isBad, setBad] = useState(false);
  const known = useKnown(text, extra).filter((r) => r !== read);
  const list = syllables(read, text) ?? [];
  const chars = [...text].filter((c) => /\p{Script=Han}/u.test(c));
  const names = list.length === chars.length ? chars : chars.filter((c, i) => c !== '兒' || i === 0);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const type = (value: string) => {
    setTyped(value);
    const next = retyped(value, was, text);
    setBad(next === null);
    onWrong(next === null);
    if (next !== null) onChange(next);
  };
  const give = (value: string) => { setTyped(null); setBad(false); onWrong(false); onChange(value); };
  return (
    <div className="tones" ref={box}>
      {list.map((y, i) => (
        <div className="tone-row" role="radiogroup" aria-label={`${names[i] ?? y.plain} 성조`} key={i}>
          <span className="tone-char" lang="zh-Hant-TW" aria-hidden="true" data-learn>{names[i] ?? ''}</span>
          {TONES.map((tone) => (
            <button key={tone} type="button" role="radio" aria-checked={y.tone === tone} aria-label={TONE_NAME[tone - 1]} className="tone" onClick={() => give(withTone(read, list, i, tone))} data-learn>
              {withTone(read.slice(y.from, y.to), [{ ...y, from: 0, to: y.to - y.from }], 0, tone)}
            </button>
          ))}
        </div>
      ))}
      <div className="tone-more">
        {known.map((r) => <Button key={r} label={`${r}로 바꾸기`} variant="secondary" size="sm" onClick={() => give(r)} data-learn>{r}</Button>)}
        {typed === null && <Button label="글자 고치기" variant="ghost" size="sm" onClick={() => setTyped(plainOf(read))} />}
      </div>
      {typed !== null && <TextInput label="로마자" value={typed} onChange={type} width="100%" autoCapitalize="off" autoComplete="off" hasSpellCheck={false} hasAutoCorrect={false} enterKeyHint="done" hasAutoFocus data-learn />}
      {isBad && <p className="fix-wrong" role="alert">병음 아님</p>}
      {children}
    </div>
  );
}

/** 자료실이 아는 이 말의 읽기: 대만의 것과 중국의 것 */
function useKnown(text: string, extra?: string): string[] {
  const app = useApp();
  const [rows, setRows] = useState<LibEntry[]>([]);
  useEffect(() => {
    let here = true;
    app.library.lookup('zh-TW', [libKey('zh-TW', text)]).then((found) => { if (here) setRows(found); }, () => {});
    return () => { here = false; };
  }, [app, text]);
  return [...new Set([extra, ...rows.flatMap((r) => [r.read, r.extra?.readCN])].flatMap((r) => r?.split('/') ?? []))].slice(0, 3);
}

/** 자료가 이미 그렇게 말하는 단어에는 나오지 않는다 */
function Taiwan({ word, mark, value, onChange }: { word: Word; mark?: Mark; value?: boolean; onChange: (tw: boolean) => void }) {
  const said = attrsOf(word as Item, mark).tw;
  const isMine = mark?.attrs?.tw?.by === 'user';
  if (!isMine && (said?.v === 'other' || word.extra?.tw)) return null;
  return <Switch label="대만에서 쓰지 않는 말" labelPosition="start" labelSpacing="spread" width="100%" value={value ?? isMine} onChange={onChange} />;
}
