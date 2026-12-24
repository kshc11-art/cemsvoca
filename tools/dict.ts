// 앱의 영어 사전(src/public/dict/)을 만든다. 한국어기초사전(국립국어원, CC BY-SA 2.0 KR)의 XML을 영어 단어로 뒤집고 뜻의 순서를 정한다.
// 실행(Node 22.18 이상): node tools/dict.ts <XML 폴더>
// XML: https://github.com/spellcheck-ko/korean-dict-nikl-krdict (2019.8.2.에 내려받은 전체 사전 11개 파일. 저장소에 넣지 않는다)
// 보충(tools/dict-extra.tsv)은 이 사전에 없는 말만 더한다. 한 줄에 '영어<탭>뜻|뜻', 파생형이면 '영어<탭>><바탕말의 품사><바탕말>'
//   뜻 6천: 위키백과의 한국어-영어 제목 짝에서 고른 보통 명사(위키데이터, CC0) / 바탕말 4천: WordNet 3.0의 파생 관계
// 사전에 있는 말에는 '영어<탭>=뜻|뜻': 제목 짝도 같은 뜻인 것. 그 뜻을 앞으로 옮기는 데만 쓴다
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const from = process.argv[2];
if (!from) {
  console.error('node tools/dict.ts <한국어기초사전 XML 폴더>');
  process.exit(1);
}
const to = path.join(import.meta.dirname, '../src/public/dict');
const more = path.join(import.meta.dirname, 'dict-extra.tsv');
/** 단어 하나에 싣는 뜻의 수 */
const SENSES = 8;

type Entry = { ko: string; unit: string; pos: string; level: string; senses: { en: string[]; shown: number; alone: boolean; figurative: boolean; slang: boolean }[]; examples: string };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, n: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" })[n]!);
const feat = (s: string, name: string) => decode(new RegExp(`att="${name}" val="([^"]*)"`).exec(s)?.[1] ?? '');

// ── 읽기 ──────────────────────────────────────────────
/** 'to give up; abandon (a plan)' → ['give up', 'abandon']. 앞의 to, be, 관사와 괄호를 뗀다 */
function headwords(text: string): string[] {
  return text.split(/[;,/]/).map((part) => part.replace(/\([^)]*\)/g, '').replace(/\u2019/g, "'").trim().toLowerCase().replace(/\s+/g, ' ').replace(/^[ .'"]+|[ .'"]+$/g, '')
    .replace(/^(to|be|being|an?|the) /, '').replace(/^(an?|the) /, '')).filter((w) => /^[a-z]([a-z' -]*[a-z])?$/.test(w));
}
const entries: Entry[] = [];
for (const file of readdirSync(from).filter((f) => f.endsWith('.xml')).sort((a, b) => parseInt(a) - parseInt(b))) {
  for (const block of readFileSync(path.join(from, file), 'utf8').split('<LexicalEntry ').slice(1)) {
    const [head, ...senses] = block.split('<Sense ') as [string, ...string[]];
    const ko = decode(/<Lemma>\s*<feat att="writtenForm" val="([^"]*)"/.exec(head)?.[1] ?? '').trim();
    if (!ko) continue;
    entries.push({
      ko, unit: feat(head, 'lexicalUnit'), pos: feat(head, 'partOfSpeech'), level: feat(head, 'vocabularyLevel'),
      examples: [...block.matchAll(/"example" val="([^"]*)"/g)].map((m) => m[1]).join(' '),
      senses: senses.map((s) => {
        const m = /"language" val="영어" \/>\s*(?:<feat att="lemma" val="([^"]*)" \/>)?\s*(?:<feat att="definition" val="([^"]*)")?/.exec(s);
        const en = headwords(decode(m?.[1] ?? ''));
        return { en, shown: s.split('<SenseExample>').length - 1, alone: en.length === 1, figurative: (m?.[2] ?? '').includes('(figurative)'), slang: /^\((속된|낮잡아|비하|옛날|예스러운|옛)/.test(feat(s.split('<SenseExample>')[0]!, 'definition')) };
      }),
    });
  }
}

// ── 한국어 낱말이 얼마나 자주 쓰이는가: 이 사전의 예문(약 70만 개)에서 센다. 자기 예문은 뺀다 ──
const isVerbal = (e: Entry) => /동사|형용사/.test(e.pos) && e.ko.endsWith('다');
const AFTER_NOUN = new Set('을 를 이 가 은 는 에 의 로 으로 와 과 도 만 에서 까지 부터 처럼 보다 나 이나 에게 께 한테 라고 이라고 라는 이라는 인 이다 입니다 이에요 예요 이야 야 들 들이 들을 들은 들의 들에게 이었다 였다 이었던 였던 이라 라 이며 며 이고 고 마다 밖에 조차 마저 대로 에는 에도 에만 에서는 에서도 으로는 로는 으로도 로도 과의 와의 이란 란 든 이든 요 이요'.split(' '));
const AFTER_SHORT_VERB = new Set('는 고 어 아 었다 았다 은 을 지 기 게 면 니 어서 아서 었던 던 겠다 습니다'.split(' '));
const nouns = new Set<string>();
const stems = new Set<string>();
for (const e of entries) if (e.unit === '단어') { if (isVerbal(e)) stems.add(e.ko.slice(0, -1)); else if (!e.ko.includes(' ')) nouns.add(e.ko); }
const uses = new Map<string, number>();
for (const e of entries) {
  const own = isVerbal(e) || e.ko.endsWith('다') ? `v${e.ko.slice(0, -1)}` : `n${e.ko}`;
  const add = (key: string) => { if (key !== own) uses.set(key, (uses.get(key) ?? 0) + 1); };
  for (const [word] of e.examples.matchAll(/[가-힣]+/g)) {
    for (let i = word.length; i > 0; i -= 1) {
      const a = word.slice(0, i);
      const b = word.slice(i);
      if (nouns.has(a) && (!b || AFTER_NOUN.has(b))) add(`n${a}`);
      if (b && stems.has(a) && (i > 1 || AFTER_SHORT_VERB.has(b))) add(`v${a}`);
    }
  }
}
const TAILS = ['하다', '되다', '시키다', '스럽다', '롭다', '히'];
function useOf(ko: string): number {
  if (ko.includes(' ')) return Math.min(...ko.split(' ').map((x) => Math.max(uses.get(`n${x}`) ?? 0, uses.get(`v${x.slice(0, -1)}`) ?? 0))) * 0.02;
  const tail = TAILS.find((t) => ko.endsWith(t) && ko.length > t.length);
  return Math.max(uses.get(ko.endsWith('다') ? `v${ko.slice(0, -1)}` : `n${ko}`) ?? 0, tail ? 0.4 * (uses.get(`n${ko.slice(0, -tail.length)}`) ?? 0) : 0);
}

// ── 뒤집기 ────────────────────────────────────────────
const LETTER: Record<string, string> = { 명사: 'n', '의존 명사': 'n', 대명사: 'n', 수사: 'n', 동사: 'v', '보조 동사': 'v', 형용사: 'a', '보조 형용사': 'a', 관형사: 'a', 부사: 'd', 감탄사: 'i' };
const LEVEL: Record<string, number> = { 초급: 0.35, 중급: 0.84, 고급: 0.32 };
const extra = readFileSync(more, 'utf8').split('\n').filter(Boolean).map((line) => line.split('\t') as [string, string]);
const titled = new Set(extra.filter(([, ko]) => ko.startsWith('=')).flatMap(([word, ko]) => ko.slice(1).split('|').map((k) => `${word}\t${k}`)));
/**
 * 여러 단어로 된 대역은 대부분 한국어 낱말의 풀이다(her father ← 아범, like you ← 네까짓). 셋만 싣는다:
 * 내용어만으로 된 명사(heart disease), 구동사(give up), 등급이 있는 한국어의 첫 대역인 굳은 말(in spite of)
 */
const LITTLE = new Set("a an the i you he she it we they me him her us them my your his its our their this that these those one one's some any no not all each every other another such same what which who whom how when where why be is are was were been being am do does did done have has had having and or but if as than so too very more most much many lot lots of to for from with at by in on into about like up out off own person person's someone something".split(' '));
const PARTICLE = new Set('up out off down away back over on in through around along apart aside forward together across by'.split(' '));
const VAGUE = new Set('good bad new old big small large great little young last next first real true certain whole best better poor very long short high low few day time thing people man woman'.split(' '));
function isPhrase(word: string, pos: string, level: string, place: number): boolean {
  const w = word.split(' ');
  if (w.length > 4 || /'s\b/.test(word)) return false;
  if (pos === 'n') return w.length <= 3 && w.every((x) => !LITTLE.has(x) && !/ing$/.test(x)) && !VAGUE.has(w[0]!);
  if (pos === 'v') return w.length <= 3 && !LITTLE.has(w[0]!) && PARTICLE.has(w[1]!) && w.slice(2).every((x) => PARTICLE.has(x) || ['with', 'to', 'of', 'for'].includes(x));
  return LEVEL[level] !== undefined && place === 0 && w.length >= 2 && !/^(be|do|not|very|so|too|such|as|like|all|that|this|i|you|it)\b/.test(word);
}
type Sense = { ko: string; pos: string; score: number; n: number };
const dict = new Map<string, Map<string, Sense>>();
for (const e of entries) {
  if (!['단어', '구', '관용구'].includes(e.unit) || /^-|-$/.test(e.ko)) continue;
  const pos = e.ko.endsWith('적') && e.pos === '명사' ? 'a' : LETTER[e.pos] ?? 'x';
  e.senses.forEach((s, si) => s.en.forEach((word, i) => {
    if (word.includes(' ') && !isPhrase(word, pos, e.level, i)) return;
    /**
     * 뜻의 순서. 무게는 사용자의 단어 자료(영어 2,424단어의 첫 뜻)에 맞추어 구했다: 그 뜻이 첫째 63%, 셋 안 91%.
     * '첫 뜻 먼저, 그다음 등급'으로만 하면 50%, 85%다
     */
    const score = (LEVEL[e.level] ?? 0) - 0.61 * Math.min(si, 5) + 1.59 / e.senses.length + (i === 0 ? 0.62 : 0) - 0.19 * Math.min(i, 3) + (s.alone ? 0.56 : 0)
      + 1.07 * (Math.log10(useOf(e.ko) + 1) - 2.5) + 1.07 * Math.log(s.shown + 1) + (titled.has(`${word}\t${e.ko}`) ? 1.73 : 0)
      - (s.figurative ? 1.3 : 0) - (s.slang ? 2 : 0) - (e.ko.length >= 6 ? 0.77 : 0) - (e.ko.length === 1 ? 1.43 : 0) + (/(되|시키)다$/.test(e.ko) ? 0.45 : 0);
    const list = dict.get(word) ?? new Map<string, Sense>();
    dict.set(word, list);
    const old = list.get(e.ko);
    if (!old) list.set(e.ko, { ko: e.ko, pos, score, n: 1 });
    else { old.n += 1; if (score > old.score) Object.assign(old, { score, pos }); }
  }));
}
/** 연설 / 연설하다처럼 뿌리가 같은 말은 하나만 앞의 셋에 둔다 */
const root = (ko: string) => ko.replace(/(하다|되다|시키다|스럽다|롭다|적|히)$/, '') || ko;
function ordered(list: Map<string, Sense>): Sense[] {
  const all = [...list.values()].map((s) => ({ ...s, score: s.score + 1.1 * Math.log(s.n) })).sort((a, b) => b.score - a.score || (a.ko < b.ko ? -1 : 1));
  const first: Sense[] = [];
  const again: Sense[] = [];
  for (const s of all) (first.length < 3 && first.some((x) => root(x.ko) === root(s.ko)) ? again : first).push(s);
  return [...first.slice(0, 3), ...[...again, ...first.slice(3)].sort((a, b) => b.score - a.score)].slice(0, SENSES);
}

// 복수형으로 실린 말(jaws, parents)은 단수형에서도 찾게 한다
for (const [word, list] of [...dict]) {
  if (word.includes(' ') || !/[^su]s$/.test(word) || word.endsWith('is')) continue;
  const nouns = [...list.values()].filter((s) => s.pos === 'n');
  const one = word.endsWith('ies') ? `${word.slice(0, -3)}y` : /(ch|sh|x|z|ss)es$/.test(word) ? word.slice(0, -2) : word.slice(0, -1);
  if (one.length < 3 || !nouns.length) continue;
  const single = dict.get(one) ?? new Map<string, Sense>();
  dict.set(one, single);
  for (const s of nouns) if (!single.has(s.ko)) single.set(s.ko, { ...s, score: s.score - 1 });
}
const bases = new Map<string, string>();
for (const [word, ko] of extra) {
  if (dict.has(word)) continue;
  if (ko.startsWith('>')) bases.set(word, ko);
  else dict.set(word, new Map(ko.split('|').map((x, i) => [x, { ko: x, pos: 'n', score: -i, n: 1 }])));
}

// 첫 글자별 26개. 여러 단어 표현은 한 조각에 모은다: 누른 자리마다 앞뒤 단어의 글자가 다 다르다
const parts = new Map<string, Record<string, string>>();
for (const word of [...dict.keys(), ...bases.keys()].sort()) {
  const name = word.includes(' ') ? 'phrases' : word[0]!;
  const part = parts.get(name) ?? {};
  parts.set(name, part);
  part[word] = bases.get(word) ?? ordered(dict.get(word)!).map((s) => s.pos + s.ko).join('|');
}
let bytes = 0;
for (const [name, part] of parts) {
  const text = JSON.stringify(part);
  bytes += Buffer.byteLength(text);
  writeFileSync(path.join(to, `${name}.json`), text);
}
const count = (list: Iterable<string>) => [...list].filter((w) => !w.includes(' ')).length;
console.log(`한국어 ${entries.length}항목 → 영어 한 단어 ${count(dict.keys())}, 여러 단어 ${dict.size - count(dict.keys())}, 바탕말로 잇는 말 ${bases.size}. 조각 ${parts.size}개 ${(bytes / 1e6).toFixed(2)}MB`);
