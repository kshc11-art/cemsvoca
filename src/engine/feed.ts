// 자료 바로 받기의 목록(DESIGN 8.5): 폴더 목록과 목록 파일, 받은 것으로 설정의 줄을 만든다. 순수 함수다
import type { FeedFile, FeedGot, FeedIndex, FeedKind, FeedPlace, FeedRow } from './feedTypes.ts';

/** 받는 곳의 기본값. 저장소의 이름은 열쇠가 아니다: 사용자가 전화기에서 넣는 것은 열쇠 하나다 */
export const FEED: FeedPlace = { repo: 'kshc11-art/cemszh', dir: 'for-app' };

/** 이름의 끝으로 본 종류: 단어 자료(`.lib.json`, `.cemslib`), 대화 묶음(`.packs.json`). `.gz`가 붙어도 된다. 그 밖은 자료가 아니다 */
export function feedKind(name: string): FeedKind | null {
  const n = name.toLowerCase().replace(/\.gz$/, '');
  if (n.endsWith('.lib.json') || n.endsWith('.cemslib')) return 'lib';
  return n.endsWith('.packs.json') ? 'packs' : null;
}

/** a가 b보다 높은 버전인가. 자리마다 수로 견준다(0.10.0은 0.9.0보다 높다). 읽지 못하는 값은 높은 것으로 본다 */
export function newerApp(a: string, b: string): boolean {
  const parts = (v: string) => (/^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null);
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return true;
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/**
 * 설정의 자료 줄. 폴더에 있는 자료만 낸다(목록 파일에만 있는 것은 내지 않는다: 어긋나면 폴더가 이긴다).
 * 상태: 받은 적 없거나 sha가 다르면 new, 같으면 same, 목록 파일이 더 높은 앱을 요구하면 too-new. 받은 줄도 다시 받을 수 있다
 */
export function feedRows(files: FeedFile[], index: FeedIndex | null, got: Record<string, FeedGot>, app: string): FeedRow[] {
  const listed = new Map((index?.files ?? []).map((f) => [f.name, f]));
  return files.flatMap((file): FeedRow[] => {
    const info = listed.get(file.name);
    const kind = info?.kind ?? feedKind(file.name);
    if (!kind) return [];
    const had = got[file.path];
    const state = info?.minApp !== undefined && newerApp(info.minApp, app) ? 'too-new' : had?.sha === file.sha ? 'same' : 'new';
    return [{ file, kind, lang: info?.lang ?? null, title: info?.title ?? file.name, count: info?.count ?? null, madeAt: info?.madeAt ?? null, state, gotAt: state === 'too-new' ? null : had?.at ?? null }];
  });
}
