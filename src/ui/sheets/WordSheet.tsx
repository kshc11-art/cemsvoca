// 뜻 적기: 어디에도 없거나 맞는 뜻이 없는 단어를 손으로 넣는다. 문장은 없어도 된다. 문장 더하기: 이미 있는 단어에 문장 하나.
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Item, WordLine } from '../../engine/index.ts';
import { addSentence, askLater, findWords, takeWord } from '../../engine/index.ts';
import { applyChanges } from '../changes.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { keepSheet, sheetDraft } from '../memory.ts';
import { Sheet } from './Sheet.tsx';

/** 적던 것: 저장하지 않고 닫아도(바깥을 누르거나 끌어내려도) 같은 단어를 다시 열면 그대로 있다 */
function useDraft<T extends Record<string, string>>(key: string, start: T): [T, (patch: Partial<T>) => void, forget: () => void] {
  const [value, setValue] = useState<T>(() => ({ ...start, ...sheetDraft<Partial<T>>(key) }));
  const set = (patch: Partial<T>) => {
    const next = { ...value, ...patch };
    setValue(next);
    keepSheet(key, Object.keys(start).some((k) => next[k] !== start[k]) ? next : null);
  };
  return [value, set, () => keepSheet(key, null)];
}

/** word: 문장에 그 단어가 없음. busy: 다시 읽는 중이라 받지 않음 */
type Trouble = 'word' | 'busy' | null;
export const NotSaved = () => <p className="note" role="alert">저장 안 됨 · 다시 누르기</p>;

/** onAdded: 넣은 항목 */
export function WordSheet({ line, onClose, onAdded }: { line: WordLine | null; onClose: () => void; onAdded?: (itemId: string) => void }) {
  // 닫히는 동안에도 내용이 남아 있게 마지막 것을 둔다.
  const [kept, setKept] = useState<{ line: WordLine; n: number } | null>(line ? { line, n: 0 } : null);
  if (line && line !== kept?.line) setKept({ line, n: (kept?.n ?? 0) + 1 });
  if (!kept) return null;
  return <Body key={kept.n} line={kept.line} isOpen={line !== null} onClose={onClose} onAdded={onAdded} />;
}

function Body({ line, isOpen, onClose, onAdded }: { line: WordLine; isOpen: boolean; onClose: () => void; onAdded?: (itemId: string) => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [{ ko, text, koText }, set, forget] = useDraft(`word:${line.lang}:${line.word}`, { ko: line.ko ?? '', text: '', koText: '' });
  const [trouble, setTrouble] = useState<Trouble>(null);
  const add = () => {
    const [hit] = findWords([{ ...line, ko: ko.trim() }], snapshot, [], []);
    const choice = hit?.choices.findIndex((c) => c.from === 'typed') ?? -1;
    if (!hit || choice < 0) return;
    const sentence = text.trim() ? { text: text.trim(), ...(koText.trim() && { ko: koText.trim() }) } : undefined;
    const changes = takeWord(snapshot, hit, choice, clock(), sentence);
    // 단어가 들어 있지 않은 문장은 엔진이 받지 않는다. 뜻만 넣고 문장을 버리지 않게 여기서 멈춘다
    if (sentence && !changes.variants?.length) return setTrouble('word');
    // 넣은 단어는 물을 목록에서 빠진다: 한 번에 저장한다
    const saving = app.outside(() => ({ ...changes, settings: askLater(applyChanges(snapshot, changes), [line], false).settings ?? changes.settings }));
    if (!saving) return setTrouble('busy');
    void saving.then((isSaved) => { if (isSaved) forget(); });
    const id = changes.items?.[0]?.id ?? changes.cards[0]?.itemId;
    if (id) onAdded?.(id);
    onClose();
  };
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label={`${line.word} 뜻 적기`} height="tall" head={<h2 lang={langTag(line.lang)} data-learn>{line.word}</h2>}
      foot={<>{trouble === 'busy' && <NotSaved />}<Button label="넣기" size="lg" variant="primary" width="100%" isDisabled={!ko.trim()} onClick={add} /></>}
    >
      <div className="deck-form">
        <TextInput label="뜻" value={ko} onChange={(v) => set({ ko: v })} width="100%" hasAutoCorrect={false} data-learn />
        <SentenceFields text={text} ko={koText} word={line.word} isWrong={trouble === 'word'} onText={(v) => { set({ text: v }); setTrouble(null); }} onKo={(v) => set({ koText: v })} isOptional />
      </div>
    </Sheet>
  );
}

const CLOSED_MS = 500;

/** [문장 더하기]와 그 시트. 닫히는 동안에는 내용이 남아 있다가 닫힌 뒤에 치운다 */
export function SentenceButton({ item, lang, look }: { item: Item; lang: string; /** 고치기의 빈 칸 이름 */ look?: 'cell' }) {
  const [form, setForm] = useState<{ n: number; isOpen: boolean } | null>(null);
  useEffect(() => {
    if (!form || form.isOpen) return;
    const timer = setTimeout(() => setForm(null), CLOSED_MS);
    return () => clearTimeout(timer);
  }, [form]);
  const press = () => setForm({ n: (form?.n ?? 0) + 1, isOpen: true });
  return (
    <>
      {look ? <button type="button" className="ed-add" aria-label="예문 더하기" onClick={press}><Icon name="plus" size={15} />예문</button> : <Button label="문장 더하기" variant="secondary" size="sm" onClick={press} />}
      {form && <SentenceForm key={form.n} item={item} lang={lang} isOpen={form.isOpen} onClose={() => setForm({ ...form, isOpen: false })} />}
    </>
  );
}

function SentenceForm({ item, lang, isOpen, onClose }: { item: Item; lang: string; isOpen: boolean; onClose: () => void }) {
  const app = useApp();
  const [{ text, ko }, set, forget] = useDraft(`sentence:${item.id}`, { text: '', ko: '' });
  const [trouble, setTrouble] = useState<Trouble>(null);
  const add = () => {
    const changes = addSentence(app.get().snapshot, item.id, { text, ...(ko.trim() && { ko }) }, clock());
    if (!changes.variants?.length) return setTrouble('word');
    const saving = app.outside(() => changes);
    if (!saving) return setTrouble('busy');
    void saving.then((isSaved) => { if (isSaved) forget(); });
    onClose();
  };
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label="문장 더하기" height="tall" head={<h2>문장 더하기</h2>}
      foot={<>{trouble === 'busy' && <NotSaved />}<Button label="넣기" size="lg" variant="primary" width="100%" isDisabled={!text.trim()} onClick={add} /></>}
    >
      <div className="deck-form">
        <p data-learn><span className="nb-word"><span lang={langTag(lang)}>{item.lemma}</span> <span className="nb-read">{item.read}</span></span> <span className="nb-ko">{item.ko}</span></p>
        <SentenceFields text={text} ko={ko} word={item.lemma} isWrong={trouble === 'word'} onText={(v) => { set({ text: v }); setTrouble(null); }} onKo={(v) => set({ ko: v })} />
      </div>
    </Sheet>
  );
}

/** 문장과 번역의 칸: 뜻 적기와 [문장 더하기]가 함께 쓴다 */
export function SentenceFields({ text, ko, word, isWrong, isOptional, onText, onKo }: { text: string; ko: string; word: string; isWrong: boolean; isOptional?: boolean; onText: (v: string) => void; onKo: (v: string) => void }) {
  return (
    <>
      <TextArea label={isOptional ? '문장(선택)' : '문장'} value={text} onChange={onText} rows={3} width="100%" hasSpellCheck={false} data-learn />
      {isWrong && <p className="note" role="alert" data-trouble>문장에 <b data-learn>{word}</b> 없음</p>}
      <TextInput label="번역(선택)" value={ko} onChange={onKo} width="100%" hasAutoCorrect={false} data-learn />
    </>
  );
}
