// 고치기: 보고 있는 문장과 그 표현의 틀린 곳을 그 자리에서 고친다. 병음은 단어를 누르고 성조 단추를 누른다. 저장하면 닫히고 하던 화면이 고친 값으로 바뀐다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useAnnounce } from '@astryxdesign/core/hooks';
import { Switch } from '@astryxdesign/core/Switch';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Item, LibEntry, Mark, Snapshot } from '../../engine/index.ts';
import { attrsOf, libKey, sentenceId } from '../../engine/index.ts';
import { plainOf, retyped, syllables, withTone, type Tone } from '../../lang/pinyin.ts';
import { useApp, useAppState } from '../app.ts';
import { hasFix, itemIn, itemsOf, placesOf, revived, sentenceAt, under, withItemRead, withPiece, withWord, wordOf, type Draft, type FixSentence } from '../fix.ts';
import { itemLang, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { keepSheet, sheetDraft } from '../memory.ts';
import { piecesOf, type Mark as WordMark } from '../parts/pieces.ts';
import { Words } from '../parts/Words.tsx';
import { Sheet } from './Sheet.tsx';
import { NotSaved } from './WordSheet.tsx';

/** ref: 고칠 문장. itemIds: 처음부터 보일 표현. entry: 아직 만나지 않은 자료실의 단어 */
type FixTarget = { ref?: string; itemIds: string[]; entry?: LibEntry };

/** 고칠 것이 하나라도 있는지. 붙여 넣은 글의 문장은 고치지 않는다 */
function canFix(s: Snapshot, { ref, itemIds, entry }: FixTarget): boolean {
  if (entry || (ref !== undefined && sentenceAt(s, ref))) return true;
  const items = itemsOf(s);
  return itemIds.some((id) => items.has(id));
}

const CLOSED_MS = 500;

/** 문장 곁의 [고치기]와 그 시트. 열 때마다 새로 시작하고, 닫히는 동안에는 내용이 남아 있다가 닫힌 뒤에 치운다 */
export function FixButton({ target }: { target: FixTarget }) {
  const { snapshot } = useAppState();
  const [form, setForm] = useState<{ target: FixTarget; n: number; isOpen: boolean } | null>(null);
  useEffect(() => {
    if (!form || form.isOpen) return;
    const timer = setTimeout(() => setForm(null), CLOSED_MS);
    return () => clearTimeout(timer);
  }, [form]);
  if (!form && !canFix(snapshot, target)) return null;
  return (
    <>
      <Button className="fix-open" label="고치기" variant="ghost" size="sm" onClick={() => setForm({ target, n: (form?.n ?? 0) + 1, isOpen: true })} />
      {form && <Form key={form.n} target={form.target} isOpen={form.isOpen} onClose={() => setForm({ ...form, isOpen: false })} />}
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
  const [refused, setRefused] = useState<'word' | 'busy' | null>(null);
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
      sentence={sentence} size="card" marks={marks}
      press={({ pieces }) => { const p = pieces[0]!; return p.read ? { label: `${p.text} 읽기 ${p.read}`, expanded: at(p.from) === open, onPress: () => onOpen(at(p.from)) } : null; }}
    />
  );
}

const TONES: Tone[] = [1, 2, 3, 4, 5];
const TONE_NAME = ['1성', '2성', '3성', '4성', '경성'];
type ReadingProps = { text: string; /** 고치기 전의 읽기 */ was: string; read: string; /** 자료가 함께 준 중국 발음 */ extra?: string; onChange: (read: string) => void; onWrong: (isWrong: boolean) => void; children?: React.ReactNode };

/**
 * 한 단어의 읽기: 글자마다 성조 다섯, 자료실이 아는 다른 읽기, 로마자를 직접 고치는 칸.
 * 읽기가 없던 단어(was가 '')는 로마자를 적는 칸부터 나온다. 음절마다 성조를 누르기 전에는 넣은 것이 아니다: 성조 없는 읽기로 저장되지 않게
 */
function Reading({ text, was, read, extra, onChange, onWrong, children }: ReadingProps) {
  const box = useRef<HTMLDivElement>(null);
  const isNew = was === '';
  const [typed, setTyped] = useState<string | null>(isNew && !read ? '' : null);
  /** bad: 병음이 아님. 수: 글자의 수와 맞지 않는 음절의 수 */
  const [wrong, setBad] = useState<'bad' | number | null>(null);
  /** 새로 넣는 읽기: 성조를 다 누르기 전의 글자와, 경성이라고 누른 음절 */
  const [letters, setLetters] = useState(read);
  const [light, setLight] = useState<ReadonlySet<number> | null>(isNew && !read ? new Set() : null);
  const now = isNew ? letters : read;
  const known = useKnown(text, extra).filter((r) => r !== now);
  const list = syllables(now, text) ?? [];
  const isOpen = (y: { tone: Tone }, i: number) => light !== null && y.tone === 5 && !light.has(i);
  const chars = [...text].filter((c) => /\p{Script=Han}/u.test(c));
  const names = list.length === chars.length ? chars : chars.filter((c, i) => c !== '兒' || i === 0);
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }); }, []);
  /** 새 읽기는 음절마다 성조가 정해진 뒤에만 넘긴다 */
  const put = (next: string, lights: ReadonlySet<number> | null) => {
    if (!isNew) { onWrong(false); return onChange(next); }
    setLetters(next);
    setLight(lights);
    const isLeft = lights !== null && (syllables(next, text) ?? []).some((y, i) => y.tone === 5 && !lights.has(i));
    onWrong(isLeft);
    onChange(isLeft ? '' : next);
  };
  const type = (value: string) => {
    setTyped(value);
    if (isNew && !value.trim()) { setBad(null); return put('', new Set()); }
    const next = retyped(value, was, text);
    // 새로 넣는 읽기는 글자의 수와 맞아야 한다(兒은 앞 음절에 붙을 수 있다)
    const n = next === null ? 0 : syllables(next, text)!.length;
    if (next !== null && (!isNew || (n <= chars.length && n >= chars.filter((c, i) => c !== '兒' || i === 0).length))) { setBad(null); return put(next, new Set()); }
    setBad(n || 'bad');
    if (isNew) { setLetters(''); onChange(''); }
    onWrong(true);
  };
  const give = (value: string, lights: ReadonlySet<number> | null = null) => { setTyped(null); setBad(null); put(value, lights); };
  const press = (i: number, tone: Tone) => { const next = new Set(light); if (tone === 5) next.add(i); else next.delete(i); give(withTone(now, list, i, tone), light && next); };
  return (
    <div className="tones" ref={box}>
      {list.map((y, i) => (
        <div className="tone-row" role="radiogroup" aria-label={`${names[i] ?? y.plain} 성조`} key={i}>
          <span className="tone-char" lang="zh-Hant-TW" aria-hidden="true" data-learn>{names[i] ?? ''}</span>
          {TONES.map((tone) => (
            <button key={tone} type="button" role="radio" aria-checked={y.tone === tone && !isOpen(y, i)} aria-label={TONE_NAME[tone - 1]} className="tone" onClick={() => press(i, tone)} data-learn>
              {withTone(now.slice(y.from, y.to), [{ ...y, from: 0, to: y.to - y.from }], 0, tone)}
            </button>
          ))}
        </div>
      ))}
      <div className="tone-more">
        {known.map((r) => <Button key={r} label={`${r}로 바꾸기`} variant="secondary" size="sm" onClick={() => give(r)} data-learn>{r}</Button>)}
        {typed === null && <Button label="글자 고치기" variant="ghost" size="sm" onClick={() => setTyped(plainOf(now))} />}
      </div>
      {typed !== null && <TextInput label="로마자" value={typed} onChange={type} width="100%" autoCapitalize="off" autoComplete="off" hasSpellCheck={false} hasAutoCorrect={false} enterKeyHint="done" hasAutoFocus data-learn />}
      {wrong === 'bad' ? <p className="fix-wrong" role="alert">병음 아님</p> : wrong !== null && <p className="note" role="status">음절 {wrong} / {chars.length}</p>}
      {wrong === null && list.some(isOpen) && <p className="note" role="status">성조 누르기</p>}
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
