// 설정: 과정과 하루 시간. 백업, 복원, 묶음 가져오기, 판 번호는 같은 화면의 관리 항목이다.
import { useEffect, useMemo, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { List, ListItem } from '@astryxdesign/core/List';
import type { BackupError, ImportResult, PackReport } from '../../store/index.ts';
import { StoreError } from '../../store/index.ts';
import { pickFile, saveFile } from '../../device/index.ts';
import { APP_VERSION } from '../../version.ts';
import { clock, useApp, useAppState } from '../app.ts';
import { dateText, langTag } from '../format.ts';
import { studyDay } from '../../engine/index.ts';
import { Frame, Title, TopBar } from '../parts/Frame.tsx';
import { CourseList, coursesIn } from './Courses.tsx';
import { MinutesControl } from './FirstRun.tsx';

const BACKUP_TROUBLE: Record<BackupError, string> = {
  'not-json': '백업 파일 아님', format: '백업 파일 아님', newer: '더 새 앱의 백업 · 앱을 다시 연 후 복원', checksum: '손상된 파일 · 기록 그대로', broken: '빠진 내용 있음 · 기록 그대로',
};
const PACK_RESULT: Record<PackReport['result'], string> = { added: '추가', replaced: '새 버전으로 교체', same: '이미 있음', older: '이전 버전 · 넣지 않음', failed: '검사 미통과 · 넣지 않음' };

type Report = { of: 'backup' | 'restore' | 'packs'; text: string; packs?: Extract<ImportResult, { ok: true }> };

export function Settings() {
  const app = useApp();
  const { snapshot } = useAppState();
  const { courses, minutes, lastBackupAt } = snapshot.settings;
  const all = useMemo(() => coursesIn(snapshot.packs), [snapshot.packs]);
  const [backup, setBackup] = useState<{ name: string; text: string } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [isAsking, setAsking] = useState(false);

  // 공유 창은 누른 순간에만 열린다. 내용을 미리 만들어 둔다.
  const prepare = () => { app.exportBackup().then(setBackup, () => setBackup(null)); };
  useEffect(prepare, [app, snapshot]);

  const failed = (of: Report['of']) => (error: unknown) => setReport({ of, text: error instanceof StoreError && error.code === 'full' ? '저장 공간 부족 · 기록 그대로' : '저장 안 됨 · 기록 그대로' });
  const save = () => {
    if (!backup) return setReport({ of: 'backup', text: '백업 준비 안 됨' });
    void saveFile(backup.name, backup.text).then((how) => {
      if (how === 'cancelled') return;
      app.saveSettings({ lastBackupAt: Date.now() });
      setReport({ of: 'backup', text: `백업 완료 · ${backup.name}` });
    });
  };
  const restore = () => {
    setAsking(false);
    void pickFile().then(async (file) => {
      if (!file.ok) return file.error === 'unreadable' ? setReport({ of: 'restore', text: '파일 읽기 안 됨' }) : undefined;
      const result = await app.restoreBackup(file.text);
      setReport({ of: 'restore', text: result.ok ? `복원 완료 · ${backupDay(result.exportedAt)} 백업` : BACKUP_TROUBLE[result.error] });
    }).catch(failed('restore'));
  };
  const importPacks = () => {
    void pickFile().then(async (file) => {
      if (!file.ok) return file.error === 'unreadable' ? setReport({ of: 'packs', text: '파일 읽기 안 됨' }) : undefined;
      const result = await app.importPacks(file.text);
      setReport({ of: 'packs', ...(result.ok ? { text: `파일의 자료 ${result.packs.length}개`, packs: result } : { text: '학습 자료 파일 아님 · 바뀐 것 없음' }) });
    }).catch(failed('packs'));
  };
  const said = (of: Report['of']) => (report?.of === of ? report.text : null);

  return (
    <>
      <Frame step="settings" className="frame-settings" top={<TopBar leave={{ label: '홈으로', icon: 'back', onPress: () => app.show('home') }}><Title className="step-title">설정</Title></TopBar>}>
        <section className="set">
          <h2>과정</h2>
          <CourseList all={all} chosen={courses} onChange={(next) => { if (next.length) app.saveSettings({ courses: next }); }} />
        </section>
        <section className="set">
          <h2>하루 시간</h2>
          <MinutesControl value={minutes} onChange={(m) => app.saveSettings({ minutes: m })} />
        </section>
        <section className="set">
          <h2>자료와 기록</h2>
          <List hasDividers className="set-list">
            <ListItem label="백업 저장" description={said('backup') ?? (lastBackupAt ? `마지막 ${dateText(studyDay({ ...clock(), ms: lastBackupAt }))}` : '백업 없음')} onClick={save} />
            <ListItem label="백업 복원" description={said('restore') ?? '지금 기록과 교체'} onClick={() => setAsking(true)} />
            <ListItem label="학습 자료 가져오기" description={said('packs') ?? `자료 ${snapshot.packs.length}개`} onClick={importPacks} />
          </List>
          <div role="status" className="set-report">
            {report && <span className="vh">{report.text}</span>}
            {report?.packs && <PackReports result={report.packs} />}
          </div>
        </section>
        <p className="set-version">버전 {APP_VERSION}</p>
      </Frame>
      <AlertDialog isOpen={isAsking} onOpenChange={(open) => { setAsking(open); }} title="백업 복원" description="이 기기의 기록 삭제 후 백업 내용으로 교체" actionLabel="파일 선택" cancelLabel="취소" onAction={restore} />
    </>
  );
}

const backupDay = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : dateText(studyDay({ ...clock(), ms }));
};

const ERRORS_SHOWN = 3;

function PackReports({ result }: { result: Extract<ImportResult, { ok: true }> }) {
  return (
    <ul className="packs">
      {result.packs.map((p, i) => (
        <li key={p.id ?? i} data-result={p.result}>
          <p><span className="packs-title" lang={langTag('zh-TW')} data-learn>{p.title ?? '제목 없음'}</span><b>{PACK_RESULT[p.result]}</b></p>
          {p.errors.slice(0, ERRORS_SHOWN).map((e, n) => <p key={n} className="packs-error">{e.where} · {e.message} ({e.rule})</p>)}
          {p.errors.length > ERRORS_SHOWN && <p className="packs-error">외 {p.errors.length - ERRORS_SHOWN}건</p>}
        </li>
      ))}
    </ul>
  );
}
