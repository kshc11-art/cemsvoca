// 오늘의 물건: 상황마다 그림 하나와 이름표. 모르는 상황이면 이름표만 크게 둔다.
import type { ReactNode } from 'react';
import { langTag } from '../format.ts';
import { Bowl } from './Bowl.tsx';
import { Bus } from './Bus.tsx';
import { Cards } from './Cards.tsx';
import { Cup } from './Cup.tsx';
import { Namecard, NamecardBlank, NamecardFront } from './Namecard.tsx';

type Box = [x: number, y: number, w: number, h: number];
type Def = {
  Art: () => ReactNode;
  /** 이름표 앞에 오는 부분 */
  Front?: () => ReactNode;
  /** 이름표 없이 그릴 때 그 자리에 두는 것 */
  Blank?: () => ReactNode;
  box: Box;
  /** 이름표의 자리: 그림 좌표의 왼쪽, 위, 너비와 기울기 */
  at: { x: number; y: number; w: number; turn: number };
};

const SCENES: Record<string, Def> = {
  cup: { Art: Cup, box: [28, -40, 288, 440], at: { x: 66, y: 142, w: 182, turn: -2.5 } },
  namecard: { Art: Namecard, Front: NamecardFront, Blank: NamecardBlank, box: [22, 38, 296, 368], at: { x: 54, y: 170, w: 232, turn: -2 } },
  ticket: { Art: Bus, box: [6, 18, 328, 388], at: { x: 48, y: 196, w: 244, turn: -3 } },
  cards: { Art: Cards, box: [22, 58, 296, 316], at: { x: 60, y: 186, w: 220, turn: -2 } },
  receipt: { Art: Bowl, box: [16, -6, 328, 410], at: { x: 58, y: 214, w: 206, turn: -3 } },
};

const known = (scene: string | undefined) => (scene && Object.hasOwn(SCENES, scene) ? SCENES[scene]! : null);
const view = ([x, y, w, h]: Box) => `${x} ${y} ${w} ${h}`;

/** 그림만. 화면낭독기에는 읽히지 않는다 */
export function SceneArt({ scene }: { scene?: string }) {
  const def = known(scene);
  if (!def) return null;
  return (
    <svg className="scene-art" viewBox={view(def.box)} aria-hidden="true">
      <def.Art />{def.Blank && <def.Blank />}{def.Front && <def.Front />}
    </svg>
  );
}

/** 첫 화면: 이 과정의 물건들을 두 칸 선반에 늘어놓는다 */
export function Shelf({ scenes }: { scenes: (string | undefined)[] }) {
  const list = [...new Set(scenes.filter((s) => known(s)))].slice(0, 4);
  const rows = [list.slice(0, 2), list.slice(2)].filter((row) => row.length);
  return (
    <div className="shelf" aria-hidden="true">
      {rows.map((row) => <div key={row[0]}>{row.map((scene) => <SceneArt key={scene} scene={scene} />)}</div>)}
    </div>
  );
}

export type SceneLabel = { lang: string; title: string; titleKo: string | null; left: string | null; right: string | null };

export function Scene({ scene, label, stamp }: { scene?: string; label: SceneLabel | null; stamp: string | null }) {
  const def = known(scene);
  if (!def || !label) return <div className="scene scene-plain">{label ? <Tag scene="plain" label={label} stamp={stamp} /> : <p className="scene-none">켠 덱 없음</p>}</div>;
  const [x, y, w, h] = def.box;
  const pct = (n: number, of: number) => `${((n / of) * 100).toFixed(2)}%`;
  return (
    <div className="scene">
      <div className="scene-box" style={{ ['--shape' as string]: w / h }}>
        <svg className="scene-art" viewBox={view(def.box)} aria-hidden="true"><def.Art /></svg>
        <div className="scene-tag" style={{ insetInlineStart: pct(def.at.x - x, w), insetBlockStart: pct(def.at.y - y, h), inlineSize: pct(def.at.w, w), rotate: `${def.at.turn}deg` }}>
          <Tag scene={scene!} label={label} stamp={stamp} />
        </div>
        {def.Front && <svg className="scene-art scene-front" viewBox={view(def.box)} aria-hidden="true"><def.Front /></svg>}
      </div>
    </div>
  );
}

function Tag({ scene, label, stamp }: { scene: string; label: SceneLabel; stamp: string | null }) {
  const { lang, title, titleKo, left, right } = label;
  const length = [...title].length;
  return (
    <div className="tag" data-scene={scene}>
      <p className="tag-title" lang={langTag(lang)} data-length={length <= 3 ? 'short' : length <= 5 ? 'mid' : 'long'} data-learn>{title}</p>
      {titleKo && <p className="tag-ko" data-learn>{titleKo}</p>}
      {(left || right) && <p className="tag-foot"><span>{left}</span><span>{right}</span></p>}
      {stamp && <Stamp day={stamp} />}
    </div>
  );
}

/** 하루를 마친 표시: 대만 가게의 날짜 도장 */
function Stamp({ day }: { day: string }) {
  return (
    <svg className="stamp" viewBox="0 0 96 96" role="img" aria-label={`${day} 완료`}>
      <circle cx="48" cy="48" r="44" fill="none" stroke="currentColor" strokeWidth="4" /><circle cx="48" cy="48" r="37" fill="none" stroke="currentColor" strokeWidth="1.500" />
      <path d="M12 38h72M12 60h72" stroke="currentColor" strokeWidth="1.500" />
      <text x="48" y="31" textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor">오늘</text>
      <text x="48" y="55.500" textAnchor="middle" fontSize="18" fontWeight="700" fill="currentColor">{day}</text>
      <text x="48" y="77" textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor">완료</text>
    </svg>
  );
}
