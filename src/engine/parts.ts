// 0.9.0 부분으로 시작하기: 홈의 줄, 부분 시작과 옮기기, 구분과 빠른 선택
import type { Clock, DayState, Group, PartId, Snapshot } from './types.ts';

/** 부분 하나를 시작하거나 이어 한다(studyTypes.ts의 PartsEngine) */
export function startPart(_s: Snapshot, _running: DayState | null, _part: PartId, _c: Clock, _o?: { group?: Group }): DayState | null {
  return null;
}
