// 뜻 적기: 어디에도 없거나 맞는 뜻이 없는 단어를 손으로 넣는다. 문장은 없어도 된다.
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { WordLine } from '../../engine/index.ts';
import { askLater, findWords, takeWord } from '../../engine/index.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { langTag } from '../format.ts';
import { Sheet } from './Sheet.tsx';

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
  const [ko, setKo] = useState(line.ko ?? '');
  const [text, setText] = useState('');
  const [koText, setKoText] = useState('');
  const [isWrong, setWrong] = useState(false);
  const add = () => {
    const [hit] = findWords([{ ...line, ko: ko.trim() }], snapshot, [], []);
    const choice = hit?.choices.findIndex((c) => c.from === 'typed') ?? -1;
    if (!hit || choice < 0) return;
    const sentence = text.trim() ? { text: text.trim(), ...(koText.trim() && { ko: koText.trim() }) } : undefined;
    const changes = takeWord(snapshot, hit, choice, clock(), sentence);
    // 단어가 들어 있지 않은 문장은 엔진이 받지 않는다. 뜻만 넣고 문장을 버리지 않게 여기서 멈춘다
    if (sentence && !changes.variants?.length) return setWrong(true);
    app.outside(() => changes);
    app.outside((s) => askLater(s, [line], false));
    const id = changes.items?.[0]?.id ?? changes.cards[0]?.itemId;
    if (id) onAdded?.(id);
    onClose();
  };
  return (
    <Sheet
      isOpen={isOpen} onClose={onClose} label={`${line.word} 뜻 적기`} height="tall" head={<h2 lang={langTag(line.lang)} data-learn>{line.word}</h2>}
      foot={<Button label="넣기" size="lg" variant="primary" width="100%" isDisabled={!ko.trim()} onClick={add} />}
    >
      <div className="deck-form">
        <TextInput label="뜻" value={ko} onChange={setKo} width="100%" hasAutoCorrect={false} data-learn />
        <SentenceFields text={text} ko={koText} word={line.word} isWrong={isWrong} onText={(v) => { setText(v); setWrong(false); }} onKo={setKoText} isOptional />
      </div>
    </Sheet>
  );
}

/** 문장과 번역의 칸: 뜻 적기와 [문장 더하기]가 함께 쓴다 */
export function SentenceFields({ text, ko, word, isWrong, isOptional, onText, onKo }: { text: string; ko: string; word: string; isWrong: boolean; isOptional?: boolean; onText: (v: string) => void; onKo: (v: string) => void }) {
  return (
    <>
      <TextArea label="문장" isOptional={isOptional} value={text} onChange={onText} rows={3} width="100%" hasSpellCheck={false} data-learn />
      {isWrong && <p className="note" role="alert" data-trouble>문장에 <b data-learn>{word}</b> 없음</p>}
      <TextInput label="번역" isOptional value={ko} onChange={onKo} width="100%" hasAutoCorrect={false} data-learn />
    </>
  );
}
