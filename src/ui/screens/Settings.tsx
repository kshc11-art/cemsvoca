// 설정: 덱과 하루 시간, 단어 자료, 백업. 파일은 [가져오기] 하나로 받아 내용으로 가린다.
import { useMemo, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { List, ListItem } from '@astryxdesign/core/List';
import type { Lang, Upload } from '../../engine/index.ts';
import type { BackupError, ImportResult, PackReport } from '../../store/index.ts';
import { fileKind, StoreError } from '../../store/index.ts';
import { pickFile } from '../../device/index.ts';
import { APP_VERSION } from '../../version.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { useBackup } from '../backup.ts';
import { courseName, dateText, langName, num, titleTag } from '../format.ts';
import { glyphsOfPacks, groupPacks, type Opened } from '../imports.ts';
import { studyDay, wordDecks } from '../../engine/index.ts';
import { Facts } from '../parts/Facts.tsx';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { DeckSheet } from '../sheets/DeckSheet.tsx';
import { MinutesControl } from './FirstRun.tsx';
import { GlyphFact, Import } from './Import.tsx';

const BACKUP_TROUBLE: Record<BackupError, string> = {
  'not-json': '백업 파일 아님', format: '백업 파일 아님', newer: '더 새 앱의 백업 · 앱을 다시 연 후 복원', checksum: '손상된 파일 · 기록 그대로', broken: '빠진 내용 있음 · 기록 그대로',
};
const PACK_RESULT: Record<PackReport['result'], string> = { added: '추가', replaced: '새 버전으로 교체', same: '이미 있음', older: '이전 버전 · 넣지 않음', failed: '검사 미통과 · 넣지 않음' };

type Row = 'backup' | 'restore' | 'import' | 'upload';
type Report = { of: Row; text: string; packs?: Extract<ImportResult, { ok: true }> };

export function Settings() {
  const app = useApp();
  const { snapshot } = useAppState();
  const { minutes, courses, lastBackupAt } = snapshot.settings;
  const uploads = snapshot.uploads ?? [];
  const [report, setReport] = useState<Report | null>(null);
  /** 복원 확인. bytes: [가져오기]로 받은 파일이 백업일 때 */
  const [asking, setAsking] = useState<{ bytes?: Uint8Array } | null>(null);
  /** 닫히는 동안에도 이름이 남아 있게 연 것과 열림을 나눈다 */
  const [removing, setRemoving] = useState<{ upload: Upload; isOpen: boolean } | null>(null);
  const [opened, setOpened] = useState<{ file: Opened; n: number } | null>(null);
  const [deckSheet, setDeckSheet] = useState<{ newIn?: Lang } | null>(null);
  /** 읽거나 저장하는 중인 줄 */
  const [busy, setBusy] = useState<Row | null>(null);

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
  const said = (of: Row) => (busy === of || (of === 'backup' && backup.isWaiting) ? '준비 중' : report?.of === of ? report.text : null);
  const decks = [...courses.map(courseName), ...wordDecks(snapshot).map((d) => d.name)];

  const closeDecks = () => {
    setDeckSheet(null);
    // 가져온 후에 덱까지 만들었으면 할 일은 홈에 있다.
    if (opened && wordDecks(app.get().snapshot).length) app.show('home');
  };
  const sheet = <DeckSheet isOpen={deckSheet !== null} newIn={deckSheet?.newIn} onClose={closeDecks} onImport={() => { setDeckSheet(null); onImport(); }} />;
  if (opened) return <><Import key={opened.n} file={opened.file} onClose={() => setOpened(null)} onPick={onImport} onNewDeck={(newIn) => setDeckSheet({ newIn })} />{sheet}</>;
  return (
    <>
      <Frame step="settings" className="frame-settings" top={<TopBar leave={{ label: '홈으로', icon: 'back', onPress: () => app.show('home') }}><Title className="step-title">설정</Title></TopBar>}>
        <section className="set">
          <h2>학습</h2>
          <List className="set-list"><ListItem label="덱" description={<span data-learn>{decks.join(', ') || '켠 덱 없음'}</span>} onClick={() => setDeckSheet({})} /></List>
        </section>
        <section className="set">
          <h2>하루 시간</h2>
          <MinutesControl value={minutes} onChange={(m) => app.saveSettings({ minutes: m })} />
        </section>
        <section className="set">
          <h2>자료</h2>
          <List hasDividers className="set-list">
            <ListItem label="가져오기" description={said('import') ?? '대화, 단어, 엑셀'} onClick={onImport} />
            {uploads.map((u) => <ListItem key={u.id} label={<span data-learn>{u.name}</span>} description={`${langName(u.lang)} ${num(u.stored ?? 0)}`} onClick={() => setRemoving({ upload: u, isOpen: true })} />)}
          </List>
          <div role="status" className="set-report">
            {report && <span className="vh">{report.text}</span>}
            {report?.packs && <PackReports key={report.packs.packs.map((p) => p.id).join()} result={report.packs} />}
            {said('upload') && <p className="note">{said('upload')}</p>}
          </div>
        </section>
        <section className="set">
          <h2>기록</h2>
          <List hasDividers className="set-list">
            <ListItem label="백업 저장" description={said('backup') ?? (lastBackupAt ? `마지막 ${dateText(studyDay({ ...clock(), ms: lastBackupAt }))}` : '백업 없음')} onClick={save} />
            <ListItem label="백업 복원" description={said('restore') ?? '지금 기록과 교체'} onClick={() => setAsking({})} />
          </List>
        </section>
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

const backupDay = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : dateText(studyDay({ ...clock(), ms }));
};

const ERRORS_SHOWN = 3;
/** 이보다 많으면 묶음마다 한 줄씩 늘어놓지 않는다 */
const PACKS_SHOWN = 6;

function PackReports({ result }: { result: Extract<ImportResult, { ok: true }> }) {
  const { snapshot } = useAppState();
  const { bad, groups } = useMemo(() => groupPacks(result.packs, snapshot.packs), [result, snapshot.packs]);
  const fresh = useMemo(() => new Set(result.packs.filter((p) => p.result === 'added' || p.result === 'replaced').map((p) => p.id)), [result]);
  const isShort = result.packs.length <= PACKS_SHOWN;
  return (
    <>
      <ul className="packs">
        {(isShort ? result.packs : bad).map((p, i) => (
          <li key={p.id ?? i} data-result={p.result}>
            <p><span className="packs-title" lang={titleTag(p.title ?? '')} data-learn>{p.title ?? '제목 없음'}</span><b>{PACK_RESULT[p.result]}</b></p>
            {p.errors.slice(0, ERRORS_SHOWN).map((e, n) => <p key={n} className="packs-error">{e.where} · {e.message} ({e.rule})</p>)}
            {p.errors.length > ERRORS_SHOWN && <p className="packs-error">외 {p.errors.length - ERRORS_SHOWN}건</p>}
          </li>
        ))}
        {!isShort && groups.map((g) => (
          <li key={`${g.result}:${g.name}`} data-result={g.result}>
            <p><span className="packs-title" data-learn>{g.name}</span><b>{PACK_RESULT[g.result]} {g.list.length}편</b></p>
            {g.lessons && <p className="packs-error">{g.lessons}</p>}
          </li>
        ))}
      </ul>
      {fresh.size > 0 && <Facts><GlyphFact needs={() => glyphsOfPacks(snapshot.packs.filter((p) => fresh.has(p.id)))} /></Facts>}
    </>
  );
}
