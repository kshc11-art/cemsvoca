// 백업 저장. 설정과 완료 화면이 함께 쓴다.
import { useEffect, useState } from 'react';
import type { Snapshot } from '../engine/index.ts';
import { studyDay } from '../engine/index.ts';
import { saveFile } from '../device/index.ts';
import { clock, useApp, useAppState } from './app.ts';

/** 이보다 많은 날을 학습했으면 완료 화면에서 알린다(설계서 6.7) */
const REMIND_AFTER = 7;

const savedDay = (at: number) => studyDay({ ...clock(), ms: at });

/** 마지막 백업 후, 없으면 처음부터 학습한 날 수. 알릴 때가 아니면 null */
export function backupOverdue(s: Snapshot): { days: number; isFirst: boolean } | null {
  const { lastBackupAt } = s.settings;
  const from = lastBackupAt === undefined ? -Infinity : savedDay(lastBackupAt);
  const days = s.days.filter((r) => r.started && r.day > from).length;
  return days > REMIND_AFTER ? { days, isFirst: lastBackupAt === undefined } : null;
}

/** 저장하고 그 결과를 문구로 돌려준다. 공유 창은 누른 순간에만 열리므로 내용을 미리 만들어 둔다. 공유 창을 닫으면 null */
export function useBackup(): () => Promise<{ ok: boolean; text: string } | null> {
  const app = useApp();
  const { snapshot } = useAppState();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  useEffect(() => {
    let isNow = true;
    app.exportBackup().then((made) => { if (isNow) setFile(made); }, () => { if (isNow) setFile(null); });
    return () => { isNow = false; };
  }, [app, snapshot]);
  return async () => {
    if (!file) return { ok: false, text: '백업 준비 안 됨' };
    const how = await saveFile(file.name, file.text);
    if (how === 'cancelled') return null;
    app.saveSettings({ lastBackupAt: Date.now() });
    return { ok: true, text: `백업 완료 · ${file.name}` };
  };
}
