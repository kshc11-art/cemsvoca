// 기기가 거두어 가는 것(켜진 화면, 저장된 자료)을 붙드는 요청. 거절되어도 학습은 계속된다.

/** 하루를 하는 동안 화면이 꺼지지 않게 한다. 뒤로 갔다 오면 다시 잡는다. 돌려준 함수로 놓는다. */
export function keepAwake(): () => void {
  let on = true;
  let asking = false;
  let lock: WakeLockSentinel | undefined;
  const take = async () => {
    if (!on || asking || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    asking = true;
    try {
      lock = await (navigator.wakeLock as WakeLock | undefined)?.request('screen');
    } catch { /* 저전력 모드에서는 거절된다. */ }
    asking = false;
    if (!on) letGo();
  };
  const letGo = () => void lock?.release().catch(() => {});
  document.addEventListener('visibilitychange', take);
  void take();
  return () => {
    on = false;
    document.removeEventListener('visibilitychange', take);
    letGo();
  };
}

/** 기기가 저장 공간을 비울 때 이 앱의 자료를 남겨 달라는 요청. 기능이 없거나 답이 없으면 null. */
export async function requestPersistence(): Promise<boolean | null> {
  const noAnswer = new Promise<null>((resolve) => { setTimeout(resolve, 1000, null); });
  try {
    const asked = (navigator.storage as StorageManager | undefined)?.persist?.();
    return asked ? await Promise.race([asked, noAnswer]) : null;
  } catch {
    return null;
  }
}
