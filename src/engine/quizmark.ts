// 0.12.0 연습의 새 종류: 답 보기(고른 보기, 친 답). 문제 만들기는 quiz.ts
import type { Lang, Quiz, QuizAnswer, QuizKind, QuizResult, TypedQuiz } from './types.ts';
import { numberTones, syllables } from './answers.ts';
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
 * 돌려주는 병음의 꼴은 `글자들|성조들`이다(lemma가 있어 음절을 가를 수 있을 때. 못 가르면 성조 자리는 `?`). tones가 거짓이면 글자들만.
 * 병음의 채점은 이 꼴을 견주지 않는다: 가르지 못한 `?`끼리 같아 보인다(0.12.0과 0.13.0의 결함). markQuiz가 음절마다 본다(judgeRead)
 */
export function typedForm(lang: Lang, _kind: QuizKind, text: string, tones = true, lemma?: string): string {
  const t = text.normalize('NFC').trim().toLowerCase();
  if (!isZh(lang)) {
    return t.replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(to|a|an|the) (?=\S)/, '').replace(/\b(someone|somebody|sb|one)'s\b/g, "one's").replace(/\b(someone|somebody)\b/g, 'sb').replace(/\bsomething\b/g, 'sth');
  }
  if (HAN.test(t)) return `字:${[...t].filter((ch) => HAN.test(ch)).map((ch) => VARIANTS[ch] ?? ch).join('')}`;
  const marked = (t.replace(/u:/g, 'ü').replace(/v/g, 'ü').match(SYLLABLE) ?? []).map((x) => (/[0-5]$/.test(x) ? numberTones(x.replace(/0$/, '5')).replace(/5$/, '') : x)).join("'");
  const letters = plain(marked).replaceAll("'", '');
  if (!tones) return letters;
  const found = lemma ? tonesOf(lemma, marked) : null;
  return `${letters}|${found ? found.join('') : '?'}`;
}

/** 쳐 넣기의 답으로 보일 글을 글자와 읽기로 나눈다(`我不餓。 wǒ bú è`). 병음 문제의 답은 읽기뿐이고 글자는 물음에 있다 */
export function answerParts(q: TypedQuiz): [text: string, read: string] {
  if (q.show.word !== undefined) return [q.show.word, q.answer];
  const at = q.answer.search(/\s\p{Script=Latin}/u);
  return at < 0 ? [q.answer, ''] : [q.answer.slice(0, at), q.answer.slice(at + 1)];
}

const MARK: Record<string, number> = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };

/**
 * 친 병음을 정답의 음절마다 견준다. 친 것을 스스로 가르지 않는다: 글자가 정답과 같으면 정답의 음절의 자리로 자른다. 그래서 사이를 띄지 않고 쳐도 가를 수 있다.
 * 띄거나 나눔표를 치거나 숫자를 친 자리는 음절의 끝이어야 한다(xī'ān은 先이 아니다). 한 음절에 부호가 둘이면 어느 성조인지 알 수 없으므로 맞은 것이 아니다.
 * right 맞음, tone 음절은 맞고 성조만 다름, no 음절이 다름
 */
function judgeRead(han: string, read: string, typed: string): 'right' | 'tone' | 'no' {
  const right = syllables(han, read);
  if (!right) return 'no';
  let letters = '';
  const cuts = new Set<number>();
  /** 부호나 숫자로 친 성조와 그 자리. 숫자는 앞 음절의 것이라 끝 글자의 자리에 둔다 */
  const tones: { at: number; tone: number; isMark?: true }[] = [];
  for (const ch of typed.normalize('NFC').toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü')) {
    const letter = plain(ch);
    if (/^[a-zü]$/.test(letter)) {
      const tone = [...ch.normalize('NFD')].flatMap((x) => MARK[x] ?? [])[0];
      if (tone) tones.push({ at: letters.length, tone, isMark: true });
      letters += letter;
    } else {
      if (/[0-5]/.test(ch) && letters) tones.push({ at: letters.length - 1, tone: Number(ch) || 5 });
      cuts.add(letters.length);
    }
  }
  const plains = right.map((x) => plain(x).replace(/[^a-zü]/g, ''));
  const ends = plains.map((_, i) => plains.slice(0, i + 1).join('').length);
  if (letters !== plains.join('') || [...cuts].some((at) => at > 0 && !ends.includes(at))) return 'no';
  const want = tonesOf(han, read)!;
  return ends.every((to, i) => {
    const own = tones.filter(({ at }) => at >= (ends[i - 1] ?? 0) && at < to);
    return own.filter((x) => x.isMark).length < 2 && (own.length ? own.every((x) => x.tone === want[i]) : want[i] === 5);
  }) ? 'right' : 'tone';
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
  // 글자로 친 답은 다른 꼴까지 맞추어 견주고(병음 문제는 글자가 물음에 있어 받지 않는다), 병음은 음절마다 견준다.
  // 받는 답(accept)의 병음 꼴은 보지 않는다: 0.13.0까지 저장된 판의 것은 가르지 못한 성조가 든 채다
  if (HAN.test(text)) return q.accept.includes(typedForm(q.lang, q.kind, text)) ? { ...base, ok: true } : base;
  const got = judgeRead(...answerParts(q), text);
  // 글자는 맞고 성조만 다르다: 성조까지 보는 설정이면 틀림(성조라고 알린다), 아니면 맞힘
  return got === 'right' || (got === 'tone' && q.tones === false) ? { ...base, ok: true } : got === 'tone' ? { ...base, tone: true } : base;
}
