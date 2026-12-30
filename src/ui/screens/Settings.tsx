// 설정: 덱과 하루 시간, 단어 자료, 백업. 파일은 [가져오기] 하나로 받아 내용으로 가린다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { List, ListItem } from '@astryxdesign/core/List';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import type { Lang, Preset, Upload } from '../../engine/index.ts';
import type { BackupError, Erase, ImportResult } from '../../store/index.ts';
import { fileKind, StoreError } from '../../store/index.ts';
import { pickFile, saveFile, soundCheck } from '../../device/index.ts';
import { APP_VERSION } from '../../version.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { useBackup, usePrepared } from '../backup.ts';
import { dateText, langName, num } from '../format.ts';
import { Icon } from '../icons.tsx';
import type { Opened } from '../imports.ts';
import { fixRows, flagReport, prefsOf, studyDay, wordDecks } from '../../engine/index.ts';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { DeckSheet } from '../sheets/DeckSheet.tsx';
import { DataCheck, Fixes, gapsOf, todosOf } from './Fixes.tsx';
import { Import, PackReports } from './Import.tsx';
import { FeedList, KeyRow } from './Receive.tsx';
import { SoundCheck } from './SoundCheck.tsx';
import { changedIn, PART_NAME, type Part, PRESET_NAME, PrefsPart, useSummary } from './Prefs.tsx';
import { recentErrors } from '../memory.ts';
import { rowsOf } from '../receive.ts';
import { sound, wayName } from '../sound.ts';

const BACKUP_TROUBLE: Record<BackupError, string> = {
  'not-json': '백업 파일 아님', format: '백업 파일 아님', newer: '더 새 앱의 백업 · 앱을 다시 연 후 복원', checksum: '손상된 파일 · 기록 그대로', broken: '빠진 내용 있음 · 기록 그대로',
};

type Row = 'backup' | 'restore' | 'import' | 'upload' | 'fixes' | 'records' | 'flags' | 'errors' | 'erase';
type Report = { of: Row; text: string; packs?: Extract<ImportResult, { ok: true }> };

export function Settings() {
  const app = useApp();
  const { snapshot, receive: { hint } } = useAppState();
  const { lastBackupAt } = snapshot.settings;
  const prefs = prefsOf(snapshot.settings);
  const summary = useSummary();
  const [part, setPart] = useState<Part | null>(null);
  const uploads = snapshot.uploads ?? [];
  const [report, setReport] = useState<Report | null>(null);
  /** 복원 확인. bytes: [가져오기]로 받은 파일이 백업일 때 */
  const [asking, setAsking] = useState<{ bytes?: Uint8Array } | null>(null);
  /** 닫히는 동안에도 이름이 남아 있게 연 것과 열림을 나눈다 */
  const [removing, setRemoving] = useState<{ upload: Upload; isOpen: boolean } | null>(null);
  const [opened, setOpened] = useState<{ file: Opened; n: number } | null>(null);
  const [deckSheet, setDeckSheet] = useState<{ newIn?: Lang } | null>(null);
  const [isSound, setSound] = useState(false);
  const [isFixes, setFixes] = useState(false);
  const [isCheck, setCheck] = useState(false);
  const todos = useMemo(() => todosOf(snapshot), [snapshot]);
  const gaps = gapsOf(todos);
  const [isErase, setErase] = useState(false);
  const fixes = useMemo(() => fixRows(snapshot), [snapshot]);
  const changed = fixes.filter((r) => r.changed).length;
  const table = usePrepared(app.exportFixes);
  const records = usePrepared(app.exportRecords);
  const flagged = snapshot.flags.filter((f) => !f.resolved).length;
  const exportTable = (of: 'fixes' | 'records') => {
    void (of === 'fixes' ? table : records).take().then(async (file) => {
      if (!file) return setReport({ of, text: '표 준비 안 됨' });
      if (await saveFile(file.name, file.text, 'text/csv') !== 'cancelled') setReport({ of, text: `내보냄 · ${file.name}` });
    });
  };
  const copy = (of: 'flags' | 'errors', text: string) => { void navigator.clipboard.writeText(text).then(() => setReport({ of, text: '복사됨' }), () => setReport({ of, text: '복사 안 됨' })); };
  const [errors] = useState(recentErrors);
  /** 읽거나 저장하는 중인 줄 */
  const [busy, setBusy] = useState<Row | null>(null);

  useEffect(() => { app.receive.glance(); }, [app]);
  const fresh = hint === null ? 0 : rowsOf(snapshot.settings.feed).filter((r) => r.state === 'new').length;

  const failed = (of: Row) => (error: unknown) => {
    setBusy(null);
    setReport({ of, text: error instanceof StoreError && error.code === 'full' ? '저장 공간 부족 · 기록 그대로' : '저장 안 됨 · 기록 그대로' });
  };
  const backup = useBackup();
  const save = () => { void backup.save().then((done) => { if (done) setReport({ of: 'backup', text: done.text }); }); };
  /** 파일 하나를 받는다. 누름 안에서 부른다 */
  const pick = (of: Row, use: (file: { name: string; bytes: Uint8Array }) => Promise<void>) => {
    void pickFile().then(async (file) => {
      if (!file.ok) return file.error === 'unreadable' ? setReport({ of, text: '파일 읽기 안 됨' }) : undefined;
      setBusy(of);
      await use(file);
      setBusy(null);
    }).catch(failed(of));
  };
  const restore = async (bytes: Uint8Array) => {
    const result = await app.restoreBackup(bytes);
    setReport({ of: 'restore', text: result.ok ? `복원 완료 · ${backupDay(result.exportedAt)} 백업` : BACKUP_TROUBLE[result.error] });
  };
  const onRestore = () => {
    const given = asking?.bytes;
    setAsking(null);
    if (!given) return pick('restore', ({ bytes }) => restore(bytes));
    setBusy('restore');
    void restore(given).then(() => setBusy(null)).catch(failed('restore'));
  };
  const onImport = () => pick('import', async ({ name, bytes }) => {
    const kind = await fileKind(bytes);
    if (kind === 'backup') return setAsking({ bytes });
    if (kind !== 'packs') return setOpened((old) => ({ file: { name, bytes, kind }, n: (old?.n ?? 0) + 1 }));
    const result = await app.importPacks(new TextDecoder().decode(bytes));
    setOpened(null);
    setReport({ of: 'import', ...(result.ok ? { text: `파일의 자료 ${result.packs.length}개`, packs: result } : { text: '학습 자료 파일 아님 · 바뀐 것 없음' }) });
  });
  const remove = (upload: Upload) => {
    setRemoving({ upload, isOpen: false });
    setBusy('upload');
    void app.removeUpload(upload.id).then(() => { setBusy(null); setReport({ of: 'upload', text: `${upload.name} 삭제` }); }).catch(failed('upload'));
  };
  const said = (of: Row) => (busy === of || (of === 'backup' && backup.isWaiting) || (of === 'fixes' && table.isWaiting) || (of === 'records' && records.isWaiting) ? '준비 중' : report?.of === of ? report.text : null);

  const closeDecks = () => {
    setDeckSheet(null);
    // 가져온 후에 덱까지 만들었으면 할 일은 홈에 있다.
    if (opened && wordDecks(app.get().snapshot).length) app.show('home');
  };
  const sheet = <DeckSheet isOpen={deckSheet !== null} newIn={deckSheet?.newIn} onClose={closeDecks} onImport={() => { setDeckSheet(null); onImport(); }} />;
  if (opened) return <><Import key={opened.n} file={opened.file} onClose={() => setOpened(null)} onPick={onImport} onNewDeck={(newIn) => setDeckSheet({ newIn })} />{sheet}</>;
  if (isErase) return <EraseData onClose={() => setErase(false)} />;
  if (isFixes) return <Fixes onClose={() => setFixes(false)} />;
  if (isCheck) return <DataCheck onClose={() => setCheck(false)} />;
  if (isSound) return <SoundCheck onClose={() => setSound(false)} />;
  if (part) return <PrefsPart part={part} onClose={() => setPart(null)} soundCheck={<button type="button" className="pref pref-go" onClick={() => { sound.reset(); setSound(true); }}><span>소리 확인</span><span className="note">{soundText()}</span><Icon name="next" size={18} /></button>} />;
  return (
    <>
      <Frame step="settings" className="frame-settings" top={<TopBar leave={{ label: '홈으로', icon: 'back', onPress: () => app.show('home') }}><Title className="step-title">설정</Title></TopBar>}>
        <section className="set">
          <SegmentedControl label="보이는 만큼" value={prefs.preset} onChange={(v) => app.preset(v as Preset)} layout="fill" size="md">
            {(Object.keys(PRESET_NAME) as Preset[]).map((v) => <SegmentedControlItem key={v} value={v} label={PRESET_NAME[v]} />)}
          </SegmentedControl>
          <List hasDividers className="set-list">
            {(Object.keys(PART_NAME) as Part[]).map((p) => { const n = changedIn(prefs, p).length; return <ListItem key={p} label={<>{PART_NAME[p]}{n > 0 && <span className="set-changed">바꿈 {n}</span>}</>} description={summary[p]} endContent={<Icon name="next" size={18} />} onClick={() => setPart(p)} />; })}
          </List>
        </section>
        <section className="set">
          <h2 className="set-head">자료{fresh > 0 && <b>새 자료 {fresh}</b>}</h2>
          {hint !== null && snapshot.settings.feed?.files && <FeedList onNewDeck={(newIn) => setDeckSheet({ newIn })} />}
          <KeyRow />
          <List hasDividers className="set-list">
            <ListItem label="파일에서 가져오기" description={said('import') ?? '대화, 단어, 엑셀'} onClick={onImport} />
          </List>
          <div role="status" className="set-report">
            {report && <span className="vh">{report.text}</span>}
            {report?.packs && <PackReports key={report.packs.packs.map((p) => p.id).join()} result={report.packs} />}
          </div>
        </section>
        {(uploads.length > 0 || said('upload')) && (
          <section className="set">
            <h2>자료실</h2>
            {uploads.length > 0 && (
              <List hasDividers className="set-list">
                {uploads.map((u) => <ListItem key={u.id} label={<span data-learn>{u.name}</span>} description={`${langName(u.lang)} ${num(u.stored ?? 0)}`} onClick={() => setRemoving({ upload: u, isOpen: true })} />)}
                {todos.length > 0 && <ListItem label="자료 점검" description={gaps > 0 ? `손볼 것 ${num(gaps)}` : '손볼 것 없음'} endContent={<Icon name="next" size={18} />} onClick={() => setCheck(true)} />}
              </List>
            )}
            <p className="note set-report" role="status">{said('upload')}</p>
          </section>
        )}
        {(fixes.length > 0 || flagged > 0) && (
          <section className="set">
            <h2 className="set-head">고친 것{changed > 0 && <b>원본이 바뀜 {changed}</b>}</h2>
            <List hasDividers className="set-list">
              {fixes.length > 0 && <ListItem label="고친 것 보기" description={num(fixes.length)} onClick={() => setFixes(true)} />}
              {flagged > 0 && <ListItem label="제외한 문장 복사" description={said('flags') ?? `${num(flagged)}개와 이유`} onClick={() => copy('flags', flagReport(snapshot))} />}
              {fixes.length > 0 && <ListItem label="고친 것 내보내기" description={said('fixes') ?? '엑셀 원본에 넣을 표'} onClick={() => exportTable('fixes')} />}
            </List>
          </section>
        )}
        <section className="set">
          <h2>기록</h2>
          <List hasDividers className="set-list">
            <ListItem label="백업 저장" description={said('backup') ?? (lastBackupAt ? `마지막 ${dateText(studyDay({ ...clock(), ms: lastBackupAt }))}` : '백업 없음')} onClick={save} />
            <ListItem label="백업 복원" description={said('restore') ?? '지금 기록과 교체'} onClick={() => setAsking({})} />
            <ListItem label="표로 내보내기" description={said('records') ?? '단어와 기록 · CSV'} onClick={() => exportTable('records')} />
            <ListItem label={<span className="set-danger">지우기</span>} description="백업 먼저" endContent={<Icon name="next" size={18} />} onClick={() => setErase(true)} />
          </List>
        </section>
        {errors.length > 0 && <Button label={said('errors') ?? `최근 오류 복사 ${errors.length}`} size="sm" variant="ghost" onClick={() => copy('errors', [`${APP_VERSION} ${navigator.userAgent}`, ...errors].join('\n'))} />}
        <p className="set-version">
          버전 {APP_VERSION}<br />
          영어 사전 <a href="./dict/LICENSE.txt" target="_blank" rel="noreferrer">한국어기초사전(국립국어원)</a> · CC BY-SA 2.0 KR · 영한으로 고침
        </p>
      </Frame>
      <AlertDialog isOpen={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null); }} title="백업 복원" description="이 기기의 기록 삭제 후 백업 내용으로 교체" actionLabel={asking?.bytes ? '교체' : '파일 선택'} cancelLabel="취소" onAction={onRestore} />
      <AlertDialog isOpen={removing?.isOpen === true} onOpenChange={(open) => { if (!open && removing) setRemoving({ ...removing, isOpen: false }); }} title={`${removing?.upload.name ?? ''} 삭제`} description="자료실에서 삭제 · 만난 표현과 복습은 그대로" actionLabel="삭제" cancelLabel="취소" onAction={() => { if (removing) remove(removing.upload); }} />
      {sheet}
    </>
  );
}

const ERASE: { what: Erase; name: string; out: string; left: string }[] = [
  { what: 'records', name: '학습 기록', out: '카드, 복습 날짜, 답한 기록, 진행', left: '단어 자료, 덱, 글, 고친 것, 태그, 메모' },
  { what: 'words', name: '단어 자료', out: '받거나 올린 파일 모두', left: '만난 말과 복습' },
  { what: 'texts', name: '글', out: '붙여 넣은 글 모두', left: '글에서 배운 말과 복습' },
  { what: 'all', name: '모두', out: '기록, 단어 자료, 덱, 글, 고친 것', left: '화면과 소리, 하루 시간, 저장소의 열쇠' },
];
/** 종류마다 지우기. 백업을 저장해야 지울 수 있고, 저장한 그 백업에 든 것만 지운다 */
function EraseData({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [what, setWhat] = useState<Erase>('records');
  /** 저장을 마친 백업과 함께 온 지우기 */
  const [saved, setSaved] = useState<{ what: Erase; erase: () => Promise<void> } | null>(null);
  const [isAsking, setAsking] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const { isWaiting, take } = usePrepared(useCallback(() => app.prepareErase(what), [app, what]));
  const one = ERASE.find((e) => e.what === what)!;
  const isReady = saved?.what === what;
  const save = async () => {
    const file = await take();
    if (!file) return setSaid('백업 준비 안 됨');
    if (await saveFile(file.name, file.bytes, 'application/gzip') === 'cancelled') return;
    setSaved({ what, erase: file.erase });
    setSaid('백업 저장됨');
    app.saveSettings({ lastBackupAt: Date.now() });
  };
  const erase = async () => {
    setAsking(false);
    if (!saved) return;
    setBusy(true);
    const isDone = await app.eraseData(saved.erase).then(() => true, () => false);
    setBusy(false);
    setSaved(null);
    setSaid(isDone ? `${one.name} 지움` : '지우지 않음 · 백업 다시');
  };
  return (
    <>
      <Frame
        step="erase" className="frame-settings" top={<TopBar leave={{ label: '설정으로', icon: 'back', onPress: onClose }}><Title className="step-title">지우기</Title></TopBar>}
        foot={
          <div className="foot-stack">
            <p className="note set-said" role="status">{said}</p>
            {isReady ? <Button label={`${one.name} 지우기`} size="lg" variant="destructive" width="100%" isLoading={isBusy} onClick={() => setAsking(true)} />
              : <Button label="백업 저장" size="lg" variant="primary" width="100%" isLoading={isWaiting} onClick={() => { void save(); }} />}
          </div>
        }
      >
        <div className="kinds" role="radiogroup" aria-label="지울 것">
          {ERASE.map((e) => (
            <button key={e.what} type="button" role="radio" className="kind" aria-checked={e.what === what} onClick={() => { setWhat(e.what); setSaid(''); }}><i aria-hidden="true" /><span><b>{e.name}</b><small>{e.out}</small></span></button>
          ))}
        </div>
        <dl className="facts erase-left"><div><dt>남는 것</dt><dd>{one.left}</dd></div></dl>
      </Frame>
      <AlertDialog isOpen={isAsking} onOpenChange={setAsking} title={`${one.name} 지우기`} description={`지움: ${one.out} · 남음: ${one.left}`} actionLabel="지우기" cancelLabel="취소" onAction={() => { void erase(); }} />
    </>
  );
}

/** 이 기기에서 확인한 결과. 기본이 아닌 방식이면 그 이름도 */
function soundText(): string {
  const checked = soundCheck();
  if (!checked) return '확인 전';
  return [checked.isHeard ? '들림' : '안 들림', checked.way !== 'plain' && wayName(checked.way), dateText(studyDay({ ...clock(), ms: checked.at }))].filter(Boolean).join(' · ');
}

const backupDay = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : dateText(studyDay({ ...clock(), ms }));
};
