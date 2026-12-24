// 지어낸 자료실: 뜻 없는 소리로 만든 낱말
import { libId, libKey, tagsOf } from '../../src/engine/index.ts';
import type { AttrBy, Lang, LibEntry, LibFile } from '../../src/engine/index.ts';

type Entry = LibFile['entries'][number];
const SYLLABLES = ['ba', 'do', 'ki', 'lu', 'me', 'no', 'pa', 'ri', 'so', 'tu', 'va', 'ze'];
/** n번째 낱말. 모두 다르다 */
export function madeUpWord(n: number): string {
  let out = '';
  for (let k = n + SYLLABLES.length ** 2; k > 0; k = Math.floor(k / SYLLABLES.length)) out += SYLLABLES[k % SYLLABLES.length];
  return out;
}

export function entry(lemma: string, o: Partial<Entry> & { sheet?: string; more?: string[] } = {}): Entry {
  const { sheet = 'word', more = [], lang = 'en', sense = 1, ...rest } = o;
  const key = libKey(lang, lemma);
  const body = {
    id: libId(lang, sheet === 'word' ? 'w' : 'p', key, sense), rev: 1, lang, kind: 'word' as const, lemma, key, ko: `${lemma}의 뜻`, attrs: {},
    ex: [{ text: `They saw a ${lemma} near the old house.` }], ...(sense > 1 && { sense }), ...rest,
  };
  return { ...body, tags: tagsOf(body, {}, [`sheet:${sheet}`, ...more]) };
}

export const ATTRS: LibFile['attrs'] = {
  priority: { label: '우선순위', values: ['P1', 'P2', 'P3'], src: '계산' },
  cefr: { label: 'CEFR', values: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], src: '공개 목록' },
  list: { label: '목록', values: ['시험', '학술'], src: '공개 목록' },
  register: { label: '격식', values: ['격식', '중립', '비격식'] },
};
export const file = (entries: Entry[], o: Partial<LibFile> = {}): LibFile => ({ format: 'cems-lib-1', lang: 'en', name: '시험 자료', madeAt: '2027-01-01', attrs: ATTRS, entries, ...o });

/** 속성이 고르게 섞인 낱말 n개. 일곱에 하나는 쓸 예문이 없고, 급수는 절반만 확인된 값이다 */
export function manyEntries(n: number, lang: Lang = 'en'): Entry[] {
  return Array.from({ length: n }, (_, i): Entry => {
    const pick = <T>(list: readonly T[], by: number) => list[Math.floor(i / by) % list.length]!;
    const attrs: LibEntry['attrs'] = { register: pick(['격식', '중립', '비격식'], 5) };
    const by: Record<string, AttrBy> = { register: 'guess' };
    if (i % 9) { attrs.priority = pick(['P1', 'P2', 'P3'], 1); by.priority = 'calc'; }
    if (i % 4) { attrs.cefr = pick(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], 3); by.cefr = i % 2 ? 'source' : 'guess'; }
    if (i % 3 === 0) { attrs.list = pick(['시험', '학술', '시험|학술'], 6); by.list = 'source'; }
    const lemma = lang === 'en' ? madeUpWord(i) : [...madeUpWord(i)].map((c) => String.fromCharCode(0x4e00 + c.charCodeAt(0) * 7)).join('');
    return entry(lemma, {
      lang, attrs, by, z: (i * 37) % 50 / 10, sheet: i % 5 ? 'word' : 'idiom', kind: i % 5 ? 'word' : 'expr', more: i % 11 ? [] : ['tw:other'],
      extra: { en: `made-up meaning number ${i}`, syn: `${madeUpWord(i + 1)}, ${madeUpWord(i + 2)}` },
      ex: i % 7 ? [{ text: `They saw a ${lemma} near the old house on the hill.` }, { text: `Nobody told me the ${lemma} was gone.`, ko: '아무도 말해 주지 않았다.', ai: true }] : [],
    });
  });
}
