// 쳐 넣는 칸(0.12.0): 영어의 철자, 중국어의 병음과 성조. 칸은 자판의 높이에 기대지 않고 위에서부터 놓인다.
// 병음은 글자를 치면 음절마다 칸에 들어가고, 성조는 아래의 단추나 숫자로 붙인다. 단추는 칸의 초점을 빼앗지 않는다(아이폰의 자판이 닫힌다).
import { type PointerEvent, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { Item, QuizResult, TypedQuiz } from '../../engine/index.ts';
import { answerParts, markQuiz } from '../../engine/index.ts';
import { shownOf, syllables, type Tone, typedRaw, typing } from '../../lang/pinyin.ts';
import { langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { sound } from '../sound.ts';

const TONES: Tone[] = [1, 2, 3, 4, 5];
const TONE_NAME = ['1성', '2성', '3성', '4성', '경성'];
const LINES = ['M4 8H30', 'M5 22L29 5', 'M4 7L16 22L30 5', 'M5 5L29 22', 'M17 14h.01'];
const HAN = /\p{Script=Han}/u;
const charsOf = (text: string): string[] => [...text].filter((c) => HAN.test(c));
/** 누름이 칸의 초점을 옮기지 않게 */
const keep = (e: PointerEvent) => e.preventDefault();

type Props = { quiz: TypedQuiz; hasHint: boolean; undo: React.ReactNode; onAnswer: (text: string, hinted: boolean) => void };

export function Typed({ quiz, hasHint, undo, onAnswer }: Props) {
  const [text, setText] = useState('');
  const [isHinted, setHinted] = useState(false);
  /** 성조를 바꿀 음절. null이면 마지막 */
  const [sel, setSel] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const isEn = quiz.lang === 'en';
  const isWrite = quiz.kind === 'write';
  /** 일정에 닿지 않는 종류: 등급의 말이 없다 */
  const isRecord = isWrite || quiz.kind === 'collocType';
  const tag = langTag(quiz.lang);
  const blur = () => { input.current?.blur(); area.current?.blur(); };
  const submit = (e: { preventDefault(): void }) => { e.preventDefault(); if (!text.trim()) return; blur(); onAnswer(text.trim(), isHinted); };
  const field = (
    <input
      ref={input} data-quiz-input className={isEn ? 'type-in' : 'type-in type-over'} aria-label={isEn ? '철자' : '병음'} lang={isEn ? 'en' : undefined} value={text} onChange={(e) => { setText(e.target.value); setSel(null); }}
      enterKeyHint="done" autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false} data-learn
    />
  );
  const row = (
    <div className="type-row">
      {undo}
      {isHinted ? <span className="note">{isWrite && isEn ? <>첫 단어 <b lang="en" data-learn>{quiz.hint.first}</b></> : isRecord ? '힌트 봄' : '힌트 봄 · 어려움까지'}</span> : hasHint && <Button label="힌트" size="sm" variant="ghost" onPointerDown={keep} onClick={() => setHinted(true)} />}
      <Button label="모름" size="sm" variant="ghost" onClick={() => { blur(); onAnswer('', isHinted); }} />
    </div>
  );
  const go = <IconButton label="확인" type="submit" icon={<Icon name="next" />} variant="primary" size="sm" isDisabled={!text.trim()} onPointerDown={keep} />;
  // 문장은 여러 줄이 된다. 자판의 [완료]가 답이다
  if (isWrite && isEn) {
    return (
      <form className="type-form" onSubmit={submit}>
        <div className="type-field" data-long lang="en">
          <textarea
            ref={area} data-quiz-input className="type-in" aria-label="영어 문장" lang="en" rows={3} value={text} onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(e); }}
            enterKeyHint="done" autoCapitalize="sentences" autoComplete="off" autoCorrect="off" spellCheck={false} data-learn
          />
          {go}
        </div>
        {row}
      </form>
    );
  }
  if (isEn || HAN.test(text)) {
    // 힌트: 첫 글자와 글자 수. 친 만큼 앞에서부터 가려진다
    const rest = isHinted ? [...(isEn ? quiz.hint.first : '')].slice([...text].length).join('').replace(/_/g, '·') : '';
    return <form className="type-form" onSubmit={submit}><div className="type-field" lang={tag}><span className="type-line" aria-hidden="true"><span>{text}</span><u>{rest}</u></span>{field}{go}</div>{isHinted && <p className="vh" role="status">{quiz.hint.first.replace(/_/g, ' 빈 글자')}</p>}{row}</form>;
  }
  const chars = quiz.show.word ? charsOf(quiz.show.word) : [];
  const list = typing(text);
  const count = Math.max(quiz.hint.length, chars.length, list.length);
  const on = sel ?? Math.max(0, list.length - 1);
  const put = (tone: Tone) => { if (!list[on]) return; setText(typedRaw(list.map((x, i) => (i === on ? { ...x, tone } : x)))); setSel(null); };
  /** 아직 치지 않은 다음 칸. 성조를 붙인 뒤에는 다음 음절로 간다 */
  const now = sel ?? (list.length && !(quiz.tones !== false && list.at(-1)!.tone) ? list.length - 1 : list.length);
  return (
    <form className="type-form" onSubmit={submit}>
      <div className="syls" data-many={count > 3 || undefined} data-threes={count > 4 || undefined}>
        {Array.from({ length: count }, (_, i) => (
          <button key={i} type="button" className="syl" data-now={i === now || undefined} aria-label={`${chars[i] ?? `${i + 1}째 음절`} ${list[i] ? shownOf(list[i]!) : '빈칸'}`} onPointerDown={keep} onClick={() => { setSel(list[i] ? i : null); input.current?.focus({ preventScroll: true }); }} data-learn>
            {chars.length > 0 && <b lang={tag}>{chars[i]}</b>}
            <span>{list[i] ? shownOf(list[i]!) : isHinted && i === 0 ? <u>{quiz.hint.first}</u> : ''}</span>
          </button>
        ))}
        {field}
      </div>
      {quiz.show.word && <p className="type-under" data-learn>{quiz.show.ko}</p>}
      {quiz.tones !== false && (
        <div className="tone-pad" role="group" aria-label="성조">
          {TONES.map((t) => <button key={t} type="button" aria-label={TONE_NAME[t - 1]} disabled={!list[on]} data-on={list[on]?.tone === t || undefined} onPointerDown={keep} onClick={() => put(t)}><Glyph tone={t} /><small aria-hidden="true">{t}</small></button>)}
        </div>
      )}
      <div className="type-go">{row}{go}</div>
    </form>
  );
}

const Glyph = ({ tone, was }: { tone: number; was?: number }) => <svg className="tone-line" viewBox="0 0 34 28" aria-hidden="true">{was !== undefined && <path data-was d={LINES[was - 1]} />}<path d={LINES[tone - 1]} data-dot={tone === 5 || undefined} /></svg>;

// ── 답한 뒤 ──

/** 영어 문장: 내 것과 원래 것을 위아래로. 서로에게 없는 단어만 표시한다. 다른 말로 써도 되는 때가 있어 틀렸다고 하지 않는다 */
export function WriteBoth({ quiz, text, diff, end }: { quiz: TypedQuiz; text: string; diff: QuizResult['diff']; /** 원래 문장 곁의 단추 */ end: React.ReactNode }) {
  // 내 문장의 표시는 둘을 바꾸어 견준 것이다
  const mine = text ? markQuiz({ ...quiz, answer: text }, { form: 'typed', text: quiz.answer }).diff ?? [] : [];
  // 견준 것은 단어뿐이다. 사이의 부호와 빈칸은 글에서 그대로 온다
  const line = (whole: string, list: { text: string; ok: boolean }[]) => {
    let at = 0;
    const out = list.map((x, i) => { const from = Math.max(at, whole.replace(/[\u2018\u2019]/g, "'").indexOf(x.text, at)); const gap = whole.slice(at, from); at = from + x.text.length; return <span key={i}>{gap}<span data-other={!x.ok || undefined}>{whole.slice(from, at)}</span></span>; });
    return <>{out}{whole.slice(at)}</>;
  };
  return (
    <div className="order-both">
      {text && <section><h2>내 문장</h2><p lang="en" data-learn>{line(text, mine)}</p></section>}
      <section><h2>원래 문장<span>{end}</span></h2><p lang="en" data-learn>{text && diff ? line(quiz.answer, diff) : quiz.answer}</p></section>
    </div>
  );
}

export function TypedAnswer({ quiz, text, result, item }: { quiz: TypedQuiz; text: string; result: QuizResult; item: Item }) {
  if (quiz.lang === 'en') {
    return (
      <div className="type-field" data-is={result.near ? 'near' : result.ok ? 'right' : 'wrong'} lang="en" data-learn>
        <p>{result.near ? <Slip said={text} right={result.right} /> : <>{!result.ok && text && <del>{text}</del>}<b>{result.right}</b></>}</p>
      </div>
    );
  }
  // 문장이면 답에 글과 병음이 함께 있다(我不餓。 wǒ bú è). 단어의 읽기는 고친 것이 먼저다
  const [han, read] = quiz.kind === 'write' ? answerParts(quiz) : [item.lemma, item.read ?? ''];
  const right = syllables(read, charsOf(han).join('')) ?? [];
  const said = HAN.test(text) ? [] : typing(text);
  const chars = charsOf(han);
  return (
    <div className="type-form">
      <div className="syls" data-many={right.length > 3 || undefined} data-threes={right.length > 4 || undefined} data-learn>
        {right.map((y, i) => {
          const mine = said[i];
          const isLetters = mine?.letters === y.plain;
          const isRight = result.ok || (isLetters && (mine.tone ?? 5) === y.tone);
          const shown = read.slice(y.from, y.to).replace(/[^\p{L}\p{M}]/gu, '');
          return (
            <div key={y.from} className="syl" data-is={isRight ? 'right' : 'wrong'}>
              <b lang="zh-Hant-TW">{chars[i]}</b><span>{!isRight && mine && <del>{shownOf(mine)}</del>}<i>{shown}</i></span>
              {result.tone && <Glyph tone={y.tone} was={isRight ? undefined : mine?.tone ?? 5} />}
            </div>
          );
        })}
      </div>
      {result.tone && (
        <div className="type-hear">
          <Button label="맞는 소리" icon={<Icon name="sound" size={18} />} variant="secondary" size="sm" onClick={() => sound.play('quiz', han, quiz.lang)} />
        </div>
      )}
    </div>
  );
}

/** 한 글자 다른 철자: 맞는 철자에서 다르게 친 글자만 표시한다 */
function Slip({ said, right }: { said: string; right: string }) {
  const [a, b] = [said.toLowerCase(), right.toLowerCase()];
  let from = 0;
  while (from < b.length && a[from] === b[from]) from++;
  let tail = 0;
  while (tail < b.length - from && tail < a.length - from && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const to = b.length - tail;
  const extra = a.slice(from, a.length - tail);
  return <>{right.slice(0, from)}{extra && <del>{extra}</del>}{to > from && <mark>{right.slice(from, to)}</mark>}{right.slice(to)}</>;
}
