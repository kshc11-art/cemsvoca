// 교재의 대화를 앱이 가져오는 파일(cems-bundle-1)로 바꾼다. 교재의 글과, 사람이 정한 것(textbook/판단.txt)과, 만든 파일은 비공개 저장소에만 있다.
// 책의 이름과 자료의 모양도 판단.txt의 [자료]에 있고 이 코드에는 없다. 다음 과를 더하는 방법, 남은 일, 자료의 결함은 그 파일의 맨 위에 있다.
// 정하지 않은 것이 있으면 물음만 내고 아무 파일도 쓰지 않는다. 두 번 실행해도 같은 파일이다.
// 실행(Node 22.18 이상): node tools/textbook.ts <비공개 저장소의 폴더> [--보기] [--세기] [--물음=<폴더> --과=<과,과>]
// --물음: 아직 정하지 않은 과를 모델이 채울 물음으로 뽑는다. 채운 것을 보고 견주고 판단.txt에 넣는 것은 tools/dialogues.ts
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { builtinPacks } from '../src/content/index.ts';
import { checkFile, checkPack } from '../src/engine/index.ts';
import { sameMeaning } from '../src/engine/decks.ts';
import { zhTW } from '../src/lang/zh-TW.ts';
import { indexOf, offer, offeredPath, wrongOffer } from './feed.ts';

const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.normalize('NFC')));
const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? '';
const here = (name: string) => path.join(root, 'textbook', name);
if (!root || !existsSync(here('판단.txt'))) {
  console.error('비공개 저장소의 폴더 필요: node tools/textbook.ts ../<폴더> [--보기] [--세기]');
  process.exit(1);
}
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

// ── 자료 ──────────────────────────────────────────────
type Row = Record<string, any>;
type Item = { id: string; rev: number; kind: 'word' | 'expr' | 'pattern'; lemma: string; read: string; ko: string; pos?: string; note?: string; name?: boolean };
type Range = [number, number];

// ── 판단 파일 ─────────────────────────────────────────
type Sense = { id: string; lemma: string; read: string; ko: string; kind: 'word' | 'expr'; pos?: string; note?: string };
type Pattern = { id: string; lemma: string; read: string; ko: string; grammar: string[]; /** 이 과부터 찾는다. 뒤 과의 문형이 앞 과의 묶음을 바꾸지 않게 한다 */ from: number; note?: string };
type Dialogue = {
  id: string;
  pieces: { from: number; to: number; title: string; titleKo: string }[];
  speakers: { name: string; roleKo: string; lines: number[]; why: string }[];
  senses: { line: number; id: string }[];
  restore: { line: number; from: string }[];
  fixes: { line: number; field: string; old: string; now: string; /** 번역 전체를 now로 */ whole?: true }[];
  drop: { line: number; id: string }[];
  seg: { line: number; words: string[] }[];
  /** 긴 줄을 나눌 자리: 몇 번째 부호의 뒤 */
  cuts: { line: number; at: number[] }[];
  tryouts: { when: string; example: string; piece?: number }[];
};
/** [자료]: 이 도구가 책에 대해 알아야 하는 것 */
const book = {
  title: '', /** ID의 앞부분과 자료의 표시 */ code: '', /** 대화와 단어표의 파일 */ seed: '', out: '', /** 앱의 목록에 보일 이름 */ outTitle: '',
  /** 병음이 교재의 것인 권. 그 밖의 권의 병음은 믿지 않고 단어표와 자료실의 것을 쓴다 */
  ownPinyin: new Set<number>(),
  /** 뜻이 이런 말이면 사람의 이름이다. $로 끝나면 뜻의 끝에 있을 때만. inTwo: 성과 이름으로 나눌 이름을 찾을 때 더 보는 것 */
  nameGloss: [] as string[], inTwo: [] as string[],
};
/** 과의 차례: 1권 3과 → 103 */
const lessonNo = (id: string): number => { const [, volume, lesson] = /^[A-Z]+(\d)-L(\d\d)/.exec(id)!; return Number(volume) * 100 + Number(lesson); };
const lessonOf = (id: string) => id.split('-').slice(0, 2).join('-');
const grammarOf = (id: string) => id.split('-').slice(0, 3).join('-');
const judged = { dialogues: new Map<string, Dialogue>(), senses: [] as Sense[], names: new Map<string, { read: string; ko: string }>(), patterns: [] as Pattern[], bad: new Map<string, string>(), exampleKo: new Map<string, { old: string; now: string }>(), glyphs: [] as [string, string][], moved: [] as { pack: string; old: string; now: string }[], koRules: [] as { zh: string; old: string; now: string; unless?: string }[] };
const asks: string[] = [];
const notes: string[] = [];
const broken = (no: number, text: string): never => {
  console.error(`판단.txt ${no}줄: ${text}`);
  process.exit(1);
};
const linesOf = (text: string): number[] => text.split(/\s+/).filter(Boolean).flatMap((t) => {
  const [a, b] = t.split('-').map(Number);
  return b === undefined ? [a!] : Array.from({ length: b - a! + 1 }, (_, i) => a! + i);
});
const lemmaOf = (id: string) => id.replace(/:[a-z]\d+$/, '');

function readJudgements(): void {
  let section = '';
  let d: Dialogue | null = null;
  readFileSync(here('판단.txt'), 'utf8').normalize('NFC').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const head = /^\[(.+)\]$/.exec(line);
    if (head) {
      section = head[1]!;
      d = null;
      if (/^[A-Z]+\d-L\d\d-D\d+$/.test(section)) judged.dialogues.set(section, (d = { id: section, pieces: [], speakers: [], senses: [], restore: [], fixes: [], drop: [], seg: [], cuts: [], tryouts: [] }));
      return;
    }
    const c = line.split('|').map((x) => x.trim());
    const at = Number(c[1]);
    if (d) {
      switch (c[0]) {
        case '조각': { const ns = linesOf(c[1]!); d.pieces.push({ from: ns[0]!, to: ns.at(-1)!, title: c[2]!, titleKo: c[3]! }); break; }
        case '사람': d.speakers.push({ name: c[1]!, roleKo: c[2]!, lines: linesOf(c[3]!), why: c[4] ?? '' }); break;
        case '뜻': d.senses.push({ line: at, id: c[2]! }); break;
        case '복원': d.restore.push({ line: at, from: c[2]! }); break;
        case '고침': d.fixes.push({ line: at, field: c[2]!, old: c[3]!, now: c[4]! }); break;
        case '번역': d.fixes.push({ line: at, field: '번역', old: '', now: c[2]!, whole: true }); break;
        case '문형 아님': d.drop.push({ line: at, id: c[2]! }); break;
        case '나눔': d.seg.push({ line: at, words: c[2]!.split(/\s+/) }); break;
        case '자름': d.cuts.push({ line: at, at: (c[2] ?? '').split(/\s+/).map(Number) }); break;
        case '새 상황': d.tryouts.push({ when: c[1]!, example: c[2]!, ...(c[3] && { piece: Number(c[3]) }) }); break;
        default: broken(i + 1, `모르는 항목: ${c[0]}`);
      }
    } else if (section === '자료') {
      const list = (c[1] ?? '').split(/\s*,\s*/).filter(Boolean);
      switch (c[0]) {
        case '책': [book.title, book.code] = [c[1]!, c[2]!]; break;
        case '대화와 단어표': book.seed = c[1]!; break;
        case '내보낼 파일': {
          const wrong = wrongOffer('packs', c[1], c[2]);
          if (wrong) broken(i + 1, `'${c[1] ?? ''}': ${wrong}`);
          [book.out, book.outTitle] = [c[1]!, c[2]!];
          break;
        }
        case '병음이 교재의 것인 권': book.ownPinyin = new Set(list.map(Number)); break;
        case '이름인 뜻': book.nameGloss = list; break;
        case '나눌 이름인 뜻': book.inTwo = list; break;
        default: broken(i + 1, `모르는 항목: ${c[0]}`);
      }
    } else if (section === '단어') {
      const [id, reading, ko, pos, kind, note] = c;
      if (!id || !/:[to]\d+$/.test(id) || (id.includes(':t') && !ko)) broken(i + 1, '단어는 `글자:t번호 | 병음 | 뜻 | 품사`');
      judged.senses.push({ id: id!, lemma: lemmaOf(id!), read: reading ?? '', ko: ko ?? '', kind: kind === '표현' ? 'expr' : 'word', ...(pos && { pos }), ...(note && { note }) });
    } else if (section === '이름') judged.names.set(c[0]!, { read: c[1]!, ko: c[2]! });
    else if (section === '문형') {
      const grammar = (c[3] ?? '').split(/\s+/).filter(Boolean);
      if (!grammar.length || grammar.some((g) => !/^[A-Z]+\d-L\d\d(-G\d\d)?$/.test(g))) broken(i + 1, '문형의 넷째 칸에 문법 항목이나 과가 필요(…1-L04-G02 또는 …1-L04)');
      judged.patterns.push({ id: c[0]!, lemma: lemmaOf(c[0]!), read: c[1] ?? '', ko: c[2] ?? '', grammar, from: Math.min(...grammar.map(lessonNo)), ...(c[4] && { note: c[4] }) });
    }
    else if (section === '쓰지 않는 예문') judged.bad.set(c[0]!, c[1] ?? '');
    else if (section === '번역 맞춤') judged.koRules.push({ zh: c[0]!, old: c[1]!, now: c[2]!, ...(c[3] && { unless: c[3] }) });
    else if (section === '표기') judged.glyphs.push([c[0]!, c[1]!]);
    else if (section === '예문 번역') judged.exampleKo.set(c[0]!, { old: c[1]!, now: c[2]! });
    else if (section === '바뀐 ID') {
      if (c.length < 4 || c.some((x) => !x)) broken(i + 1, '바뀐 ID는 `묶음 | 옛 ID(대화 전체이면 전체) | 새 ID 또는 없음 | 까닭`');
      judged.moved.push({ pack: c[0]!, old: c[1]!, now: c[2]! });
    }
    else broken(i + 1, `모르는 묶음: ${section}`);
  });
  if (!book.title || !book.code || !book.seed || !book.out) broken(0, '[자료]에 책, 대화와 단어표, 내보낼 파일이 필요');
}
readJudgements();

/** 글자를 하나로 맞춘다([표기]: 臺 | 台). 같은 단어를 권마다 다른 글자로 써도 카드 하나가 되게 한다 */
const glyph = (s: string) => judged.glyphs.reduce((t, [a, b]) => t.replaceAll(a, b), s.normalize('NFC'));

const seed = read(path.join(root, book.seed));
const words = indexOf(root).files.find((f) => f.kind === 'lib' && f.lang === 'zh-TW');
if (!words) broken(0, '단어 자료가 먼저 있어야 함: node tools/library.ts');
const lib: { entries: Row[] } = JSON.parse(gunzipSync(readFileSync(offeredPath(root, words!.name))).toString());
const builtin = builtinPacks as unknown as Row[];

const group = <T>(list: Iterable<T>, key: (x: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const x of list) out.set(key(x), [...(out.get(key(x)) ?? []), x]);
  return out;
};
const uniq = <T>(list: Iterable<T>): T[] => [...new Set(list)];
const bare = (s: string) => s.normalize('NFC').replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰]+/g, '').trim();
const plain = (s: string) => bare(s).replace(/（[^）]*）|\([^)]*\)/g, '');
/** 단어를 찾을 때의 글자: 책과 자료실이 다르게 쓰는 글자를 하나로([표기]) */
const keyOf = glyph;
const libBy = group(lib.entries, (e) => keyOf(e.key as string));
const bookBy = group(seed.vocabulary.filter((v: Row) => v.tags.includes(book.code)), (v: Row) => keyOf(plain(v.Traditional_CH)));
const booksOf = (w: string) => bookBy.get(keyOf(w)) ?? [];
const libsOf = (w: string) => libBy.get(keyOf(w)) ?? [];

type Told = { lesson: number; en: string; /** 여러 과의 뜻이 한 줄에 섞여 어느 과의 것인지 알 수 없음 */ mixed: boolean };
const TOLD = new RegExp(`${book.title}(\\d) L([\\dL, ]+?)\\s*[;|]\\s*PDF p\\.[\\d,]+\\s*[;|]\\s*English: (.*?)(?=\\s*\\|+\\s*|$)`, 'g');
/** 단어표의 비고: 몇 권 몇 과에서 어떤 뜻(영어)으로 배웠는지 */
function toldOf(v: Row): Told[] {
  const out: Told[] = [];
  for (const m of String(v['비고'] ?? '').matchAll(TOLD)) {
    const lessons = m[2]!.replace(/[L ]/g, '').split(',');
    for (const l of lessons) out.push({ lesson: Number(m[1]) * 100 + Number(l), en: m[3]!.trim(), mixed: lessons.length > 1 && m[3]!.includes(';') });
  }
  return out;
}
/** 앞 과에서 배운 단어를 이 과가 다른 뜻으로 다시 가르치면 그 뜻(영어). 아니면 null */
function newSenseAt(v: Row, lesson: number): string | null {
  const told = toldOf(v).sort((a, b) => a.lesson - b.lesson);
  const now = told.find((t) => t.lesson === lesson);
  return now && told[0]!.lesson < lesson && (told[0]!.en !== now.en || now.mixed) ? now.en : null;
}

/** 받침 없이 끝나는 말인지. 바꾼 말의 조사를 맞추는 데 쓴다 */
const endsOpen = (w: string) => (w.charCodeAt(w.length - 1) - 0xac00) % 28 === 0;
/** 번역의 말을 맞춘다([번역 맞춤]): 그 단어가 든 문장에서만 바꾼다 */
const koChanged: string[] = [];
function fitKo(id: string, text: string, ko: string): string {
  let out = ko;
  for (const r of judged.koRules) if (text.includes(r.zh) && !(r.unless && text.includes(r.unless))) out = out.replaceAll(r.old, `${r.now}\u0000`).replace(/\u0000(이에|이세|은|을|과|이(?=\s))?/g, (_, j: string | undefined) => (j && endsOpen(r.now) ? { 이에: '예', 이세: '세', 은: '는', 을: '를', 과: '와', 이: '가' }[j]! : j ?? ''));
  // 2권부터의 번역은 '나는 …해요'처럼 말투가 섞여 있다. 존댓말이면 저로
  if (/(?:요|니까|죠)[.?!]$/.test(out)) out = out.replace(/(^|[\s'‘(])(나는|나를|나에게|나한테|나와|나도|내가|내(?! 주| 준| 줬))(?=[\s,])/g, (_, a: string, w: string) => a + ({ 내가: '제가', 내: '제' }[w] ?? w.replace('나', '저')));
  if (out !== ko) koChanged.push(id);
  return out;
}

// ── 우리말의 끝: ~다를 해요로 ─────────────────────────
// 2권 9과부터 예문의 번역이 글말(~다)이다. 배우는 사람이 말로 옮길 문장이므로 마지막 말만 해요체로 바꾼다. 모르는 꼴은 그대로 두고 물음에 보인다
const jamo = (c = '') => { const n = c ? c.charCodeAt(0) - 0xac00 : -1; return n >= 0 && n < 11172 ? [Math.floor(n / 588), Math.floor(n / 28) % 21, n % 28] as const : null; };
const syllable = (a: number, b: number, c = 0) => String.fromCharCode(0xac00 + a * 588 + b * 28 + c);
const [N, D, L, B, S, SS] = [4, 7, 8, 17, 19, 20];
/** 받침의 불규칙이 아닌 것. 나머지 ㅂ은 우로, ㄷ과 ㅅ은 ㄹ과 없앰으로 */
const REGULAR = /(?:입|잡|좁|뽑|씹|업|꼽|집|굽히|받|얻|믿|닫|쏟|걷히|웃|씻|벗|빗|솟|빼앗|맛)$/;
/** 줄기 → 해요의 '요' 앞: 먹 → 먹어, 어렵 → 어려워, 모르 → 몰라 */
function yoStem(stem: string): string {
  const last = jamo(stem.at(-1)!)!;
  const [a, b, c] = last;
  const head = stem.slice(0, -1);
  const bright = (v: number) => v === 0 || v === 8;
  if (stem.endsWith('하')) return `${head}해`;
  if (/(?:그렇|이렇|저렇|어떻)$/.test(stem)) return `${head.slice(0, -1)}${head.at(-1)}${syllable(18, 1)}`.replace(/(그|이|저)해$/, '$1래').replace(/어해$/, '어때');
  if (c === B && !REGULAR.test(stem)) return head + syllable(a, b) + (/^(?:돕|곱)$/.test(stem) ? '와' : '워');
  if (c === D && !REGULAR.test(stem)) return head + syllable(a, b, L) + (bright(b) ? '아' : '어');
  if (c === S && !REGULAR.test(stem)) return head + syllable(a, b) + (bright(b) ? '아' : '어');
  if (c) return stem + (bright(b) || b === 2 ? '아' : '어');
  if (a === 5 && b === 18 && head && !/(?:따르|치르|들르)$/.test(stem)) {
    const p = jamo(head.at(-1)!)!;
    return head.slice(0, -1) + syllable(p[0], p[1], L) + (bright(p[1]) ? '라' : '러');
  }
  if (b === 18) { const p = head ? jamo(head.at(-1)!) : null; return head + syllable(a, p && bright(p[1]) ? 0 : 4); }
  // 가+아, 오+아, 주+어, 지+어, 되+어, 이어지는 홀소리는 하나로
  const joined: Record<number, number> = { 0: 0, 4: 4, 1: 1, 5: 5, 6: 6, 8: 9, 13: 14, 20: 6, 11: 10 };
  return b in joined ? head + syllable(a, joined[b]!) : `${stem}어`;
}
/** 'ㄴ다' 앞에서 받침 ㄹ이 없어진 줄기: 안다 → 알. 나머지는 그대로(간다 → 가) */
const LOST_L = /(?:^(?:아|여|거|파|푸|노|도|드|우|부|이끄|끄|미|머무)|만드|떠드|시드|흔드|(?:줄어|늘어|받아|끌어|모여)드)$/;
/** 홀소리로 끝나고 '다'가 바로 붙는 그림씨. 이 밖은 이름씨로 보고 예요: 결과다 → 결과예요 */
const OPEN_ADJ = /(?:^시|하|르|크|프|쁘|쓰|싸|차|희|어리|느리|흐리|비리|지나치)$/;
/** 규칙으로 되지 않는 것 */
const LAST: Record<string, string> = { 마라: '마세요', 가라: '가세요', 넣어라: '넣으세요', 물어라: '물어보세요', 이른다: '이르러요', 것이다: '거예요', 아니다: '아니에요', 그다: '그 사람이에요', 달라: '달라요', 일어나: '일어나요' };
/** 문장의 마지막 말. 바꿀 수 없으면 null. before = 그 앞의 말 */
function spokenEnd(w: string, ask: boolean, before = ''): string | null {
  if (LAST[w]) return LAST[w]!;
  if (w === '산다') return /[을를]$/.test(before) ? '사요' : '살아요';
  if (/(?:요|죠|니다|니까)$/.test(w)) return w;
  if (ask) {
    if (/겠는가$/.test(w)) return w.replace(/는가$/, '어요');
    if (/않은가$/.test(w)) return w.replace(/은가$/, '아요');
    if (/려는가$/.test(w)) return w.replace(/는가$/, '고 해요');
    if (/는가$/.test(w)) return w.replace(/는가$/, '나요');
    if (/(?:가|나|까)$/.test(w)) return `${w}요`;
    if (/지$/.test(w)) return w.replace(/지$/, '죠');
    return null;
  }
  if (/(?:아름다운가|인색한가|겠는가)$/.test(w)) return spokenEnd(w, true);
  if (/지$/.test(w)) return w.replace(/지$/, '죠');
  if (/해라$/.test(w)) return w.replace(/해라$/, '하세요');
  if (/맙시다$/.test(w)) return w.replace(/맙시다$/, '말아요');
  const let1 = /^(.*)자$/.exec(w);
  if (let1 && let1[1]) return `${yoStem(let1[1])}요`;
  const let2 = /^(.*)시다$/.exec(w);
  if (let2 && jamo(let2[1]!.at(-1)!)?.[2] === B) { const s = let2[1]!; const [a, b] = jamo(s.at(-1)!)!; return `${yoStem(s.slice(0, -1) + syllable(a, b))}요`; }
  if (/하신다$/.test(w)) return w.replace(/신다$/, '세요');
  if (!/다$/.test(w)) return null;
  const stem = w.slice(0, -1);
  const last = jamo(stem.at(-1) ?? '');
  if (!last) return null;
  const [a, b, c] = last;
  if (c === SS || stem === '없' || stem.endsWith('맛없') || stem.endsWith('소용없')) return `${stem}어요`;
  if (/는$/.test(stem) && stem.length > 1 && jamo(stem.at(-2)!)?.[2]) return `${yoStem(stem.slice(0, -1))}요`;
  if (c === N) {
    const open = stem.slice(0, -1) + syllable(a, b);
    return `${yoStem(LOST_L.test(open) ? stem.slice(0, -1) + syllable(a, b, L) : open)}요`;
  }
  if (stem.endsWith('이') && stem.length > 1) return jamo(stem.at(-2)!)?.[2] === 0 ? `${stem.slice(0, -1)}예요` : `${stem}에요`;
  if (!c && !OPEN_ADJ.test(stem)) return `${stem}예요`;
  return `${yoStem(stem)}요`;
}
/** 문장마다 마지막 말을 해요체로. 말로 할 때 줄이는 것(보았 → 봤)도 줄인다 */
const spoken = (ko: string) => ko.replace(/([^\s.!?]+)(?=([.!?])(?:["'”’)]*)(?:\s|$))/g, (w: string, _: string, mark: string, at: number) => {
  const end = spokenEnd(w, mark === '?', ko.slice(0, at).trim());
  return end === null || end === w ? w : end.replace(/보았어/, '봤어').replace(/주었어/, '줬어').replace(/두었어/, '뒀어').replace(/되었어/, '됐어').replace(/꾸었어/, '꿨어');
});

// ── 병음 ──────────────────────────────────────────────
const TONES: Record<string, number> = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };
const isHan = (c: string) => /\p{Script=Han}/u.test(c);
const clean = (s: string) => s.normalize('NFC').toLowerCase().replace(/ɑ/g, 'a').replace(/’/g, "'");
/** 성조와 부호를 뗀 글자 */
const toneless = (s: string) => clean(s).normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').replace(/[^a-zü]/g, '');
/** 성조 부호의 자리를 맞춘다: lìang → liàng */
function placeMark(syl: string): string {
  const mark = [...syl.normalize('NFD')].find((c) => c in TONES);
  const base = [...syl.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC')];
  const at = ['a', 'e', 'o'].map((v) => base.indexOf(v)).find((i) => i >= 0) ?? base.findLastIndex((c) => 'iuü'.includes(c));
  return mark && at >= 0 ? base.map((c, i) => (i === at ? (c + mark).normalize('NFC') : c)).join('') : syl;
}
const toneOf = (s: string) => TONES[[...s.normalize('NFD')].find((c) => c in TONES) ?? ''] ?? 0;
const SYL = /^(?:[bpmfdtnlgkhjqxrzcsyw]|[zcs]h)?(?:a|o|e|ai|ei|ao|ou|an|en|ang|eng|ong|er|i|ia|ie|iao|iu|ian|in|iang|ing|iong|u|ua|uo|uai|ui|uan|un|uang|ueng|ü|üe|üan|ün|ue)$|^(?:r|n|ng|m)$/;

/** 글자마다의 소리(성조 없이). 두 자료의 표제어에서 모은다 */
const charReads = new Map<string, Map<string, number>>();
function splitWord(word: string, chars: string[]): { parts: string[]; score: number } | null {
  const letters = [...clean(word).replace(/['\s-]/g, '')];
  // 음절 사이의 부호(')는 나누는 자리로 쓰지 않는다: 자모의 수로 충분하다
  const memo = new Map<string, { parts: string[]; score: number } | null>();
  const go = (at: number, c: number): { parts: string[]; score: number } | null => {
    if (c === chars.length) return at === letters.length ? { parts: [], score: 0 } : null;
    const key = `${at}/${c}`;
    if (memo.has(key)) return memo.get(key)!;
    let best: { parts: string[]; score: number } | null = null;
    for (let end = at + 1; end <= Math.min(letters.length, at + 6); end++) {
      const syl = letters.slice(at, end).join('');
      if (!SYL.test(toneless(syl)) || [...syl.normalize('NFD')].filter((x) => x in TONES).length > 1) continue;
      const rest = go(end, c + 1);
      if (!rest) continue;
      const known = charReads.get(chars[c]!);
      const score = rest.score + (known ? (known.has(toneless(syl)) ? 1 : -1) : 0);
      if (!best || score > best.score) best = { parts: [placeMark(syl), ...rest.parts], score };
    }
    memo.set(key, best);
    return best;
  };
  return go(0, 0);
}
const readings = (r: string | undefined) => (r ?? '').split(/\s*\/\s*/).map((x) => x.replace(/[()（）]/g, '')).filter(Boolean);
for (const pass of [1, 2]) {
  for (const [lemma, r] of [...lib.entries.map((e) => [e.key, e.read]), ...seed.vocabulary.map((v: Row) => [plain(v.Traditional_CH), v.Pinyin])] as [string, string][]) {
    const chars = [...lemma];
    if (!chars.every(isHan) || (pass === 1) !== (chars.length === 1)) continue;
    for (const one of readings(r)) splitWord(one, chars)?.parts.forEach((syl, i) => {
      const m = charReads.get(chars[i]!) ?? new Map<string, number>();
      charReads.set(chars[i]!, m.set(toneless(syl), (m.get(toneless(syl)) ?? 0) + 1));
    });
  }
}

/** 글을 낱자와 이어진 로마자·숫자로 나눈다. 부호는 뺀다 */
type Unit = { text: string; from: number };
const unitsOf = (text: string): Unit[] => [...text.matchAll(/\p{Script=Han}|\d{1,3}(?:,\d{3})+|[A-Za-z0-9]+/gu)].map((m) => ({ text: m[0], from: m.index }));
type Aligned = { from: number; to: number; read: string; syl: string[]; words: number }[];

/** 줄의 병음을 글자에 맞춘다: 병음의 띄어쓰기마다 글자 몇 자인지. 맞지 않으면 null */
function align(text: string, pinyin: string): Aligned | null {
  const units = unitsOf(text);
  const words = clean(pinyin).split(/[\s，。！？、：；「」『』（）…—,.!?:;"“”()《》〈〉~～・·‘-]+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
  const memo = new Map<string, { list: Aligned; score: number } | null>();
  const go = (u: number, w: number): { list: Aligned; score: number } | null => {
    if (u === units.length) return w === words.length ? { list: [], score: 0 } : null;
    if (w >= words.length) return null;
    const key = `${u}/${w}`;
    if (memo.has(key)) return memo.get(key)!;
    let best: { list: Aligned; score: number } | null = null;
    const take = (us: number, ws: number, parts: string[], score: number) => {
      const rest = go(u + us, w + ws);
      if (!rest || (best && best.score >= rest.score + score)) return;
      const last = units[u + us - 1]!;
      best = { score: rest.score + score, list: [{ from: units[u]!.from, to: last.from + last.text.length, read: words.slice(w, w + ws).join(' '), syl: parts, words: ws }, ...rest.list] };
    };
    if (!isHan(units[u]!.text)) {
      // 로마자는 낱자로, 숫자는 읽은 소리(2 → èr)로도 적혀 있다
      for (let n = 1; n <= 8 && w + n <= words.length; n++) {
        if (words.slice(w, w + n).join('') === units[u]!.text.toLowerCase().replaceAll(',', '')) take(1, n, [units[u]!.text], 1);
        else if (/^\d+$/.test(units[u]!.text) && words.slice(w, w + n).every((x) => /^(?:líng|yī|yí|yì|èr|liǎng|sān|sì|wǔ|liù|qī|bā|jiǔ|shí|bǎi|qiān|wàn)+$/.test(x))) take(1, n, [words.slice(w, w + n).join('')], 0);
      }
    } else {
      for (let n = 1; n <= 8 && u + n <= units.length && isHan(units[u + n - 1]!.text); n++) {
        const s = splitWord(words[w]!, units.slice(u, u + n).map((x) => x.text));
        if (s) take(n, 1, s.parts, s.score);
      }
    }
    memo.set(key, best);
    return best;
  };
  return go(0, 0)?.list ?? null;
}

// ── 단어를 뜻 하나에 잇기 ───────────────────────────────
const builtinItems = new Map<string, Item>();
for (const p of builtin) for (const it of p.items) builtinItems.set(it.id, it);
const inLines = new Set(builtin.flatMap((p) => p.lines.flatMap((l: Row) => l.seg as string[])));
const builtinBy = group([...builtinItems.values()].filter((it) => it.kind !== 'pattern' && inLines.has(it.lemma)), (it) => it.lemma);
const judgedBy = group(judged.senses, (s) => s.lemma);
/** 이 과까지 나온 뜻의 수. [단어]의 첫째 뜻은 처음부터, 둘째부터는 '뜻' 줄로 처음 쓴 과부터 센다 */
const sensesBy = (lemma: string, lesson: number): number => {
  const mine = judgedBy.get(lemma) ?? [];
  const later = mine.slice(1).filter((s) => [...judged.dialogues.values()].some((d) => lessonNo(d.id) <= lesson && d.senses.some((x) => x.id === s.id)));
  return Math.max(1, builtinBy.get(lemma)?.length ?? 1, Math.min(1, mine.length) + later.length);
};
const autoItems = new Map<string, Item>();
/** 도구가 정한 단어의 뜻이 온 곳. 묶음에는 나가지 않는다 */
const autoFrom = new Map<string, string>();
/** 교재의 병음이 있는 줄에 실제로 적힌 소리(경성 등). 병음이 없는 예문에 같은 소리를 쓴다 */
const said = new Map<string, string>();
const used = new Map<string, { ask: string; where: string[] }>();
const checks = new Map<string, string>();
const again = new Map<string, { text: string; where: string[] }>();

const glossWords = (ko: string) => new Set(ko.replace(/\([^)]*\)/g, '').split(/[,;]/).map((x) => x.replace(/…/g, '~').replace(/^[~…\s]+|[~…?\s]+$/g, '')).filter(Boolean));
const sameGloss = (a: string, b: string) => [...glossWords(a)].some((x) => glossWords(b).has(x));

/** 앱이 이름을 아는 품사로: V-sep, Vi는 동사, Vs-attr는 상태 동사 */
const posOf = (v: Row): string | undefined => String(v.POS ?? '').split(/\s*\/\s*/)[0]!.replace(/^V(?:i|pt|p|-sep|p-sep|pt-sep)$/, 'V').replace(/^Vs-.*/, 'Vs') || undefined;
/** 교재 단어표에서 이 과의 뜻. 하나로 정해지지 않으면 까닭을 돌려준다 */
function bookGloss(lemma: string, lesson: number): { ko: string; pos?: string; read: string } | { why: string; shown: string } | null {
  const rows = booksOf(lemma).filter((v) => v.Meaning_KO && toldOf(v).some((t) => t.lesson <= lesson));
  if (!rows.length) return null;
  const shown = rows.map((v) => `${v.Meaning_KO} [${toldOf(v).map((t) => `${t.lesson}: ${t.en}`).join(' / ')}]`).join(' || ');
  if (rows.length > 1) return { why: '단어표에 줄이 여럿', shown };
  const v = rows[0]!;
  const told = toldOf(v);
  const ens = String(v.Meaning_EN ?? '').toLowerCase();
  const kos = String(v.Meaning_KO).split(/\s*;\s*/);
  // 뒤 과의 뜻이 앞 과의 뜻을 덮어쓴 줄: 비고의 영어가 뜻의 영어에 없다
  const lost = told.filter((t) => t.lesson <= lesson && !t.en.toLowerCase().split(/[;,]\s*/).some((w) => ens.includes(w.trim())));
  if (lost.length) return { why: '뒤 과의 뜻으로 덮어쓰임', shown };
  const entries = uniq(told.map((t) => t.en));
  const pos = posOf(v);
  const reading = tidy(lemma, readings(v.Pinyin)[0] ?? '');
  if (entries.length === 1) return { ko: kos.join(', '), pos, read: reading };
  if (entries.length === kos.length) {
    const known = told.filter((t) => t.lesson <= lesson);
    if (uniq(known.map((t) => t.en)).length === 1) return { ko: kos[entries.indexOf(known[0]!.en)]!, pos, read: reading };
  }
  return { why: '뜻이 여럿', shown };
}
/** 단어 안의 不와 一의 변조. 자료실도 이렇게 적는다. 수와 날짜(十一, 一月)는 그대로 */
const innerSandhi = (word: string, parts: string[]): string[] => parts.map((s, i) => {
  const next = parts[i + 1];
  if (!next || valueOf(word) !== null) return s;
  if (word[i] === '不' && toneOf(s)) return toneOf(next) === 4 ? 'bú' : 'bù';
  if (word[i] === '一' && toneOf(s) && toneOf(next) && !/[第十]/.test(word[i - 1] ?? '') && !/[月號]/.test(word[i + 1]!)) return toneOf(next) === 4 ? 'yí' : 'yì';
  return s;
});
/** 단어의 병음: 소문자, 성조 부호의 자리, 단어 안의 변조. 띄어쓰기는 원래대로 */
function tidy(lemma: string, r: string): string {
  const parts = splitWord(r, [...lemma])?.parts;
  return parts ? spaceLike(innerSandhi(lemma, parts), r) : clean(r);
}
const libGlosses = (lemma: string) => libsOf(lemma).map((e) => `${e.id.split(':').at(-1)} ${e.read} ${e.ko}`).join(' / ');

const meansName = (v: Row, list: string[]) => list.some((x) => (x.endsWith('$') ? (v.Meaning_KO ?? '').endsWith(x.slice(0, -1)) : (v.Meaning_KO ?? '').includes(x)));
/** 단어표에 있는 사람 이름을 나눈 것: 세 글자는 성을 뺀 이름, 네 글자는 두 자씩 */
const givenNames = new Set<string>();
for (const [w, rows] of bookBy) if (/^\p{Script=Han}{3,4}$/u.test(w) && rows.some((v) => meansName(v, [...book.nameGloss, ...book.inTwo]))) {
  if (w.length === 3) givenNames.add(w.slice(1));
  else { givenNames.add(w.slice(0, 2)); givenNames.add(w.slice(2)); }
}
const nameRow = (lemma: string) => givenNames.has(lemma) || booksOf(lemma).some((v) => v.POS === 'Name' || meansName(v, book.nameGloss));

/** 조각의 항목. 정해지지 않으면 물음을 남기고 null */
function resolve(lemma: string, reading: string, lesson: number, where: string, forced?: string): Item | null {
  const ask = (text: string) => {
    // 예문의 단어는 묻지 않는다. 뜻이 정해지지 않은 단어가 든 예문은 쓰지 않을 뿐이다
    if (/-G\d/.test(where)) return null;
    const old = used.get(lemma);
    if (old) old.where.push(where);
    else used.set(lemma, { ask: text, where: [where] });
    return null;
  };
  const make = (s: Sense): Item => {
    if (s.id.includes(':o')) return builtinItems.get(`zh:${s.id}`) ?? (ask(`내장 대화에 없는 ID ${s.id}`), null as never);
    return { id: `zh:${s.id}`, rev: 1, kind: s.kind, lemma, read: s.read || clean(reading), ko: s.ko, ...(s.pos && { pos: s.pos }), ...(s.note && { note: s.note }) };
  };
  if (forced) {
    const s = judged.senses.find((x) => x.id === forced);
    if (s) return make(s);
    const auto = autoItems.get(lemma);
    return auto && auto.id === `zh:${forced}` ? auto : ask(`'뜻' 줄의 ${forced}이 [단어]에 없음`);
  }
  // 앞에서 정한 단어를 이 과가 다른 뜻으로 다시 가르침: 같은 뜻으로 두되 알린다. '뜻' 줄로 정하면 사라진다
  if (/-D\d/.test(where)) for (const v of booksOf(lemma)) {
    const en = newSenseAt(v, lesson);
    if (en) again.set(`${lemma} ${lesson}`, { text: `${lemma}: 이 과에서 다른 뜻으로 다시 배움(${en}). 지금은 앞 과의 뜻. '뜻' 줄로 정함`, where: uniq([...(again.get(`${lemma} ${lesson}`)?.where ?? []), where]) });
  }
  const name = judged.names.get(lemma);
  if (name) return { id: `zh:${lemma}:t1`, rev: 1, kind: 'word', lemma, read: name.read, ko: name.ko, pos: 'N', name: true };
  const mine = judgedBy.get(lemma);
  if (mine) return make(mine[0]!);
  if (nameRow(lemma)) return ask('이름: [이름]에 한국어 표기 필요');
  const auto = autoItems.get(lemma);
  if (auto) return auto;
  const value = lemma.length > 1 || /\d/.test(lemma) ? valueOf(lemma) : null;
  if (value !== null) {
    // 백, 천, 만의 뒤에서 띄운다: yìbǎi èrshí
    const said = (clean(reading) || [...lemma].map((c) => clean(readings(libsOf(c)[0]?.read)[0] ?? '')).join('')).replace(/(bǎi|qiān|wàn)(?=\S)/g, '$1 ');
    return keep({ id: `zh:${lemma}:t1`, rev: 1, kind: 'word', lemma, read: said || lemma, ko: value.toLocaleString('en-US'), pos: 'Num', ...(/^\d+$/.test(lemma) && { name: true }) }, '수');
  }
  const taught = bookGloss(lemma, lesson);
  const shared = builtinBy.get(lemma) ?? [];
  if (taught && 'why' in taught) return ask(`${taught.why}: ${taught.shown} | 자료실: ${libGlosses(lemma)} | 내장: ${shared.map((x) => `${x.id} ${x.ko}`).join(' / ')}`);
  if (shared.length) {
    if (taught && shared.length === 1 && sameGloss(shared[0]!.ko, taught.ko)) return keep(shared[0]!, '내장 대화와 같은 뜻');
    return ask(`내장 대화의 뜻과 견줄 것: ${shared.map((x) => `${x.id} ${x.ko}`).join(' / ')} | 교재: ${taught ? taught.ko : '없음'} | 자료실: ${libGlosses(lemma)}`);
  }
  if (taught) {
    const phrase = booksOf(lemma).some((v) => ['Phrase', 'Ph', 'Id'].includes(v.POS));
    if (taught.pos === 'Ptc') checks.set(lemma, `조사의 뜻풀이 확인: ${taught.ko}`);
    // 2권부터 단어표의 병음은 글자마다 띄운 것이 많다: yǔ sǎn diàn → yǔsǎndiàn, hóng sè yǔ sǎn → hóngsè yǔsǎn
    const parts = taught.read.split(' ');
    const join = (xs: string[]) => xs.map((x, i) => (i && /^[aeoāáǎàēéěèōóǒò]/.test(x) ? `'${x}` : x)).join('');
    const read = lesson >= 200 && (!phrase || parts.length === 4) && parts.length === [...lemma].length && parts.length > 1 && parts.length < 5 ? (parts.length === 4 ? `${join(parts.slice(0, 2))} ${join(parts.slice(2))}` : join(parts)) : taught.read;
    // 자료실과 꼴만 다른 뜻(엄격하다, 엄격한)이면 함께 적는다: 앱이 뜻의 말이 같을 때만 카드 하나로 합친다
    const twin = lesson >= 300 && libsOf(lemma).length === 1 ? libsOf(lemma)[0]! : null;
    const root = (t: string) => pieceOf(t).map((x) => x.replace(/(?:하다|한|하는|된|되다|적이다|적인|이다|인|스럽다|스러운|롭다|로운)$/, ''));
    const ko = twin && toneless(readings(twin.read)[0]!) === toneless(read) && !sameMeaning(twin.ko, taught.ko) && root(twin.ko).some((x) => x && root(taught.ko).includes(x)) ? `${taught.ko}, ${twin.ko}` : taught.ko;
    return keep({ id: `zh:${lemma}:t1`, rev: 1, kind: phrase ? 'expr' : 'word', lemma, read, ko, ...(!phrase && taught.pos && { pos: taught.pos }) }, '교재 단어표');
  }
  const rows = libsOf(lemma).filter((e) => !reading || readings(e.read).some((r) => toneless(r) === toneless(reading)));
  if (rows.length === 1) return keep({ id: `zh:${lemma}:t1`, rev: 1, kind: 'word', lemma, read: tidy(lemma, readings(rows[0]!.read)[0]!), ko: rows[0]!.ko, pos: rows[0]!.pos }, '자료실');
  return ask(rows.length ? `교재 단어표에 없음. 자료실: ${libGlosses(lemma)}` : '교재 단어표와 자료실에 없음');
}
/** 뜻풀이를 쉼표로 나눈 말. 괄호 안은 뺀다 */
const pieceOf = (ko: string) => ko.replace(/\([^)]*\)/g, '').split(/[,/;]/).map((x) => x.trim()).filter(Boolean);
function keep(it: Item, from: string): Item {
  autoItems.set(it.lemma, it);
  autoFrom.set(it.lemma, from);
  return it;
}

/** 두 자 이상의 수(二十, 一百五十, 2500). 수가 아니면 null */
function valueOf(w: string): number | null {
  if (/^\d[\d,]*$/.test(w)) return Number(w.replaceAll(',', ''));
  if (!/^[一二三四五六七八九十百千萬零〇兩]+$/.test(w)) return null;
  const digit = '〇一二三四五六七八九';
  // 단위 없이 이어 읽는 수
  if (/^[一二三四五六七八九零〇]{2,}$/.test(w)) return Number([...w].map((c) => (c === '零' ? 0 : digit.indexOf(c))).join(''));
  const small = (t: string): number => {
    let sum = 0;
    let n = 0;
    for (const c of t) {
      const u = { 十: 10, 百: 100, 千: 1000 }[c];
      if (u) { sum += (n || 1) * u; n = 0; } else n = c === '零' ? 0 : c === '兩' ? 2 : digit.indexOf(c);
    }
    return sum + n;
  };
  const [a, b] = w.split('萬');
  return b === undefined ? small(w) : small(a!) * 10000 + small(b);
}

// ── 단어의 경계 ────────────────────────────────────────
type Token = { text: string; from: number; read: string };
const phraseOf = (lemma: string, lesson: number, wide: boolean): number | null => {
  if (givenNames.has(lemma) || valueOf(lemma) !== null) return 1;
  if (judged.names.has(lemma) || judgedBy.has(lemma) || builtinBy.has(lemma)) return 1;
  if (booksOf(lemma).some((v) => toldOf(v).some((t) => t.lesson <= lesson))) return 1;
  if (!wide) return null;
  if (booksOf(lemma).length) return 1.3;
  return libsOf(lemma).length ? 1.3 : null;
};

/**
 * 글을 단어로 나눈다. 교재의 병음은 단어마다 띄어 있으므로 그 경계를 먼저 따르고, 여러 칸이 단어표의 한 단어면 합친다.
 * 병음이 음절마다 띄어 있거나 없으면 단어표와 자료실로 나눈다. closed: 모르는 단어가 있으면 null(예문을 고를 때)
 */
function segment(text: string, al: Aligned | null, lesson: number, closed = false): { from: number; to: number }[] | null {
  const units = unitsOf(text);
  const spaced = al !== null && book.ownPinyin.has(Math.floor(lesson / 100));
  const starts = new Set(al?.map((a) => a.from));
  const ends = new Map(al?.map((a) => [a.to, a.from]));
  const best: ({ cost: number; prev: number } | null)[] = [{ cost: 0, prev: -1 }, ...units.map(() => null)];
  const whole = (i: number, j: number) => text.slice(units[i]!.from, units[j - 1]!.from + units[j - 1]!.text.length);
  for (let j = 1; j <= units.length; j++) {
    for (let i = Math.max(0, j - 8); i < j; i++) {
      const before = best[i];
      if (!before) continue;
      const t = whole(i, j);
      if (/[^\p{Script=Han}A-Za-z0-9]/u.test(t.replace(/(?<=\d),(?=\d{3})/g, ''))) continue;
      const from = units[i]!.from;
      const to = from + t.length;
      // 겹친 말의 뒷글자를 다음 단어에 붙이지 않는다(甲甲乙를 甲 甲乙로 나누지 않는다)
      if (closed && t.length > 1 && from > 0 && text[from - 1] === text[from] && t[0] !== t[1]) continue;
      if (closed && t.length === 2 && t[0] === t[1] && text[to] === t[0]) continue;
      if (closed && t === '好的' && isHan(text[from - 1] ?? '')) continue;
      // '때마다 다 ~할 것이다'의 都會는 도시가 아니다. 동사 뒤의 得到는 얻다가 아니다
      if (t === '都會' || (t === '得到' && /[看吃喝買找查聽拿用]/.test(text[from - 1] ?? ''))) continue;
      // 몇 個 뒤의 사람(個人), 一의 뒤(起來)는 한 단어가 아니다
      if ((t === '個人' && /[一二兩三四五六七八九十幾每這那哪]/.test(text[from - 1] ?? '')) || (t === '起來' && text[from - 1] === '一')) continue;
      // 앞이 수이면 一로 시작하는 말이 아니라 큰 수의 끝자리다
      if (closed && /^一[點月日號]/.test(t) && /[一二三四五六七八九十]/.test(text[from - 1] ?? '')) continue;
      const isWord = spaced && ends.get(to) === from;
      const fits = !spaced || (starts.has(from) && ends.has(to));
      let cost = phraseOf(t, lesson, !closed && (!spaced || isWord));
      // 예문에서는 아는 단어로 나눌 수 없을 때만 자료실의 단어(힌트로 준다)
      // 3권부터는 두 낱말로 쪼개는 것보다 앞세운다: 쪼개면 힌트의 뜻이 틀린다
      if (cost === null && closed && phraseOf(t, lesson, true) !== null) cost = lesson >= 300 && t.length > 1 ? 1.9 : 2.3;
      // 'A不A'처럼 같은 말이 不를 사이에 두면 셋으로 나눈다. 단어표에 그대로 있는 말은 나누지 않는다
      if (cost !== null && t.length > 1 && !judgedBy.has(t) && !booksOf(t).length && /不/.test(t)) {
        const k = t.indexOf('不');
        if ((k === 0 && t.length > 1 && text.slice(from - (t.length - 1), from) === t.slice(1)) || (k === t.length - 1 && text.slice(to, to + k) === t.slice(0, k)) || t === `${t.slice(0, k)}不${t.slice(0, k)}`) cost = 3.5;
      }
      // 병음이 한 칸으로 적힌 九點, 五月은 수와 단위로 나눈다
      if (cost === null) cost = isWord && !closed ? (/^[一二三四五六七八九十]+[點月日號分年半]/.test(t) ? 9 : 2.8) : j - i === 1 && !closed ? (isHan(t) ? 3 : 1) : null;
      if (cost === null) continue;
      if (!fits) {
        // 병음의 한 칸 안에서 나누는 것은 그 칸이 아는 말이 아닐 때만
        const box = al!.find((a) => a.from <= from && a.to >= to);
        if (!box || phraseOf(text.slice(box.from, box.to), lesson, true) !== null) continue;
        cost += 0.3;
      }
      const sum = before.cost + cost + 0.001;
      if (!best[j] || sum < best[j]!.cost) best[j] = { cost: sum, prev: i };
    }
  }
  if (!best[units.length]) return null;
  const out: { from: number; to: number }[] = [];
  for (let j = units.length; j > 0; j = best[j]!.prev) out.unshift({ from: units[best[j]!.prev]!.from, to: units[j - 1]!.from + units[j - 1]!.text.length });
  return out;
}

/** 단어 사이의 부호를 한 자씩 조각으로 더한다 */
function withPunct(text: string, words: Token[]): { seg: string[]; read: string[] } {
  const seg: string[] = [];
  const reads: string[] = [];
  let at = 0;
  const gap = (to: number) => { for (const c of text.slice(at, to).replace(/\s/g, '')) { seg.push(c); reads.push(''); } };
  for (const w of words) {
    gap(w.from);
    seg.push(w.text);
    reads.push(w.read);
    at = w.from + w.text.length;
  }
  gap(text.length);
  return { seg, read: reads };
}

/** 병음이 없는 예문: 단어의 병음에 不와 一의 변조만 더한다 */
function sandhi(words: Token[], syllables: (w: Token) => string[]): Token[] {
  return words.map((w, i) => {
    const next = words[i + 1];
    const tone = next && next.from === w.from + w.text.length ? toneOf(syllables(next)[0] ?? '') : 0;
    if (w.text === '不') return { ...w, read: tone === 4 ? 'bú' : 'bù' };
    if (w.text === '一' && next && next.from === w.from + 1 && (tone || /^[個个]/.test(next.text)) && !/^[月號樓]/.test(next.text) && !(next.text === '段' && /[路街]$/.test(words[i - 1]?.text ?? ''))) return { ...w, read: tone === 4 || /^[個个]/.test(next.text) ? 'yí' : 'yì' };
    return w;
  });
}

// ── 대화 ──────────────────────────────────────────────
type Source = { id: string; no: number; text: string; pinyin: string | null; ko: string };
const dialogues = new Map<string, Source[]>();
const dialogueLine = new Map<string, Source>();
for (const e of seed.examples as Row[]) {
  if (!e.sourceTypes.includes(`${book.code}Dialogue`)) continue;
  const id: string = e.sourceRefs[0].id;
  const key = id.slice(0, id.lastIndexOf('-'));
  const line = { id, no: Number(id.slice(id.lastIndexOf('-') + 1).replace(/\D/g, '')), text: glyph(e.targetText), pinyin: e.pinyin ?? null, ko: e.translationKo };
  dialogues.set(key, [...(dialogues.get(key) ?? []), line]);
  dialogueLine.set(id, line);
}
for (const lines of dialogues.values()) lines.sort((a, b) => a.no - b.no);

type Span = { item: string; r: Range[]; cue?: string };
type Built = { src: Source; tokens: Token[]; items: Item[]; spans: Span[]; seg: string[]; read: string[]; ko: string };
type Tally = { lines: number; tokens: number; noPinyin: number; badAlign: number };
const count: Tally = { lines: 0, tokens: 0, noPinyin: 0, badAlign: 0 };
const oddReads: { where: string; text: string; read: string }[] = [];

function linesFor(id: string, d: Dialogue | undefined): Source[] {
  const lines = (dialogues.get(id) ?? []).map((l) => ({ ...l }));
  const missing = Array.from({ length: lines.at(-1)?.no ?? 0 }, (_, i) => i + 1).filter((n) => !lines.some((l) => l.no === n));
  for (const no of missing) {
    const from = d?.restore.find((r) => r.line === no)?.from;
    const src = from ? dialogueLine.get(from) : undefined;
    if (src) lines.push({ ...src, id: `${id}-${String(no).padStart(2, '0')}`, no });
    else asks.push(`${id} ${no}번 줄이 자료에 없음(앞의 같은 문장과 겹쳐 빠진 것). '복원 | ${no} | <같은 문장의 줄 ID>'`);
  }
  for (const f of d?.fixes ?? []) {
    const l = lines.find((x) => x.no === f.line);
    const field = ({ 글: 'text', 병음: 'pinyin', 번역: 'ko' } as const)[f.field as '글' | '병음' | '번역'];
    if (l && f.whole) { if (!f.now || d!.fixes.some((x) => x !== f && x.line === f.line && x.field === '번역')) asks.push(`${id} '번역 | ${f.line}'은 전체 문장 하나만. 같은 줄의 고침(번역)은 지움`); else l.ko = f.now; }
    // 물음에는 [번역 맞춤]을 거친 번역이 나오므로 그 말로도 찾는다
    else if (l && field === 'ko' && !l.ko.includes(f.old) && fitKo(l.id, l.text, l.ko).includes(f.old)) l.ko = fitKo(l.id, l.text, l.ko).replace(f.old, f.now);
    else if (!l || !field || !(l[field] ?? '').includes(f.old)) asks.push(`${id} '고침 | ${f.line} | ${f.field}'의 원래 글자가 자료와 다름`);
    else l[field] = l[field]!.replace(f.old, f.now);
  }
  for (const l of lines) l.ko = fitKo(l.id, l.text, l.ko);
  return lines.sort((a, b) => a.no - b.no);
}

/** 줄 하나를 단어로 나누고 병음과 항목을 붙인다 */
function buildLine(src: Source, lesson: number, d: Dialogue | undefined): Built {
  const { text } = src;
  const own = book.ownPinyin.has(Math.floor(lesson / 100));
  const al = src.pinyin ? align(text, src.pinyin) : null;
  count.lines++;
  if (!src.pinyin) count.noPinyin++;
  else if (!al) {
    count.badAlign++;
    asks.push(`${src.id} 병음이 글자와 맞지 않음: ${text} | ${src.pinyin}`);
  }
  const byHand = d?.seg.find((s) => s.line === src.no)?.words;
  let bounds: { from: number; to: number }[];
  if (byHand) {
    let at = 0;
    bounds = byHand.map((w) => { const from = text.indexOf(w, at); at = from + w.length; return { from, to: at }; });
    if (bounds.some((b) => b.from < 0) || byHand.join('') !== unitsOf(text).map((u) => u.text).join('')) asks.push(`${src.id} '나눔'의 글자가 줄과 다름`);
  } else bounds = segment(text, al, lesson)!;
  // 병음: 교재의 것을 글자마다 나누어 단어의 자리에서 다시 잇는다
  const sylAt = new Map<number, { syl: string; gap: boolean }>();
  for (const a of al ?? []) unitsOf(text).filter((u) => u.from >= a.from && u.from < a.to).forEach((u, i) => sylAt.set(u.from, { syl: a.syl[i]!, gap: i === 0 }));
  // '뜻 | 2.2 | …'는 2번 줄에 두 번째로 나온 그 단어만
  const forced = new Map((d?.senses ?? []).filter((s) => Math.floor(s.line) === src.no).map((s) => [`${lemmaOf(s.id)} ${Math.round((s.line % 1) * 10)}`, s.id]));
  const nth = new Map<string, number>();
  const tokens: Token[] = [];
  const items: Item[] = [];
  /** 조각마다의 항목. 같은 단어가 한 줄에 두 번이면 뜻이 다를 수 있다 */
  const itemAt: (Item | null)[] = [];
  for (const { from, to } of bounds) {
    const word = text.slice(from, to);
    const units = unitsOf(word);
    const parts = units.map((u) => sylAt.get(from + u.from));
    let reading = parts.every(Boolean) ? parts.map((p) => p!.syl).join('') : '';
    nth.set(word, (nth.get(word) ?? 0) + 1);
    const it = resolve(word, reading, lesson, src.id, forced.get(`${word} ${nth.get(word)}`) ?? forced.get(`${word} 0`));
    // 띄어쓰기는 단어표의 것을 따르고 소리는 줄의 것을 쓴다
    if (reading && it) reading = spaceLike(parts.map((p) => p!.syl), it.read);
    // 읽기가 둘이면(빗금) 앞의 것
    if (!own && it) reading = it.read.split('/')[0]!.trim();
    if (own && reading && !/[不一]/.test(word) && !said.has(word)) said.set(word, reading);
    tokens.push({ text: word, from, read: reading || it?.read || '' });
    itemAt.push(it);
    if (it) items.push(it);
    count.tokens++;
  }
  const words = al && own ? tokens : sandhi(tokens, (w) => splitWord(w.read, [...w.text])?.parts ?? [w.read]);
  const { seg, read: reads } = withPunct(text, words);
  const spans: Span[] = words.flatMap((w, i) => { const it = itemAt[i]; return it ? [{ item: it.id, r: [[w.from, w.from + w.text.length] as Range] }] : []; });
  for (const w of words) [...w.text].forEach((c, i) => {
    const syl = splitWord(w.read, [...w.text])?.parts[i];
    if (syl && isHan(c) && !charReads.get(c)?.has(toneless(syl))) oddReads.push({ where: src.id, text: c, read: syl });
  });
  return { src, tokens: words, items: uniq(items), spans, seg, read: reads, ko: src.ko };
}

/** 단어표의 띄어쓰기에 줄의 소리를 넣는다 */
function spaceLike(syl: string[], like: string): string {
  const sizes = clean(like).split(' ').map((w) => w.length);
  const flat = syl.map((s) => s.length);
  if (sizes.length < 2 || sizes.reduce((a, b) => a + b, 0) !== flat.reduce((a, b) => a + b, 0)) return clean(syl.map((s, i) => (i > 0 && /^[aoeāáǎàōóǒòēéěè]/.test(s) ? `'${s}` : s)).join(''));
  let out = '';
  let left = sizes.shift()!;
  for (const s of syl) {
    if (left <= 0) { out += ' '; left = sizes.shift()!; }
    out += s;
    left -= s.length;
  }
  return clean(out);
}

// ── 문형 ──────────────────────────────────────────────
const patternItem = (p: Pattern): Item => (p.id.includes(':o') ? builtinItems.get(`zh:${p.id}`)! : { id: `zh:${p.id}`, rev: 1, kind: p.lemma.includes('…') ? 'pattern' : 'expr', lemma: p.lemma, read: p.read, ko: p.ko, ...(p.note && { note: p.note }) });
for (const p of judged.patterns) if (!patternItem(p)) broken(0, `[문형] 내장 대화에 없는 ID ${p.id}`);
const samePattern = (lemma: string, lesson: number) => judged.patterns.filter((p) => p.lemma === lemma && p.from <= lesson);

type Found = { p: Pattern; r: Range[] };
/** 문형이 든 자리. 고정 부분은 단어의 경계에 맞아야 하고, 더 긴 문형 안에 든 것은 뺀다 */
function patternsIn(text: string, seg: string[], lesson: number, list: Pattern[] = judged.patterns): Found[] {
  const starts: number[] = [];
  const edges = new Set([0]);
  seg.reduce((n, t) => (starts.push(n), edges.add(n + t.length), n + t.length), 0);
  const found: Found[] = [];
  for (const p of list) {
    if (p.from > lesson) continue;
    const parts = p.lemma.split('…').map((x) => x.trim()).filter(Boolean);
    // …的, …多, …嗎처럼 한 글자로 마치는 문형은 말이 끊기는 곳에서만: 뒤에 말이 이어지면 다른 문형이다(新的手機)
    const closing = /^….$/u.test(p.lemma);
    const fit = (k: number, end: number) => edges.has(k) && edges.has(end) && !(closing && /\p{Script=Han}/u.test(text.charAt(end)));
    // 문장마다 한 번씩 찾는다
    for (const [a, b] of sentencesOf(text)) {
      let at = a;
      const r: Range[] = [];
      for (const part of parts) {
        let k = text.indexOf(part, at);
        while (k >= 0 && k < b && !fit(k, k + part.length)) k = text.indexOf(part, k + 1);
        if (k < 0 || k + part.length > b) break;
        r.push([k, k + part.length]);
        at = k + part.length;
      }
      if (r.length !== parts.length) continue;
      // 'A不A'처럼 같은 말이 양쪽에 있으면 부정이 아니다
      const k = p.lemma === '不…' ? starts.indexOf(r[0]![0]) : -1;
      if (k > 0 && seg[k - 1] === seg[k + 1]) continue;
      // 很多人의 多는 '많이 …하다'가 아니다. …了…了(지금까지 이어진 동안), 不…嗎(되묻는 말), 把…一…는 쉼표를 넘지 않는다
      if (p.lemma === '多…' && /[很麼]/.test(text.charAt(r[0]![0] - 1))) continue;
      if (/^(?:…了…了|不…嗎|把…一…)$/.test(p.lemma) && text.slice(r[0]![1], r[1]![0]).includes('，')) continue;
      // …로 시작하면 앞에, …로 마치면 뒤에 말이 있어야 한다
      if (p.lemma.startsWith('…') && !/[\p{Script=Han}]/u.test(text.slice(a, r[0]![0]))) continue;
      // 고정 글자의 바로 뒤가 부호이면 다른 말이다(可以，不過…, 好，我…)
      if (p.lemma.endsWith('…') && (!/(?![吧嗎呢啊了])\p{Script=Han}/u.test(text.slice(r.at(-1)![1], b)) || !/[\p{L}\p{N}]/u.test(text.charAt(r.at(-1)![1])))) continue;
      found.push({ p, r });
    }
  }
  const body = (f: Found) => f.r.map(([a, b]) => [a, a + text.slice(a, b).replace(/[^\p{Script=Han}]+$/u, '').length] as Range);
  const inside = (x: Found, y: Found) => x.p.lemma !== y.p.lemma && body(x).every(([a, b]) => body(y).some(([c, e]) => c <= a && b <= e)) && body(x).flat().join() !== body(y).flat().join();
  return found.filter((f) => !found.some((g) => g !== f && inside(f, g)));
}
/** 마침표, 물음표, 느낌표로 나눈 문장의 자리 */
function sentencesOf(text: string): Range[] {
  const out: Range[] = [];
  for (const m of text.matchAll(/[^。！？.!?]+[。！？.!?]*[」』"”]*/gu)) if (/[\p{L}\p{N}]/u.test(m[0])) out.push([m.index, m.index + m[0].length]);
  return out;
}
/** 그 자리의 문장에 맞는 번역. 문장 수가 다르면 줄 전체의 번역 */
function cueAt(text: string, ko: string, at: number): string {
  const zh = sentencesOf(text);
  const kr = sentencesOf(ko);
  const i = zh.findIndex(([a, b]) => a <= at && at < b);
  return zh.length === kr.length && kr[i] ? ko.slice(...kr[i]!).trim() : ko;
}

function addPatterns(b: Built, d: Dialogue, items: Map<string, Item>): void {
  const { text } = b.src;
  const lesson = lessonNo(d.id);
  for (const { p, r } of patternsIn(text, b.seg, lesson)) {
    if (d.drop.some((x) => x.line === b.src.no && x.id === p.id)) continue;
    const same = samePattern(p.lemma, lesson);
    if (same.length > 1) {
      const want = d.senses.find((s) => s.line === b.src.no && lemmaOf(s.id) === p.lemma)?.id ?? same[0]!.id;
      if (want !== p.id) continue;
    }
    const it = patternItem(p);
    items.set(it.id, it);
    b.spans.push({ item: it.id, r, cue: cueAt(text, b.ko, r[0]![0]) });
  }
  for (const sp of b.spans) if (!sp.cue && items.get(sp.item)?.kind === 'expr') sp.cue = cueAt(text, b.ko, sp.r[0]![0]);
}

// ── 예문: 새 상황과 바꾼 문장 ────────────────────────────
type Example = { /** 묻고 답하는 예문의 답: 번역이 주어를 빼는 일이 많아 판단 파일에서 고를 때만 쓴다 */ byHand?: boolean; id: string; grammar: string; lesson: string; text: string; ko: string; tokens: Token[]; fresh: string[]; found: Found[] };
const NEW_MAX = 2;
const examplesOf = (lesson: string): Row[] => seed.examples.filter((e: Row) => e.sourceTypes.includes(`${book.code}GrammarExample`) && e.lessons[0] === lesson);
const bone = (t: string) => t.replaceAll('妳', '你').replace(/[^\p{Script=Han}A-Za-z0-9]/gu, '');
const allLines = new Set([...dialogueLine.values()].flatMap((l) => [l.text, ...sentencesOf(l.text).map((r) => l.text.slice(...r))]).map(bone));

/** `묻는 말—답` 예문은 둘로 나눈다. `A？／B？—답`은 뒤의 물음만 쓴다 */
function splitExample(e: Row): Row[] {
  const zh = String(e.targetText).split('—').map((t) => t.trim()).filter(Boolean);
  const ko = String(e.translationKo ?? '').split('—').map((t) => t.trim()).filter(Boolean);
  if (zh.length < 2) return [e];
  if (zh.length !== ko.length || e.pinyin) return [];
  return zh.map((t, i) => ({ ...e, targetText: t.split('／').at(-1)!.trim(), translationKo: ko[i], part: i + 1, byHand: i > 0 }));
}

/** 이 과의 예문 가운데 문장 하나로 된 것을 단어로 나눈다. 나누지 못하면 null */
function readExample(e: Row, lesson: number): Example | null {
  const id: string = e.sourceRefs[0].id + (e.part ? `-${e.part}` : '');
  const text = glyph(e.targetText);
  let ko: string = e.translationKo ?? '';
  if (judged.bad.has(id) || judged.bad.has(grammarOf(id)) || !ko || /[／—（(：]/.test(text) || !/[。！？]$/.test(text) || allLines.has(bone(text))) return null;
  const fix = judged.exampleKo.get(id);
  if (fix) {
    if (ko !== fix.old) asks.push(`[예문 번역] ${id}의 원래 번역이 자료와 다름: ${ko}`);
    ko = fix.now;
  } else if (lesson > 200) ko = spoken(ko);
  ko = fitKo(id, text, ko);
  const al = e.pinyin ? align(text, e.pinyin) : null;
  const bounds = segment(text, al, lesson, true);
  if (!bounds) return null;
  let tokens = bounds.map(({ from, to }) => ({ text: text.slice(from, to), from, read: '' }));
  const items = tokens.map((t) => resolve(t.text, '', lesson, id));
  if (items.some((x) => !x)) return null;
  tokens = tokens.map((t, i) => ({ ...t, read: said.get(t.text) ?? items[i]!.read }));
  // 2권부터 예문의 병음은 기계가 단 것: 읽기가 여럿인 한 글자(得 de, děi)를 가리는 데만 쓰고 변조는 직접 한다
  const own = al !== null && book.ownPinyin.has(Math.floor(lesson / 100));
  if (al && !own) tokens = tokens.map((t) => {
    const heard = clean(al.find((a) => a.from === t.from && a.to === t.from + t.text.length)?.read ?? '');
    return heard && heard !== clean(t.read) && t.text.length === 1 && (judgedBy.get(t.text) ?? []).some((x) => clean(x.read) === heard) ? { ...t, read: heard } : t;
  });
  // 병음이 없거나 기계가 단 것이면 得은 앞이 동사일 때만 de
  const verb = (x: { pos?: string } | null | undefined) => /^(?:V|동사|형용사)/.test(x?.pos ?? '');
  // 앞의 말에 다른 뜻으로 동사가 있으면(양사이면서 동사인 말) 뒤에 동사가 이어질 때만 děi
  const must = (i: number) => !verb(items[i - 1]) && !((judgedBy.get(tokens[i - 1]!.text) ?? []).some(verb) && !/^V(?!s)|^동사/.test(items[i + 1]?.pos ?? ''));
  if (!own) tokens = tokens.map((t, i) => (t.text === '得' && i > 0 && must(i) ? { ...t, read: 'děi' } : t));
  // 동사 뒤의 不了, 得了는 liǎo
  if (!own) tokens = tokens.map((t, i) => (t.text === '了' && /^[不得]$/.test(tokens[i - 1]?.text ?? '') ? { ...t, read: 'liǎo' } : t));
  if (!own) tokens = sandhi(tokens, (w) => splitWord(w.read, [...w.text])?.parts ?? [w.read]);
  return { ...(e.byHand && { byHand: true }), id, grammar: grammarOf(id), lesson: e.lessons[0], text, ko, tokens, fresh: [], found: patternsIn(text, withPunct(text, tokens).seg, lesson) };
}

// ── 만들기 ────────────────────────────────────────────
type Pack = Row & { id: string; items: Item[]; lines: Row[]; variants: Row[]; tryouts: Row[] };
const made: { pack: Pack; key: string; lesson: string }[] = [];

/**
 * 뒤로 갈수록 줄이 길어(3권은 절반이 25자를 넘는다) 한국어를 보고 한 번에 말할 수 없다. 이만큼에서 나눈다.
 * 2권 9과까지는 나누기 전에 나갔고, 나간 줄은 나누지 않는다: 처음 문장에 그 말이 없어지는 카드가 생긴다
 */
const CUT = { from: 210, size: 25 };
/** 줄을 나누는 자리. 짧은 줄은 그대로. 긴 줄은 문장의 끝에서, 이어서 CUT.size자까지는 한 조각. 문장 하나가 길면 '자름'으로 쉼표에서 */
function cutsOf(text: string, lesson: number, byHand?: number[]): Range[] {
  if (byHand) {
    const marks = [...text.matchAll(/[，。！？；：、]+[」』”]*/gu)].map((m) => m.index + m[0].length);
    const ends = [...byHand.map((n) => marks[n - 1] ?? -1), text.length];
    return ends.map((to, i) => [i ? ends[i - 1]! : 0, to]);
  }
  const size = (r: Range) => unitsOf(text.slice(...r)).length;
  if (lesson < CUT.from || size([0, text.length]) <= CUT.size) return [[0, text.length]];
  const out: Range[] = [];
  for (const r of sentencesOf(text)) {
    const last = out.at(-1);
    if (last && size([last[0], r[1]]) <= CUT.size) last[1] = r[1]; else out.push([...r]);
  }
  return out;
}
/** 줄 하나를 앱의 줄 여럿으로. 번역은 ' / '로 나눈 자리에서, 없으면 문장마다 */
function cutLine(b: Built, sp: string, lesson: number, byHand?: number[]): Row[] {
  const { text } = b.src;
  const at = cutsOf(text, lesson, byHand);
  const marked = b.ko.split(' / ');
  const [zh, kr] = [sentencesOf(text), sentencesOf(b.ko)];
  const ko = marked.length === at.length ? marked
    : marked.length === 1 && !byHand && zh.length === kr.length ? at.map(([from, to]) => { const mine = kr.filter((_, i) => zh[i]![0] >= from && zh[i]![1] <= to); return b.ko.slice(mine[0]![0], mine.at(-1)![1]).trim(); })
      : null;
  if (!ko) { asks.push(`${b.src.id} ${at.length}조각인데 번역은 ${marked.length > 1 ? `${marked.length}조각` : `${kr.length}문장`}: ${at.map((r) => text.slice(...r)).join(' / ')}`); return []; }
  let from = 0;
  const tokens = b.seg.map((w, i) => { const start = text.indexOf(w, from); from = start + w.length; return { w, read: b.read[i]!, start }; });
  return at.map(([a, z], k) => {
    const mine = tokens.filter((t) => t.start >= a && t.start < z);
    const piece = text.slice(a, z).trim();
    const spans = b.spans.filter((s) => s.r.every(([x, y]) => x >= a && y <= z)).map((s) => ({ ...s, r: s.r.map(([x, y]) => [x - a, y - a] as Range), ...(s.cue && { cue: cueAt(piece, ko[k]!, s.r[0]![0] - a) }) }));
    return { id: `L${b.src.no}${k ? 'abcdefgh'[k] : ''}`, sp, text: piece, seg: mine.map((t) => t.w), read: mine.map((t) => t.read), ko: ko[k]!, spans: at.length > 1 ? spans : b.spans };
  });
}

/** 앱의 역할 말하기는 첫째와 둘째 사람만 맡는다. 셋이 넘으면 줄이 많은 두 사람을 앞에. 내보낸 묶음의 차례는 그대로 */
function inTurn(pack: string, people: Row[], lines: (id: string) => number): Row[] {
  const was = (givenNow ??= new Map(givenPacks().map((p) => [p.id, p]))).get(pack)?.speakers?.map((s: Row) => s.id);
  if (was) return [...people].sort((a, b) => was.indexOf(a.id) - was.indexOf(b.id));
  return people.length > 2 ? [...people].sort((a, b) => lines(b.id) - lines(a.id)) : people;
}

function buildPacks(id: string): void {
  const d = judged.dialogues.get(id);
  const lesson = lessonNo(id);
  const lines = linesFor(id, d);
  const built = lines.map((l) => buildLine(l, lesson, d));
  if (!d) return;
  const [volume, no, dia] = [Math.floor(lesson / 100), lesson % 100, Number(id.split('-D')[1])];
  const roles = new Map<number, string>();
  d.speakers.forEach((s, i) => s.lines.forEach((n) => { if (roles.has(n)) asks.push(`${id} ${n}번 줄의 사람이 둘`); roles.set(n, 'ABCDEFG'[i]!); }));
  d.pieces.forEach((piece, i) => {
    const part = built.filter((b) => b.src.no >= piece.from && b.src.no <= piece.to);
    const items = new Map<string, Item>();
    for (const b of part) {
      for (const it of b.items) items.set(it.id, it);
      addPatterns(b, d, items);
    }
    for (const b of part) if (!roles.has(b.src.no)) asks.push(`${id} ${b.src.no}번 줄을 말하는 사람이 없음: ${b.src.text}`);
    if (!part.some((b) => b.src.text.includes(piece.title))) asks.push(`${id} 제목은 대화 속의 말이어야 함: ${piece.title}`);
    const order = no * 100 + dia * 10 + i + 1;
    const cut = part.flatMap((b) => cutLine(b, roles.get(b.src.no) ?? '', lesson, d.cuts.find((c) => c.line === b.src.no)?.at));
    // 나눈 자리에 걸친 문형은 이 묶음에서 뺀다
    const left = new Set(cut.flatMap((l) => (l.spans as Span[]).map((s) => s.item)));
    for (const b of part) for (const s of b.spans) if (cut.length && !left.has(s.item)) items.delete(s.item);
    const here = new Set(part.map((b) => roles.get(b.src.no)));
    made.push({
      key: id, lesson: lessonOf(id),
      pack: {
        format: 'cems-pack-1', id: `zh.d.${book.code.toLowerCase()}${volume}-${String(order).padStart(4, '0')}`, rev: 1, lang: 'zh-TW', kind: 'dialogue',
        title: piece.title, titleKo: piece.titleKo, level: volume,
        // 앱은 파일을 order만으로 줄 세워 검사하므로 2권부터는 권을 앞에 붙인다
        order: (volume - 1) * 10000 + order,
        source: { type: 'textbook', name: `교재 ${volume}권 ${no}과`, private: true }, heldOut: false, coverage: 'all',
        speakers: inTurn(`zh.d.${book.code.toLowerCase()}${volume}-${String(order).padStart(4, '0')}`, d.speakers.map((s, k) => ({ id: 'ABCDEFG'[k]!, name: s.name, roleKo: s.roleKo })).filter((s) => here.has(s.id)), (id) => cut.filter((l) => l.sp === id).length),
        lines: cut,
        items: [...items.values()], tryouts: [], variants: [],
      },
    });
  });
}

/**
 * 바꾼 문장의 모양은 여기에서만 만든다. `item`은 이 문장을 받은 항목, `more`는 함께 든 다른 항목과 그 자리다(앱 0.4.0부터 그 항목들의 문장으로도 센다.
 * 0.3.0은 모르는 칸으로 지나간다).
 * 앞 묶음에서 나온 항목도 넣는다. 앱이 시작한 묶음의 문장만 싣기 때문에(`buildIndex`, 0.4.0) 뒤 묶음의 모르는 문장이 앞 묶음의 복습에 나오지 않는다
 */
const variantOf = (x: Example, it: Item, r: Range[], more: Span[], give: Row[]): Row => {
  const { seg, read: reads } = withPunct(x.text, x.tokens);
  return {
    id: `v:${it.id}:${x.id}`, item: it.id, text: x.text, seg, read: reads, ko: x.ko, r, ...(it.kind !== 'word' && { cueKo: x.ko }),
    ...(more.length && { more }), give, origin: 'maker', checked: 'machine',
  };
};

const WHEN = ['now', 'now', 'd3', 'd14'];
const PER_PATTERN = 4;

/** 한 과의 새 상황과 바꾼 문장. 앞 과의 것은 바뀌지 않게 과마다 차례로 한다 */
let givenNow: Map<string, Pack> | null = null;
function addExamples(lesson: string, seen: Map<string, Item>, spent: Set<string>, places: Map<string, number>): void {
  const no = lessonNo(lesson);
  const given = (givenNow ??= new Map(givenPacks().map((p) => [p.id, p])));
  const mine = made.filter((m) => m.lesson === lesson);
  const pool = examplesOf(lesson).flatMap(splitExample).map((e) => readExample(e, lessonNo(lesson))).filter((x) => x !== null);
  const know = new Map(seen);
  const ready = mine.map(({ pack }) => {
    for (const it of pack.items) know.set(it.id, it);
    return new Map([...know].map(([, it]) => [it.lemma, it]));
  });
  /** 이 묶음까지 나온 단어로 되는지. 모르는 단어와 이름은 힌트가 된다 */
  const givesFor = (x: Example, k: number, names: boolean): Row[] => uniq(x.tokens.map((t) => t.text)).flatMap((w) => {
    const it = ready[k]!.get(w);
    if (it && !(names && it.name)) return [];
    const def = it ?? resolve(w, '', lessonNo(lesson), x.id)!;
    return [{ text: w, read: said.get(w) ?? def.read, ko: def.ko }];
  });
  const okFor = (x: Example, k: number, max: number) => givesFor(x, k, false).length <= max;
  // 문형은 그 묶음에 나온 것만. 뜻이 둘인 문형은 예문의 문법 항목으로 가린다
  const patternsOf = (x: Example, k: number) => x.found.filter(({ p }) => mine[k]!.pack.items.some((it) => it.id === `zh:${p.id}`) && (samePattern(p.lemma, no).length === 1 || p.grammar.includes(x.grammar)));
  /** 새 상황이 묻는 문형: 그 예문이 딸린 문법 항목의 것. 없으면 든 것 모두 */
  const asked = (x: Example, k: number) => { const all = patternsOf(x, k); const own = all.filter(({ p }) => p.grammar.includes(x.grammar)); return own.length ? own : all; };
  const fair = (x: Example) => x.tokens.length >= 3 && (no < CUT.from || unitsOf(x.text).length <= CUT.size);
  /** 예문에 든, 이 묶음까지 나온 항목과 그 자리. 뜻이 여럿인 단어는 어느 뜻인지 알 수 없으므로 넣지 않는다 */
  const spansOf = (x: Example, k: number): Span[] => [
    ...x.tokens.flatMap((t) => { const it = ready[k]!.get(t.text); return it && !it.name && it.kind !== 'pattern' && sensesBy(t.text, no) === 1 ? [{ item: it.id, r: [[t.from, t.from + t.text.length] as Range], ...(it.kind === 'expr' && { cue: x.ko }) }] : []; }),
    ...patternsOf(x, k).map(({ p, r }) => ({ item: `zh:${p.id}`, r, cue: x.ko })),
  ];

  mine.forEach(({ pack, key }, k) => {
    const d = judged.dialogues.get(key)!;
    const taken = new Set<string>();
    const piece = mine.filter((m) => m.key === key).findIndex((m) => m.pack === pack) + 1;
    const byHand = d.tryouts.filter((t) => (t.piece ?? 1) === piece);
    // 이미 내보낸 묶음은 새 상황과 바꾼 문장을 그대로 둔다. 뒤 과에서 단어가 늘어 쓸 수 있는 예문이 많아져도 다시 고르지 않는다: 앱의 카드가 그 문장에 붙어 있다
    const old = given.get(pack.id);
    WHEN.forEach((when, slot) => {
      const nth = WHEN.slice(0, slot).filter((w) => w === when).length;
      const was = old?.tryouts.filter((t) => t.when === when)[nth]?.id.slice(2);
      const hand = byHand.filter((t) => t.when === when)[nth]?.example ?? (pool.some((x) => x.id === was) ? was : undefined);
      const free = pool.filter((x) => !x.byHand && !spent.has(x.id) && fair(x) && okFor(x, k, NEW_MAX) && patternsOf(x, k).length);
      const pick = hand ? pool.find((x) => x.id === hand)
        // 아직 묻지 않은 문형, 새 단어가 적은 것, 이 과의 문법 항목 차례
        : free.map((x, i) => ({ x, i, old: asked(x, k).some(({ p }) => !taken.has(p.id)) ? 0 : 1, fresh: givesFor(x, k, false).length }))
          .sort((a, b) => a.old - b.old || a.fresh - b.fresh || a.i - b.i)[0]?.x;
      if (hand && !pick) asks.push(`${key} '새 상황 | ${when} | ${hand}': 쓸 수 없는 예문`);
      if (!pick) return void notes.push(`${pack.id} 새 상황(${when})에 쓸 예문 없음`);
      spent.add(pick.id);
      const targets = uniq(asked(pick, k).map(({ p }) => p));
      targets.forEach((p) => taken.add(p.id));
      const { seg, read: reads } = withPunct(pick.text, pick.tokens);
      const give = givesFor(pick, k, true);
      if (give.length > 2 || !targets.length) asks.push(`${key} '새 상황 | ${when} | ${pick.id}': ${targets.length ? '힌트가 셋 이상' : '이 대화의 문형이 없음'}`);
      pack.tryouts.push({ id: `T:${pick.id}`, when, promptKo: pick.ko, model: { text: pick.text, seg, read: reads, ko: pick.ko }, items: targets.map((p) => `zh:${p.id}`), give });
    });
  });
  mine.forEach(({ pack }, k) => {
    const old = given.get(pack.id);
    for (const l of pack.lines) for (const id of uniq(l.spans.map((s: Span) => s.item as string))) places.set(id as string, (places.get(id as string) ?? 0) + 1);
    const put = (x: Example, it: Item, r: Range[]) => {
      spent.add(x.id);
      // 문장을 나누는 순서는 받은 항목만으로 센다: 함께 든 항목까지 세면 문형에 붙는 문장이 줄어든다
      places.set(it.id, (places.get(it.id) ?? 0) + 1);
      const more = spansOf(x, k).filter((s) => s.item !== it.id);
      pack.variants.push(variantOf(x, it, r, more, givesFor(x, k, false)));
    };
    if (old) {
      for (const v of old.variants) {
        const x = pool.find((e) => v.id === `v:${v.item}:${e.id}`);
        const it = pack.items.find((i) => i.id === v.item);
        if (!x || !it) continue;
        const t = x.tokens.find((w) => w.text === it.lemma);
        const r = t && !x.found.some(({ p }) => `zh:${p.id}` === it.id) ? [[t.from, t.from + t.text.length] as Range] : patternsOf(x, k).find(({ p }) => `zh:${p.id}` === it.id)?.r;
        if (r) put(x, it, r);
      }
      // 뒤 과에서 단어가 늘면 같은 예문도 달리 나뉜다. 번역을 고치지 않았으면 내보낸 모양 그대로(다시 만들려면 --예문새로)
      if (!flags.has('--예문새로')) {
        const ids = new Set(pack.items.map((i) => i.id));
        const good = (id: string) => !judged.bad.has(id) && !judged.bad.has(grammarOf(id));
        pack.variants = old.variants.filter((v) => ids.has(v.item) && good(v.id.slice(`v:${v.item}:`.length))).map((v) => { const x = pack.variants.find((w) => w.id === v.id); return x && x.ko !== v.ko ? x : v; });
        pack.tryouts = pack.tryouts.map((t) => { const x = old.tryouts.find((o) => o.id === t.id && o.when === t.when); return x && x.promptKo === t.promptKo && x.items.every((i: string) => ids.has(i)) ? x : t; });
      }
      for (const it of pack.items) seen.set(it.id, it);
      return;
    }
    const here = () => pack.variants.reduce((m, v) => m.set(v.item, (m.get(v.item) ?? 0) + 1), new Map<string, number>());
    // 먼저 문장이 하나뿐인 항목에 하나씩, 그다음 문형마다 넷까지
    // 쓸 예문이 적은 항목부터 준다. 문장 하나는 항목 하나에만 붙는다(앱의 형식)
    const chances = new Map(pack.items.map((it) => [it.id, pool.filter((x) => !x.byHand && !spent.has(x.id) && (it.kind === 'word' ? x.tokens.some((t) => t.text === it.lemma) : x.found.some(({ p }) => `zh:${p.id}` === it.id))).length]));
    for (const round of [0, 1]) for (const it of [...pack.items].sort((a, b) => Number(a.kind === 'word') - Number(b.kind === 'word') || chances.get(a.id)! - chances.get(b.id)!)) {
      if (it.name || (round === 1 && it.kind === 'word')) continue;
      const enough = () => (round === 0 ? (places.get(it.id) ?? 0) >= 2 : (here().get(it.id) ?? 0) >= PER_PATTERN || (places.get(it.id) ?? 0) >= 6);
      for (const x of pool) {
        if (enough()) break;
        if (x.byHand || spent.has(x.id) || !fair(x) || !okFor(x, k, 1)) continue;
        if (it.kind === 'word') {
          // 뜻이 여럿인 단어는 예문의 뜻을 알 수 없으므로 붙이지 않는다
          const t = x.tokens.find((w) => w.text === it.lemma);
          if (t && sensesBy(it.lemma, no) === 1) put(x, it, [[t.from, t.from + t.text.length]]);
        } else if (it.kind === 'expr' && !judged.patterns.some((p) => `zh:${p.id}` === it.id)) {
          const t = x.tokens.find((w) => w.text === it.lemma);
          if (t) put(x, it, [[t.from, t.from + t.text.length]]);
        } else {
          const f = patternsOf(x, k).find(({ p }) => `zh:${p.id}` === it.id);
          if (f) put(x, it, f.r);
        }
      }
    }
    for (const it of pack.items) seen.set(it.id, it);
  });
}

// ── 내보내기와 보고 ─────────────────────────────────────
/** 어디까지 나갔는지. 커밋했지만 아직 main에 넣지 않은 묶음을 다시 나누거나 ID를 바꿀 때 --나간=origin/main */
const SENT = [...flags].find((a) => a.startsWith('--나간='))?.slice(5) ?? 'HEAD';
const inGit = (...args: string[]) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
if (SENT !== 'HEAD' && inGit('rev-parse', '--verify', `${SENT}^{commit}`).status !== 0) { console.log(`--나간=${SENT}: 없는 커밋`); process.exit(1); }
/**
 * 이미 내보낸 대화: 비공개 저장소에 커밋된 파일(SENT). 커밋하기 전에 고쳐 가며 만든 것은 아직 아무에게도 가지 않았다.
 * git의 폴더가 아니면 놓여 있는 파일이 내보낸 것이다
 */
function givenPacks(): Pack[] {
  const file = offeredPath(root, book.out);
  const text = inGit('rev-parse', '--verify', SENT).status === 0 ? inGit('show', `${SENT}:./${path.relative(root, file)}`).stdout : existsSync(file) ? readFileSync(file, 'utf8') : '';
  return text ? JSON.parse(text).packs : [];
}

/**
 * 내보낸 대화에서 없어진 ID. 앱의 카드와 기록이 ID에 붙어 있어, 말없이 빼면 복습하던 카드가 물을 문장을 잃고 표현장에서도 보이지 않는다.
 * 앞의 대화나 내장 대화에도 있는 것은 묻지 않는다: 그 대화를 이미 시작했으므로 카드의 문장이 남는다. 이름은 카드가 되지 않는다
 */
function lostIds(packs: Pack[]): string[] {
  const bare = (id: string) => id.replace(/^zh:/, '');
  return givenPacks().flatMap((given): string[] => {
    const now = packs.find((p) => p.id === given.id);
    const said = (old: string) => judged.moved.find((m) => m.pack === given.id && m.old === old);
    if (!now) return said('전체') ? [] : [`대화 ${given.id}이 없어짐(항목 ${given.items.length}개의 ID). 되돌리거나 [바뀐 ID]에 기재: ${given.id} | 전체 | 없음 | 까닭`];
    const here = new Set([...builtinItems.keys(), ...packs.filter((p) => p.order <= now.order).flatMap((p) => p.items.map((it) => it.id))]);
    return given.items.filter((it) => !it.name && !here.has(it.id)).flatMap((it): string[] => {
      const id = bare(it.id);
      const to = said(id)?.now;
      if (to === '없음' || (to && now.items.some((x) => bare(x.id) === to))) return [];
      if (to) return [`[바뀐 ID] ${given.id} | ${id}: 새 ID ${to}이 그 대화에 없음`];
      const like = now.items.filter((x) => x.lemma === it.lemma && !given.items.some((y) => y.id === x.id)).map((x) => bare(x.id));
      return [`${given.id}에서 ${id}(${it.ko})이 없어짐. 앱의 카드가 이 ID에 붙어 있음. 되돌리거나 [바뀐 ID]에 기재: ${given.id} | ${id} | ${like.join(' 또는 ') || '새 ID 또는 없음'} | 까닭`];
    });
  });
}

function finish(): void {
  for (const [lemma, { ask, where }] of used) if (where.some((w) => /-D\d/.test(w))) asks.push(`단어 ${lemma} (${uniq(where).filter((w) => /-D\d/.test(w)).slice(0, 4).join(', ')}): ${ask}`);
  if (asks.length) {
    console.log(`정할 것 ${asks.length}\n${asks.map((a) => `- ${a}`).join('\n')}`);
    freshDialogues();
    process.exit(2);
  }
  const packs = made.map((m) => m.pack);
  const lost = lostIds(packs);
  if (lost.length) {
    console.log(`정할 것 ${lost.length}\n${lost.map((a) => `- ${a}`).join('\n')}`);
    process.exit(2);
  }
  // 등록부: 한 번 낸 항목과 묶음의 버전. 내용이 바뀌면 rev를 올리고, 뺀 것도 지우지 않는다
  const file = here('등록부.json');
  const reg: { items: Record<string, Row>; packs: Record<string, Row> } = SENT !== 'HEAD' ? JSON.parse(inGit('show', `${SENT}:./${path.relative(root, file)}`).stdout) : existsSync(file) ? read(file) : { items: {}, packs: {} };
  const links = libLinks();
  const defs = new Map(packs.flatMap((p) => p.items).map((it) => [it.id, it]));
  const raised: string[] = [];
  for (const it of defs.values()) {
    if (it.id.includes(':o')) continue;
    const { rev: _, id, ...def } = it;
    const old = reg.items[id];
    const link = links.get(id);
    if (!old) reg.items[id] = { rev: 1, ...def, ...(link && { lib: link }) };
    else {
      const { rev, lib: oldLink, ...was } = old;
      const same = JSON.stringify(was) === JSON.stringify(def);
      if (!same) raised.push(id);
      reg.items[id] = { rev: same ? rev : rev + 1, ...def, ...(link ? { lib: link } : oldLink && { lib: oldLink }) };
    }
  }
  for (const id of Object.keys(reg.items)) if (!defs.has(id)) notes.push(`등록부에만 있는 항목: ${id}`);
  for (const p of packs) {
    p.items = p.items.map((it) => ({ ...it, rev: reg.items[it.id]?.rev ?? it.rev }));
    const { rev: _, ...body } = p;
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
    const old = reg.packs[p.id];
    if (old && old.hash !== hash) raised.push(p.id);
    p.rev = !old ? 1 : old.hash === hash ? old.rev : old.rev + 1;
    reg.packs[p.id] = { rev: p.rev, hash };
  }
  for (const id of Object.keys(reg.packs)) if (!packs.some((p) => p.id === id)) notes.push(`등록부에만 있는 묶음: ${id}`);

  // 앱의 검사: 앱이 비어 있을 때와 내장 대화가 있을 때, 묶음 하나씩
  const errors: string[] = [];
  const known = [...builtinItems.values()];
  const bundle = `{"format":"cems-bundle-1","packs":[\n${packs.map(printPack).join(',\n')}\n]}\n`;
  const written = JSON.parse(bundle).packs;
  for (const base of [[], known]) for (const [i, r] of checkFile(written, base).results.entries()) if (!r.ok) errors.push(...r.errors.map((e) => `${packs[i]?.id} ${e.rule} ${e.where}: ${e.message}`));
  // 앞 묶음 없이 내장 대화만 있는 앱에 하나만 넣을 때
  const alone = packs.map((p) => ({ p, r: checkPack(p, known) }));
  const warnings: string[] = checkFile(written, known).warnings;
  errors.push(...ownChecks(packs));
  if (errors.length) {
    console.log(`검사에 걸린 것\n${uniq(errors).map((e) => `- ${e}`).join('\n')}`);
    process.exit(3);
  }
  offer(root, bundle, { name: book.out, kind: 'packs', lang: 'zh-TW', title: book.outTitle, count: packs.length });
  const rows = (o: Record<string, Row>) => Object.keys(o).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(o[k])}`).join(',\n');
  writeFileSync(file, `{\n "items": {\n${rows(reg.items)}\n },\n "packs": {\n${rows(reg.packs)}\n }\n}\n`);
  report(packs, warnings, raised, alone);
}

/** 조각과 사람을 아직 쓰지 않은 대화의 줄과, 그 과의 문법 항목 */
function freshDialogues(): void {
  const fresh = [...judged.dialogues.values()].filter((d) => !d.pieces.length || !d.speakers.length);
  for (const d of fresh) {
    console.log(`\n[${d.id}] ${[!d.pieces.length && '조각', !d.speakers.length && '사람'].filter(Boolean).join(', ')} 필요`);
    for (const l of linesFor(d.id, d)) console.log(`  ${l.no} ${l.text}\n    ${l.ko}`);
  }
  for (const lesson of uniq(fresh.map((d) => lessonOf(d.id)))) {
    console.log(`\n${lesson}의 문법 항목(대화에 나오는 것을 [문형]에)`);
    const names = new Map<string, string>();
    for (const g of seed.grammar.filter((x: Row) => x.tags.includes(lesson))) {
      const e = seed.examples.find((x: Row) => x.lessons?.[0] === lesson && x.sourceTypes.includes(`${book.code}GrammarExample`) && x.targetText === g.Example1);
      if (e) names.set(grammarOf(e.sourceRefs[0].id), `${g.Expression}: ${g.Meaning_KO}. 예 ${g.Example1}`);
    }
    for (const [id, text] of [...names].sort()) console.log(`  ${id} ${text}`);
  }
}

const printPack = (p: Pack): string => {
  const { lines, items, tryouts, variants, ...head } = p;
  const rows = (name: string, list: Row[]) => `"${name}":[${list.length ? `\n${list.map((x) => ` ${JSON.stringify(x)}`).join(',\n')}\n` : ''}]`;
  return `${JSON.stringify(head).slice(0, -1)},\n${[rows('lines', lines), rows('items', items), rows('tryouts', tryouts), rows('variants', variants)].join(',\n')}}`;
};

/** 앱의 검사에 없는 것: 항목의 정의가 묶음마다 같은지, 바꾼 문장의 more, 간체가 섞였는지, 글자와 병음이 맞는지 */
function ownChecks(packs: Pack[]): string[] {
  const out: string[] = [];
  for (const [id, list] of group(packs.flatMap((p) => p.items), (i) => i.id)) if (new Set(list.map((i) => JSON.stringify(i))).size > 1) out.push(`${id} 묶음마다 정의가 다름`);
  const fields = new Set(['id', 'rev', 'kind', 'lemma', 'read', 'ko', 'pos', 'note', 'name']);
  for (const p of packs) for (const i of p.items) for (const k of Object.keys(i)) if (!fields.has(k)) out.push(`${p.id} ${i.id}에 모르는 칸 ${k}`);
  // 앱의 검사는 바꾼 문장의 more를 보지 않는다: 줄의 spans와 같은 규칙(K3, K4, K13)으로 여기서 본다
  const defined = new Map<string, Item>(builtinItems);
  for (const p of packs) {
    for (const i of p.items) defined.set(i.id, i);
    for (const v of p.variants) {
      const edges = new Set([0]);
      v.seg.reduce((n: number, t: string) => (edges.add(n + t.length), n + t.length), 0);
      // 한 문장에 두 번 나온 단어는 줄에서처럼 자리마다 하나씩이다
      const at = (v.more ?? []).map((m: Span) => `${m.item} ${m.r}`);
      if (new Set(at).size !== at.length || (v.more ?? []).some((m: Span) => m.item === v.item)) out.push(`${p.id} ${v.id} more에 겹친 것`);
      for (const m of (v.more ?? []) as Span[]) {
        const it = defined.get(m.item);
        if (!it) out.push(`${p.id} ${v.id} more에 없는 항목 ${m.item}`);
        else if (!zhTW.matchItem(it, v.text, m.r) || m.r.some(([a, b]) => !edges.has(a) || !edges.has(b))) out.push(`${p.id} ${v.id} more의 자리가 글자와 다름 ${m.item}`);
        else if (it.kind !== 'word' && (!m.cue || zhTW.hasTargetChars(m.cue))) out.push(`${p.id} ${v.id} more의 상황 문구 ${m.item}`);
      }
    }
  }
  const trad = new Set<string>();
  const simp = new Set<string>();
  for (const e of lib.entries) for (const c of e.key) trad.add(c);
  for (const e of seed.vocabulary) { for (const c of e.Traditional_CH) trad.add(c); for (const c of e.Simplified_CH ?? '') simp.add(c); }
  for (const p of packs) for (const s of [...p.lines, ...p.variants, ...p.tryouts.map((t) => t.model)]) {
    for (const c of s.text) if (simp.has(c) && !trad.has(c)) out.push(`${p.id} 간체 글자 ${c}: ${s.text}`);
    s.seg.forEach((w: string, i: number) => { if ([...w].every(isHan) && !splitWord(s.read[i], [...w])) out.push(`${p.id} 병음의 음절 수가 글자와 다름: ${w} ${s.read[i]}`); });
  }
  for (const o of oddReads) notes.push(`두 자료에 없는 소리: ${o.text} ${o.read} (${o.where})`);
  return out;
}

/** 자료실의 같은 단어: 판단이 필요 없는 것만. 뜻이 여럿이면 뜻풀이가 겹치는 줄 하나 */
function libLinks(): Map<string, string> {
  const out = new Map<string, string>();
  for (const it of made.flatMap((m) => m.pack.items)) {
    if (it.kind === 'pattern' || it.name) continue;
    const rows = libsOf(it.lemma).filter((e) => readings(e.read).some((r) => toneless(r) === toneless(it.read)));
    const same = rows.length > 1 ? rows.filter((e) => sameGloss(e.ko, it.ko)) : rows;
    if (same.length === 1) out.set(it.id, same[0]!.id);
  }
  return out;
}

/** 자료실에 그 단어의 뜻이 하나이고 병음도 같은데 뜻풀이의 말이 달라 카드가 둘이 되는 행 */
function apartFrom(it: Item): (typeof lib.entries)[number] | null {
  const rows = lib.entries.filter((e) => e.key === it.lemma);
  return rows.length === 1 && toneless(rows[0]!.read) === toneless(it.read) && !sameMeaning(rows[0]!.ko, it.ko) ? rows[0]! : null;
}
/** 자료실과 교재에 뜻이 하나씩인데 앱이 카드 하나로 합치지 않을 단어 */
function notMerged(packs: Pack[]): string[] {
  const words = group(new Map(packs.flatMap((p) => p.items).filter((i) => i.kind !== 'pattern' && !i.name).map((i) => [i.id, i])).values(), (i) => i.lemma);
  return [...words].flatMap(([w, [it, ...others]]) => {
    const rows = lib.entries.filter((e) => e.key === w);
    if (others.length || rows.length !== 1) return [];
    const e = rows[0]!;
    const why = toneless(e.read) !== toneless(it!.read) ? `병음 ${it!.read} / ${e.read}` : !sameMeaning(e.ko, it!.ko) ? `뜻 ${it!.ko} / ${e.ko}` : null;
    return why ? [`자료실과 카드가 따로 생김: ${it!.id} ${why}${it!.id.includes(':o') ? ' (내장 대화의 항목)' : ''}`] : [];
  });
}

/** 병음 견주기: 줄의 병음, 교재 단어표, 자료실. 不와 一의 변조는 원래 성조로 돌려 본다 */
function readingDiffs(packs: Pack[]): string[] {
  const out = new Map<string, string[]>();
  const base = (word: string, r: string) => (splitWord(r, [...word])?.parts ?? [r]).map((s, i) => (word[i] === '不' && s === 'bú' ? 'bù' : word[i] === '一' && toneOf(s) ? 'yī' : s));
  const kind = (a: string[], b: string[]) => (a.join() === b.join() ? null : a.map(toneless).join() !== b.map(toneless).join() ? '소리' : a.every((s, i) => toneOf(s) === toneOf(b[i]!) || !toneOf(s) || !toneOf(b[i]!)) ? '경성' : '성조');
  for (const p of packs) for (const l of p.lines) l.seg.forEach((w: string, i: number) => {
    if (!l.read[i] || !/^\p{Script=Han}+$/u.test(w)) return;
    const mine = base(w, l.read[i]);
    const sides: [string, string[]][] = [['단어표', booksOf(w).flatMap((v) => readings(v.Pinyin))], ['자료실', libsOf(w).flatMap((e) => readings(e.read))]];
    for (const [name, list] of sides) {
      const kinds = uniq(list).map((r) => ({ r, k: kind(mine, base(w, clean(r))) }));
      if (!kinds.length || kinds.some((x) => x.k === null)) continue;
      const key = `${w} 줄 ${l.read[i]} / ${name} ${uniq(kinds.map((x) => x.r)).join(', ')} (${uniq(kinds.map((x) => x.k)).join(', ')})`;
      out.set(key, uniq([...(out.get(key) ?? []), `${p.id.slice(-4)}/${l.id}`]));
    }
  });
  return [...out].map(([k, v]) => `${k}: ${v.join(' ')}`);
}

function report(packs: Pack[], warnings: string[], raised: string[], alone: { p: Pack; r: Row }[]): void {
  const met = new Set(builtinItems.keys());
  console.log(`묶음 ${packs.length}, 줄 ${packs.reduce((n, p) => n + p.lines.length, 0)}, 등록부의 항목 ${new Set(packs.flatMap((p) => p.items.map((i) => i.id))).size}`);
  for (const p of packs) {
    const kinds = (k: string) => p.items.filter((i) => i.kind === k && !i.name).length;
    const fresh = p.items.filter((i) => !met.has(i.id) && !i.name);
    for (const i of p.items) met.add(i.id);
    console.log(`${p.id} v${p.rev} ${p.title} / ${p.titleKo}: 줄 ${p.lines.length}, 항목 ${p.items.length}(단어 ${kinds('word')}, 표현 ${kinds('expr')}, 문형 ${kinds('pattern')}, 이름 ${p.items.filter((i) => i.name).length}), 처음 나오는 것 ${fresh.length}(단어 ${fresh.filter((i) => i.kind === 'word').length}), 새 상황 ${p.tryouts.length}, 바꾼 문장 ${p.variants.length}, 하나만 넣기 ${alone.find((a) => a.p === p)!.r.ok ? '됨' : `안 됨(${uniq(alone.find((a) => a.p === p)!.r.errors.map((e: Row) => e.rule)).join(', ')})`}`);
  }
  const list = (name: string, xs: string[]) => { if (xs.length) console.log(`\n${name} ${xs.length}\n${xs.map((x) => `- ${x}`).join('\n')}`); };
  // 앱이 세는 것과 같게: 줄, 바꾼 문장의 item과 more
  const n = group(packs.flatMap((p) => [...p.lines.map((l) => l.spans.map((x: Span) => x.item)), ...p.variants.map((v) => [v.item, ...(v.more ?? []).map((x: Span) => x.item)])]).flatMap((ids) => uniq(ids as string[])), (id) => id);
  const single = uniq(packs.flatMap((p) => p.items.filter((i) => !i.name).map((i) => i.id))).filter((id) => (n.get(id)?.length ?? 0) < 2);
  console.log(`문장이 하나뿐인 항목 ${single.length}`);
  list('경고', warnings);
  list('버전을 올린 것', raised);
  list('병음이 다른 것', readingDiffs(packs));
  list('확인할 것', uniq([...notes, ...notMerged(packs), ...[...again.values()].map((a) => `${a.where.join(' ')} ${a.text}`), ...[...checks].map(([w, t]) => `${w}: ${t}`)]));
  const auto = [...autoItems.values()].filter((i) => packs.some((p) => p.items.some((x) => x.id === i.id)));
  const guess = [...judged.dialogues.values()].flatMap((d) => d.speakers).filter((s) => s.why.startsWith('짐작'));
  console.log(`\n도구가 정한 단어 ${auto.length}(${[...group(auto, (i) => autoFrom.get(i.lemma)!)].map(([k, v]) => `${k} ${v.length}`).join(', ')}), 사람이 정한 단어 ${uniq(judged.senses.map((s) => s.id)).length}, 이름 ${judged.names.size}, 문형 ${judged.patterns.length}, 말하는 사람 ${[...judged.dialogues.values()].reduce((n, d) => n + d.speakers.length, 0)}(짐작 ${guess.length}), 단어 조각 ${count.tokens}`);
  const ds = [...judged.dialogues.values()];
  const sum = (f: (d: Dialogue) => number) => ds.reduce((n, d) => n + f(d), 0);
  const kinds: Record<string, number> = {
    표기: judged.glyphs.length, 조각과제목: sum((d) => d.pieces.length), 사람: sum((d) => d.speakers.length), '단어의 뜻': judged.senses.length, '줄의 뜻': sum((d) => d.senses.length), 이름: judged.names.size, 문형: judged.patterns.length,
    고침: sum((d) => d.fixes.length) + judged.koRules.length + judged.exampleKo.size, 복원: sum((d) => d.restore.length), 나눔: sum((d) => d.seg.length), '문형 아님': sum((d) => d.drop.length), '새 상황': sum((d) => d.tryouts.length), '쓰지 않는 예문': judged.bad.size, '바뀐 ID': judged.moved.length,
  };
  console.log(`판단 ${Object.values(kinds).reduce((a, b) => a + b, 0)}: ${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')}. 번역을 맞춘 문장 ${uniq(koChanged).length}`);
  if (flags.has('--보기')) for (const p of packs) show(p);
}

function show(p: Pack): void {
  const by = new Map(p.items.map((i) => [i.id, i]));
  console.log(`\n■ ${p.id} ${p.title} / ${p.titleKo}`);
  for (const l of p.lines) {
    console.log(`${l.id} ${p.speakers.find((s: Row) => s.id === l.sp)?.name}: ${l.seg.map((w: string, i: number) => (l.read[i] ? `${w}(${l.read[i]})` : w)).join(' ')}\n    ${l.ko}\n    ${l.spans.filter((s: Span) => s.cue).map((s: Span) => `${by.get(s.item)!.lemma} ← ${s.cue}`).join(' | ')}`);
  }
  for (const i of p.items) console.log(`  ${i.id} [${i.kind}${i.name ? ', 이름' : ''}] ${i.read} = ${i.ko} ${i.pos ?? ''} ${i.note ?? ''}`);
  for (const t of p.tryouts) console.log(`  새 상황 ${t.when} ${t.id.slice(2)}: ${t.promptKo} → ${t.model.text} (${t.model.read.filter(Boolean).join(' ')}) [${t.items.map((x: string) => by.get(x)?.lemma).join(', ')}] 힌트 ${t.give.map((g: Row) => `${g.text} ${g.ko}`).join(', ') || '없음'}`);
  for (const v of p.variants) console.log(`  바꾼 문장 ${by.get(v.item)!.lemma}: ${v.text} (${v.read.filter(Boolean).join(' ')}) ${v.ko} 힌트 ${v.give.map((g: Row) => g.text).join(', ') || '없음'}`);
}

/** 교재 전체를 지금의 판단만으로 훑어 권마다 남은 일을 센다 */
function survey(): void {
  const vols = new Map<number, Row>();
  const metAll = new Set<string>();
  for (const id of [...dialogues.keys()].sort()) {
    const v = Math.floor(lessonNo(id) / 100);
    const row = vols.get(v) ?? { 대화: 0, 줄: 0, '12줄 넘는 대화': 0, '새 단어 27 넘는 대화': 0, 최소묶음: 0, 병음없음: 0, 병음어긋남: 0, 조각: 0, 도구가정한단어: 0, 뜻판단: 0, 이름: 0, 자료없음: 0, 다시배우는뜻: 0 };
    vols.set(v, row);
    const before = { ...count, asked: used.size };
    const lines = linesFor(id, judged.dialogues.get(id));
    const built = lines.map((l) => buildLine(l, lessonNo(id), judged.dialogues.get(id)));
    const words = uniq(built.flatMap((b) => b.tokens.map((t) => t.text)));
    const fresh = words.filter((w) => !metAll.has(w));
    // 이미 정한 단어인데 이 과에서 다른 뜻으로 다시 배우는 것
    for (const w of words) if (!fresh.includes(w) && booksOf(w).some((v) => newSenseAt(v, lessonNo(id)) !== null)) row.다시배우는뜻++;
    for (const w of fresh) {
      metAll.add(w);
      const u = used.get(w);
      if (!u) row.도구가정한단어++;
      else if (u.ask.startsWith('이름')) row.이름++;
      else if (u.ask.startsWith('교재 단어표와 자료실에 없음')) row.자료없음++;
      else row.뜻판단++;
    }
    row.대화++;
    row.줄 += lines.length;
    if (lines.length > 12) row['12줄 넘는 대화']++;
    // 한 묶음의 새 항목은 30까지: 문형과 표현이 셋쯤 더해지는 것으로 본다
    if (fresh.length + 3 > 30) row['새 단어 27 넘는 대화']++;
    row.최소묶음 += Math.max(1, Math.ceil(lines.length / 12), Math.ceil((fresh.length + 3) / 30));
    row.병음없음 += count.noPinyin - before.noPinyin;
    row.병음어긋남 += count.badAlign - before.badAlign;
    row.조각 += count.tokens - before.tokens;
  }
  console.table(Object.fromEntries(vols));
  const why = group([...used.values()], (u) => u.ask.replace(/[:.].*/s, ''));
  console.log([...why].map(([k, v]) => `${k} ${v.length}`).join('\n'));
  if (flags.has('--보기')) console.log(asks.join('\n'), [...used].map(([w, u]) => `${w}\t${u.where[0]}\t${u.ask}`).join('\n'));
  console.log(`두 자료에 없는 소리 ${oddReads.length}: ${uniq(oddReads.map((o) => `${o.text} ${o.read}`)).slice(0, 60).join(', ')}`);
}

// ── 모델이 채울 물음 ───────────────────────────────────
type Cand = { key: string; ids: string[]; ko: string; from: string; /** 앱에 아직 없는 뜻이면 새 항목의 정의가 된다 */ read: string; pos?: string; kind: Item['kind'] };
/** 단어의 뜻 후보: 앱에 이미 있는 항목, 교재 단어표, 자료실. 뜻이 겹치는 것은 하나로 묶는다 */
function candidates(lemma: string, reading: string): Cand[] {
  const fits = (r: string | undefined) => !reading || !r || readings(r).some((x) => toneless(x) === toneless(reading));
  const word = (it: Item) => ({ id: it.id.replace(/^zh:/, ''), ko: it.ko, read: it.read, pos: it.pos, kind: it.kind });
  const all: { id: string; ko: string; from: string; read: string; pos?: string | undefined; kind: Item['kind'] }[] = [
    ...(builtinBy.get(lemma) ?? []).map((x) => ({ ...word(x), from: '앱' })),
    ...(judgedBy.get(lemma) ?? []).filter((x) => x.ko).map((x) => ({ id: x.id, ko: x.ko, read: x.read, pos: x.pos, kind: x.kind, from: '앞 과' })),
    ...(autoItems.has(lemma) && !autoItems.get(lemma)!.id.includes(':o') ? [{ ...word(autoItems.get(lemma)!), from: '앞 과' }] : []),
    ...booksOf(lemma).filter((v) => fits(v.Pinyin)).flatMap((v) => String(v.Meaning_KO ?? '').split(/\s*;\s*/).filter(Boolean).map((ko) => ({ id: '', ko, read: tidy(lemma, readings(v.Pinyin)[0] ?? ''), pos: posOf(v), kind: (['Phrase', 'Ph', 'Id'].includes(v.POS) ? 'expr' : 'word') as Item['kind'], from: '교재' }))),
    ...libsOf(lemma).filter((e) => fits(e.read)).map((e) => ({ id: e.id.replace(/^zh:/, ''), ko: e.ko, read: clean(e.read), pos: e.pos, kind: 'word' as Item['kind'], from: '자료실' })),
  ];
  const sets: (typeof all)[] = [];
  for (const x of all) {
    // 묶음의 첫 뜻과 견준다: 뜻풀이가 여럿인 줄이 다리가 되어 다른 뜻이 이어지지 않게 한다
    const near = sets.filter((g) => sameMeaning(x.ko, g[0]!.ko));
    // 앱에 이미 있는 두 항목은 뜻이 비슷해도 다른 뜻이다
    const home = near.find((g) => !(/:[ot]\d/.test(x.id) && g.some((y) => /:[ot]\d/.test(y.id) && y.id !== x.id)));
    if (home) home.push(x); else sets.push([x]);
  }
  return sets.map((g, i) => ({ key: 'abcdefghijklmnop'[i]!, ids: uniq(g.map((x) => x.id).filter(Boolean)), ko: g[0]!.ko, from: uniq(g.map((x) => x.from)).join('·'),
    // 자료실에 있으면 그 병음과 품사: 앱이 카드 하나로 합치는 조건이다
    read: (g.find((x) => x.from === '자료실') ?? g[0]!).read, kind: g[0]!.kind, ...((g.find((x) => x.from === '자료실') ?? g[0]!).pos && { pos: (g.find((x) => x.from === '자료실') ?? g[0]!).pos }),
  }));
}

/** 과 하나의 물음. 대화의 줄, 뜻을 정할 단어, 도구가 정한 새 단어, 사람을 가릴 근거, 문법 항목, 예문 */
function questions(lesson: string): Row {
  const no = lessonNo(lesson);
  const ids = [...dialogues.keys()].filter((id) => lessonOf(id) === lesson).sort();
  const builtinPatterns: Pattern[] = [...builtinItems.values()].filter((i) => (i.kind === 'pattern' || !inLines.has(i.lemma)) && !judged.patterns.some((p) => `zh:${p.id}` === i.id))
    .map((i) => ({ id: i.id.replace(/^zh:/, ''), lemma: i.lemma, read: i.read, ko: i.ko, grammar: [], from: 0 }));
  const metBefore = new Set([...autoItems.keys(), ...used.keys()]);
  const made = ids.map((id) => ({ id, built: linesFor(id, judged.dialogues.get(id)).map((l) => buildLine(l, no, judged.dialogues.get(id))) }));
  const pageOf = (v: Row): number[] => [...String(v['비고'] ?? '').matchAll(new RegExp(`${book.title}(\\d) L([\\dL, ]+?)\\s*[;|]\\s*PDF p\\.([\\d,]+)`, 'g'))].flatMap((m) => {
    const lessons = m[2]!.replace(/[L ]/g, '').split(',').map((l) => Number(m[1]) * 100 + Number(l));
    return m[3]!.split(',').map(Number).filter((_, i) => lessons[Math.min(i, lessons.length - 1)] === no);
  });
  // 단어표의 쪽마다 어느 대화의 단어인지: 그 쪽의 단어가 많이 나온 대화
  const pages = new Map<number, string[]>();
  for (const [w, rows] of bookBy) for (const v of rows) for (const p of pageOf(v)) pages.set(p, [...(pages.get(p) ?? []), w]);
  const owner = (p: number) => made.map((d) => ({ id: d.id, n: (pages.get(p) ?? []).filter((w) => d.built.some((b) => b.src.text.includes(w))).length })).sort((a, b) => b.n - a.n)[0]?.id;
  const people = [...bookBy].flatMap(([w, rows]) => rows.filter((v) => meansName(v, book.nameGloss) && toldOf(v).some((t) => t.lesson <= no)).map((v) => ({
    name: w, read: clean(v.Pinyin), ko: v.Meaning_KO, lesson: Math.min(...toldOf(v).map((t) => t.lesson)), page: pageOf(v)[0] ?? null, dialogue: pageOf(v)[0] ? owner(pageOf(v)[0]!) : null,
  }))).sort((a, b) => a.lesson - b.lesson);
  const grammar = new Map<string, Row>();
  for (const g of seed.grammar.filter((x: Row) => x.tags.includes(lesson))) {
    const e = seed.examples.find((x: Row) => x.lessons?.[0] === lesson && x.sourceTypes.includes(`${book.code}GrammarExample`) && x.targetText === g.Example1);
    if (e) grammar.set(grammarOf(e.sourceRefs[0].id), { id: grammarOf(e.sourceRefs[0].id), zh: g.Expression, ko: g.Meaning_KO, form: g.L2, use: g.Function });
  }
  return {
    lesson, people, spoke: [...judged.dialogues.values()].filter((d) => lessonNo(d.id) < no).flatMap((d) => d.speakers.map((s) => ({ name: s.name, roleKo: s.roleKo, in: d.id }))),
    grammar: [...grammar.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
    patterns: judged.patterns.filter((p) => p.from <= no).map((p) => ({ id: p.id, lemma: p.lemma, ko: patternItem(p).ko })),
    dialogues: made.map(({ id, built }) => {
      const at = new Map<string, { read: string; lines: number[] }>();
      for (const b of built) for (const t of b.tokens) { const x = at.get(t.text) ?? { read: t.read, lines: [] }; // 2.2: 2번 줄에 두 번째로 나온 그 단어. 뜻이 다를 수 있다(妳的手機, 新的)
        const n = x.lines.filter((l) => Math.floor(l) === b.src.no).length; x.lines.push(n ? b.src.no + (n + 1) / 10 : b.src.no); at.set(t.text, x); }
      const asksHere: Row[] = [];
      const fixed: Row[] = [];
      for (const [word, { read: r, lines }] of at) {
        const once = uniq(lines.map(Math.floor));
        if (judged.names.has(word) || (valueOf(word) !== null && word.length > 1)) continue;
        if (nameRow(word)) { asksHere.push({ word, read: r, lines: once, name: true, cands: [], hint: uniq(booksOf(word).map((v) => v.Meaning_KO)).join(' / ') }); continue; }
        const cands = candidates(word, r);
        const told = uniq(booksOf(word).flatMap((v) => toldOf(v).filter((t) => t.lesson <= no).map((t) => `${t.lesson % 100}과 ${t.en}`)));
        const open = used.has(word);
        const twice = booksOf(word).some((v) => newSenseAt(v, no) !== null);
        const many = cands.filter((c) => /앱|앞 과|교재/.test(c.from)).length > 1;
        const now = built.flatMap((b) => b.items).find((i) => i.lemma === word)?.id.replace(/^zh:/, '') ?? null;
        if (open || twice || many) asksHere.push({ word, read: r, lines: cands.length > 1 ? lines : once, cands, now, ...(told.length && { told }), ...(twice && { twice }) });
        else if (!metBefore.has(word)) { const it = autoItems.get(word); if (it) fixed.push({ id: it.id.replace(/^zh:/, ''), kind: it.kind, word, read: it.read, ko: it.ko, pos: it.pos ?? '', lines: once, from: autoFrom.get(word), ...(apartFrom(it) && { lib: apartFrom(it)!.ko }) }); }
      }
      return {
        id, lines: built.map((b) => ({
          no: b.src.no, text: b.src.text, pinyin: b.src.pinyin, ko: b.src.ko, words: b.tokens.map((t) => [t.text, t.read]),
          patterns: patternsIn(b.src.text, b.seg, no).map((f) => f.p.id), ...(cutsOf(b.src.text, no).length > 1 && { cuts: cutsOf(b.src.text, no).length }), offered: patternsIn(b.src.text, b.seg, no, builtinPatterns).map((f) => ({ id: f.p.id, ko: f.p.ko })),
        })), asks: asksHere, fixed,
      };
    }),
    examples: examplesOf(lesson).flatMap(splitExample).map((e) => ({ id: e.sourceRefs[0].id + (e.part ? `-${e.part}` : ''), zh: glyph(e.targetText), ko: fitKo('', glyph(e.targetText), no > 200 ? spoken(String(e.translationKo ?? '')) : String(e.translationKo ?? '')), raw: String(e.translationKo ?? '') }))
      .filter((e) => e.ko && /[。！？]$/.test(e.zh) && !/[／—（(：]/.test(e.zh) && !allLines.has(bone(e.zh))),
  };
}
function askAll(dir: string, lessons: string[]): void {
  mkdirSync(dir, { recursive: true });
  // 앞의 과부터 차례로 훑어 '이미 나온 단어'를 쌓는다
  for (const lesson of uniq([...dialogues.keys()].map(lessonOf)).sort()) {
    const q = questions(lesson);
    if (lessons.includes(lesson)) writeFileSync(path.join(dir, `${lesson}.json`), `${JSON.stringify(q, null, 1)}\n`);
  }
}

// ── 실행 ──────────────────────────────────────────────
const wanted = [...judged.dialogues.keys()].sort();
const option = (name: string) => process.argv.slice(2).map((a) => a.normalize('NFC')).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
if (option('물음')) askAll(option('물음')!, (option('과') ?? '').split(',').filter(Boolean));
else if (flags.has('--세기')) survey();
else {
  for (const id of wanted) if (!dialogues.has(id)) broken(0, `자료에 없는 대화 ${id}`);
  const lessons = uniq(wanted.map(lessonOf));
  const seen = new Map<string, Item>();
  const spent = new Set<string>();
  const places = new Map<string, number>();
  for (const lesson of lessons) {
    for (const id of wanted.filter((x) => x.startsWith(lesson))) buildPacks(id);
    if (!asks.length && !used.size) addExamples(lesson, seen, spent, places);
  }
  finish();
}
