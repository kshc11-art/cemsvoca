// 파일로 내보내기와 파일 선택. 둘 다 누름 처리 안에서 부른다.
const JSON_TYPE = 'application/json';

export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

/**
 * 공유 창(파일 앱에 저장 등)을 열고, 공유할 수 없으면 내려받는다. 공유 창을 닫은 것은 실패가 아니다.
 * 누른 뒤 오래 지나면 공유 창이 열리지 않으므로 내용을 먼저 만들어 두고 부른다.
 */
export async function saveFile(name: string, text: string, type = JSON_TYPE): Promise<SaveResult> {
  const file = new File([text], name, { type });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return 'shared';
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return 'downloaded';
}

export type PickResult = { ok: true; name: string; text: string } | { ok: false; error: 'cancelled' | 'unreadable' };

let abandon = () => {};

/** 파일 하나의 글을 읽는다. 선택 창을 닫은 것을 알리지 않는 기기에서는 다음에 부를 때 'cancelled'가 된다. */
export function pickFile(accept = `.json,${JSON_TYPE}`): Promise<PickResult> {
  abandon();
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, hidden: true });
    const finish = (result: PickResult) => {
      input.remove();
      resolve(result);
    };
    abandon = () => finish({ ok: false, error: 'cancelled' });
    input.addEventListener('cancel', abandon);
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return finish({ ok: false, error: 'cancelled' });
      try {
        finish({ ok: true, name: file.name, text: await file.text() });
      } catch {
        finish({ ok: false, error: 'unreadable' });
      }
    });
    document.body.append(input);
    input.click();
  });
}
