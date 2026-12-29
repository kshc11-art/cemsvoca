// 병음 한 덩이를 음절로 나누고, 성조만 바꾸고, 글자를 고친다. 고치기(0.6.0)의 화면이 쓴다.
// 병음 자판이 없는 전화기에서 성조 부호를 글자로 치지 않게 하려는 것이다: 성조는 단추로, 글자는 부호 없는 로마자로.

/** 5는 경성 */
export type Tone = 1 | 2 | 3 | 4 | 5;
/** from, to: read에서 이 음절이 차지하는 자리. plain: 부호 없는 소문자 */
export type Syllable = { from: number; to: number; plain: string; tone: Tone };

const FINALS: [initials: string, finals: string][] = [
  ['b', 'a ai an ang ao ei en eng i ian iao ie in ing o u'], ['p', 'a ai an ang ao ei en eng i ian iao ie in ing o ou u'],
  ['m', 'a ai an ang ao e ei en eng i ian iao ie in ing iu o ou u'], ['f', 'a an ang ei en eng o ou u'],
  ['d', 'a ai an ang ao e ei en eng i ia ian iao ie ing iu ong ou u uan ui un uo'], ['t', 'a ai an ang ao e ei eng i ian iao ie ing ong ou u uan ui un uo'],
  ['n', 'a ai an ang ao e ei en eng i ian iang iao ie in ing iu ong ou u uan un uo ü üe'], ['l', 'a ai an ang ao e ei eng i ia ian iang iao ie in ing iu o ong ou u uan un uo ü üe'],
  ['g k h', 'a ai an ang ao e ei en eng ong ou u ua uai uan uang ui un uo'], ['j q x', 'i ia ian iang iao ie in ing iong iu u uan ue un'],
  ['zh ch sh', 'a ai an ang ao e ei en eng i ong ou u ua uai uan uang ui un uo'], ['r', 'an ang ao e en eng i ong ou u ua uan ui un uo'],
  ['z c s', 'a ai an ang ao e ei en eng i ong ou u uan ui un uo'], ['y', 'a ai an ang ao e i in ing o ong ou u uan ue un'], ['w', 'a ai an ang ei en eng o u'],
  ['', 'a ai an ang ao e ei en eng er o ou ê'],
];
const SYLLABLES = new Set(FINALS.flatMap(([heads, tails]) => heads.split(' ').flatMap((h) => tails.split(' ').map((t) => h + t))));
const LONGEST = 6;

const MARKS = ['\u0304', '\u0301', '\u030c', '\u0300'];
const toneIn = (letter: string): Tone | null => { const i = MARKS.findIndex((m) => letter.normalize('NFD').includes(m)); return i < 0 ? null : (i + 1) as Tone; };
/** 성조 부호를 뗀 글자. ü의 점은 남긴다 */
export const plainOf = (read: string): string => read.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC');

const HAN = /\p{Script=Han}/u;
/** 이 글이 내는 음절의 수. 뒤에 붙은 兒은 앞 음절에 붙을 수 있다 */
const sizesOf = (text: string): number[] => { const n = [...text].filter((c) => HAN.test(c)).length; const er = [...text].filter((c) => c === '兒').length; return Array.from({ length: er + 1 }, (_, i) => n - i); };

type Cut = { ends: number[]; cost: number };

/** 빈칸이나 부호가 없는 로마자 한 줄을 음절로 나누는 길들(음절 수마다 하나). 모음으로 시작하는 음절이 가운데 오면 원래 '를 쓰므로 뒤로 미룬다 */
function cutsOf(plain: string, toned: boolean[]): Map<number, Cut> {
  const at: Map<number, Cut>[] = Array.from({ length: plain.length + 1 }, () => new Map());
  at[0]!.set(0, { ends: [], cost: 0 });
  for (let from = 0; from < plain.length; from++) {
    for (const [count, { ends, cost }] of at[from]!) {
      for (let to = from + 1; to <= Math.min(plain.length, from + LONGEST + 1); to++) {
        const part = plain.slice(from, to);
        const hasEr = part.length > 1 && part.endsWith('r') && part !== 'er' && SYLLABLES.has(part.slice(0, -1));
        if (!SYLLABLES.has(part) && !hasEr) continue;
        if (toned.slice(from, to).filter(Boolean).length > 1) continue;
        const next = cost + 1 + (from > 0 && /^[aoeê]/.test(part) ? 10 : 0) + (hasEr ? 3 : 0);
        const old = at[to]!.get(count + 1);
        if (!old || next < old.cost) at[to]!.set(count + 1, { ends: [...ends, to], cost: next });
      }
    }
  }
  return at[plain.length]!;
}

/** 읽기를 음절로. text는 그 읽기의 한자이며, 나누는 길이 여럿이면 글자 수와 맞는 것이다. 병음이 아니면 null */
export function syllables(read: string, text = ''): Syllable[] | null {
  const letters = read.normalize('NFC');
  const runs = [...letters.matchAll(/[\p{Script=Latin}\u0300-\u036f]+/gu)];
  if (!runs.length || /[^\p{Script=Latin}\u0300-\u036f\p{P}\p{S}\s]/u.test(letters)) return null;
  const ways = runs.map((m) => ({ from: m.index, cuts: cutsOf(plainOf(m[0]).toLowerCase(), [...m[0]].map((c) => toneIn(c) !== null)) }));
  // 덩이마다의 길을 이어 음절 수마다 가장 나은 것을 남긴다
  let all = new Map<number, { cost: number; ends: number[][] }>([[0, { cost: 0, ends: [] }]]);
  for (const { cuts } of ways) {
    const next: typeof all = new Map();
    for (const [n, a] of all) for (const [k, b] of cuts) {
      const old = next.get(n + k);
      if (!old || a.cost + b.cost < old.cost) next.set(n + k, { cost: a.cost + b.cost, ends: [...a.ends, b.ends] });
    }
    all = next;
  }
  if (!all.size) return null;
  const best = sizesOf(text).map((n) => all.get(n)).find((x) => x) ?? [...all.values()].sort((a, b) => a.cost - b.cost)[0]!;
  return best.ends.flatMap((ends, i) => ends.map((to, k): Syllable => {
    const start = ways[i]!.from;
    const from = start + (ends[k - 1] ?? 0);
    const part = letters.slice(from, start + to);
    return { from, to: start + to, plain: plainOf(part).toLowerCase(), tone: [...part].map(toneIn).find((t) => t !== null) ?? 5 };
  }));
}

/** 부호가 놓이는 모음: a와 e가 먼저, ou는 o, 나머지는 마지막 모음 */
function toned(part: string, tone: Tone): string {
  const plain = plainOf(part);
  const low = plain.toLowerCase();
  const at = [low.search(/[ae]/), low.indexOf('ou'), Math.max(...[...'iouüê'].map((v) => low.lastIndexOf(v)))].find((i) => i >= 0);
  if (tone === 5 || at === undefined) return plain;
  return (plain.slice(0, at + 1) + MARKS[tone - 1] + plain.slice(at + 1)).normalize('NFC');
}

/** 음절 하나의 성조만 바꾼 읽기 */
export function withTone(read: string, list: Syllable[], i: number, tone: Tone): string {
  const letters = read.normalize('NFC');
  const { from, to } = list[i]!;
  return letters.slice(0, from) + toned(letters.slice(from, to), tone) + letters.slice(to);
}

/**
 * 손으로 다시 적은 글자. 부호 없이 적으면 성조는 앞의 읽기에서 음절의 차례대로 이어받고, 뒤의 숫자(1~5)나 적은 부호가 있으면 그것을 쓴다.
 * v는 ü다. 병음이 아니면 null
 */
export function retyped(typed: string, old: string, text: string): string | null {
  const clean = typed.trim().normalize('NFC').replace(/\s+/g, ' ').replace(/[’`]/g, "'").replace(/v/g, 'ü').replace(/V/g, 'Ü');
  if (/[6-90]/.test(clean)) return null;
  // 숫자는 그 앞의 음절에 붙은 성조다: 자리를 적어 두고 뗀다
  const digits = new Map<number, Tone>();
  let read = '';
  for (const c of clean) if (/[1-5]/.test(c)) digits.set(read.length, Number(c) as Tone); else read += c;
  // 숫자가 있으면 그 자리에서 음절이 끊긴다
  const stops = [...digits.keys()];
  const list = splitAt(read, stops, text);
  if (!list) return null;
  const before = syllables(old, text) ?? [];
  let out = read;
  [...list.keys()].reverse().forEach((i) => {
    const s = list[i]!;
    const tone = digits.get(s.to) ?? (s.tone !== 5 ? s.tone : digits.size ? 5 : before[i]?.tone ?? 5);
    out = withTone(out, list, i, tone);
  });
  return out;
}
function splitAt(read: string, stops: number[], text: string): Syllable[] | null {
  if (!stops.length) return syllables(read, text);
  const cuts = [...new Set([0, ...stops, read.length])].sort((a, b) => a - b);
  const out: Syllable[] = [];
  for (const [i, to] of cuts.slice(1).entries()) {
    const from = cuts[i]!;
    if (!read.slice(from, to).trim()) continue;
    const part = syllables(read.slice(from, to));
    if (!part) return null;
    out.push(...part.map((s) => ({ ...s, from: s.from + from, to: s.to + from })));
  }
  return out.length ? out : null;
}

/** 치는 중인 음절. tone은 아직 정하지 않았으면 null */
export type Typing = { letters: string; tone: Tone | null };
const isStart = (x: string): boolean => { for (const s of SYLLABLES) if (s.startsWith(x)) return true; return false; };

/**
 * 치는 중인 병음을 음절로 가른다. 숫자와 빈칸과 나눔표가 음절을 닫고, 성조 부호도 받는다. 닫지 않은 글자는 되는 음절까지 길게 묶되,
 * 모음이 이어지면 앞의 자음은 뒤 음절의 것이다(nine → ni·ne). 마지막 음절은 치다 만 것일 수 있다
 */
export function typing(raw: string): Typing[] {
  const out: Typing[] = [];
  let now: Typing = { letters: '', tone: null };
  const close = () => { if (now.letters) out.push(now); now = { letters: '', tone: null }; };
  for (const ch of raw.normalize('NFC').toLowerCase()) {
    if (/[0-5]/.test(ch)) { if (now.letters) { now.tone = (Number(ch) || 5) as Tone; close(); } else if (out.length) out[out.length - 1]!.tone = (Number(ch) || 5) as Tone; continue; }
    if (ch === ':' && now.letters.endsWith('u')) { now.letters = `${now.letters.slice(0, -1)}ü`; continue; }
    const letter = ch === 'v' ? 'ü' : plainOf(ch);
    if (!/[a-zü]/.test(letter)) { close(); continue; }
    if (now.letters && !isStart(now.letters + letter)) {
      const [head, tail] = [now.letters.slice(0, -1), now.letters.slice(-1) + letter];
      if (/[aeiouü]/.test(letter) && SYLLABLES.has(head) && isStart(tail)) { out.push({ letters: head, tone: now.tone }); now = { letters: tail, tone: null }; } else { close(); now.letters = letter; }
    } else now.letters += letter;
    now.tone = toneIn(ch) ?? now.tone;
  }
  close();
  return out;
}
/** 가른 음절을 다시 한 줄로: 성조는 숫자로, 성조 없이 닫힌 음절은 나눔표로 */
export const typedRaw = (list: Typing[]): string => list.map((x, i) => x.letters + (x.tone ?? (i < list.length - 1 ? "'" : ''))).join('');
/** 보일 꼴: 음절이 되면 성조 부호로, 아니면 친 그대로 */
export const shownOf = ({ letters, tone }: Typing): string => (tone && SYLLABLES.has(letters) ? withTone(letters, syllables(letters)!, 0, tone) : `${letters}${tone && tone < 5 ? tone : ''}`);
