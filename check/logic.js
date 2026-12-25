// 판정과 결과 문구. 화면과 기기 기능을 쓰지 않아 Node에서 그대로 시험한다.

export const VERSION = '0.1.3';

export const ZH_LINES = [
  '你好，請問要喝什麼？',
  '我要一杯珍珠奶茶。',
  '要大杯還是小杯？',
  '大杯，謝謝。多少錢？',
  '六十塊。',
];
export const EN_LINE = 'He got up at three every morning, burned the first few batches, and kept at it.';
// 소리 방식: 하나씩 들어 보고 까닭을 가른다. 신호음은 음성이 아닌 대조다. 되풀이하는 소리 없는 파일(0.1.2의 방식)은 들리지 않아 뺐다.
export const WAYS = [
  { id: 'plain', name: '1 기본' }, { id: 'tone', name: '2 신호음' }, { id: 'type', name: '3 재생 방식' }, { id: 'clip', name: '4 짧은 무음' }, { id: 'again', name: '5 기본 다시' },
];
export const STEPS = ['install', 'ways', 'zh', 'en', 'record', 'file', 'keep'];

const normLang = (lang) => String(lang ?? '').replace('_', '-').toLowerCase();

// 아이폰은 zh-TW와 en-US에 효과용 음성(Eddy, Albert 등)도 함께 준다. 같은 조건이면 뒤로 미룬다.
const isNovelty = (voice) => /eloquence|speech\.synthesis\.voice/.test(voice.voiceURI ?? '');

export function pickVoice(voices, lang) {
  const rank = (v) => (v.localService ? 0 : 2) + (isNovelty(v) ? 1 : 0);
  const same = voices.filter((v) => normLang(v.lang) === normLang(lang));
  return same.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export const lineTimeoutMs = (text) => [...text].length * 600 + 3000;

const judge = {
  install: (d) => d.standalone,
  ways: (d) => (d.plain ? d.plain.answer === '들림' : undefined),
  zh: (d) => (d.answer === undefined ? undefined
    : normLang(d.lang) === 'zh-tw' && d.played === ZH_LINES.length && !['소리 없음', '대륙 중국어'].includes(d.answer)),
  en: (d) => (d.answer === undefined ? undefined
    : normLang(d.lang) === 'en-us' && d.answer !== '소리 없음'),
  record: (d) => {
    if (d.error || (d.heard && d.heard !== '들림')) return false;
    return d.heard && d.after ? d.after === '같음' : undefined;
  },
  file: (d) => d.ok,
  keep: (d) => d.ok,
  ai: (d) => d.ok,
};

export function verdict(step, data) {
  if (!data || data.skipped) return 'unknown';
  const passed = judge[step](data);
  return passed === undefined ? 'unknown' : passed ? 'pass' : 'fail';
}

export const reopenOk = ({ savedRunId, currentRunId, navType }) =>
  Boolean(savedRunId) && savedRunId !== currentRunId && navType !== 'reload';

const FILE_FORMAT = 'cems-check-1';
export const testFileText = (token) => JSON.stringify({ format: FILE_FORMAT, token });

export function checkFileText(text, token) {
  try {
    const data = JSON.parse(text);
    return data?.format === FILE_FORMAT && data.token === token;
  } catch {
    return false;
  }
}

// iOS 26부터 Safari는 사용자 에이전트의 OS 자리를 18_x로 고정한다.
// Safari 탭에는 Version/이 있지만 홈 화면 앱에는 없어, 26에서 생긴 기능(hasIos26Feature)으로 구분한다.
export function iosVersion(userAgent, hasIos26Feature) {
  const os = userAgent.match(/iPhone OS (\d+)_(\d+)/);
  if (!os) return null;
  const safari = userAgent.match(/Version\/(\d+\.\d+)/);
  if (safari) return safari[1];
  return os[1] === '18' && hasIos26Feature ? '26 이상' : `${os[1]}.${os[2]}`;
}

export const VERDICT_KO = { pass: '통과', fail: '문제', unknown: '미확인' };

const RECORD_ERROR_KO = { denied: '마이크 사용 거부', unsupported: '녹음 기능 없음', failed: '녹음 실패' };
const PERSIST_KO = new Map([[true, '유지 요청 허용'], [false, '유지 요청 거부'], [undefined, '유지 요청 기능 없음']]);
const voiceKo = (d, lang) => (d.voice ? `${d.voice} ${d.lang}` : `${lang} 음성 없음`);

const describeWays = (d) => WAYS.filter(({ id }) => d[id]).map(({ id, name }) => `${name} ${d[id].answer}${d[id].signals ? ` [${d[id].signals}]` : ''}`);

const ITEMS = [
  ['install', '홈 화면 앱', () => []],
  ['ways', '소리 방식', describeWays],
  ['zh', '중국어 음성', (d) => [d.answer, voiceKo(d, 'zh-TW'), `${d.played ?? 0}/${ZH_LINES.length}줄`]],
  ['en', '영어 음성', (d) => [d.answer, voiceKo(d, 'en-US')]],
  ['record', '녹음', (d) => [RECORD_ERROR_KO[d.error], d.heard, d.after && `녹음 후 ${d.after}`]],
  ['file', '파일 가져오기', () => []],
  ['keep', '저장 유지', (d) => [d.ok ? PERSIST_KO.get(d.persisted) : '저장 실패']],
  ['ai', 'AI 직접 연결', (d) => [d.ok ? d.status : '연결 오류']],
];

// 결과 화면과 복사 문구가 같은 줄을 쓴다.
export function resultRows(state) {
  return ITEMS.map(([step, label, describe]) => {
    const data = state[step];
    const result = verdict(step, data);
    const parts = result !== 'unknown' ? describe(data)
      : [RECORD_ERROR_KO[data?.error], ...(step === 'ways' && data ? describeWays(data) : [])]; // 녹음을 시도했다가 건너뛴 이유는 남긴다.
    return { step, label, verdict: result, detail: parts.filter(Boolean).join(', ') };
  });
}

export function resultText(state, env) {
  const rows = resultRows(state).map(({ label, verdict: v, detail }) =>
    `${label}: ${VERDICT_KO[v]}${detail ? ` (${detail})` : ''}`);
  return [
    `아이폰 확인 ${VERSION}`,
    ...rows,
    `기기: iOS ${env.ios ?? '미확인'}, ${env.width}x${env.height}`,
  ].join('\n');
}
