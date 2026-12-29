// 홈 화면 아이콘의 숫자(0.12.0). 아이폰은 홈 화면에 더한 앱에서만(iOS 16.4부터), 알림을 허락한 뒤에만 보인다.
// 숫자는 앱이 열려 있을 때 놓은 그대로 남는다: 앱을 열지 않은 날에는 스스로 바뀌지 않는다(바꾸려면 알림을 보내는 서버가 있어야 한다).

/** none: 이 기기나 브라우저에 없음(아이폰의 Safari에서 연 것도). ask: 허락을 물어야 함. denied: 거절되어 있음(기기의 설정에서만 바꾼다). on: 보인다(사용자가 기기의 설정에서 배지만 껐는지는 알 수 없다) */
export type BadgeState = 'none' | 'ask' | 'denied' | 'on';

export function badgeState(): BadgeState {
  if (!('setAppBadge' in navigator)) return 'none';
  if (!('Notification' in globalThis)) return 'none';
  return Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'denied' : 'ask';
}

/** 허락을 묻는다. 단추를 누른 순간에만 부른다: 아이폰은 그 밖의 때에 묻지 않고 거절한다 */
export async function askBadge(): Promise<BadgeState> {
  if (badgeState() !== 'ask') return badgeState();
  try { await Notification.requestPermission(); } catch { /* 물을 수 없는 곳 */ }
  return badgeState();
}

/** 숫자를 놓는다. 0이면 지운다. 놓지 못해도 학습과 상관없다 */
export async function showBadge(n: number): Promise<void> {
  if (badgeState() !== 'on') return;
  try { await (n > 0 ? navigator.setAppBadge(Math.min(n, 99)) : navigator.clearAppBadge()); } catch { /* 허락이 거두어짐 */ }
}
