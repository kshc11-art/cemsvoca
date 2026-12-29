// 고치기: 보고 있는 문장과 그 표현의 틀린 곳을 그 자리에서 고친다. 병음은 단어를 누르고 성조 단추를 누른다. 저장하면 닫히고 하던 화면이 고친 값으로 바뀐다.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { Switch } from '@astryxdesign/core/Switch';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { Item, LibEntry, Mark, Snapshot } from '../../engine/index.ts';
import { attrsOf, sentenceId } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { hasFix, itemIn, itemsOf, placesOf, revived, sentenceAt, under, withItemRead, withPiece, withWord, wordOf, type Draft, type FixSentence } from '../fix.ts';
import { itemLang, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { keepSheet, sheetDraft } from '../memory.ts';
import { piecesOf, type Mark as WordMark } from '../parts/pieces.ts';
import { Reading } from '../parts/Reading.tsx';
import { Words } from '../parts/Words.tsx';
import { EditSheet } from './EditSheet.tsx';
import { Sheet } from './Sheet.tsx';
import { NotSaved } from './WordSheet.tsx';

/** ref: 고칠 문장. itemIds: 처음부터 보일 표현. entry: 아직 만나지 않은 자료실의 단어 */
type FixTarget = { ref?: string; itemIds: string[]; entry?: LibEntry; /** 말의 고치기에서 먼저 보일 예문 */ near?: string };

/** 고칠 것이 하나라도 있는지. 붙여 넣은 글의 문장은 고치지 않는다 */
function canFix(s: Snapshot, { ref, itemIds, entry }: FixTarget): boolean {
  if (entry || (ref !== undefined && sentenceAt(s, ref))) return true;
  const items = itemsOf(s);
  return itemIds.some((id) => items.has(id));
}

const CLOSED_MS = 500;

/** 문장 곁의 [고치기]와 그 시트. 열 때마다 새로 시작하고, 닫히는 동안에는 내용이 남아 있다가 닫힌 뒤에 치운다 */
export function FixButton({ target, label = '고치기', children }: { target: FixTarget; label?: string; /** 단추 대신 누를 줄 */ children?: React.ReactNode }) {
  const { snapshot } = useAppState();
  const [form, setForm] = useState<{ target: FixTarget; n: number; isOpen: boolean } | null>(null);
  useEffect(() => {
    if (!form || form.isOpen) return;
    const timer = setTimeout(() => setForm(null), CLOSED_MS);
    return () => clearTimeout(timer);
  }, [form]);
  if (!form && !canFix(snapshot, target)) return null;
  const press = () => setForm({ target, n: (form?.n ?? 0) + 1, isOpen: true });
  const close = () => setForm(form && { ...form, isOpen: false });
  /** 문장 없이 말 하나만이면 그 말의 모든 칸을 연다 */
  const word = form && form.target.ref === undefined && form.target.itemIds.length === 1 ? form.target.itemIds[0]! : null;
  return (
    <>
      {children ? <button type="button" className="ed-open" onClick={press}><span>{children}</span><Icon name="next" size={18} /></button> : <Button className="fix-open" label={label} variant="ghost" size="sm" onClick={press} />}
      {form && (word ? <EditSheet key={form.n} itemId={word} entry={form.target.entry} near={form.target.near} isOpen={form.isOpen} onClose={close} /> : <Form key={form.n} target={form.target} isOpen={form.isOpen} onClose={close} />)}
    </>
  );
}

type Word = Pick<Item, 'id' | 'lemma' | 'read' | 'ko' | 'extra' | 'lang'>;
/** 시트를 여는 순간의 값으로 고친다. 저장한 뒤 닫히는 동안 칸이 바뀌지 않는다 */
function Form({ target, isOpen, onClose }: { target: FixTarget; isOpen: boolean; onClose: () => void }) {
  const app = useApp();
  const announce = useAnnounce();
  const [s] = useState(() => app.get().snapshot);
  const base = useMemo(() => (target.ref === undefined ? null : sentenceAt(s, target.ref, target.entry)), [s, target]);
  /** 저장하지 않고 닫으면 남겨 두었다가 같은 문장이나 단어를 다시 열 때 잇는다 */
  const key = `fix:${target.ref ?? target.entry?.id ?? target.itemIds.join()}`;
  const [blank] = useState<Draft>({ ...(base && { ref: base.ref }), ...(target.entry && { entry: target.entry }), items: {} });
  const [draft, setDraft] = useState(() => revived(s, blank, sheetDraft<Draft>(key)));
  const [isKept, setKept] = useState(() => draft !== blank);
  /** 성조 단추를 연 자리: 문장의 조각 번호나 표현 */
  const [open, setOpen] = useState<number | string | null>(null);
  /** 표현이 여럿이면 한 줄씩이고, 누른 것만 칸이 나온다 */
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const [isWrong, setWrong] = useState(false);
  const [refused, setRefused] = useState<Exclude<ReturnType<typeof app.fix>, Promise<boolean>> | null>(null);
  const change = (next: Draft) => {
    setRefused(null);
    setDraft(next);
    const { entry: _e, ...rest } = next;
    keepSheet(key, hasFix(s, next) ? rest : null);
  };
  const drop = () => { change(blank); setKept(false); setOpen(null); setWrong(false); };

  const ids = [...new Set([...target.itemIds, ...(base && typeof open === 'number' ? under(base, open) : []), ...Object.keys(draft.items)])];
  const words = ids.flatMap((id): Word[] => { const it = itemIn(s, draft, id); return it ? [it] : []; });
  const isZh = (base?.lang ?? target.entry?.lang ?? (words[0] ? itemLang(words[0]) : 'en')) === 'zh-TW';
  const places = useMemo(() => placesOf(s, draft), [s, draft]);
  const isSame = useMemo(() => !hasFix(s, draft), [s, draft]);
  const placeOf = (text: string) => {
    const place = places.find((p) => p.text === text);
    return place && <Switch label={`같은 말의 다른 문장 ${place.refs.length}`} labelPosition="start" labelSpacing="spread" width="100%" value={place.isOn} onChange={(on) => change({ ...draft, also: { ...draft.also, [text]: on } })} />;
  };
  const word = base?.read && typeof open === 'number' ? wordOf(s, draft, open) : null;
  const toggle = (what: number | string) => { setWrong(false); setOpen(open === what ? null : what); };

  const save = () => {
    const how = app.fix(draft);
    if (typeof how === 'string') return setRefused(how);
    // 저장하지 못했으면 남아 있다가 다시 열 때 나온다
    void how.then((isSaved) => { if (isSaved) keepSheet(key, null); });
    announce('고침');
    onClose();
  };
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="고치기" head={<h2>고치기</h2>}
      foot={
        <>
          {refused === 'busy' && <NotSaved />}
          <Button label="저장" size="lg" variant="primary" width="100%" isDisabled={isSame || isWrong} onClick={save} />
        </>
      }
    >
      {isKept && !isSame && <p className="note fix-kept">저장하지 않은 고침 <Button label="버리기" variant="ghost" size="sm" onClick={drop} /></p>}
      {base && (
        <section className="fix-part">
          {base.read && base.seg ? (
            <>
              <Pieces base={base} read={draft.read ?? base.read} open={typeof open === 'number' ? open : null} onOpen={toggle} />
              {open === null && <p className="note">읽기는 단어 누르기</p>}
              {typeof open === 'number' && (
                <Reading key={open} text={base.seg[open]!} was={base.read[open]!} read={(draft.read ?? base.read)[open]!} onChange={(v) => change(withPiece(s, draft, open, v))} onWrong={setWrong}>
                  {placeOf(base.seg[open]!)}
                  {word && draft.read && draft.read[open] !== base.read[open] && <Switch label="단어의 읽기도 함께" labelPosition="start" labelSpacing="spread" width="100%" value={word.isOn} onChange={(on) => change(withWord(s, draft, open, on))} />}
                </Reading>
              )}
            </>
          ) : base.isLine || (isZh && sentenceId(base.ref).kind !== 'own') ? <p className="use-text" lang={langTag(base.lang)} data-learn>{base.text}</p> : (
            <>
              <TextArea label="문장" value={draft.text ?? base.text} onChange={(text) => change({ ...draft, text })} rows={2} width="100%" data-learn />
              {refused === 'word' && <p className="fix-wrong" role="alert">문장에 <span data-learn>{itemIn(s, draft, base.spans[0]!.item)?.lemma}</span> 없음 · 저장 안 됨</p>}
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
            {isShown && isZh && (
              <>
                <button type="button" className="fix-read" aria-expanded={open === it.id} data-changed={now.read !== undefined || undefined} onClick={() => toggle(it.id)}>
                  <span className="fix-label">{read ? '읽기' : '읽기 넣기'}</span><span data-learn>{read}</span><Icon name="next" size={18} />
                </button>
                {open === it.id && (
                  <Reading text={it.lemma} was={it.read ?? ''} read={read} extra={it.extra?.readCN} onChange={(v) => change(withItemRead(s, draft, it.id, v))} onWrong={setWrong}>
                    {placeOf(it.lemma)}
                  </Reading>
                )}
              </>
            )}
            {isShown && <TextArea label="뜻" value={now.ko ?? it.ko} onChange={(ko) => put({ ko })} rows={1} width="100%" data-learn />}
            {isShown && isZh && <Taiwan word={it} mark={s.marks.find((m) => m.itemId === it.id)} value={now.tw} onChange={(tw) => put({ tw })} />}
            {isShown && base && <FixButton target={{ itemIds: [it.id], entry: target.entry?.id === it.id ? target.entry : undefined, near: base.ref }} label="모든 칸" />}
          </section>
        );
      })}
    </Sheet>
  );
}

function Pieces({ base, read, open, onOpen }: { base: FixSentence; read: string[]; open: number | null; onOpen: (i: number) => void }) {
  const sentence = { lang: base.lang, text: base.text, seg: base.seg!, read };
  const list = piecesOf(sentence);
  const at = (from: number) => list.find((p) => p.from === from)!.i;
  const marks = list.flatMap((p): WordMark[] => (p.i === open ? [{ key: 'open', ranges: [[p.from, p.to]], state: 'open' }] : read[p.i] !== base.read![p.i] ? [{ key: `${p.i}`, ranges: [[p.from, p.to]], state: 'key' }] : []));
  return (
    <Words
      sentence={sentence} size="card" when="fix" marks={marks}
      press={({ pieces }) => { const p = pieces[0]!; return p.read ? { label: `${p.text} 읽기 ${p.read}`, expanded: at(p.from) === open, onPress: () => onOpen(at(p.from)) } : null; }}
    />
  );
}

/** 자료가 이미 그렇게 말하는 단어에는 나오지 않는다 */
function Taiwan({ word, mark, value, onChange }: { word: Word; mark?: Mark; value?: boolean; onChange: (tw: boolean) => void }) {
  const said = attrsOf(word as Item, mark).tw;
  const isMine = mark?.attrs?.tw?.by === 'user';
  if (!isMine && (said?.v === 'other' || word.extra?.tw)) return null;
  return <Switch label="대만에서 쓰지 않는 말" labelPosition="start" labelSpacing="spread" width="100%" value={value ?? isMine} onChange={onChange} />;
}
