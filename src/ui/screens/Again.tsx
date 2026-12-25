// 마친 대화와 글을 다시 연다: 대화는 글 없이 듣고 줄마다 따라 말하고, 글은 문장을 듣고 소리 내어 읽는다. 일정, 카드, 하루의 기록은 바뀌지 않는다.
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Pack } from '../../engine/index.ts';
import { finished } from '../../engine/index.ts';
import { keepAwake } from '../../device/index.ts';
import { todayIn, useAppState } from '../app.ts';
import { farText, langName, langTag, titleTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { Recorder } from '../parts/Recorder.tsx';
import { Slow, SoundNote } from '../parts/Turns.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';
import { Listen } from './Listen.tsx';
import { Shadow } from './Shadow.tsx';
import { StepTop } from './StepTop.tsx';

const TO_LIST = '목록으로';

export function Again({ onClose }: { onClose: () => void }) {
  const { snapshot, now } = useAppState();
  const all = useMemo(() => finished(snapshot), [snapshot]);
  const today = todayIn(snapshot, now);
  /** line: 따라 말하는 줄. null이면 전체 듣기 */
  const [open, setOpen] = useState<{ id: string; line: number | null } | null>(null);
  const pack = all.find((x) => x.pack.id === open?.id)?.pack;
  const go = (next: typeof open) => { sound.reset(); setOpen(next); };
  const back = () => go(null);

  if (pack && open) {
    if (pack.kind === 'reading') return <Aloud pack={pack} onLeave={back} />;
    if (open.line === null) return <Listen key={pack.id} pack={pack} kind="again" leave={TO_LIST} next="줄마다 따라 말하기" onNext={() => go({ id: pack.id, line: 0 })} onLeave={back} />;
    const at = open.line;
    return <Shadow key={at} pack={pack} at={at} last="목록으로" leave={TO_LIST} onNext={() => go(at + 1 < pack.lines.length ? { id: pack.id, line: at + 1 } : null)} onLeave={back} />;
  }
  return (
    <Frame step="again" className="frame-texts" top={<TopBar leave={{ label: '표현장으로', icon: 'back', onPress: onClose }}><Title className="step-title">마친 대화와 글</Title></TopBar>}>
      <ul className="nb-list texts">
        {all.map(({ pack: p, endedDay }) => (
          <li key={p.id} className="nb-row">
            <button type="button" onClick={() => go({ id: p.id, line: null })}>
              <span className="nb-word" lang={titleTag(p.title)} data-learn>{p.title}</span>
              <i className="dots" aria-hidden="true" />
              <span className="nb-when" data-status="none">{endedDay === today ? '오늘' : farText(endedDay, today)}</span>
              <span className="nb-ko">{p.titleKo && <span data-learn>{p.titleKo} · </span>}{langName(p.lang)} {p.kind === 'reading' ? '글' : '대화'}</span>
            </button>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const WHOLE_MS = 180_000;

/** 다 읽은 글: 문장을 누르면 그 문장의 소리, 아래에서 전체 듣기와 녹음 */
function Aloud({ pack, onLeave }: { pack: Pack; onLeave: () => void }) {
  const key = `aloud:${pack.id}`;
  const now = useSound(key);
  /** 듣기 시작한 줄: 전체는 0부터 이어 읽는다 */
  const [from, setFrom] = useState(0);
  useEffect(() => keepAwake(), []);
  const trouble = soundTrouble(now, langName(pack.lang));
  const on = now.playing && now.line !== null ? from + now.line : null;
  const paras = useMemo(() => {
    const out: { text: string; i: number }[][] = [];
    pack.lines.forEach((l, i) => { if (i === 0 || l.para !== pack.lines[i - 1]!.para) out.push([]); out.at(-1)!.push({ text: l.text, i }); });
    return out;
  }, [pack]);
  const all = pack.lines.map((l) => l.text);
  const whole = () => { setFrom(0); if (now.playing) sound.stop(); else sound.play(key, all, pack.lang); };
  return (
    <Frame
      step={`aloud:${pack.id}`} className="frame-aloud" top={<StepTop pack={pack} name="소리 내어 읽기" leave={TO_LIST} onLeave={onLeave} />}
      foot={
        <div className="foot-pair" data-end>
          <Button label={now.playing ? '멈춤' : '전체 듣기'} icon={<Icon name={now.playing ? 'stop' : 'play'} size={20} />} size="lg" variant="secondary" width="100%" onClick={whole} />
          <Slow size="lg" onPlay={() => { setFrom(0); sound.slow(key, all, pack.lang); }} />
        </div>
      }
    >
      <div className="passage aloud" lang={langTag(pack.lang)} data-learn>
        {paras.map((list) => (
          <p key={list[0]!.i}>{list.map(({ text, i }) => <button key={i} type="button" className="say" data-on={i === on || undefined} aria-label={`${text} ${i === on ? '멈춤' : '듣기'}`} onClick={() => { if (i === on) return sound.stop(); setFrom(i); sound.play(key, text, pack.lang); }}>{text}</button>)}</p>
        ))}
      </div>
      {trouble && <SoundNote>{trouble}</SoundNote>}
      <Recorder maxMs={WHOLE_MS} />
    </Frame>
  );
}
