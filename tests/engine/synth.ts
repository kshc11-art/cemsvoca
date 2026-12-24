// 시험용으로 만든 묶음. 글자는 뜻 없이 번호로 정한 것이며 실제 문장이 아니다
import type { Item, Line, Pack, Tryout, Variant } from '../../src/engine/index.ts';

const WORDS_PER_LINE = 3;
const LINES = 6;

export function synthPacks(count: number): Pack[] {
  const packs: Pack[] = [];
  let n = 0;
  let prev: Item[] = [];
  for (let k = 1; k <= count; k++) {
    const word = (): Item => {
      const lemma = String.fromCharCode(0x4e00 + n++);
      return { id: `zh:${lemma}:s1`, kind: 'word', lemma, read: 'a', ko: `낱말 ${n}`, rev: 1 };
    };
    const expr = (i: number): Item => {
      const lemma = String.fromCharCode(0x7000 + k * 4 + i * 2, 0x7001 + k * 4 + i * 2);
      return { id: `zh:${lemma}:s1`, kind: 'expr', lemma, read: 'a a', ko: `표현 ${k}-${i}`, rev: 1 };
    };
    const exprs = [expr(0), expr(1)];
    const words: Item[] = [];
    const lines: Line[] = [];
    for (let i = 0; i < LINES; i++) {
      const toks: Item[] = [];
      if (i < 2) toks.push(exprs[i]!);
      while (toks.length < WORDS_PER_LINE) {
        const w = word();
        words.push(w);
        toks.push(w);
      }
      if (prev[i]) toks.push(prev[i]!);
      let at = 0;
      const spans = toks.map((it) => {
        const r: [number, number] = [at, at + it.lemma.length];
        at = r[1];
        return it.kind === 'expr' ? { item: it.id, r: [r], cue: `상황 ${k}-${i}` } : { item: it.id, r: [r] };
      });
      lines.push({
        id: `L${i + 1}`, sp: i % 2 ? 'B' : 'A', text: toks.map((t) => t.lemma).join('') + '。',
        seg: [...toks.map((t) => t.lemma), '。'], read: [...toks.map(() => 'a'), ''], ko: `시험 문장 ${k}-${i + 1}`, cueKo: `줄 상황 ${k}-${i + 1}`, spans,
      });
    }
    const own = [...exprs, ...words];
    const variants: Variant[] = own.map((it, i) => {
      const mate = words[(i + 5) % words.length]!.id === it.id ? words[0] : words[(i + 5) % words.length];
      return {
        id: `v:${it.id}:01`, item: it.id, text: `${it.lemma}${mate!.lemma}。`, seg: [it.lemma, mate!.lemma, '。'], read: ['a', 'a', ''],
        ko: `바꾼 문장 ${k}-${i}`, r: [[0, it.lemma.length]], cueKo: it.kind === 'expr' ? `바꾼 상황 ${k}-${i}` : undefined, give: [], origin: 'maker', checked: 'machine',
      };
    });
    const tryout = (id: string, when: Tryout['when'], it: Item, mate: Item): Tryout => ({
      id, when, promptKo: `새 상황 ${k} ${id}`, give: [], items: [it.id],
      model: { text: `${it.lemma}${mate.lemma}。`.replace(/^/, mate.lemma), seg: [mate.lemma, it.lemma, mate.lemma, '。'], read: ['a', 'a a', 'a', ''], ko: `모범 문장 ${k} ${id}` },
    });
    packs.push({
      format: 'cems-pack-1', id: `zh.d.synth-${String(k).padStart(4, '0')}`, rev: 1, lang: 'zh-TW', kind: 'dialogue',
      title: `시험 ${k}`, titleKo: `시험 대화 ${k}`, level: 1, order: k, source: { type: 'original', private: false }, coverage: 'all',
      speakers: [{ id: 'A', name: '甲', roleKo: '첫째' }, { id: 'B', name: '乙', roleKo: '둘째' }],
      lines, items: [...own, ...prev.slice(0, LINES)],
      questions: [
        { id: 'Q1', qKo: `질문 ${k}-1`, options: ['하나', '둘', '셋'], answer: k % 3 },
        { id: 'Q2', qKo: `질문 ${k}-2`, options: ['넷', '다섯', '여섯'], answer: (k + 1) % 3 },
      ],
      tryouts: [tryout('T1', 'now', exprs[0]!, words[1]!), tryout('T2', 'now', exprs[1]!, words[2]!), tryout('T3', 'd3', exprs[0]!, words[3]!), tryout('T4', 'd14', exprs[1]!, words[4]!)],
      variants,
    });
    prev = words;
  }
  return packs;
}
