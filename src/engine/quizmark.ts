// 0.12.0 연습의 새 종류: 답 보기(고른 보기, 친 답). 문제 만들기는 quiz.ts
import type { Lang, Quiz, QuizAnswer, QuizKind, QuizResult } from './types.ts';
import { numberTones } from './answers.ts';
import { nearly } from './grading.ts';
import { isZh } from './libkeys.ts';
import { plain, tonesOf } from './marks.ts';

/** 같은 글자로 보는 다른 꼴(받아쓰기를 글자로 쳤을 때): 왼쪽을 오른쪽으로 */
// glyphs: off 화면에 나오지 않는 글자다: 앱을 설치할 때 이 글자들의 글꼴을 받지 않는다(tools/serviceWorker.ts). 둘씩 짝이다
const SAME = '臺台裏裡着著爲為羣群綫線峯峰牀床';
// glyphs: on
const VARIANTS: Record<string, string> = Object.fromEntries([...SAME].flatMap((ch, i, all) => (i % 2 ? [] : [[ch, all[i + 1]!]])));
const HAN = /[\u3400-\u9fff]/;
const SYLLABLE = /[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+[0-5]?/g;

/**
 * 친 답을 견줄 꼴로.
 * 영어: 소문자, 굽은 따옴표, 문장부호와 겹친 빈칸을 떼고, 표현 앞의 to·a·an·the를 떼고, someone's·somebody's·sb's는 one's로, someone·somebody는 sb로, something은 sth로.
 * 중국어: 글자로 쳤으면 다른 꼴을 맞춘 글자(`字:…`). 병음이면 성조 부호와 숫자를 같은 꼴로(ni3hao3 = nǐhǎo), 빈칸과 나눔표를 떼고, v와 u:는 ü로, 경성의 5와 0은 없는 것과 같게.
 * 돌려주는 병음의 꼴은 `글자들|성조들`이다(lemma가 있어 음절을 가를 수 있을 때. 못 가르면 성조 자리는 `?`). tones가 거짓이면 글자들만
 */
export function typedForm(lang: Lang, _kind: QuizKind, text: string, tones = true, lemma?: string): string {
  const t = text.normalize('NFC').trim().toLowerCase();
  if (!isZh(lang)) {
    return t.replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(to|a|an|the) (?=\S)/, '').replace(/\b(someone|somebody|sb|one)'s\b/g, "one's").replace(/\b(someone|somebody)\b/g, 'sb').replace(/\bsomething\b/g, 'sth');
  }
  if (HAN.test(t)) return `字:${[...t].filter((ch) => HAN.test(ch)).map((ch) => VARIANTS[ch] ?? ch).join('')}`;
  const marked = (t.replace(/u:/g, 'ü').replace(/v/g, 'ü').match(SYLLABLE) ?? []).map((x) => (/[0-5]$/.test(x) ? numberTones(x.replace(/0$/, '5')).replace(/5$/, '') : x)).join('');
  const letters = plain(marked);
  if (!tones) return letters;
  const found = lemma ? tonesOf(lemma, marked) : null;
  return `${letters}|${found ? found.join('') : '?'}`;
}

/** 정답의 낱말마다, 친 답에 같은 차례로 있었는가(가장 긴 공통 차례). 대소문자와 문장부호는 보지 않는다 */
export function wordDiff(answer: string, typed: string): { text: string; ok: boolean }[] {
  const words = (x: string) => x.replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean);
  const [a, b] = [words(answer), words(typed).map((x) => x.toLowerCase())];
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i]![j] = a[i]!.toLowerCase() === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const out: { text: string; ok: boolean }[] = [];
  for (let i = 0, j = 0; i < a.length; i++) {
    while (j < b.length && a[i]!.toLowerCase() !== b[j] && t[i]![j + 1]! >= t[i + 1]![j]!) j++;
    const ok = j < b.length && a[i]!.toLowerCase() === b[j];
    out.push({ text: a[i]!, ok });
    if (ok) j++;
  }
  return out;
}

/** 채점만. counted는 언제나 none이다(일정에 한 일은 answerQuiz가 적는다) */
export function markQuiz(q: Quiz, a: QuizAnswer): QuizResult {
  if (q.form === 'choice') {
    const right = q.options[q.right[0]!]!.text;
    return { ok: a.form === 'choice' && q.right.includes(a.pick), right, counted: 'none' };
  }
  const text = a.form === 'typed' ? a.text : '';
  const base: QuizResult = { ok: false, right: q.answer, counted: 'none' };
  if (!isZh(q.lang)) {
    const said = typedForm(q.lang, q.kind, text);
    // 문장 쓰기: 정답의 낱말마다 친 답에 차례대로 있었는지를 함께 준다(화면이 나란히 보인다)
    const diff = q.kind === 'write' ? wordDiff(q.answer, text) : undefined;
    if (q.accept.includes(said)) return { ...base, ok: true, ...(diff ? { diff } : {}) };
    return q.accept.some((x) => nearly(x, said)) ? { ...base, ok: true, near: true, ...(diff ? { diff } : {}) } : { ...base, ...(diff ? { diff } : {}) };
  }
  // 글자로 친 답과 병음으로 친 답을 모두 받는다. 음절을 가를 글자는 문제에 보인 것이거나 받는 답의 글자 꼴에서 얻는다
  const lemma = q.show.word ?? q.accept.find((x) => x.startsWith('字:'))?.slice(2);
  const said = typedForm(q.lang, q.kind, text, true, lemma);
  if (q.accept.includes(said)) return { ...base, ok: true };
  const letters = (x: string) => x.split('|')[0]!;
  const sameLetters = !said.startsWith('字:') && q.accept.some((x) => !x.startsWith('字:') && letters(x) === letters(said));
  if (!sameLetters) return base;
  // 글자는 맞고 성조만 다르다: 성조까지 보는 설정이면 틀림(성조라고 알린다), 아니면 맞힘
  return q.tones === false ? { ...base, ok: true } : { ...base, tone: true };
}
