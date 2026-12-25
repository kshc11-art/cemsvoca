// 화면에 쓰는 날짜와 이름.
import type { Group, PartId, Quick, Clock, Dir, Item, Lang, Row, Status } from '../engine/index.ts';
import { dateOf, dayOfYmd, ymd } from '../engine/index.ts';

/** 12.24. */
export function dateText(day: number): string {
  const { m, d } = dateOf(day);
  return `${m}.${d}.`;
}

/** 앞날의 날짜: 반년보다 멀면 연도까지. 2028.3.1. */
export const farText = (day: number, today: number): string => (day - today > 180 ? `${dateOf(day).y}.${dateText(day)}` : dateText(day));

/** 날짜 칸의 값 `2026-12-24`와 학습일 */
export const isoOf = (day: number): string => String(ymd(day)).replace(/^(....)(..)(..)$/, '$1-$2-$3');
export const dayOfIso = (iso: string): number => dayOfYmd(Number(iso.replaceAll('-', '')));

/** 그 학습일의 한낮. 엔진에 그날의 시각으로 넘긴다 */
export const noonOf = (day: number): Clock => ({ ms: (day + 0.5) * 86_400_000, tz: 0 });

/** 판정 단추와 목록: 오늘과 내일은 말로, 그 뒤는 날짜로 */
export function dayText(day: number, today: number): string {
  return day <= today ? '오늘' : day === today + 1 ? '내일' : farText(day, today);
}

/** 표현장의 줄 끝: 오늘 기한이면 '오늘', 날짜가 있으면 날짜, 없으면 상태의 이름 */
export const whenOf = ({ status, nextDay }: Pick<Row, 'status' | 'nextDay'>, today: number): string => (status === 'due' ? '오늘' : nextDay === undefined ? STATUS[status] : nextDay <= today ? '오늘' : farText(nextDay, today));

const WEEK = ['목', '금', '토', '일', '월', '화', '수'];
/** 학습일 0은 1970.1.1. 목요일이다 */
export const weekdayText = (day: number): string => `${WEEK[((day % 7) + 7) % 7]}요일`;

const LANG: Record<string, string> = { 'zh-TW': '중국어', en: '영어' };
const KIND: Record<string, string> = { dialogue: '대화', reading: '읽기' };

export const langName = (lang: string): string => LANG[lang] ?? lang;

/** 과정 ID `<lang>.<kind>` */
export function courseName(course: string): string {
  const at = course.lastIndexOf('.');
  return `${langName(course.slice(0, at))} ${KIND[course.slice(at + 1)] ?? ''}`.trim();
}

/** 하루의 부분의 이름 */
export function partName(id: PartId): string {
  if (id === 'review') return '복습';
  const lang = id.slice(id.indexOf(':') + 1);
  if (id.startsWith('words:')) return `새 단어 ${langName(lang)}`;
  return lang.endsWith('.reading') ? `${langName(lang.slice(0, lang.lastIndexOf('.')))} 글` : courseName(lang);
}

export const DIR: Record<Dir, string> = { listen: '듣기', read: '읽기', produce: '말하기' };
export const STATUS: Record<Status, string> = { due: '오늘 기한', waiting: '대기', weak: '약함', learning: '익히는 중', stable: '익힘', held: '보류', empty: '쓸 문장 없음', none: '복습 밖' };
export const GROUP: Record<Group, string> = { word: '단어', phrasal: '구동사', expr: '표현' };
export const QUICK: Record<Quick, string> = { due: '기한', weak: '약함', missed: '최근 틀림', star: '북마크', today: '오늘 넣음' };
export const KIND_NAME: Record<Item['kind'], string> = { word: '단어', expr: '굳은 표현', pattern: '문형' };

const POS: Record<string, string> = {
  N: '명사', V: '동사', Vs: '상태 동사', Vaux: '조동사', Vst: '상태 동사', Vp: '동사', Adv: '부사', Conj: '접속사', Prep: '전치사', M: '양사', Num: '수사', Ptc: '조사', Det: '지시사',
};
/** 자료실의 품사는 한국어로 적혀 있다. 품사가 없거나 모르는 품사면 종류 */
export const posName = ({ pos, kind }: Pick<Item, 'pos' | 'kind'>): string => (pos && (POS[pos] ?? (/^[가-힣 ]+$/.test(pos) ? pos : undefined))) || KIND_NAME[kind];

export const TOCFL: Record<string, string> = { N1: '準備一', N2: '準備二', L1: '入門', L2: '基礎', L3: '進階', L4: '高階', L5: '流利' };
export function examName(tag: string): string {
  const [kind, value = ''] = tag.split(':');
  if (kind === 'none') return '미지정';
  if (kind === 'tocfl') return `TOCFL ${TOCFL[value] ?? value}`;
  return kind === 'hsk' ? `HSK ${value}` : `CEFR ${value}`;
}

/** 12,345 */
export const num = (n: number): string => n.toLocaleString('ko-KR');

/** 배우는 글자의 lang 속성 */
export const langTag = (lang: string): string => (lang === 'zh-TW' ? 'zh-Hant-TW' : lang);

/** 언어를 따로 적어 두지 않은 제목의 lang 속성: 한자가 있으면 중국어, 한글 없이 로마자면 영어 */
export const titleTag = (title: string): string | undefined => (/\p{Script=Han}/u.test(title) ? 'zh-Hant-TW' : /[A-Za-z]/.test(title) && !/\p{Script=Hangul}/u.test(title) ? 'en' : undefined);

/** 항목의 언어. 묶음의 항목에는 언어가 없고 ID의 앞머리(`en:`, `zh:`)가 알려 준다 */
export const itemLang = ({ id, lang }: Pick<Item, 'id' | 'lang'>): Lang => lang ?? (id.startsWith('en:') ? 'en' : 'zh-TW');
