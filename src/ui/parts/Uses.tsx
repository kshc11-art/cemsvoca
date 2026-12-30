// 답 화면과 카드 뒷면의 쓰임 줄(0.10.0). 종류마다 모양이 달라 이름을 읽지 않아도 알아본다. 무엇을 몇 줄 보일지는 엔진(pickUses)이 정한다.
// 소리 표시는 중국어에만 둔다: 영어는 읽는 말이다.
import { Fragment, useEffect, useMemo, type ReactNode } from 'react';
import type { Item, Lang, LibEntry, Use, UseKind } from '../../engine/index.ts';
import { pickUses, usesOf, withKo } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { sound, useSound } from '../sound.ts';

const NAME: Record<UseKind, string> = { colloc: '함께 쓰는 말', near: '비슷한 말', opposite: '반대말', measure: '양사', literal: '글자대로', formal: '격식 있는 말', error: '흔한 오류', usage: '쓰임', tw: '대만에서는', gloss: '영어 풀이' };

type Word = { word: string; ko: string; lang: Lang };

/** 짝(비슷한 말, 반대말, 격식의 짝)의 뜻을 찾아 둔다. 하루나 한 판을 열 때 한 번이다 */
export function usePartners(items: (Item | LibEntry)[]): void {
  const app = useApp();
  useEffect(() => app.findPartners(items), [app, items]);
}

/** 보일 줄. 뜻을 찾은 짝에는 뜻을 붙인다 */
export function useLines(uses: Use[], itemId: string, after: 'ok' | 'miss'): Use[] {
  const found = useAppState().partners[itemId];
  return useMemo(() => pickUses(withKo(uses, found), after), [uses, found, after]);
}

/** 자세히: 한 말의 쓰임을 자르지 않고 모두. 차례는 엔진(pickUses)의 것 그대로다 */
export function useAllLines(item: Item | LibEntry, lang: Lang): Use[] {
  usePartners(useMemo(() => [item], [item]));
  const found = useAppState().partners[item.id];
  return useMemo(() => {
    let rest = withKo(usesOf(item, lang), found);
    const out: Use[] = [];
    while (rest.length) {
      const kinds = pickUses(rest, 'ok').map((u) => u.kind);
      out.push(...kinds.flatMap((k) => rest.find((u) => u.kind === k) ?? []));
      rest = rest.filter((u) => !kinds.includes(u.kind));
    }
    return out;
  }, [item, lang, found]);
}

/** isAll: 양사가 여럿이면 모두(답 화면은 첫째만) */
export function Uses({ lines, of, isAll }: { lines: Use[]; of: Word; isAll?: boolean }) {
  if (!lines.length) return null;
  return (
    <div className="use-lines">
      {lines.map((use) => (
        <section key={use.kind} className="use-line" data-kind={use.kind}>
          <h3 className={use.kind === 'formal' ? 'vh' : 'use-name'}>{use.kind === 'error' && !use.wrong ? '참고' : NAME[use.kind]}</h3>
          <Body use={use} of={of} isAll={isAll === true} />
        </section>
      ))}
    </div>
  );
}

function Body({ use, of, isAll }: { use: Use; of: Word; isAll: boolean }) {
  const tag = langTag(of.lang);
  const isHeard = use.say && of.lang !== 'en';
  const say = (text: string, shown?: ReactNode) => (isHeard ? <Say text={text} lang={of.lang}>{shown ?? text}</Say> : <span className="use-say" lang={use.note ? undefined : tag} data-learn>{shown ?? text}</span>);
  const texts = use.parts.map((p) => p.text);
  switch (use.kind) {
    case 'colloc': return isHeard ? <div className="use-chips">{texts.map((t) => <Say key={t} text={t} lang={of.lang}>{t}</Say>)}</div> : <Around parts={texts} word={of.word} tag={tag} />;
    // 양사는 셀 때의 모양으로. 자료의 값은 밑줄 친 한 글자이고 나머지는 앱이 둔 틀이다. 양사가 여럿이면 첫째, 나머지는 자세히
    case 'measure': return <>{texts.slice(0, isAll ? undefined : 1).map((m) => <Fragment key={m}>{say(`一${m}${of.word}`, <>一<b>{m}</b>{of.word}</>)}</Fragment>)}</>;
    case 'tw': return use.note ? <Plain text={texts[0]!} tag={tag} /> : <>{texts.map((t) => <div key={t}>{say(t)}</div>)}</>;
    case 'formal': return <Register word={of.word} formal={texts} tag={tag} />;
    case 'opposite': return (
      <div className="use-pair">
        <p><span lang={tag} data-learn>{of.word}</span><small data-learn>{of.ko}</small></p>
        <Icon name="swap" size={20} />
        <ul>{use.parts.map((p) => <li key={p.text}>{say(p.text)}{p.ko && <small data-learn>{p.ko}</small>}</li>)}</ul>
      </div>
    );
    case 'near': return use.parts.some((p) => p.ko)
      ? <dl className="use-near">{use.parts.map((p) => <div key={p.text}><dt>{say(p.text)}</dt><dd data-learn>{p.ko && <Differs ko={p.ko} mine={of.ko} />}</dd></div>)}</dl>
      : <div className="use-list">{use.parts.map((p) => <span key={p.text}>{say(p.text)}</span>)}</div>;
    // 틀린 꼴이라고 확실한 것만 줄을 긋는다
    case 'error': return use.wrong ? <p className="use-note" lang={tag} data-learn><del>{texts[0]}</del>{use.parts[0]!.right && <> <b>{use.parts[0]!.right}</b></>}</p> : <Plain text={texts[0]!} tag={tag} />;
    default: return <Plain text={texts.join(', ')} tag={tag} />;
  }
}

/** 적힌 그대로. 우리말이 섞였으면 우리말의 글꼴로 */
const Plain = ({ text, tag }: { text: string; tag: string }) => <p className="use-note" lang={/[가-힣]/.test(text) ? undefined : tag} data-learn>{text}</p>;

/** 누르면 읽는 조각 */
function Say({ text, lang, children }: { text: string; lang: Lang; children: ReactNode }) {
  const key = `use:${text}`;
  const { playing } = useSound(key);
  return (
    <button type="button" className="use-say" aria-label={`${text} ${playing ? '멈춤' : '듣기'}`} data-learn onClick={() => sound.toggle(key, text, lang)}>
      <span lang={langTag(lang)}>{children}</span><Icon name={playing ? 'stop' : 'sound'} size={18} />
    </button>
  );
}

const meanings = (ko: string): string[] => ko.split(/[,;·/]/).map((t) => t.trim()).filter(Boolean);

/** 비슷한 말의 뜻: 이 단어와 같은 뜻은 흐리게, 다른 뜻은 짙게. 무엇이 다른지가 그대로 보인다 */
function Differs({ ko, mine }: { ko: string; mine: string }) {
  const own = new Set(meanings(mine));
  return <>{meanings(ko).map((t, i) => <span key={t}>{i > 0 && ', '}{own.has(t) ? <i>{t}</i> : <b>{t}</b>}</span>)}</>;
}

/** 그 단어를 한 줄로 맞춘 짧은 문맥. 자료에 짝만 적힌 것은 짐작해 잇지 않고 그대로 늘어놓는다 */
function Around({ parts, word, tag }: { parts: string[]; word: string; tag: string }) {
  const rows = parts.map((text) => ({ text, cut: cutAt(text, word) }));
  const [whole, bare] = [rows.filter((r) => r.cut), rows.filter((r) => !r.cut)];
  return (
    <>
      {whole.length > 0 && <ul className="use-around" lang={tag} data-learn>{whole.map(({ text, cut }) => <li key={text}><span>{cut![0]}</span>{' '}<b>{cut![1]}</b>{' '}<span>{cut![2]}</span></li>)}</ul>}
      {bare.length > 0 && <div className="use-list">{bare.map((r) => <span key={r.text} lang={tag} data-learn>{r.text}</span>)}</div>}
    </>
  );
}

const escaped = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 어형이 달라도(decide, decided) 앞이 같으면 그 단어다 */
export function cutAt(text: string, word: string): [string, string, string] | null {
  const stem = word.includes(' ') ? word : word.slice(0, Math.max(3, word.length - 2));
  const hit = new RegExp(`\\b${escaped(word)}\\b`, 'i').exec(text) ?? new RegExp(`\\b${escaped(stem)}[\\w’']*`, 'i').exec(text);
  return hit && text.trim() !== hit[0] ? [text.slice(0, hit.index).trim(), hit[0], text.slice(hit.index + hit[0].length).trim()] : null;
}

/** 말할 때의 말과 글의 말 */
function Register({ word, formal, tag }: { word: string; formal: string[]; tag: string }) {
  return (
    <div className="use-register">
      <p><small>말</small><b lang={tag} data-learn>{word}</b></p>
      <i aria-hidden="true" />
      <p><small>글</small><b lang={tag} data-learn>{formal.join(', ')}</b></p>
    </div>
  );
}
