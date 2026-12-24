// 서비스 워커 등록과 새 판 적용.
let allowed = true;
let ready = false;

function reloadIfReady() {
  if (!allowed || !ready) return;
  ready = false;
  location.reload();
}

/** 새 판을 받으면 화면을 다시 연다. 학습 중에는 false로 미루고, 홈으로 돌아오면 true로 푼다. */
export function allowReload(value: boolean) {
  allowed = value;
  reloadIfReady();
}

export async function startOffline() {
  const { serviceWorker } = navigator;
  if (!serviceWorker) return;

  let controlled = Boolean(serviceWorker.controller);
  serviceWorker.addEventListener('controllerchange', () => {
    ready = controlled; // 첫 설치는 새 판이 아니다.
    controlled = true;
    reloadIfReady();
  });

  try {
    const registration = await serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    // 홈 화면 앱은 며칠씩 닫히지 않는다. 다시 보일 때마다 새 판을 확인한다.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {});
    });
  } catch {
    // 저장이 막힌 창에서는 통신이 있을 때만 쓴다.
  }
}
