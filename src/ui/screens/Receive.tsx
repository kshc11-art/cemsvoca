// 자료 바로 받기: 자료의 줄(설정과 열쇠 화면이 함께 쓴다)과 열쇠를 넣는 화면.
import { type ClipboardEvent, type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { List, ListItem } from '@astryxdesign/core/List';
import { Spinner } from '@astryxdesign/core/Spinner';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { FeedRow } from '../../engine/feedTypes.ts';
import type { Clock, Lang } from '../../engine/index.ts';
import { studyDay, wordDecks } from '../../engine/index.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { dateText, dayOfIso, farText, num, titleTag } from '../format.ts';
import { Icon } from '../icons.tsx';
import { Facts } from '../parts/Facts.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { backForKey, type Done, type Errand, isKeyTrouble, keyProblem, leaveForKey, placeOf, rowsOf, tokenUrl, TOKENS_URL, type Trouble, troubleText } from '../receive.ts';
import type { PackReport } from '../../store/index.ts';
import { glyphsOfPacks } from '../imports.ts';
import { GlyphFact, PackReports } from './Import.tsx';

const dayText = (ms: number, c: Clock) => dateText(studyDay({ ...c, ms }));
const isDate = (iso: string | null | undefined): iso is string => /^\d{4}-\d{2}-\d{2}/.test(iso ?? '');
const sizeText = (bytes: number) => (bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))}KB` : `${(bytes / 1e6).toFixed(1)}MB`);
const amount = ({ count, kind, file }: FeedRow) => (count === null ? sizeText(file.size) : `${num(count)}${kind === 'packs' ? '편' : '개'}`);

/** 만료가 이만큼 남으면 알린다 */
const EXPIRES_SOON = 14;

/** 까닭과 할 일. detail은 아이폰에서만 생기는 일을 읽어 줄 수 있게 작게 붙인다 */
function Why({ trouble, hasTitle = true }: { trouble: Trouble; /** 화면의 제목이 까닭이면 false */ hasTitle?: boolean }) {
  const { snapshot } = useAppState();
  const { title, todo } = troubleText(trouble, placeOf(snapshot.settings.feed));
  return <span className="why">{hasTitle && <b>{title}</b>}{todo && <span>{todo}</span>}{trouble.detail && <small data-learn={trouble.problem === 'rejected' || undefined}>{trouble.detail}</small>}</span>;
}

/** 받을 수 있는 자료의 줄 */
export function FeedList({ onNewDeck }: { onNewDeck?: (lang: Lang) => void }) {
  const app = useApp();
  const { snapshot, receive: { busy, done, gone, trouble } } = useAppState();
  const rows = rowsOf(snapshot.settings.feed);
  const c = clock();
  const lineOf = (row: FeedRow) => {
    if (busy === row.file.path) return `받는 중 · ${sizeText(row.file.size)}`;
    if (row.state === 'too-new') return '앱 업데이트 후 받기';
    if (row.state === 'same') return `${amount(row)} · 받음 ${dayText(row.gotAt!, c)}`;
    return [amount(row), isDate(row.madeAt) && `${dateText(dayOfIso(row.madeAt.slice(0, 10)))} 자료`, row.gotAt !== null && `전에 받음 ${dayText(row.gotAt, c)}`].filter(Boolean).join(' · ');
  };
  const said = <div className="note set-report" role="status">{gone.map((title) => <p key={title}><span data-learn>{title}</span> · 올린 곳에 없음</p>)}</div>;
  if (!rows.length) return <>{said}<p className="note">올라온 자료 없음</p></>;
  return (
    <>
      <List hasDividers className="set-list feed-list">
        {rows.map((row) => {
          const end = done[row.file.path];
          return (
            <ListItem
              key={row.file.path} align="start" data-state={row.state} label={<span lang={titleTag(row.title)} data-learn>{row.title}</span>}
              description={<><span className="feed-line">{lineOf(row)}</span>{end && <Ended end={end} onNewDeck={onNewDeck} />}</>}
              endContent={row.state !== 'too-new' && (
                <Button
                  label={row.state === 'same' ? '다시 받기' : '받기'} aria-label={`${row.title} ${row.state === 'same' ? '다시 받기' : '받기'}`} variant={row.state === 'same' ? 'ghost' : 'secondary'} size="sm"
                  isLoading={busy === row.file.path} isDisabled={(busy !== null && busy !== row.file.path) || trouble?.problem === 'offline' || trouble?.problem === 'bad-key'} onClick={() => { void app.receive.receive(row.file); }}
                />
              )}
            />
          );
        })}
      </List>
      {said}
    </>
  );
}

const saidOf = ({ added, changed, same }: { added: number; changed: number; same: number }, unit = '') =>
  [added > 0 && `새로 ${num(added)}${unit}`, changed > 0 && `바뀜 ${num(changed)}${unit}`, same > 0 && `그대로 ${num(same)}${unit}`].filter(Boolean).join(' · ');

function Ended({ end, onNewDeck }: { end: Done; onNewDeck?: (lang: Lang) => void }) {
  const { snapshot } = useAppState();
  if (!end.ok) return <span role="alert"><Why trouble={end.trouble} /></span>;
  if (end.kind === 'packs') {
    const { packs } = end.result;
    const count = (result: PackReport['result']) => packs.filter((p) => p.result === result).length;
    const fresh = new Set(packs.filter((p) => p.result === 'added' || p.result === 'replaced').map((p) => p.id));
    const bad = packs.filter((p) => p.result === 'failed' || p.result === 'older');
    return (
      <span className="feed-end" role="status">
        <b>{saidOf({ added: count('added'), changed: count('replaced'), same: count('same') }, '편')}</b>
        {bad.length > 0 && <PackReports result={{ ...end.result, packs: bad }} />}
        {fresh.size > 0 && <Facts><GlyphFact needs={() => glyphsOfPacks(snapshot.packs.filter((p) => fresh.has(p.id)))} /></Facts>}
      </span>
    );
  }
  const hasDeck = wordDecks(snapshot).some((d) => d.query?.lang === end.lang);
  return (
    <span className="feed-end" role="status">
      <b>{saidOf(end.counts)}</b>
      <Facts><GlyphFact needs={() => end.glyphs} /></Facts>
      {onNewDeck && !hasDeck && <Button label="덱 만들기" variant="secondary" size="sm" onClick={() => onNewDeck(end.lang)} />}
    </span>
  );
}

/** 설정의 열쇠 줄: 끝 네 글자, 만료일, 삭제나 고치기 */
export function KeyRow() {
  const app = useApp();
  const { snapshot, now, receive: { hint, trouble, isLooking } } = useAppState();
  const [isAsking, setAsking] = useState(false);
  const expires = snapshot.settings.feed?.keyExpires;
  const today = studyDay(now);
  const left = isDate(expires) ? dayOfIso(expires.slice(0, 10)) - today : null;
  const isSoon = left !== null && left <= EXPIRES_SOON;
  const mustFix = isKeyTrouble(trouble) || isSoon;
  if (hint === null) return <List className="set-list"><ListItem label="자료 받기" description="처음 한 번 열쇠 넣기" endContent={<Icon name="next" size={18} />} onClick={() => app.show('key')} /></List>;
  return (
    <>
      <List className="set-list key-list">
        <ListItem
          label={<>열쇠 <span className="num">…{hint}</span></>}
          description={trouble ? (
            <><Why trouble={trouble} />{!mustFix && trouble.problem !== 'kept' && <Button label="다시 확인" variant="secondary" size="sm" isLoading={isLooking} onClick={() => { void app.receive.look(); }} />}</>
          ) : isLooking ? '확인 중' : left === null ? '있음' : <span className={isSoon ? 'feed-soon' : undefined}>만료 {farText(today + left, today)}</span>}
          endContent={mustFix ? <Button label={isKeyTrouble(trouble) ? '고치기' : '새로 넣기'} variant="secondary" size="sm" onClick={() => app.show('key')} />
            : <Button label="열쇠 삭제" variant="ghost" size="sm" onClick={() => setAsking(true)} />}
        />
      </List>
      <ForgetKey isOpen={isAsking} onClose={() => setAsking(false)} />
    </>
  );
}

function ForgetKey({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const app = useApp();
  return (
    <AlertDialog
      isOpen={isOpen} onOpenChange={(open) => { if (!open) onClose(); }} title="열쇠 삭제" description="이 기기에서만 삭제 · 받은 자료는 그대로" actionLabel="삭제" cancelLabel="취소"
      onAction={() => { onClose(); void app.receive.forget(); }}
    />
  );
}

// ── 열쇠를 넣는 화면 ─────────────────────────────────

const NOT_KEY = { wide: { title: '다른 저장소까지 열리는 열쇠', todo: 'classic이 아닌 Fine-grained token만' }, other: { title: 'GitHub 열쇠 아님', todo: 'github_pat_로 시작하는 글자' } };

export function KeyScreen() {
  const app = useApp();
  const { snapshot, receive: { hint, trouble, tried, isLooking, busy } } = useAppState();
  const place = placeOf(snapshot.settings.feed);
  const repo = place.repo.split('/')[1];
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState<'wide' | 'other' | null>(null);
  /** 만료가 다가와 새 열쇠를 넣으려고 연 때에도 넣는 칸부터 보인다 */
  const [isNew, setNew] = useState(() => { const errand = backForKey(); return errand ? errand === 'new' : hint === null || trouble === null; });
  const [isCopied, setCopied] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const isWrong = wrong !== null || Boolean(tried?.trouble) || trouble?.problem === 'bad-key';
  // 틀렸다는 말이 칸을 아래 단추 뒤로 밀지 않게 한다
  useLayoutEffect(() => { if (isWrong) form.current?.scrollIntoView({ block: 'end' }); }, [isWrong, wrong, tried, trouble]);
  // 주소에 시각이 들어 있어 화면을 열 때 한 번 만든다
  const [url] = useState(() => tokenUrl(place, new Date()));
  useEffect(() => () => { leaveForKey(null); app.receive.leaveTried(); }, [app]);

  const enter = async (value: string) => {
    const problem = keyProblem(value);
    setText('');
    setWrong(problem);
    if (problem) return;
    setNew(false);
    await app.receive.enter(value);
  };
  // 붙여 넣은 글자는 화면에 두지 않고 그 자리에서 확인한다
  const onPaste = (e: ClipboardEvent) => {
    const value = e.clipboardData.getData('text');
    if (!value.trim()) return;
    e.preventDefault();
    void enter(value);
  };
  const onSubmit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) void enter(text); };
  const copy = () => { void navigator.clipboard.writeText(url).then(() => { setCopied(true); leaveForKey('new'); }, () => {}); };

  const isEntering = hint === null || isNew || Boolean(tried?.trouble) || trouble?.problem === 'bad-key';
  const isRight = !isEntering && !trouble;
  // 목록을 보는 일은 뒤에서도 하고 받는 도중에도 한다. 붙여 넣으려는 화면을 그것이 가리지 않게 한다
  const isChecking = (tried !== null && !tried.trouble) || (isLooking && !isEntering && busy === null);
  const step = isChecking ? 'checking' : isRight ? 'right' : isEntering ? 'enter' : 'fix';
  const fresh = rowsOf(snapshot.settings.feed).filter((r) => r.state === 'new').length;
  const back = () => app.show('settings');
  const github = (label: string, href: string, variant: 'primary' | 'secondary', errand: Errand) => (
    <Button label={label} size="lg" variant={variant} width="100%" href={href} target="_blank" rel="noopener noreferrer" onClick={() => leaveForKey(errand)} />
  );
  /** 저장된 열쇠가 있으면 어느 때나 지울 수 있다 */
  const saved = hint !== null && <p className="note">열쇠 …{hint} 저장됨 <Button label="열쇠 삭제" variant="ghost" size="sm" onClick={() => setAsking(true)} /></p>;
  return (
    <Frame
      step={`key:${step}`} className="frame-key" top={<TopBar leave={{ label: '설정으로', icon: 'back', onPress: back }}><p className="step-title">자료 받기</p></TopBar>}
      foot={step !== 'checking' && (
        <div className="foot-stack">
          {step === 'enter' && <>{github('GitHub 열기', url, 'primary', 'new')}<Button label={isCopied ? '주소 복사됨' : 'Safari에서 열 주소 복사'} size="md" variant="ghost" width="100%" onClick={copy} /></>}
          {step === 'fix' && (
            <>
              <Button label="다시 확인" size="lg" variant="primary" width="100%" onClick={() => { void app.receive.look(); }} />
              {isKeyTrouble(trouble) && github('GitHub에서 고치기', TOKENS_URL, 'secondary', 'fix')}
              <Button label="다른 열쇠 넣기" size="md" variant="ghost" width="100%" onClick={() => setNew(true)} />
            </>
          )}
          {step === 'right' && (
            <>
              {fresh > 0 && <Button label={fresh > 1 ? `모두 받기 ${fresh}` : '받기'} size="lg" variant="primary" width="100%" isLoading={busy !== null} onClick={() => { void app.receive.receiveAll(); }} />}
              <Button label="닫기" size={fresh ? 'md' : 'lg'} variant={fresh ? 'ghost' : 'primary'} width="100%" onClick={back} />
            </>
          )}
        </div>
      )}
    >
      {step === 'checking' && <><Title>열쇠 확인 중</Title><p className="import-wait" role="status"><Spinner size="md" /> …{tried?.hint ?? hint}</p></>}
      {step === 'right' && (
        <>
          <Title><span className="key-right"><Icon name="right" size={26} />열쇠 맞음</span></Title>
          <p className="note num">…{hint}{isDate(snapshot.settings.feed?.keyExpires) && ` · 만료 ${farText(dayOfIso(snapshot.settings.feed.keyExpires.slice(0, 10)), studyDay(clock()))}`}</p>
          <FeedList />
        </>
      )}
      {step === 'fix' && trouble && (
        <>
          <Title>{troubleText(trouble, place).title}</Title>
          <div role="alert">
            {trouble.problem === 'not-found' && <p className="key-way">열쇠 목록의 CEMS … → Edit</p>}
            <Why trouble={trouble} hasTitle={false} />
          </div>
          {trouble.problem === 'not-found' && trouble.detail !== '403' && <GithubForm repo={repo!} />}
          {saved}
        </>
      )}
      {step === 'enter' && (
        <>
          <Title>자료 저장소의 열쇠</Title>
          <ol className="key-steps">
            <li>
              <h2>GitHub에서 만들기</h2>
              <p className="note">바꿀 것 하나</p>
              <GithubForm repo={repo!} />
              <p className="note">나머지는 채워져 있음 · 만료 1년, 읽기만</p>
              <p><b>Generate token</b> → 나온 글자 복사</p>
              <p className="note">확인 창이 나오면 한 번 더 · 한 번만 보임</p>
            </li>
            <li>
              <h2>여기에 붙여 넣기</h2>
              {isWrong && (
                <div role="alert" className="key-why">
                  {wrong ? <span className="why"><b>{NOT_KEY[wrong].title}</b><span>{NOT_KEY[wrong].todo}</span></span> : <Why trouble={(tried?.trouble ?? trouble)!} />}
                  {tried?.trouble && hint !== null && <p>쓰던 열쇠 …{hint} 그대로</p>}
                </div>
              )}
              <form className="key-paste" ref={form} onSubmit={onSubmit}>
                <TextInput label="열쇠" isLabelHidden placeholder="github_pat_…" value={text} onChange={setText} onPaste={onPaste} width="100%" autoCapitalize="off" autoComplete="off" hasSpellCheck={false} hasAutoCorrect={false} enterKeyHint="done" data-learn />
                <Button label="확인" type="submit" variant="secondary" size="lg" isDisabled={!text.trim()} />
              </form>
            </li>
          </ol>
          {saved}
        </>
      )}
      <ForgetKey isOpen={isAsking} onClose={() => { setAsking(false); }} />
    </Frame>
  );
}

/** GitHub의 화면에서 골라야 하는 한 곳을 그대로 옮긴 그림 */
const GithubForm = ({ repo }: { repo: string }) => (
  <figure className="key-form" role="img" aria-label={`GitHub 화면의 Repository access에서 Only select repositories, 그 아래 Select repositories에서 ${repo}`}>
    <b>Repository access</b>
    <span><i />Public repositories</span>
    <span><i />All repositories</span>
    <span data-on><i />Only select repositories</span>
    <span className="key-select">Select repositories <u>{repo}</u></span>
  </figure>
);
