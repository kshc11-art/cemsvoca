// 자료 바로 받기와 열쇠(0.5.0)의 창구. 규칙은 DESIGN 9.6
import type { Lang } from './types.ts';

/** 받는 곳의 기본값. 저장소의 이름은 열쇠가 아니다: 사용자가 넣는 것은 열쇠 하나다 */
export type FeedPlace = { repo: string; dir: string };

/** 파일의 종류. 받기 전에는 이름의 끝(`.lib.json`, `.cemslib`, `.packs.json`, 뒤에 `.gz`)과 목록 파일로, 받은 뒤에는 파일 안의 format으로 정한다 */
export type FeedKind = 'lib' | 'packs';

/** 목록 파일 `for-app/index.json`. 도구가 파일들과 함께 만든다. 어긋나면 폴더 목록이 이긴다 */
export type FeedIndex = {
  format: 'cems-feed-1';
  madeAt: string;
  files: { name: string; kind: FeedKind; lang: Lang; title: string; count: number; madeAt: string; /** 이 파일을 읽는 데 필요한 앱 버전 */ minApp?: string }[];
};

/** 폴더 목록의 한 줄(GitHub contents API). sha는 git의 것(`blob <크기>\0<바이트>`의 SHA-1) */
export type FeedFile = { name: string; path: string; size: number; sha: string };

/** 받은 것 하나. 넣기가 끝난 뒤에만 적는다 */
export type FeedGot = { sha: string; at: number; size: number };

/** Settings.feed: 받은 것과 마지막으로 본 목록(통신 없이 열어도 보인다). 백업에 들어간다 */
export type FeedState = {
  /** 기본값과 다를 때만 */
  repo?: string;
  got: Record<string, FeedGot>;
  files?: FeedFile[];
  index?: FeedIndex;
  /** 목록을 마지막으로 본 때 */
  seenAt?: number;
  /** 열쇠의 만료일(응답의 머리를 읽을 수 있을 때만) */
  keyExpires?: string;
};

/** 화면의 한 줄. 상태: 새 자료(받은 적 없거나 sha가 다름), 받음, 앱이 낮음. 받은 줄도 다시 받을 수 있다(지운 단어 자료를 되살리는 길) */
export type FeedRow = {
  file: FeedFile;
  kind: FeedKind | null;
  lang: Lang | null;
  title: string;
  count: number | null;
  madeAt: string | null;
  state: 'new' | 'same' | 'too-new';
  gotAt: number | null;
};

/** 엔진이 내보낼 함수(0.5.0): 폴더 목록, 목록 파일, 받은 것, 앱 버전으로 화면의 줄을 만든다. 목록 파일에만 있는 것은 내지 않는다 */
export type FeedRows = (files: FeedFile[], index: FeedIndex | null, got: Record<string, FeedGot>, app: string) => FeedRow[];

export type FeedProblem =
  /** 연결 없음 */
  | 'offline'
  | 'no-key'
  /** 401: 틀림, 만료, 거둠 */
  | 'bad-key'
  /** 404, 그리고 남은 횟수가 있는 403: 저장소나 폴더가 없거나 열쇠에 권한이 없음(GitHub은 둘을 가르지 않는다) */
  | 'not-found'
  /** 남은 횟수가 0인 403, 429, 5xx: 잠시 후 다시 */
  | 'limited'
  /** 크기나 sha가 목록과 다름: 받다가 끊김 */
  | 'broken'
  /** 목록 파일의 minApp이 높거나 모르는 format */
  | 'too-new';

/**
 * 기기 층이 주는 받는 길. 구현은 GitHub contents API이고 시험은 가짜를 쓴다. 바이트를 가져오는 일만 한다:
 * 넣는 일은 지금의 파일 가져오기와 같은 코드가 한다. 오류에 요청의 머리(열쇠)를 싣지 않는다
 */
export type FeedSource = {
  list(place: FeedPlace, key: string): Promise<{ ok: true; files: FeedFile[]; index: FeedIndex | null; keyExpires?: string } | { ok: false; problem: FeedProblem }>;
  /** 크기와 sha를 확인한 바이트 */
  get(place: FeedPlace, file: FeedFile, key: string): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; problem: FeedProblem }>;
};

/**
 * 열쇠의 이름. 열쇠는 설정의 줄이 아니라 제 줄에 있다(저장 층의 secrets: 0.4.0의 백업은 설정의 줄을 그대로 베끼기 때문이다).
 * 지키는 것(저장 시험이 고정): 백업에 넣지 않고 복원은 이 기기의 것을 남긴다, 기록과 오류의 글에 넣지 않는다, 화면에는 끝 네 글자만.
 * 0.8.0의 AI 열쇠(지금의 settings.ai.key)도 이리로 옮긴다
 */
export type Secrets = { github?: string; ai?: string };
