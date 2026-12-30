// 예문 보관함(0.14.0): 만난 말의 예문, 대화의 줄, 내 글의 문장을 찾고 듣는 곳. 표현장에서 연다. 적으면 아직 만나지 않은 단어의 예문까지 찾는다.
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import type { BankHit, Lang, LibEntry, Snapshot } from '../../engine/index.ts';
import { sentenceBank, sentenceId, starSentence } from '../../engine/index.ts';
import { useApp, useAppState } from '../app.ts';
import { sentenceAt } from '../fix.ts';
import { langName, num, titleTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { AiMark } from '../parts/Attrs.tsx';
import { LangTabs } from '../parts/Choose.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { findWords, WordSlip, type WordHere } from '../parts/Gloss.tsx';
import { type Mark, type Piece, piecesOf } from '../parts/pieces.ts';
import { Words } from '../parts/Words.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';

const FROM: Record<BankHit['from'], string> = { example: '만난 단어', textbook: '교재', line: '대화', text: '내 글', file: '새 단어' };
const FROMS = Object.keys(FROM) as BankHit['from'][];
const SHOWN = 50;
/** 자료실에서 한 번에 받는 행 */
const ROWS = 60;

/** 표현장의 문장 수와, 적은 글이 든 문장 수 */
export const bankCount = (s: Snapshot, lang: Lang, q = ''): number => sentenceBank(s, { lang, q, limit: 0 }).total;

type Opened = { ref: string; words: WordHere[]; ranges: Mark['ranges'] };

export function Bank({ q: asked, lang: first, onClose }: { q: string; lang: Lang; onClose: () => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [lang, setLang] = useState(first);
  const [q, setQ] = useState(asked);
  const typed = useDeferredValue(q.trim());
  const [only, setOnly] = useState<BankHit['from'] | 'star' | null>(null);
  const [n, setN] = useState(SHOWN);
  const [opened, setOpened] = useState<Opened | null>(null);
  const extra = useRows(lang, typed);
  const all = useMemo(() => sentenceBank(snapshot, { lang, q: typed, limit: Infinity }, extra).hits, [snapshot, lang, typed, extra]);
  const stars = all.filter((h) => h.star).length;
  const list = only === 'star' ? all.filter((h) => h.star) : only ? all.filter((h) => h.from === only) : all;
  const chips = [
    { key: null, name: '전체', n: all.length }, { key: 'star' as const, name: '별표', n: stars },
    ...FROMS.map((key) => ({ key, name: FROM[key], n: all.filter((h) => h.from === key).length })).filter((c) => c.n > 0 || c.key === only),
  ];
  const go = (change: () => void) => { change(); setN(SHOWN); setOpened(null); };
  const open = async (h: BankHit, piece: Piece) => {
    if (opened?.ref === h.ref && opened.ranges.some(([a, b]) => a <= piece.from && piece.to <= b)) return setOpened(null);
    const { words, ranges } = await findWords(app, h, piece, sentenceAt(app.get().snapshot, h.ref)?.spans ?? []);
    setOpened({ ref: h.ref, words, ranges });
  };
  return (
    <Frame step="bank" className="frame-notebook" top={<TopBar leave={{ label: '표현장으로', icon: 'back', onPress: () => { sound.stop(); onClose(); } }}><Title className="step-title">예문 보관함</Title></TopBar>}>
      <div className="nb-tools">
        <LangTabs lang={lang} onChange={(l) => go(() => { setLang(l); setOnly(null); })} />
        <TextInput type="search" label="예문 찾기" isLabelHidden placeholder={lang === 'en' ? '영어, 뜻' : '글자, 병음, 뜻'} value={q} onChange={(v) => go(() => setQ(v))} hasClear startIcon="search" size="md" width="100%" enterKeyHint="search" autoCapitalize="off" hasAutoCorrect={false} />
        <div className="nb-quick" role="group" aria-label="예문의 갈래">
          {chips.map((c) => (
            <ToggleButton key={c.name} label={`${c.name} ${c.n}`} size="sm" isPressed={only === c.key} onPressedChange={() => go(() => setOnly(c.key))}>
              <span className="quick-in">{c.key === 'star' ? <Icon name="star" size={16} filled /> : c.name}<span className="num">{num(c.n)}</span></span>
            </ToggleButton>
          ))}
        </div>
      </div>
      {list.length === 0 ? <div className="empty"><h2>{only === 'star' && !typed ? '별표 없음' : '해당 예문 없음'}</h2>{(typed || only) && <Button label="전체 보기" variant="secondary" size="md" onClick={() => go(() => { setQ(''); setOnly(null); })} />}</div> : (
        <ul className="uses bank">
          {list.slice(0, n).map((h) => <Row key={h.ref} hit={h} snapshot={snapshot} entry={extra.find((e) => e.id === h.itemId)} opened={opened?.ref === h.ref ? opened : null} onOpen={(piece) => void open(h, piece)} onClose={() => setOpened(null)} />)}
        </ul>
      )}
      {list.length > n && <Button label={`${SHOWN}개 더 보기`} variant="ghost" size="md" width="100%" onClick={() => setN(n + SHOWN)} />}
    </Frame>
  );
}

/** 손끝이 단어를 비껴도 이만큼까지는 그 단어다(읽기와 같다) */
const NEAR_PX = 16;
/** 누른 자리의 단어가 문장의 몇째 글자에서 시작하는지 */
function wordAt(box: HTMLElement, x: number, y: number): number | null {
  const near = [...box.querySelectorAll<HTMLElement>('.word[data-from]')].map((el) => { const q = el.getBoundingClientRect(); return { el, far: Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)) }; }).sort((a, b) => a.far - b.far)[0];
  return near && near.far <= NEAR_PX ? Number(near.el.dataset.from) : null;
}

type RowProps = { hit: BankHit; snapshot: Snapshot; entry?: LibEntry; opened: Opened | null; onOpen: (piece: Piece) => void; onClose: () => void };
function Row({ hit, snapshot, entry, opened, onOpen, onClose }: RowProps) {
  const app = useApp();
  const { ref, lang, text, ko, star, from, ai } = hit;
  const key = `bank:${ref}`;
  const now = useSound(key);
  const trouble = soundTrouble(now, langName(lang));
  // 그 단어의 자리. 넣은 글의 문장에는 없다
  const own = useMemo(() => sentenceAt(snapshot, ref, entry)?.spans.filter((sp) => sp.item === hit.itemId) ?? [], [snapshot, ref, entry, hit.itemId]);
  // 같은 자리이면 앞의 것이 선다: 연 말이 먼저
  const marks: Mark[] = [...(opened ? [{ key: 'open', ranges: opened.ranges, state: 'open' } as Mark] : []), ...own.map((sp): Mark => ({ key: sp.item, ranges: sp.r, state: 'key' }))];
  const pack = from === 'line' || from === 'text' ? snapshot.packs.find((p) => ref.startsWith(`${p.id}/`)) : undefined;
  return (
    <li>
      <div>
        {/* 글에서처럼 단어를 단추로 만들지 않고 누른 자리에서 찾는다: 단추는 44px를 차지해 문장이 벌어진다 */}
        <div className="bank-line" onClick={(e) => { const at = wordAt(e.currentTarget, e.clientX, e.clientY); const piece = at !== null && piecesOf(hit, marks.flatMap((m) => m.ranges)).find((p) => p.from === at); if (piece) onOpen(piece); }}><Words sentence={hit} size="row" marks={marks} hasRead={hit.read !== undefined} /></div>
        {(ko || ai) && <p className="use-ko"><span data-learn>{ko}</span>{ai && <AiMark />}</p>}
        {(from !== 'example' || trouble) && <p className="use-from">{from !== 'example' && FROM[from]}{pack && <span lang={titleTag(pack.title)} data-learn> · {pack.title}</span>}{trouble && ` ${trouble}`}</p>}
      </div>
      <div className="speak" data-down>
        <IconButton label={now.playing ? '멈춤' : '문장 듣기'} icon={<Icon name={now.playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(key, text, lang)} />
        <IconButton label="별표" aria-pressed={star} variant="ghost" size="sm" icon={<Icon name="star" size={20} filled={star} />} onClick={() => app.outside((s, c) => starSentence(s, ref, text, !star, c))} />
      </div>
      {opened && <WordSlip key={opened.ranges.join()} words={opened.words} lang={lang} onClose={onClose} />}
    </li>
  );
}

/** 낱말 파일에서 온 것: 적은 글이 예문에 든 행과, 별표를 단 예문의 행(아직 만나지 않은 단어의 예문은 저장되어 있지 않다). 늦게 온 답은 버린다 */
function useRows(lang: Lang, q: string): LibEntry[] {
  const app = useApp();
  const { snapshot: { flags, items, uploads } } = useAppState();
  const [found, setFound] = useState<LibEntry[]>([]);
  const [starred, setStarred] = useState<LibEntry[]>([]);
  useEffect(() => {
    let here = true;
    // 빈 글로도 부른다: 찾을 준비(색인)를 여는 때에 해 두면 첫 글자부터 빠르다
    const timer = setTimeout(() => { app.library.searchLines(lang, q, ROWS).then((rows) => { if (here) setFound(rows); }, () => {}); }, q ? 120 : 0);
    return () => { here = false; clearTimeout(timer); };
  }, [app, lang, q, uploads]);
  const ids = useMemo(() => { const met = new Set(items.map((it) => it.id)); return flags.flatMap((f) => { const k = f.star ? sentenceId(f.sentenceRef) : null; return k?.kind === 'example' && !met.has(k.item) ? [k.item] : []; }).join(' '); }, [flags, items]);
  useEffect(() => {
    let here = true;
    (ids ? app.library.entries(ids.split(' ')) : Promise.resolve([])).then((rows) => { if (here) setStarred(rows); }, () => {});
    return () => { here = false; };
  }, [app, ids]);
  return useMemo(() => [...new Map([...found, ...starred].map((e) => [e.id, e])).values()], [found, starred]);
}
