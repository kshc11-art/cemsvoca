// 백업 저장. 설정과 완료 화면이 함께 쓴다.
import { useCallback, useEffect, useRef, useState } from 'react';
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

/** 화면이 바뀐 직후에는 만들지 않는다. 자료실까지 든 백업은 만드는 데 1초쯤 든다 */
const REST_MS = 600;

type Backup = { name: string; bytes: Uint8Array };
type Making = { file: Backup | null; done: Promise<Backup | null> };

/**
 * 저장하고 그 결과를 문구로 돌려준다. 공유 창을 닫으면 null.
 * 공유 창은 누른 순간에만 열리므로 내용을 미리 만들어 둔다. 다 만들기 전에 누르면 기다리고 그동안 isWaiting이 참이다.
 */
export function useBackup(): { isWaiting: boolean; save: () => Promise<{ ok: boolean; text: string } | null> } {
  const app = useApp();
  const { snapshot } = useAppState();
  const making = useRef<Making | null>(null);
  const [isWaiting, setWaiting] = useState(false);
  const make = useCallback((): Making => {
    if (making.current) return making.current;
    const mine: Making = { file: null, done: app.exportBackup().then((file) => (mine.file = file), () => null) };
    return (making.current = mine);
  }, [app]);
  useEffect(() => {
    making.current = null;
    const timer = setTimeout(make, REST_MS);
    return () => clearTimeout(timer);
  }, [make, snapshot]);
  return {
    isWaiting,
    save: async () => {
      const mine = make();
      if (!mine.file) setWaiting(true);
      const file = mine.file ?? await mine.done;
      setWaiting(false);
      if (!file) return { ok: false, text: '백업 준비 안 됨' };
      const how = await saveFile(file.name, file.bytes, 'application/gzip');
      if (how === 'cancelled') return null;
      app.saveSettings({ lastBackupAt: Date.now() });
      return { ok: true, text: `백업 완료 · ${file.name}` };
    },
  };
}
