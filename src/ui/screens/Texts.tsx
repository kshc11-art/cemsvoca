// 읽을 글: 넣은 영어 글의 목록, 글 넣기, 글 하나의 자세히와 삭제.
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { TextPlan } from '../../engine/index.ts';
import { planText, TEXT, titleOf } from '../../engine/index.ts';
import { sampleText } from '../../content/index.ts';
import { pickFile } from '../../device/index.ts';
import { clock, todayIn, useApp, useAppState } from '../app.ts';
import { dateText, num, titleTag } from '../format.ts';
import { keepSheet, sheetDraft } from '../memory.ts';
import { Fact, Facts } from '../parts/Facts.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { openingOf, readMinutes, type Text, textsOf } from '../reading.ts';
import { Sheet } from '../sheets/Sheet.tsx';

export function Texts() {
  const app = useApp();
  const { snapshot, now } = useAppState();
  const texts = useMemo(() => textsOf(snapshot), [snapshot]);
  const [isAdding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const today = todayIn(snapshot, now);
  if (isAdding) return <AddText onClose={() => setAdding(false)} />;
  return (
    <>
      <Frame
        step="texts" className="frame-texts" top={<TopBar leave={{ label: '홈으로', icon: 'back', onPress: () => app.show('home') }}><Title className="step-title">읽을 글</Title></TopBar>}
        foot={
          <div className="foot-stack">
            <Button label="글 넣기" size="lg" variant="primary" width="100%" onClick={() => setAdding(true)} />
            {!texts.length && <Button label="견본으로 해 보기" size="lg" variant="ghost" width="100%" clickAction={async () => { await app.addTexts(planText(sampleText.text, sampleText.title, snapshot, clock()).packs); }} />}
          </div>
        }
      >
        {texts.length === 0 ? <div className="empty"><h2>넣은 글 없음</h2><p>읽고 싶은 영어 글</p></div> : (
          <ul className="nb-list texts">{texts.map((t) => <TextRow key={t.pack.id} text={t} today={today} onOpen={() => setOpenId(t.pack.id)} />)}</ul>
        )}
      </Frame>
      <TextSheet text={texts.find((t) => t.pack.id === openId) ?? null} onClose={() => setOpenId(null)} />
    </>
  );
}

function TextRow({ text: { pack, progress, words }, today, onOpen }: { text: Text; today: number; onOpen: () => void }) {
  const wpm = progress?.wpm.at(-1);
  const isDone = progress?.status === 'done';
  const when = isDone ? (progress.lastDay === today ? '오늘' : progress.lastDay === undefined ? '읽음' : dateText(progress.lastDay)) : progress?.status === 'active' ? '읽는 중' : `${readMinutes(words)}분`;
  return (
    <li className="nb-row">
      <button type="button" onClick={onOpen}>
        <span className="nb-word" lang={titleTag(pack.title)} data-learn>{pack.title}</span>
        <i className="dots" aria-hidden="true" />
        <span className="nb-when" data-status={isDone ? 'none' : progress?.status === 'active' ? 'due' : undefined}>{when}</span>
        <span className="nb-ko">{num(words)}단어{wpm ? ` · 분당 ${wpm}단어` : ''}</span>
      </button>
    </li>
  );
}

function TextSheet({ text, onClose }: { text: Text | null; onClose: () => void }) {
  const app = useApp();
  const [kept, setKept] = useState(text);
  if (text && text !== kept) setKept(text);
  const [isAsking, setAsking] = useState(false);
  if (!kept) return null;
  const { pack, progress, words } = kept;
  return (
    <Sheet isOpen={text !== null} onClose={onClose} label={`${pack.title} 자세히`} head={<h2 lang={titleTag(pack.title)} data-learn>{pack.title}</h2>}>
      <Facts>
        <Fact name="길이" value={`${num(words)}단어`} />
        {progress?.startedDay !== undefined && <Fact name="읽은 날" value={[...new Set([progress.startedDay, progress.lastDay ?? progress.startedDay])].map(dateText).join(' ~ ')} />}
        {(progress?.wpm.length ?? 0) > 0 && <Fact name="분당 단어" value={progress!.wpm.slice(-4).join(' → ')} />}
        {progress && progress.lookups > 0 && <Fact name="뜻 확인" value={`${progress.lookups}번`} />}
      </Facts>
      <div className="item-acts">
        <Button label="글 삭제" variant="ghost" size="lg" width="100%" onClick={() => setAsking(true)} />
      </div>
      <AlertDialog
        isOpen={isAsking} onOpenChange={(open) => { setAsking(open); }} title="글 삭제" description="만난 표현과 복습은 그대로" actionLabel="삭제" cancelLabel="취소"
        onAction={() => { setAsking(false); onClose(); app.removeText(pack.id); }}
      />
    </Sheet>
  );
}

const PROBLEM: Record<NonNullable<TextPlan['problem']>, string> = {
  empty: '', short: `${TEXT.minWords}단어보다 짧은 글`, 'not-english': '영어가 아닌 글', long: `${num(TEXT.maxWords)}단어 넘는 글`,
};

function AddText({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const { snapshot } = useAppState();
  const [left] = useState(() => sheetDraft<{ text: string; typed: string | null }>('text'));
  const [text, setText] = useState(left?.text ?? '');
  const [typed, setTyped] = useState<string | null>(left?.typed ?? null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);
  const read = useDeferredValue(text);
  const { title: first, body } = useMemo(() => titleOf(read), [read]);
  const plan = useMemo(() => planText(body, first, snapshot, clock()), [body, first, snapshot]);
  const auto = first || openingOf(plan.packs[0]?.lines[0]?.text ?? '');
  const title = typed ?? auto;
  useEffect(() => { if (text) setTrouble(null); }, [text]);

  const fromFile = async () => {
    const file = await pickFile();
    if (!file.ok) return file.error === 'unreadable' ? setTrouble('파일 읽기 안 됨') : undefined;
    // 글자 파일이 아니면 0이 섞여 있다.
    const isText = !file.bytes.subarray(0, 4096).includes(0);
    if (!isText) return setTrouble('글자 파일(.txt) 아님');
    setText(new TextDecoder().decode(file.bytes));
    setTyped(null);
  };
  const add = async () => {
    setBusy(true);
    const { packs } = planText(body, title.trim() || auto, snapshot, clock());
    // 저장하지 못했으면 붙여 넣은 글이 남아 있다가 다시 열 때 나온다
    keepSheet('text', { text, typed });
    if (!await app.addTexts(packs)) { setBusy(false); return setTrouble('저장 안 됨 · 다시 누르기'); }
    keepSheet('text', null);
    onClose();
  };
  const parts = plan.packs.length;
  const says = trouble ?? (plan.problem ? PROBLEM[plan.problem] : `${num(plan.words)}단어 · ${parts > 1 ? `${parts}편으로 나눔` : `${readMinutes(plan.words)}분`}`);
  return (
    <Frame
      step="add-text" className="frame-add" top={<TopBar leave={{ label: '읽을 글', icon: 'back', onPress: onClose }}><Title className="step-title">글 넣기</Title></TopBar>}
      foot={<Button label="넣기" size="lg" variant="primary" width="100%" isLoading={isBusy} isDisabled={plan.problem !== undefined || read !== text} onClick={() => { void add(); }} />}
    >
      <div className="add-text">
        <TextArea label="글" placeholder="붙여 넣기" value={text} onChange={setText} rows={12} width="100%" hasSpellCheck={false} data-learn />
        <div className="add-says">
          <p className="note" role="status" data-trouble={trouble !== null || (plan.problem !== undefined && plan.problem !== 'empty') || undefined}>{says}</p>
          <Button label="파일에서" variant="ghost" size="sm" onClick={() => { void fromFile(); }} />
        </div>
        <TextInput label="제목" value={title} onChange={setTyped} width="100%" hasAutoCorrect={false} data-learn />
      </div>
    </Frame>
  );
}
