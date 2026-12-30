// 배우는 문장. 조각마다 위에 읽는 소리, 아래에 표시(밑줄).
import type { ReactNode } from 'react';
import { prefsOf } from '../../engine/index.ts';
import { useAppState } from '../app.ts';
import { langTag } from '../format.ts';
import { groupsOf, piecesOf, type Group, type Mark, type Piece, type Words as Sentence } from './pieces.ts';

type Props = {
  sentence: Sentence;
  marks?: Mark[];
  /** 병음을 보이지 않으면 자리도 두지 않는다 */
  hasRead?: boolean;
  /** 답을 보기 전의 화면: '답 뒤'면 누른 조각에만 병음이 있다. front: 새 단어의 앞. 병음은 자리만 있다. fix: 읽기를 고치는 중이라 언제나 보인다 */
  when?: 'before' | 'front' | 'answer' | 'fix';
  /** 화면에서 가장 큰 문장, 카드 안, 목록 안 */
  size?: 'hero' | 'card' | 'row';
  /** 누를 수 있는 조각의 이름과 할 일. 없으면 글자만 */
  press?: (group: Group) => { label: string; pressed?: boolean; expanded?: boolean; onPress: () => void } | null;
};

/** 한 줄에 넣을 때 글자가 차지하는 칸과 사이의 빈틈. 문장 부호는 반 칸으로 센다 */
function spread(groups: Group[]): { cells: number; gaps: number } {
  const pieces = groups.flatMap((g) => g.pieces);
  const size = (text: string) => [...text].length;
  return {
    cells: pieces.reduce((n, p) => n + size(p.text) + size(p.head + p.tail) * 0.8, 0),
    gaps: (groups.length - 1) * 6 + (pieces.length - groups.length) * 4,
  };
}

export function Words({ sentence, marks = [], hasRead: canRead = true, when = 'answer', size = 'hero', press }: Props) {
  const { pinyin } = prefsOf(useAppState().snapshot.settings).look;
  const hasRead = canRead && (when === 'fix' || pinyin !== 'hidden');
  const isLater = when === 'before' && pinyin === 'after';
  const lang = langTag(sentence.lang);
  const groups = groupsOf(piecesOf(sentence, marks.flatMap((m) => m.ranges)), marks);
  const { cells, gaps } = spread(groups);
  return (
    <div className="words" data-size={size} data-script={sentence.lang.startsWith('zh') ? 'zh' : 'latin'} style={{ ['--cells' as string]: cells, ['--gaps' as string]: `${gaps}px` }} data-learn>
      <p className="vh" lang={lang}>{sentence.text}</p>
      {groups.map((group) => {
        const first = group.pieces[0]!;
        const act = press?.(group) ?? null;
        const body = <Pieces pieces={group.pieces} lang={lang} hasRead={hasRead} isLater={when === 'front' || (isLater && !group.mark)} />;
        const last = group.pieces.at(-1)!;
        return (
          <span className="word-box" key={first.from}>
            {first.head && <Mute lang={lang}>{first.head}</Mute>}
            {act ? (
              <button
                type="button" className="word" data-state={group.mark?.state} data-from={first.from}
                aria-label={act.label} aria-pressed={act.pressed} aria-expanded={act.expanded} onClick={act.onPress}
              >
                {body}
              </button>
            ) : (
              <span className="word" data-state={group.mark?.state} data-from={first.from} aria-hidden="true">{body}</span>
            )}
            {last.tail && <Mute lang={lang}>{last.tail}</Mute>}
          </span>
        );
      })}
    </div>
  );
}

const Mute = ({ lang, children }: { lang: string; children: ReactNode }) => (
  <span className="word-tail" lang={lang} aria-hidden="true">{children}</span>
);

function Pieces({ pieces, lang, hasRead, isLater }: { pieces: Piece[]; lang: string; hasRead: boolean; isLater: boolean }) {
  return pieces.map((piece, i) => (
    <span className="piece" key={piece.from}>
      {hasRead && <span className="piece-read" data-later={isLater || undefined}>{piece.read || '\u00a0'}</span>}
      <span className="piece-text" lang={lang}>
        {i > 0 && piece.head}{piece.text}{i < pieces.length - 1 && piece.tail}
      </span>
    </span>
  ));
}

/** 문장 속의 그 단어를 짙게 */
export function Marked({ text, at }: { text: string; at: [number, number][] }) {
  const cuts = [...at].sort((a, b) => a[0] - b[0]);
  return <>{cuts.map(([from, to], i) => <span key={from}>{text.slice(cuts[i - 1]?.[1] ?? 0, from)}<b>{text.slice(from, to)}</b></span>)}{text.slice(cuts.at(-1)?.[1] ?? 0)}</>;
}
