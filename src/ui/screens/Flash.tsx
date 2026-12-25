// 플래시카드(0.9.0): 단어를 보고 뜻을, 뜻을 보고 단어를. 뒤에는 언제나 예문이 있다. 앞은 누르면 넘어가고, 답은 복습과 같은 자리의 단추 둘이다.
// 끝에는 몰랐던 단어를 모아 보이고, 아직 복습에 없는 것을 한 번에 넣는다.
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Switch } from '@astryxdesign/core/Switch';
import type { Flash as Card, FlashState } from '../../engine/index.ts';
import { flashAgain, flashMissed, flashOf, groupOf } from '../../engine/index.ts';
import { keepAwake } from '../../device/index.ts';
import { clock, FLASH_SOUND, isFlash, useApp, useAppState } from '../app.ts';
import { isAiSentence } from '../attrs.ts';
import { GROUP, langName, langTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { recall, remember } from '../memory.ts';
import { AiMark } from '../parts/Attrs.tsx';
import { Frame, Progress, Title, TopBar } from '../parts/Frame.tsx';
import { FixButton } from '../sheets/FixSheet.tsx';
import { sound, soundTrouble, useSound } from '../sound.ts';

export function Flash() {
  const { practice } = useAppState();
  useEffect(() => keepAwake(), []);
  if (!practice || !isFlash(practice)) return null;
  const card = flashOf(practice);
  return card ? <Side key={`${practice.logBase}:${practice.seq}`} p={practice} card={card} /> : <Over p={practice} />;
}

const PINYIN = 'cems.pinyin';
const LINE_SOUND = `${FLASH_SOUND}:line`;

function Side({ p, card }: { p: FlashState; card: Card }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [isOpen, setOpen] = useState(false);
  const [hasPinyin, setPinyin] = useState(() => recall<boolean>(PINYIN) === true);
  const isZh = card.lang !== 'en';
  const isFromKo = p.dir === 'fromKo';
  const tag = langTag(card.lang);
  const [word, line] = [useSound(FLASH_SOUND), useSound(LINE_SOUND)];
  const trouble = soundTrouble(word, langName(card.lang)) ?? soundTrouble(line, langName(card.lang));
  // 아이폰은 누른 순간에만 소리를 낸다: 뒤집는 누름이 그 단어를 읽는다
  const flip = () => { setOpen(true); sound.play(FLASH_SOUND, card.word, card.lang); };
  const answer = (known: boolean) => { sound.stop(); app.answerFlash(p.seq, known); };
  const item = p.items[card.itemId];
  const row = p.fresh[card.itemId];
  const notes = usageOf({ ...item?.extra, ...row?.extra }, item?.note ?? row?.note);
  const isAi = isAiSentence(snapshot, card.sentence.ref) || row?.ex[Number(card.sentence.ref.split(':').at(-1)) - 1]?.ai === true;
  const turnName = isFromKo ? '뜻 → 단어' : '단어 → 뜻';
  return (
    <Frame
      step={`flash:${p.seq}:${isOpen}`} isOpen={isOpen} className="frame-flash"
      top={<TopBar leave={{ label: '연습 닫기', onPress: () => { sound.stop(); app.show('pick'); } }} end={<span className="count num">{p.at + 1} / {p.flash.length}</span>}><Progress index={p.at} total={p.flash.length} label="플래시카드" /></TopBar>}
      foot={
        <div className="foot-stack">
          {!isOpen && (
            <div className="flash-set">
              <Button label={`방향 ${turnName}`} variant="ghost" size="md" icon={<Icon name="swap" size={18} />} onClick={() => app.turnFlash(isFromKo ? 'toKo' : 'fromKo')}>{turnName}</Button>
              {p.at > 0 && p.lastLog !== undefined && <Button label="앞 장 다시" variant="ghost" size="md" onClick={() => app.backFlash()} />}
              {isZh && !isFromKo && <Switch label="병음" labelPosition="start" value={hasPinyin} onChange={(on) => { setPinyin(on); remember(PINYIN, on); }} />}
            </div>
          )}
          {isOpen ? (
            <div className="flash-say">
              <Button label="몰랐음" size="lg" variant="secondary" width="100%" onClick={() => answer(false)} />
              <Button label="알았음" size="lg" variant="primary" width="100%" onClick={() => answer(true)} />
            </div>
          ) : <Button label={isFromKo ? '단어 보기' : '뜻 보기'} size="lg" variant="primary" width="100%" onClick={flip} />}
        </div>
      }
    >
      {!isOpen ? (
        <div className="flash" data-front>
          <Title isHidden>{isFromKo ? '뜻' : '단어'}</Title>
          {isFromKo ? <p className="flash-ko" data-learn>{card.ko}</p> : <p className="flash-word" lang={tag} data-learn>{card.word}</p>}
          {isFromKo ? <p className="note">{GROUP[groupOf(item ?? row!)]}</p> : isZh && hasPinyin && <p className="flash-read" data-learn>{card.read}</p>}
          {/* 카드 어디를 눌러도 넘어간다. 이름은 아래의 단추가 갖는다 */}
          <button type="button" className="sooner" tabIndex={-1} aria-hidden="true" onClick={flip} />
        </div>
      ) : (
        <div className="flash">
          <Title isHidden>답</Title>
          <div className="flash-head">
            <p className="flash-word" lang={tag} data-learn>{card.word}</p>
            <p className="flash-read">{card.read && <span data-learn>{card.read}</span>}<IconButton label={word.playing ? '멈춤' : '단어 듣기'} icon={<Icon name={word.playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(FLASH_SOUND, card.word, card.lang)} /></p>
            <p className="flash-ko" data-learn>{card.ko}</p>
          </div>
          <div className="flash-line">
            <p className="use-text" lang={tag} data-learn><Marked text={card.sentence.text} at={card.sentence.r} /></p>
            <div className="flash-under">
              <p className="use-ko"><span data-learn>{card.sentence.ko}</span>{isAi && <AiMark />}</p>
              <IconButton label={line.playing ? '멈춤' : '문장 듣기'} icon={<Icon name={line.playing ? 'stop' : 'sound'} />} variant="ghost" size="sm" onClick={() => sound.toggle(LINE_SOUND, card.sentence.text, card.lang)} />
              <FixButton target={{ ref: card.sentence.ref, itemIds: [card.itemId], ...(row && { entry: row }) }} />
            </div>
            {notes.map(([name, value]) => <p key={name} className="flash-note"><span>{name}</span> <span data-learn>{value}</span></p>)}
            {trouble && <p className="note" role="status">{trouble}</p>}
          </div>
        </div>
      )}
    </Frame>
  );
}

/** 문장 속의 그 단어를 짙게 */
function Marked({ text, at }: { text: string; at: [number, number][] }) {
  const cuts = [...at].sort((a, b) => a[0] - b[0]);
  return <>{cuts.map(([from, to], i) => <span key={from}>{text.slice(cuts[i - 1]?.[1] ?? 0, from)}<b>{text.slice(from, to)}</b></span>)}{text.slice(cuts.at(-1)?.[1] ?? 0)}</>;
}

/** 뒤에 작게 적는 쓰임새: 자료에 있을 때만, 둘까지 */
const USAGE: [key: string, name: string][] = [['colloc', '함께 쓰는 말'], ['measure', '양사'], ['separable', '목적어 끼우기'], ['error', '흔한 오류']];
function usageOf(extra: Record<string, string>, note?: string): [name: string, value: string][] {
  const out = USAGE.flatMap(([key, name]): [string, string][] => (extra[key] ? [[key === 'error' && !/[A-Za-z]/.test(extra[key]) ? '참고' : name, extra[key]]] : []));
  if (note) out.push(['쓰임', note]);
  return out.slice(0, 2);
}

function Over({ p }: { p: FlashState }) {
  const app = useApp();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const missed = p.flash.filter((_, i) => p.known[i] === false);
  const open = new Set(flashMissed(p).map((x) => x.itemId));
  const added = new Set(p.added);
  const ids = [...open].filter((id) => !off.has(id));
  const again = flashAgain(p, clock());
  const flip = (id: string) => { const next = new Set(off); if (!next.delete(id)) next.add(id); setOff(next); };
  const known = p.known.filter(Boolean).length;
  const done = <Button label="닫기" size="lg" variant={ids.length ? 'ghost' : 'primary'} width="100%" onClick={app.closePractice} />;
  return (
    <Frame
      step="flash-done" className="frame-flash-done" top={<TopBar leave={{ label: '닫기', onPress: app.closePractice }} />}
      foot={
        <div className="foot-stack">
          {again && <Button label={`틀린 ${missed.length}장 다시`} size="md" variant="ghost" width="100%" onClick={() => app.againFlash()} />}
          {ids.length > 0 ? <Button label={`${ids.length}개 복습에 넣기`} size="lg" variant="primary" width="100%" onClick={() => app.addFlash(ids)} /> : done}
        </div>
      }
    >
      <Title>{`${p.flash.length}장 완료`}</Title>
      <p className="note">{[`${Math.max(1, Math.round(p.secs / 60))}분`, `알았음 ${known}`, added.size > 0 && `복습에 넣음 ${added.size}`].filter(Boolean).join(' · ')}</p>
      {missed.length > 0 && (
        <section className="flash-missed">
          <h2 className="label">몰랐음 <span className="num">{missed.length}</span></h2>
          <ul className="nb-list">{missed.map((c) => {
            const row = <><span className="nb-word" data-learn><span lang={langTag(c.lang)}>{c.word}</span> {c.read && <span className="nb-read">{c.read}</span>}</span><span className="nb-ko"><span data-learn>{c.ko}</span></span></>;
            return (
              <li key={c.itemId} className="nb-row">
                {open.has(c.itemId)
                  ? <button type="button" className="ready" aria-pressed={!off.has(c.itemId)} onClick={() => flip(c.itemId)}><span className="tick" aria-hidden="true">{!off.has(c.itemId) && <Icon name="check" size={18} />}</span>{row}</button>
                  : <div className="flash-in">{row}<span className="note">{added.has(c.itemId) ? '내일부터' : '복습 중'}</span></div>}
              </li>
            );
          })}</ul>
        </section>
      )}
    </Frame>
  );
}
