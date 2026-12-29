// 채점하는 연습의 채점(0.8.0, DESIGN 7장): 성조, 배열, 빈칸의 답을 맞았는지 본다. 문제를 만들고 기록하는 일은 drills.ts
import type { Drill, DrillAnswer, DrillResult } from './types.ts';
import { nearly } from './grading.ts';
import { isZh } from './libkeys.ts';
import { numberTones, syllables } from './answers.ts';

const TONE: Record<string, number> = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };
export const HAN = /[\u3400-\u9fff]/;
export function tonesOf(lemma: string, read: string): number[] | null {
  const syl = syllables(lemma, read);
  return syl ? syl.map((x) => [...x.normalize('NFD')].reduce((t, ch) => TONE[ch] ?? t, 5)) : null;
}
/** 성조 부호만 뗀 음절(ü는 그대로) */
export const plain = (x: string): string => x.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').toLowerCase();
export const norm = (x: string): string => x.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();

/**
 * 그 자리에서 소리 나는 성조. 바뀜은 뒤의 음절에 달려 있다: 3성 앞의 3성은 2성, 不은 4성 앞에서 2성이고 그 밖에는 4성,
 * 一은 4성 앞에서 2성, 1·2·3성 앞에서 4성, 끝과 第一, 이어 읽는 수와 날짜(一月, 一號, 十一, 一九九九)에서는 1성. 뒤가 경성이면 낱말 파일에 적힌 대로다
 */
function spokenTones(chars: string[], tones: number[]): number[] {
  return tones.map((t, i) => {
    const next = tones[i + 1];
    if (chars[i] === '不') return next === 4 ? 2 : next === undefined || next === 5 ? t : 4;
    if (chars[i] === '一') {
      if (next === undefined || chars[i - 1] === '第' || /[一二三四五六七八九〇零十月號]/.test(chars[i + 1] ?? '')) return 1;
      return next === 5 ? t : next === 4 ? 2 : 4;
    }
    return t === 3 && next === 3 ? 2 : t;
  });
}

/** 맞을 수 없는 순서: 문장을 끝내는 부호가 원래보다 많이 가운데에 있거나, 쉼표 같은 부호로 끝난다. 그 밖의 다른 순서가 맞는지는 모른다 */
const ENDS = /[。！？.!?][”’"')」』]*$/;
const GOES_ON = /[，、；：,;:]$/;
function isBroken(got: (string | undefined)[], right: string[]): boolean {
  const inside = (list: (string | undefined)[]) => list.slice(0, -1).filter((x) => ENDS.test(x ?? '')).length;
  return inside(got) > inside(right) || (GOES_ON.test(got.at(-1) ?? '') && !GOES_ON.test(right.at(-1)!));
}

export function markDrill(drill: Drill, a: DrillAnswer): DrillResult {
  if (drill.kind === 'tone') {
    const got = a.kind === 'tone' ? a.tones : [];
    const chars = [...drill.word].filter((ch) => HAN.test(ch));
    const spoken = spokenTones(chars, drill.tones);
    // 맞는 것은 셋: 낱말 파일의 읽기, 본래 성조로 적은 것(一 yī, 不 bù), 그 자리에서 소리 나는 것
    const fits = (i: number): boolean => got[i] === drill.tones[i] || got[i] === spoken[i] || (chars[i] === '一' && got[i] === 1) || (chars[i] === '不' && got[i] === 4);
    const wrong = drill.tones.findIndex((_, i) => !fits(i));
    const ok = wrong < 0 && got.length === drill.tones.length;
    const syl = syllables(drill.word, drill.read);
    // 경성으로 적힌 음절(想不到의 不)은 이미 소리 나는 대로다
    const shown = drill.tones.map((t, i) => (t === 5 ? 5 : spoken[i]!));
    const said = syl && shown.some((x, i) => x !== drill.tones[i]) ? syl.map((x, i) => numberTones(`${plain(x)}${shown[i]}`)).join(' ') : undefined;
    return { ok, ...(ok ? {} : { wrongAt: wrong < 0 ? drill.tones.length : wrong }), right: drill.read, ...(said ? { spoken: said } : {}) };
  }
  if (drill.kind === 'order') {
    const got = a.kind === 'order' ? a.order.map((i) => drill.pieces[i]) : [];
    // 같은 조각끼리는 바꿔 놓아도 된다: 조각의 글로 견준다
    const wrong = drill.right.findIndex((x, i) => got[i] !== x);
    const ok = wrong < 0 && got.length === drill.right.length;
    return { ok, ...(ok ? {} : { wrongAt: wrong < 0 ? drill.right.length : wrong }), right: drill.right.join(isZh(drill.lang) ? '' : ' '), ...(!ok && isBroken(got, drill.right) ? { broken: true as const } : {}) };
  }
  const [said, right] = [a.kind === 'cloze' ? norm(a.text) : '', drill.right.map(norm)];
  return right.includes(said) ? { ok: true, right: drill.right[0]! } : { ok: right.some((x) => nearly(x, said)), right: drill.right[0]!, ...(right.some((x) => nearly(x, said)) ? { near: true as const } : {}) };
}
