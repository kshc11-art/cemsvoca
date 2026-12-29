// 중국어 한 단어의 읽기를 고치는 단추들. 문장의 고치기와 말의 고치기가 함께 쓴다.
import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { LibEntry } from '../../engine/index.ts';
import { libKey } from '../../engine/index.ts';
import { plainOf, retyped, syllables, withTone, type Tone } from '../../lang/pinyin.ts';
import { useApp } from '../app.ts';

const TONES: Tone[] = [1, 2, 3, 4, 5];
const TONE_NAME = ['1성', '2성', '3성', '4성', '경성'];
type ReadingProps = { text: string; /** 고치기 전의 읽기 */ was: string; read: string; /** 자료가 함께 준 중국 발음 */ extra?: string; onChange: (read: string) => void; onWrong: (isWrong: boolean) => void; children?: React.ReactNode };

/**
 * 한 단어의 읽기: 글자마다 성조 다섯, 자료실이 아는 다른 읽기, 로마자를 직접 고치는 칸.
 * 읽기가 없던 단어(was가 '')는 로마자를 적는 칸부터 나온다. 음절마다 성조를 누르기 전에는 넣은 것이 아니다: 성조 없는 읽기로 저장되지 않게
 */
export function Reading({ text, was, read, extra, onChange, onWrong, children }: ReadingProps) {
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
