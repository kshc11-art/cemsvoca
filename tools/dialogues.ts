// 교재 대화의 판단을 모델 둘이 따로 채우고, 스크립트가 보고 견준다. 교재의 글은 비공개 폴더와 임시 폴더에만 둔다.
//   1. node tools/textbook.ts <비공개 저장소> --물음=<폴더>/in --과=<과,과>     물음(json)
//   2. node tools/dialogues.ts 틀 <폴더>                                    모델이 읽을 BRIEF.md와 in/<과>.txt
//   3. 모델이 out/<이름>/<과>.txt를 쓰고 스스로 검사: node tools/dialogues.ts 검사 <폴더> <이름> <과>
//   4. node tools/dialogues.ts 견줌 <폴더> <과> <이름> <이름> [기준=<폴더>]           같은 것은 세기만, 갈린 것은 보임
//   5. node tools/dialogues.ts 합침 <폴더> <과> <이름> <이름>                 out/c/<과>.txt: 같은 것은 한 줄, 갈린 것은 `? <이름> | …`로 둘 다. 사람이 하나만 남긴다
//   6. node tools/dialogues.ts 넣기 <폴더> <비공개 저장소> <과,과>            out/c의 답을 판단.txt에. ID는 여기서 붙인다. 그다음 tools/textbook.ts
//   7. node tools/dialogues.ts 말투 <비공개 저장소> <파일>                      친구끼리의 대화를 반말로(파일의 모양은 tone의 설명)
//   8. node tools/dialogues.ts 읽기 <폴더> <dict-revised.json>                 2권부터. 단어의 병음을 교육부 사전, 줄의 기계 병음과 견주어 볼 자리만 보임
//      사전은 `npm pack moedict-data`의 package/dict-revised.json(CC BY-ND 3.0 TW). 저장소에 넣지 않는다
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { builtinPacks } from '../src/content/index.ts';
import { sameMeaning } from '../src/engine/decks.ts';

type Row = Record<string, any>;
const [mode, dir = '', ...rest] = process.argv.slice(2).map((a) => a.normalize('NFC'));
const load = (lesson: string): Row => JSON.parse(readFileSync(path.join(dir, 'in', `${lesson}.json`), 'utf8'));
const uniq = <T>(list: Iterable<T>): T[] => [...new Set(list)];
const short = (id: string, lesson: string) => id.replace(`${lesson}-`, '');

const BRIEF = `# Fill in the judgements for textbook dialogues (Chinese of Taiwan, for a Korean beginner)

Folder: DIR . For each LESSON given to you read \`in/LESSON.txt\` and write \`out/RUN/LESSON.txt\` (RUN is given to you). When a file is written run
\`cd VOCA && node tools/dialogues.ts 검사 DIR RUN LESSON\` and fix every line it reports until it says \`통과\`. In volumes 2 to 4 the pinyin of the lines is made by machine and may be wrong: go by the characters and the meaning. Judge in your own head: no scripts that decide, no web, do not read other folders in out/. Write only your own files. The text is private: never copy it anywhere else.

The learner hears the dialogue, taps words for their meaning, then plays one role: sees the Korean of a line and must say the Chinese. So: the meaning must fit THAT line, and the Korean must be natural spoken Korean that leads to exactly this Chinese. Chinese is Taiwan usage. All Korean you write is short and natural.

## The answer file
Fields are separated by \` | \`. One section per dialogue, headed by its ID in brackets as in the input, then \`[예문]\`. Kinds of lines:

조각 | 1-7 | title | Korean title
  The whole dialogue in one piece if it has 12 lines or fewer, even if the topic turns. More than 12: cut where the scene or topic turns, each piece 4 to 12 lines, one line per piece. A long line with a number in brackets, like 5 (3), counts as that many lines. The pieces are played on different days: a later piece must be understood without the one before. So do not cut between a question and its answer, nor before a line that only makes sense with the last one (他呢？, 那怎麼辦？), and let the Korean title of the later piece say what the talk is about by itself (방 예약하기, then 아침 식사 시간 묻기; never 이어서). The title is a phrase of 2 to 7 characters copied from the lines of that piece. The Korean title says the situation in 4 to 12 characters (음료 사기, 공항 가는 버스표 사기).
사람 | name | Korean description | 1 3 5 | 확실 or 짐작 | evidence
  Every line belongs to exactly one person. Decide from the talk: who is addressed by name, who answers whom, 妳 = a woman is addressed. Kin words in the Korean show the sex of the person whose relative it is: 제 형 is said by a man; "언니예요?" is asked of a woman, whoever asks (so it is right from a man too). Two friends without names: 朋友 for the one who speaks first, 同學 for the other. Name: the short name used in talk (志明, not 王志明; a Japanese by the name the others call him). A name is proved if the person says it or is called by it, if the Korean of a line calls the person by it although the Chinese does not (the Korean is from the same book), or if it stands in the people list with THIS dialogue's word list (D1의 단어표) and there are as many such names as persons without a name; sex and origin then show who is who. If that leaves a choice, take the likelier one with 짐작. Without such evidence the role as a Chinese word (店員, 客人, 朋友, 同學, 老師): never guess a name from earlier lessons. Lines usually alternate, but not always: two sentences by one person can follow each other. 짐작 if a line could also belong to another person. Description like: 수진, 대만에 놀러 온 한국 사람 / 점원 / 친구. Evidence short, in Korean, with line numbers. Order: the two main speakers first.
뜻 | word | 1 3 | b
  One or more lines for every word under '뜻 물음', so that each of its line numbers is answered exactly once. 2.2 means: the second time the word stands in line 2; its meaning may differ from the first (我的 and 大的). Take the letter whose meaning the word has in that line. If two letters say the same, take the EARLIER letter. '배운 뜻' is what the textbook teaches there: a strong hint, but the line decides. Only if no letter fits, or the fitting letter only names the grammar (수식 관계 표지, 문장 끝 조사, …을 나타내는 보어, …의 양사): \`+ new meaning\` instead of the letter: what it does in Korean, a short dictionary-like Korean gloss, the meaning itself outside parentheses (~한 지, …여, 조금 넘게, 대(차를 세는 말)), and after another \` | \` the part of speech (N, V, Vs, Vaux, Adv, Conj, Prep, M, Num, Ptc, Det).
이름 | word | pinyin | Korean
  For every word marked 이름: Korean spelling of the Taiwanese reading by the usual rules (志明 zhìmíng 즈밍, 西安 xī'ān 시안), of a Japanese name the Japanese reading.
단어 고침 | word | new meaning | reason
  Only if a meaning in the list '도구가 정한 새 단어' is wrong or misleading in its line, or only names the grammar (일반 양사, 문장 끝 조사): then write what it does for a Korean (개, 명(세는 말)). Also if a word shows [자료실: …], the learner's own word list, and that is the same meaning in other words: one gloss with the wording of both outside parentheses (휴가, 방학). If it is another meaning, write nothing.
읽기 | word | pinyin | reason
  Only if the pinyin shown for a word is clearly not its reading in Taiwan (two readings run together, the reading of another character). Pinyin with tone marks.
고침 | 4 | 번역 | old words | new words | reason
  A line with a number in brackets is cut at the ends of its sentences: its Korean must have as many sentences as the Chinese, in the same order (join or divide with 고침 where it has not). Correct the Korean of a line where it is wrong, unnatural in speech, or would lead a learner to another Chinese sentence (아침에 같이 아침 먹어요 → 아침에 같이 밥 먹어요; 60대만달러 → 60원; 오늘 저녁에 → 저녁에 where 今天 is not said). Old words are copied exactly from the line and as few as possible. Never 당신 or 그쪽: where the line has it, leave the pronoun out if the Chinese still comes to mind, 여러분 or 다들 for 你們, 댁 for 你家. For 你呢 the name of the one addressed (민수는요?); only between strangers without a name 그쪽은요?; never 어떠세요?, which asks something else. Keep who speaks how politely (해요 stays 해요), keep a question a question, and add nothing (no …대요, no …겠대). If the Chinese says 我們, 他們 or whose thing it is and the learner could not guess it from the Korean, put it in (우리, 그 친구들); 我 and 你 may stay out. Money: 원. Do not polish what is fine: usually 0 to 3 per dialogue. Same with 병음 (pinyin contradicts the characters) and 글 (a clear misprint): rare.
나눔 | 3 | 我 要 一 杯 茶 | reason
  Only if the word borders shown for a line are wrong. All words of the line, without punctuation. A word that is new by your borders gets a meaning, with the pinyin: 뜻 | word | 3 | + meaning | V | pinyin. A word that is asked under '뜻 물음' and now also stands in this line: 뜻 with this line number too.
문형 | 太…了 | tài … le | 너무 …하다 | G04 | 3 5
  For each grammar point that really occurs in the lines of this dialogue and has fixed characters: the frame, with … for what changes (a leading … only if something always stands before it); no punctuation; fixed characters as in the lines; pinyin with the same … (tài … le); what it means as a frame, short; the grammar point; the lines. For a measure word the frame with its number or question word: 一張…, not …張. The same characters with two grammar points: one line for each point. A point without fixed characters (word order) or that does not occur: no line. Do not repeat a frame from '이미 쓰는 문형', except when the same characters have another meaning here (在… …에 있다, and here …하고 있다): then write it with the new meaning, and 문형 아님 for the old one on those lines.
문형 아님 | 2 | 去…:t1 | reason
  Only if a frame shown under a line does not have its listed meaning there (去…:t1 is '…하러 가다', so not in 去哪裡, 去台北). If one frame is shown twice (…的…:t1 · …的…:t2) keep the one whose listed meaning fits and write 문형 아님 for the other.
앱 문형 | 2 | 我要…:o1 | 맞음 or 아님
  For every frame shown under '앱의 문형?': does the line use it in exactly that meaning?

[예문]
G01-E03 | 번역 | full corrected Korean | reason
G02-E05 | 안 씀 | reason
  The examples become exercises: the learner sees the Korean alone and says the Chinese. Read all of them, write a line only for the bad ones: wrong or unnatural Korean, Korean that leads to other Chinese (translate again), or a sentence nobody would say alone (안 씀). 해요 style, the same kind of sentence, nothing added. Never 당신 or 그쪽 (see 고침). Past tense in Korean only if the Chinese is about the past (了, 過, 昨天), else present or ~할 거예요. 그는 and 그녀는 may stay. If a frame of this lesson fits an example only by its characters, not by its meaning (好 in 好朋友 for 好… …하기 쉽다): 안 씀, reason 문형과 섞임. Two words with a slash (형/오빠, 누나/언니) cannot be said: take 형 and 누나. Usually 2 to 8 per lesson.
끝

When all files pass, answer with one line per LESSON: number of lines you guessed (짐작), corrections, new meanings (+), and the one or two decisions you were least sure of. No other report.
`;

// ── 물음을 글로 ────────────────────────────────────────
function render(q: Row): string {
  const out: string[] = [`# ${q.lesson}`, '', '## 사람 (교재의 단어표. 과 = 처음 나온 과)'];
  for (const p of q.people) out.push(`${p.name} ${p.read} ${p.ko} (${p.lesson % 100}과${p.dialogue ? `, ${p.dialogue.split('-').at(-1)}의 단어표` : ''})`);
  if (q.spoke.length) out.push(`앞 과에서 말한 사람: ${uniq(q.spoke.filter((s: Row) => q.people.some((p: Row) => p.name.startsWith(s.name) || p.name.endsWith(s.name))).map((s: Row) => `${s.name} ${s.roleKo.split(',')[0]}`)).join(' / ')}`);
  out.push('', '## 문법 항목');
  for (const g of q.grammar) out.push(`${short(g.id, q.lesson)} ${g.zh} | ${g.ko} | ${g.form ?? ''} | ${g.use ?? ''}`);
  out.push('', `## 이미 쓰는 문형`, q.patterns.map((p: Row) => `${p.id ?? p.lemma} ${p.ko}`).join(' / '));
  for (const d of q.dialogues) {
    out.push('', `[${d.id}]`);
    for (const l of d.lines) {
      out.push(`${l.no}${l.cuts ? ` (${l.cuts})` : ''}  ${l.text}`, `    ${l.words.map(([w, r]: string[]) => (r ? `${w}/${r}` : w)).join('  ')}`, `    ${l.ko}`);
      if (l.patterns.length) out.push(`    문형: ${uniq(l.patterns).join(' · ')}`);
      if (l.offered.length) out.push(`    앱의 문형?: ${l.offered.map((o: Row) => `${o.id} ${o.ko}`).join(' · ')}`);
    }
    out.push('', '뜻 물음');
    for (const a of d.asks.filter((x: Row) => !x.name)) out.push(`${a.word} ${a.read} | 줄 ${a.lines.join(' ')} | ${a.cands.map((c: Row) => `${c.key}) ${c.ko}`).join('  ') || '후보 없음'}${a.told ? ` | 배운 뜻: ${a.told.join('; ')}` : ''}`);
    const names = d.asks.filter((x: Row) => x.name);
    if (names.length) out.push('', '이름', ...names.map((a: Row) => `${a.word} ${a.read} | 줄 ${a.lines.join(' ')}${a.hint ? ` | 단어표: ${a.hint}` : ''}`));
    out.push('', '도구가 정한 새 단어 (틀린 것만 고침)', d.fixed.map((f: Row) => `${f.word} ${f.read} ${f.ko}${f.lib ? ` [자료실: ${f.lib}]` : ''} (${f.lines.join(' ')})`).join(' / '));
  }
  out.push('', '[예문]', ...q.examples.map((e: Row) => `${short(e.id, q.lesson)} ${e.zh} | ${e.ko}`), '');
  return out.join('\n');
}

// ── 답 읽기와 검사 ──────────────────────────────────────
type Answer = {
  pieces: Row[]; people: Row[]; senses: Map<string, string>; names: Map<string, Row>; words: Map<string, Row>; /** 단어의 병음을 고친 것 */ reads: Map<string, Row>; fixes: Map<string, Row>;
  seg: Map<number, string>; /** 나눔으로 생긴 단어의 뜻 */ born: Row[]; frames: Map<string, Row>; notFrames: Set<string>; appFrames: Map<string, string>;
};
const POS = ['N', 'V', 'Vs', 'Vaux', 'Adv', 'Conj', 'Prep', 'M', 'Num', 'Ptc', 'Det', ''];
const HAN = /\p{Script=Han}/u;
const hangul = (s: string) => /[가-힣]/.test(s) && !HAN.test(s);
const TONED = /^[a-zāáǎàēéěèīíǐìōóǒòūúǔùüǖǘǚǜ' …]+$/;
const nums = (s: string) => s.split(/[\s,]+/).filter(Boolean).flatMap((t) => { const [a, b] = t.split('-').map(Number); return b ? Array.from({ length: b - a! + 1 }, (_, i) => a! + i) : [a!]; });

function readAnswer(q: Row, file: string): { dialogues: Map<string, Answer>; examples: Map<string, Row>; errors: string[] } {
  const errors: string[] = [];
  const dialogues = new Map<string, Answer>();
  const examples = new Map<string, Row>();
  let d: Row | null = null;
  let a: Answer | null = null;
  let inExamples = false;
  let ended = false;
  const lines = readFileSync(file, 'utf8').normalize('NFC').split('\n');
  // 나눔은 어디에 적혀 있어도 먼저 읽는다: 뜻이 나눈 자리의 단어를 가리킬 수 있다
  const early = new Map<string, string[]>();
  let at = '';
  for (const raw of lines) {
    at = /^\[(.+)\]$/.exec(raw.trim())?.[1] ?? at;
    const c = raw.split('|').map((x) => x.trim());
    if (c[0] === '나눔') early.set(`${at} ${Number(c[1])}`, (c[2] ?? '').split(/\s+/));
  }
  const has = (n: number, word: string) => early.get(`${d?.id} ${Math.floor(n)}`)?.includes(word) ?? false;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const err = (m: string) => errors.push(`${i + 1}줄: ${m}: ${line.slice(0, 90)}`);
    if (line === '끝') { ended = true; return; }
    if (line.startsWith('?')) return err('정하지 않은 줄');
    const head = /^\[(.+)\]$/.exec(line)?.[1];
    if (head) {
      inExamples = head === '예문';
      d = q.dialogues.find((x: Row) => x.id === head) ?? null;
      if (!inExamples && !d) err('모르는 대화');
      if (d) dialogues.set(head, (a = { pieces: [], people: [], senses: new Map(), names: new Map(), words: new Map(), reads: new Map(), fixes: new Map(), seg: new Map(), born: [], frames: new Map(), notFrames: new Set(), appFrames: new Map() }));
      return;
    }
    const c = line.split('|').map((x) => x.trim());
    if (inExamples) {
      const e = q.examples.find((x: Row) => short(x.id, q.lesson) === c[0]);
      if (!e) return err('모르는 예문');
      if (c[1] === '번역') { if (!hangul(c[2] ?? '') || !/[.?!]$/.test(c[2] ?? '')) err('번역은 한국어 문장 전체'); if (c[2] === e.ko) err('원래와 같은 번역'); }
      else if (c[1] !== '안 씀') return err('번역 또는 안 씀');
      examples.set(c[0]!, { kind: c[1], now: c[1] === '번역' ? c[2] : '', why: c[1] === '번역' ? c[3] : c[2] });
      return;
    }
    if (!d || !a) return err('대화의 ID가 먼저');
    // 2.2는 2번 줄에 두 번째로 나온 그 단어
    const L = (n: number) => d!.lines.find((l: Row) => l.no === Math.floor(n));
    const known = (list: number[]) => { if (!list.length || list.some((n) => !L(n))) err('없는 줄 번호'); };
    switch (c[0]) {
      case '조각': { const ns = nums(c[1] ?? ''); known(ns); if (!ns.some((n) => L(n)?.text.includes(c[2]!))) err('제목이 그 줄들에 없는 말'); if (!hangul(c[3] ?? '')) err('한국어 제목'); a.pieces.push({ from: ns[0], to: ns.at(-1), title: c[2], titleKo: c[3] }); break; }
      case '사람': { const ns = nums(c[3] ?? ''); known(ns); if (!hangul(c[2] ?? '')) err('한국어 설명'); if (!['확실', '짐작'].includes(c[4] ?? '')) err('확실 또는 짐작'); if (!c[5]) err('근거'); a.people.push({ name: c[1], ko: c[2], lines: ns, sure: c[4], why: c[5] }); break; }
      case '뜻': {
        const ask = d.asks.find((x: Row) => x.word === c[1] && !x.name);
        if (!ask) {
          // 나눔으로 새로 생긴 단어: 뜻이 없으므로 + 로만. 나눔이 먼저
          const at = nums(c[2] ?? '');
          if (!at.length || !at.every((n) => has(n, c[1]!))) return err('묻지 않은 단어(나눔으로 생긴 단어이면 나눔도)');
          if (!(c[3] ?? '').startsWith('+') || !/[가-힣]/.test(c[3]!) || !POS.includes(c[4] ?? '')) return err('나눔으로 생긴 단어는 + 뜻 | 품사 | 병음');
          if (!TONED.test(c[5] ?? '')) return err('나눔으로 생긴 단어는 병음도');
          for (const n of at) a.senses.set(`${c[1]} ${n}`, `+${c[3]!.slice(1).trim()}|${c[4] ?? ''}`);
          a.born.push({ word: c[1], lines: at, ko: c[3]!.slice(1).trim(), pos: c[4], read: c[5] });
          break;
        }
        const pick = c[3] ?? '';
        if (pick.startsWith('+')) { if (!/[가-힣]/.test(pick)) err('새 뜻은 한국어'); if (!POS.includes(c[4] ?? '')) err('품사'); } else if (!ask.cands.some((x: Row) => x.key === pick)) err('후보에 없는 글자');
        for (const n of nums(c[2] ?? '')) { if (!ask.lines.includes(n) && !has(n, c[1]!)) err(`물은 줄이 아님 ${n}`); if (a.senses.has(`${c[1]} ${n}`)) err(`줄 ${n}을 두 번 답함`); a.senses.set(`${c[1]} ${n}`, pick.startsWith('+') ? `+${pick.slice(1).trim()}${c[4] ? `|${c[4]}` : ''}` : pick); }
        break;
      }
      case '이름': if (!d.asks.some((x: Row) => x.word === c[1] && x.name)) return err('묻지 않은 이름'); if (!TONED.test(c[2] ?? '')) err('병음'); if (!hangul(c[3] ?? '')) err('한국어'); a.names.set(c[1]!, { read: c[2], ko: c[3] }); break;
      case '단어 고침': if (!d.fixed.some((x: Row) => x.word === c[1])) return err('목록에 없는 단어'); if (!hangul(c[2] ?? '')) err('한국어'); a.words.set(c[1]!, { ko: c[2], why: c[3] }); break;
      case '읽기': {
        if (!d.fixed.some((x: Row) => x.word === c[1]) && !d.asks.some((x: Row) => x.word === c[1])) return err('목록에 없는 단어');
        const n = [...c[1]!].filter((x) => HAN.test(x)).length;
        if (!TONED.test(c[2] ?? '') || syllables(c[2]!, n) === null) err(`병음은 성조를 붙여 글자의 수(${n})만큼`);
        a.reads.set(c[1]!, { read: c[2], why: c[3] });
        break;
      }
      case '고침': { const l = L(Number(c[1])); if (!l) return err('없는 줄'); const old = { 번역: l.ko, 병음: l.pinyin ?? '', 글: l.text }[c[2] as '글']; if (old === undefined) return err('번역, 병음, 글'); if (!c[3] || !old.includes(c[3])) err('원래 말이 그 줄에 없음'); if (!c[4]) err('고친 말'); 
        // 한 줄에 고침이 여럿이면 차례로 더한다
        const key = `${c[1]} ${c[2]}`;
        const before = a.fixes.get(key);
        a.fixes.set(key, { old, now: (before?.now ?? old).replace(c[3]!, c[4] ?? ''), parts: [...(before?.parts ?? []), [c[3], c[4]]], why: [before?.why, c[5]].filter(Boolean).join('; ') });
        break;
      }
      case '나눔': { const l = L(Number(c[1])); if (!l) return err('없는 줄'); if ((c[2] ?? '').replace(/\s/g, '') !== l.words.map((w: string[]) => w[0]).join('')) err('글자가 줄과 다름'); a.seg.set(Number(c[1]), c[2]!.split(/\s+/).join(' ')); break; }
      case '문형': {
        const parts = (c[1] ?? '').split('…').map((x) => x.trim()).filter(Boolean);
        if (!parts.length || !(c[1] ?? '').includes('…') || /[，。？！、]/.test(c[1]!)) err('문형은 고정 글자와 …');
        if (!q.grammar.some((g: Row) => short(g.id, q.lesson) === c[4])) err('문법 항목의 번호');
        if (q.patterns.some((p: Row) => p.lemma === c[1] && p.ko === c[3])) err('이미 쓰는 문형');
        if (!hangul(c[3] ?? '')) err('한국어');
        // 병음에도 …이 같은 자리에: 앱이 문형의 병음을 그대로 보인다
        if (!TONED.test(c[2] ?? '') || (c[2] ?? '').split('…').map((x) => (x.trim() ? 'x' : '')).join('…') !== c[1]!.split('…').map((x) => (x.trim() ? 'x' : '')).join('…')) err('문형의 병음은 문형과 같은 자리에 …');
        const ns = nums(c[5] ?? ''); known(ns);
        for (const n of ns) { let at = 0; for (const p of parts) { const k = (L(n)?.text ?? '').indexOf(p, at); if (k < 0) { err(`${n}번 줄에 고정 글자가 없음`); break; } at = k + p.length; } }
        if (a.frames.has(`${c[1]} ${c[4]}`)) err('같은 문형을 두 번');
        a.frames.set(`${c[1]} ${c[4]}`, { lemma: c[1], read: c[2], ko: c[3], grammar: c[4], lines: ns }); break;
      }
      case '문형 아님': { const l = L(Number(c[1])); if (!l?.patterns.includes(c[2])) return err('그 줄에 없는 문형'); a.notFrames.add(`${c[1]} ${c[2]}`); break; }
      case '앱 문형': { const l = L(Number(c[1])); if (!l?.offered.some((o: Row) => o.id === c[2])) return err('묻지 않은 문형'); if (!['맞음', '아님'].includes(c[3] ?? '')) err('맞음 또는 아님'); a.appFrames.set(`${c[1]} ${c[2]}`, c[3]!); break; }
      default: err('모르는 종류');
    }
  });
  for (const x of q.dialogues) {
    const y = dialogues.get(x.id);
    if (!y) { errors.push(`${x.id} 없음`); continue; }
    const say = (m: string) => errors.push(`${x.id}: ${m}`);
    const all = x.lines.map((l: Row) => l.no);
    const covered = y.pieces.flatMap((p) => all.filter((n: number) => n >= p.from && n <= p.to));
    if (covered.join() !== all.join()) say('조각이 모든 줄을 차례로 한 번씩 담지 않음');
    // 긴 줄은 문장마다 앱의 줄 여럿이 된다
    for (const p of y.pieces) { const n = x.lines.filter((l: Row) => l.no >= p.from && l.no <= p.to).reduce((sum: number, l: Row) => sum + (l.cuts ?? 1), 0); if (n < 4 || n > 12) say(`조각 ${p.from}-${p.to}은 ${n}줄(4~12줄)`); }
    const spoken = y.people.flatMap((p) => p.lines as number[]).sort((m, n) => m - n);
    if (spoken.join() !== all.join()) say(`말하는 사람: 없거나 둘인 줄 ${all.filter((n: number) => spoken.filter((m) => m === n).length !== 1).join(' ')}`);
    for (const k of x.asks.filter((z: Row) => !z.name)) { // 나눔으로 그 줄에서 사라진 단어는 묻지 않는다
      const left = k.lines.filter((n: number) => !y.senses.has(`${k.word} ${n}`) && (y.seg.get(Math.floor(n))?.split(' ').includes(k.word) ?? true)); if (left.length) say(`뜻 ${k.word} 줄 ${left.join(' ')} 답 없음`); }
    for (const k of x.asks.filter((z: Row) => z.name)) if (!y.names.has(k.word)) say(`이름 ${k.word} 답 없음`);
    for (const l of x.lines) for (const o of l.offered) if (!y.appFrames.has(`${l.no} ${o.id}`)) say(`앱 문형 ${l.no} ${o.id} 답 없음`);
  }
  if (!ended) errors.push("마지막 줄 '끝' 없음");
  return { dialogues, examples, errors };
}

/** 단어를 물은 줄과, 나눔으로 그 단어가 새로 생긴 줄 */
const linesOf = (k: Row, ...ys: Answer[]): number[] => uniq([...(k.lines as number[]), ...ys.flatMap((y) => [...y.senses.keys()].filter((x) => x.slice(0, x.lastIndexOf(' ')) === k.word).map((x) => Number(x.slice(x.lastIndexOf(' ') + 1))))]).sort((m, n) => m - n);

// ── 견줌 ──────────────────────────────────────────────
const alike = (a: string | undefined, b: string | undefined): boolean => a === b || (!!a && !!b && a.startsWith('+') && b.startsWith('+') && sameMeaning(a.slice(1).split('|')[0]!, b.slice(1).split('|')[0]!));
type Point = { kind: string; at: string; a: string; b: string; same: boolean; line?: number; note?: string };
/** 두 답을 자리마다 맞춘다. 제목과 설명처럼 글로 쓰는 것은 세지 않고 보이기만 한다 */
function points(d: Row, a: Answer, b: Answer): Point[] {
  const out: Point[] = [];
  const put = (kind: string, at: string, x: string, y: string, same: boolean, line?: number, note?: string) => out.push({ kind, at, a: x, b: y, same, ...(line && { line }), ...(note && { note }) });
  const cut = (z: Answer) => z.pieces.map((p) => `${p.from}-${p.to}`).join(' ');
  put('조각', '', cut(a), cut(b), cut(a) === cut(b));
  const who = (z: Answer, n: number) => z.people.find((p) => p.lines.includes(n))!;
  // 이름이 달라도 같은 줄을 가장 많이 함께 맡은 두 사람을 같은 사람으로 본다
  const twin = new Map(a.people.map((p) => [p, [...b.people].sort((m, n) => n.lines.filter((x: number) => p.lines.includes(x)).length - m.lines.filter((x: number) => p.lines.includes(x)).length)[0]]));
  for (const l of d.lines) put('말하는 사람', `${l.no}`, who(a, l.no).name, who(b, l.no).name, twin.get(who(a, l.no)) === who(b, l.no), l.no, [who(a, l.no), who(b, l.no)].some((p) => p.sure === '짐작') ? '짐작' : undefined);
  for (const p of a.people) { const y = b.people.find((z) => z.lines.join() === p.lines.join()); if (y) put('사람의 이름', p.lines.join(' '), p.name, y.name, p.name === y.name); }
  const gloss = (word: string, v: string | undefined) => (!v ? '-' : v.startsWith('+') ? v : `${v}) ${d.asks.find((x: Row) => x.word === word).cands.find((c: Row) => c.key === v)?.ko}`);
  for (const k of a.senses.keys()) { const [w, n] = k.split(' '); put('뜻', k, gloss(w!, a.senses.get(k)), gloss(w!, b.senses.get(k)), alike(a.senses.get(k), b.senses.get(k)), Number(n)); }
  for (const [w, x] of a.names) put('이름', w, `${x.read} ${x.ko}`, `${b.names.get(w)?.read} ${b.names.get(w)?.ko}`, x.ko === b.names.get(w)?.ko && x.read === b.names.get(w)?.read);
  const two = <V>(kind: string, x: Map<string, V>, y: Map<string, V>, show: (v: V) => string, same: (m: V, n: V) => boolean, lineOf?: (k: string) => number) => {
    for (const k of uniq([...x.keys(), ...y.keys()])) { const [m, n] = [x.get(k), y.get(k)]; put(kind, k, m ? show(m) : '-', n ? show(n) : '-', !!m && !!n && same(m, n), lineOf?.(k)); }
  };
  two('단어 고침', a.words, b.words, (v) => `${v.ko} (${v.why})`, (m, n) => sameMeaning(m.ko, n.ko));
  two('고침', a.fixes, b.fixes, (v) => `${v.now} (${v.why})`, (m, n) => m.now === n.now, (k) => Number(k.split(' ')[0]));
  two('나눔', new Map([...a.seg].map(([k, v]) => [String(k), v])), new Map([...b.seg].map(([k, v]) => [String(k), v])), (v) => v, (m, n) => m === n, Number);
  two('문형', a.frames, b.frames, (v) => `${v.read} ${v.ko} ${v.grammar} 줄 ${v.lines.join(' ')}`, (m, n) => m.grammar === n.grammar);
  const set = (s: Set<string>) => new Map([...s].map((k) => [k, k]));
  two('문형 아님', set(a.notFrames), set(b.notFrames), () => '아님', () => true, (k) => Number(k.split(' ')[0]));
  two('앱 문형', a.appFrames, b.appFrames, (v) => v, (m, n) => m === n, (k) => Number(k.split(' ')[0]));
  return out;
}

// ── 합침 ──────────────────────────────────────────────
type Read = ReturnType<typeof readAnswer>;
/** 두 답을 한 답으로. 갈린 줄은 앞에 `? 이름 | `을 붙여 둘 다 둔다 */
function merge(q: Row, a: Read, b: Read, [A, B]: [string, string]): string {
  const out: string[] = [`# ${q.lesson}. ?로 시작하는 줄은 하나만 남기고 '? 이름 | '을 지운다. 둘 다 틀렸으면 새로 쓴다`];
  const either = (x: string[], y: string[]) => { if (x.join('\n') === y.join('\n')) out.push(...x); else out.push(...x.map((l) => `? ${A} | ${l}`), ...y.map((l) => `? ${B} | ${l}`)); };
  const two = <V>(m: Map<string, V>, n: Map<string, V>, show: (key: string, v: V) => string[], same: (v: V, w: V) => boolean) => {
    for (const key of uniq([...m.keys(), ...n.keys()])) { const [v, w] = [m.get(key), n.get(key)]; if (v !== undefined && w !== undefined && same(v, w)) out.push(...show(key, v)); else either(v === undefined ? [] : show(key, v), w === undefined ? [] : show(key, w)); }
  };
  for (const d of q.dialogues) {
    const [x, y] = [a.dialogues.get(d.id)!, b.dialogues.get(d.id)!];
    out.push('', `[${d.id}]`);
    const pieces = (z: Answer) => z.pieces.map((p) => `조각 | ${p.from}-${p.to} | ${p.title} | ${p.titleKo}`);
    either(pieces(x), pieces(y));
    const person = (p: Row, sure = p.sure) => `사람 | ${p.name} | ${p.ko} | ${p.lines.join(' ')} | ${sure} | ${p.why}`;
    const pair = x.people.map((p) => y.people.find((z) => z.lines.join() === p.lines.join() && z.name === p.name));
    // 이름과 줄이 같으면 설명은 첫째의 것. 한쪽이라도 짐작이면 짐작
    if (pair.every(Boolean) && x.people.length === y.people.length) out.push(...x.people.map((p, i) => person(p, p.sure === '짐작' || pair[i]!.sure === '짐작' ? '짐작' : '확실')));
    else either(x.people.map((p) => person(p)), y.people.map((p) => person(p)));
    for (const k of d.asks.filter((z: Row) => !z.name)) {
      const line = (n: number[], v: string) => `뜻 | ${k.word} | ${n.join(' ')} | ${v.startsWith('+') ? `+ ${v.slice(1).split('|').join(' | ')}` : v}`;
      const [vx, vy] = [x, y].map((z) => (n: number) => z.senses.get(`${k.word} ${n}`) ?? '(나눔으로 사라짐)') as [(n: number) => string, (n: number) => string];
      const all = linesOf(k, x, y);
      const same = all.filter((n) => alike(vx(n), vy(n)));
      for (const v of uniq(same.map(vx))) out.push(line(same.filter((n) => vx(n) === v), v));
      for (const n of all.filter((m) => !same.includes(m))) out.push(`? ${A} | ${line([n], vx(n))}`, `? ${B} | ${line([n], vy(n))}`);
    }
    two(x.reads, y.reads, (k, v) => [`읽기 | ${k} | ${v.read} | ${v.why ?? ''}`], (v, w) => v.read === w.read);
    const spaced = (k: string) => k.replace(' ', ' | ');
    two(x.names, y.names, (k, v) => [`이름 | ${k} | ${v.read} | ${v.ko}`], (v, w) => v.read === w.read && v.ko === w.ko);
    two(x.words, y.words, (k, v) => [`단어 고침 | ${k} | ${v.ko} | ${v.why}`], (v, w) => v.ko === w.ko);
    two(x.fixes, y.fixes, (k, v) => v.parts.map(([o, n]: string[]) => `고침 | ${spaced(k)} | ${o} | ${n} | ${v.why}`), (v, w) => v.now === w.now);
    const seg = (z: Answer) => new Map([...z.seg].map(([k, v]) => [String(k), v]));
    two(seg(x), seg(y), (k, v) => [`나눔 | ${k} | ${v}`], (v, w) => v === w);
    for (const [who, z] of [[A, x], [B, y]] as const) for (const e of z.born) out.push(`? ${who} | 뜻 | ${e.word} | ${e.lines.join(' ')} | + ${e.ko} | ${e.pos ?? ''} | ${e.read}`);
    two(x.frames, y.frames, (_k, v) => [`문형 | ${v.lemma} | ${v.read} | ${v.ko} | ${v.grammar} | ${v.lines.join(' ')}`], (v, w) => v.grammar === w.grammar && v.ko === w.ko && v.lines.join() === w.lines.join());
    const set = (z: Set<string>) => new Map([...z].map((k) => [k, k]));
    two(set(x.notFrames), set(y.notFrames), (k) => [`문형 아님 | ${spaced(k)}`], () => true);
    two(x.appFrames, y.appFrames, (k, v) => [`앱 문형 | ${spaced(k)} | ${v}`], (v, w) => v === w);
  }
  out.push('', '[예문]');
  for (const k of uniq([...a.examples.keys(), ...b.examples.keys()]).sort()) {
    const e = q.examples.find((z: Row) => short(z.id, q.lesson) === k);
    const show = (v: Row | undefined) => (!v ? [] : [v.kind === '번역' ? `${k} | 번역 | ${v.now} | ${v.why ?? ''}` : `${k} | 안 씀 | ${v.why ?? ''}`]);
    const [v, w] = [a.examples.get(k), b.examples.get(k)];
    if (v && w && v.kind === w.kind && v.now === w.now) out.push(...show(v));
    else out.push(`# ${k} ${e.zh} / ${e.ko}`, ...show(v).map((l) => `? ${A} | ${l}`), ...show(w).map((l) => `? ${B} | ${l}`));
  }
  // 둘 다 나누어 없앤 단어는 적지 않는다
  return `${out.filter((l) => l.startsWith('?') || !l.endsWith('(나눔으로 사라짐)')).join('\n')}\n끝\n`;
}

// ── 읽기 ──────────────────────────────────────────────
type Syl = [sound: string, tone: string];
const SYLLABLE = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|iong|uang|ang|eng|ing|ong|iao|ian|uai|uan|ai|ei|ao|ou|an|en|ia|ie|iu|in|ua|uo|ui|un|ve|ue|a|o|e|i|u|v)|er|ng|n)$/;
/** 병음을 n음절로. 'jiànmiàn' → [['jian','4'], ['mian','4']]. 나누지 못하면 null */
function syllables(read: string, n: number): Syl[] | null {
  const out: Syl[] = [];
  for (const chunk of read.toLowerCase().split(/[\s'’·,，-]+/).filter(Boolean)) {
    const chars = [...chunk.normalize('NFC')].map((c) => { const d = c.normalize('NFD'); return [d.includes('\u0308') ? 'v' : d[0]!, '\u0304\u0301\u030c\u0300'.indexOf(d.replace(/\u0308/, '')[1] ?? '?') + 1] as const; });
    const plain = chars.map((c) => c[0]).join('');
    const cut = (i: number): number[] | null => {
      if (i === plain.length) return [];
      for (let j = Math.min(plain.length, i + 6); j > i; j--) {
        const m = plain.slice(i, j);
        if (!SYLLABLE.test(m) || (/[aeiouv]/.test(plain[j] ?? '') && m.length > 1 && /[ng]$/.test(m))) continue;
        const rest = cut(j);
        if (rest) return [j, ...rest];
      }
      return null;
    };
    const ends = cut(0);
    if (!ends) return null;
    ends.reduce((a, b) => { out.push([plain.slice(a, b), String(chars.slice(a, b).find((c) => c[1])?.[1] ?? 5)]); return b; }, 0);
  }
  return out.length === n ? out : null;
}
/**
 * 2~4권은 줄의 병음이 기계가 단 것이라 도구는 단어표와 자료실의 병음을 쓴다. 그 병음을 셋으로 견준다: 교육부 사전, 줄의 기계 병음, 글자의 수.
 * 보일 것은 사전에 없는 읽기, 글자와 음절의 수가 다른 것, 읽기가 여럿인 말에서 기계 병음과 갈린 것. 사전의 읽기가 하나이고 그것과 같으면 기계와 달라도 맞다
 */
function readings(dictionary: string): void {
  const dict = new Map<string, Syl[][]>();
  const single = new Map<string, Set<string>>();
  const han = (w: string) => [...w].filter((c) => HAN.test(c));
  for (const e of JSON.parse(readFileSync(dictionary, 'utf8')) as Row[]) for (const h of e.heteronyms ?? []) {
    const word = String(e.title).replaceAll('臺', '台');
    const s = h.pinyin ? syllables(String(h.pinyin).replace(/[（(].*?[）)]/g, ''), han(word).length) : null;
    if (!s) continue;
    dict.set(word, [...(dict.get(word) ?? []), s]);
    if (s.length === 1) single.set(word, (single.get(word) ?? new Set()).add(s[0]!.join('')));
  }
  const same = (w: string[], a: Syl[], b: Syl[]) => a.every((x, i) => x[0] === b[i]![0] && (x[1] === b[i]![1] || x[1] === '5' || b[i]![1] === '5' || /[一不]/.test(w[i]!)));
  const found = new Map<string, string[]>();
  let count = 0;
  for (const f of readdirSync(path.join(dir, 'in')).filter((x) => x.endsWith('.json')).sort()) for (const d of load(f.slice(0, -5)).dialogues as Row[]) for (const l of d.lines as Row[]) {
    const total = han(l.text).length;
    const machine = l.pinyin ? syllables(String(l.pinyin).replace(/[^\p{L}\p{M}\s'’]/gu, ' '), total) : null;
    let at = 0;
    for (const [word, read] of l.words as [string, string][]) {
      const w = han(word);
      const mine = read && w.length ? syllables(read, w.length) : null;
      const other = machine?.slice(at, at + w.length) ?? null;
      at += w.length;
      if (!w.length || !read) continue;
      count++;
      const known = dict.get(word);
      const why = !mine ? '글자와 음절의 수가 다름'
        : known ? (!known.some((k) => same(w, mine, k)) ? `사전은 ${uniq(known.map((k) => k.map((x) => x.join('')).join(' '))).join(' / ')}` : uniq(known.map((k) => k.map((x) => x.join('')).join(' '))).length > 1 && other && !same(w, mine, other) ? `읽기가 여럿. 기계는 ${other.map((x) => x.join('')).join(' ')}` : '')
        : mine.some((x, i) => x[1] !== '5' && !/[一不]/.test(w[i]!) && single.has(w[i]!) && !single.get(w[i]!)!.has(x.join(''))) ? '사전에 없는 말이고 글자의 읽기와도 다름' : '';
      if (why) { const k = `${word} ${read} | ${why}`; found.set(k, [...(found.get(k) ?? []), `${d.id}-${l.no}`]); }
    }
  }
  console.log(`단어 ${count}곳 가운데 볼 것 ${found.size}개\n${[...found].map(([k, v]) => `- ${k} | ${v.join(' ')}`).join('\n')}`);
}

// ── 말투 ──────────────────────────────────────────────
/**
 * 친구끼리의 대화를 반말로: 파일의 `[대화의 ID]` 아래 `줄 | 문장`, `[예문]` 아래 `예문의 ID | 문장`을 판단.txt에 넣는다.
 * 줄은 '번역 | 줄 | 문장 전체'가 되고 그 줄의 부분 고침은 지운다
 */
function tone(repo: string, from: string): void {
  const file = path.join(repo, 'textbook/판단.txt');
  let lines = readFileSync(file, 'utf8').normalize('NFC').split('\n');
  const raw = new Map((JSON.parse(readFileSync(path.join(repo, 'content/cems_zh_seed_v940.json'), 'utf8')).examples as Row[]).filter((e) => e.sourceRefs?.[0]).map((e) => [e.sourceRefs[0].id as string, String(e.translationKo ?? '')]));
  let section = '';
  let [n, m] = [0, 0];
  for (const row of readFileSync(from, 'utf8').normalize('NFC').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))) {
    const head = /^\[(.+)\]$/.exec(row)?.[1];
    if (head) { section = head; continue; }
    const [key, text] = row.split('|').map((x) => x.trim()) as [string, string];
    const at = lines.indexOf(`[${section === '예문' ? '예문 번역' : section}]`);
    if (at < 0) throw new Error(`[${section}] 없음`);
    let end = lines.findIndex((l, i) => i > at && /^\[.+\]$/.test(l));
    while (!lines[end - 1]!.trim()) end--;
    if (section === '예문') {
      const old = lines.findIndex((l, i) => i > at && i < end && l.startsWith(`${key} |`));
      const part = /^(.+)-(\d)$/.exec(key.replace(/^.*-E/, ''));
      const whole = raw.get(part ? key.slice(0, -2) : key);
      if (whole === undefined) throw new Error(`모르는 예문 ${key}`);
      const src = part ? whole.split('—').map((x) => x.trim())[Number(part[2]) - 1]! : whole;
      const now = `${key} | ${src} | ${text}`;
      if (old >= 0) lines[old] = now; else lines.splice(end, 0, now);
      m++;
    } else {
      lines = lines.filter((l, i) => !(i > at && i < end && new RegExp(`^(고침 \\| ${key} \\| 번역|번역 \\| ${key}) \\|`).test(l)));
      end = lines.findIndex((l, i) => i > at && /^\[.+\]$/.test(l));
      while (!lines[end - 1]!.trim()) end--;
      lines.splice(end, 0, `번역 | ${key} | ${text}`);
      n++;
    }
  }
  writeFileSync(file, lines.join('\n'));
  console.log(`줄 ${n}, 예문 ${m}`);
}

// ── 넣기 ──────────────────────────────────────────────
/** 정한 답을 판단.txt에. 단어의 ID: 이미 있는 뜻이면 그 ID, 없으면 그 단어의 다음 번호 */
function apply(repo: string, lessons: string[]): void {
  const file = path.join(repo, 'textbook/판단.txt');
  const lines = readFileSync(file, 'utf8').normalize('NFC').split('\n');
  const reg = JSON.parse(readFileSync(path.join(repo, 'textbook/등록부.json'), 'utf8')).items as Record<string, Row>;
  const range = (name: string): [number, number] => {
    const from = lines.indexOf(`[${name}]`);
    if (from < 0) throw new Error(`[${name}] 없음`);
    let to = lines.findIndex((l, i) => i > from && /^\[.+\]$/.test(l));
    if (to < 0) to = lines.length;
    while (to > from + 1 && !lines[to - 1]!.trim()) to--;
    return [from, to];
  };
  const rowsOf = (name: string) => lines.slice(...range(name)).slice(1).filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('|').map((x) => x.trim()));
  const add = (name: string, rows: string[]) => { if (rows.length) lines.splice(range(name)[1], 0, ...rows); };
  const lemma = (id: string) => id.replace(/:[a-z]\d+$/, '');
  /** 단어마다 [단어]에 있는 ID의 차례. 첫째가 기본이다 */
  const listed = new Map<string, string[]>();
  for (const [id] of rowsOf('단어')) listed.set(lemma(id!), [...(listed.get(lemma(id!)) ?? []), id!]);
  const taken = new Set([...Object.keys(reg).map((k) => k.replace(/^zh:/, '')), ...[...listed.values()].flat(), ...rowsOf('문형').map((r) => r[0]!)]);
  const next = (word: string) => { let n = 1; while (taken.has(`${word}:t${n}`)) n++; const id = `${word}:t${n}`; taken.add(id); return id; };
  const row = (id: string, x: Row) => [id, x.read ?? '', x.ko ?? '', x.pos ?? '', x.kind === 'expr' ? '표현' : x.note ? '단어' : '', x.note ?? ''].join(' | ').replace(/(\s*\|\s*)+$/, '');
  const words: string[] = [];
  const list = (id: string, x: Row) => {
    const have = listed.get(lemma(id)) ?? [];
    if (have.includes(id)) return;
    listed.set(lemma(id), [...have, id]);
    taken.add(id);
    words.push(id.includes(':o') ? id : row(id, x));
  };
  /** 앞 과와 내장 대화에서 나온 뜻 */
  const known = (word: string): (Row & { id: string; ko: string })[] => [
    ...Object.entries(reg).filter(([k]) => new RegExp(`^zh:${word}:t\\d+$`).test(k)).map(([k, v]) => ({ ...v, id: k.slice(3), ko: String(v.ko ?? '') })),
    ...builtinPacks.flatMap((p) => p.items).filter((i) => new RegExp(`^zh:${word}:o\\d+$`).test(i.id)).map((i) => ({ id: i.id.slice(3), ko: i.ko })),
  ];
  /** 이번에 새로 만든 뜻: 단어와 뜻풀이마다 하나 */
  const born = new Map<string, string>();
  for (const lesson of lessons) {
    const q = load(lesson);
    const { dialogues, examples, errors } = readAnswer(q, path.join(dir, 'out/c', `${lesson}.txt`));
    if (errors.length) throw new Error(`${lesson}: ${errors.join('\n')}`);
    const names: string[] = [];
    const frames: string[] = [];
    const hasFrame = (id: string) => [...rowsOf('문형').map((r) => r[0]), ...frames.map((f) => f.split(' | ')[0])].includes(id);
    for (const d of q.dialogues) {
      const y = dialogues.get(d.id)!;
      const out = [`[${d.id}]`, ...y.pieces.map((p) => `조각 | ${p.from}-${p.to} | ${p.title} | ${p.titleKo}`), ...y.people.map((p) => `사람 | ${p.name} | ${p.ko} | ${p.lines.join(' ')} | ${p.sure === '짐작' && !p.why.startsWith('짐작') ? '짐작: ' : ''}${p.why}`)];
      // 도구가 정한 뜻풀이를 고친 것: ID는 그대로
      for (const word of uniq([...y.words.keys(), ...y.reads.keys()])) { const f = d.fixed.find((z: Row) => z.word === word); if (f) list(f.id, { ...f, ko: y.words.get(word)?.ko ?? f.ko, read: y.reads.get(word)?.read ?? f.read }); }
      for (const k of d.asks.filter((z: Row) => !z.name)) {
        const idAt = new Map<number, string>();
        const made: Row[] = [];
        // 도구가 이번에 처음 지은 ID는 아직 없는 것이다. 나간 적이 있거나 앱에 있는 것만
        const now: string | null = k.now && (k.now.includes(':o') || reg[`zh:${k.now}`]) ? k.now : null;
        for (const n of linesOf(k, y).filter((m) => y.senses.has(`${k.word} ${m}`))) {
          const v = y.senses.get(`${k.word} ${n}`)!;
          const cand: Row | undefined = v.startsWith('+') ? undefined : k.cands.find((z: Row) => z.key === v);
          const [ko, pos] = v.startsWith('+') ? v.slice(1).split('|') : [cand!.ko];
          const key = `${k.word}|${ko}`;
          let id: string | undefined = cand?.ids.find((x: string) => /:[ot]\d+$/.test(x)) ?? born.get(key);
          if (!id) {
            born.set(key, (id = next(k.word)));
            made.push({ id, ...(cand ?? { read: k.read, ko, pos, kind: 'word' }), ...(y.reads.has(k.word) && { read: y.reads.get(k.word)!.read }) });
          }
          idAt.set(n, id);
        }
        if (!idAt.size) continue;
        const ids = uniq(idAt.values());
        // 도구가 스스로 같은 뜻으로 정했고 다른 뜻이 없으면 적을 것이 없다
        const plain = now && ids.length === 1 && ids[0] === now;
        if (!plain) for (const id of uniq([...(now && !listed.has(k.word) ? [now] : []), ...ids])) list(id, made.find((m) => m.id === id) ?? reg[`zh:${id}`] ?? k.cands.find((z: Row) => z.ids.includes(id)) ?? {});
        const first = listed.get(k.word)?.[0] ?? now;
        // 한 줄의 둘이 같은 뜻이면 줄 번호로 한 번, 다르면 2.1과 2.2로
        for (const n of uniq([...idAt.keys()].map(Math.floor))) {
          const at = [...idAt].filter(([m]) => Math.floor(m) === n);
          const split = uniq(at.map(([, id]) => id)).length > 1;
          for (const [m, id] of split ? at : at.slice(0, 1)) if (id !== first || k.twice) out.push(`뜻 | ${split && m === n ? `${n}.1` : m} | ${id}`);
        }
      }
      for (const x of y.born) {
        // 앞에서 배운 뜻이면 그 단어다
        const met = known(x.word).find((z) => sameMeaning(z.ko, x.ko));
        if (met) {
          const first = listed.get(x.word)?.[0];
          if (first && first !== met.id) { list(met.id, met); out.push(...x.lines.map((n: number) => `뜻 | ${n} | ${met.id}`)); }
          continue;
        }
        const key = `${x.word}|${x.ko}`;
        const id = born.get(key) ?? next(x.word);
        born.set(key, id);
        list(id, { read: x.read, ko: x.ko, pos: x.pos, kind: 'word' });
        if (listed.get(x.word)![0] !== id) out.push(...x.lines.map((n: number) => `뜻 | ${n} | ${id}`));
      }
      for (const [k, v] of y.fixes) out.push(...v.parts.map(([o, n]: string[]) => `고침 | ${k.replace(' ', ' | ')} | ${o} | ${n}`));
      for (const [n, v] of y.seg) out.push(`나눔 | ${n} | ${v}`);
      for (const [k, v] of y.appFrames) if (v === '맞음' && !hasFrame(k.split(' ')[1]!)) frames.push(`${k.split(' ')[1]} | | | ${lesson}`);
      for (const [k, v] of y.appFrames) if (v === '아님' && hasFrame(k.split(' ')[1]!)) out.push(`문형 아님 | ${k.replace(' ', ' | ')}`);
      const point = (v: Row) => `${lesson}-${v.grammar}`;
      const allFrames = () => [...rowsOf('문형'), ...frames.map((f) => f.split('|').map((x) => x.trim()))];
      for (const v of y.frames.values()) if (!allFrames().some((r) => lemma(r[0]!) === v.lemma && r[3] === point(v))) frames.push(`${next(v.lemma)} | ${v.read} | ${v.ko} | ${point(v)}`);
      // 같은 글자의 문형이 여럿이면(…的…) 도구는 첫째로 본다. 둘째를 쓰는 줄만 '뜻'으로 적는다
      const twins = (l: string) => allFrames().map((r) => r[0]!).filter((id) => lemma(id) === l);
      const chosen = new Map<string, string>();
      for (const v of y.frames.values()) if (twins(v.lemma).length > 1) for (const n of v.lines) chosen.set(`${n} ${v.lemma}`, allFrames().find((r) => lemma(r[0]!) === v.lemma && r[3] === point(v))![0]!);
      const no = [...y.notFrames].map((k) => k.split(' ') as [string, string]);
      for (const [n, id] of no) {
        const all = twins(lemma(id));
        if (all.length < 2) { out.push(`문형 아님 | ${n} | ${id}`); continue; }
        const left = all.filter((x) => !no.some(([m, y2]) => m === n && y2 === x));
        if (!left.length) { const line = `문형 아님 | ${n} | ${all[0]}`; if (!out.includes(line)) out.push(line); }
        else if (!chosen.has(`${n} ${lemma(id)}`)) chosen.set(`${n} ${lemma(id)}`, left[0]!);
      }
      for (const [k, id] of chosen) if (id !== twins(lemma(id))[0]) out.push(`뜻 | ${k.split(' ')[0]} | ${id}`);
      for (const [k, v] of y.names) if (![...rowsOf('이름').map((r) => r[0]), ...names.map((z) => z.split(' | ')[0])].includes(k)) names.push(`${k} | ${v.read} | ${v.ko}`);
      lines.splice(lines.indexOf('[단어]'), 0, ...out, '');
    }
    add('이름', names);
    add('문형', frames);
    const ex = (k: string) => q.examples.find((z: Row) => short(z.id, lesson) === k)!;
    add('예문 번역', [...examples].filter(([, v]) => v.kind === '번역').map(([k, v]) => `${ex(k).id} | ${ex(k).raw} | ${v.now}`));
    add('쓰지 않는 예문', [...examples].filter(([, v]) => v.kind === '안 씀').map(([k, v]) => `${ex(k).id} | ${v.why ?? ''}`));
  }
  add('단어', words);
  writeFileSync(file, lines.join('\n'));
  console.log(`단어 ${words.length}줄`);
}

/** 이름이면 out/<이름>/, `기준=<폴더>`이면 그 폴더의 답 */
const answerFile = (run: string, lesson: string) => path.join(run.startsWith('기준=') ? run.slice(3) : path.join(dir, 'out', run), `${lesson}.txt`);
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}% (${n}/${of})` : '-');

if (mode === '틀') {
  const lessons = readdirSync(path.join(dir, 'in')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  for (const l of lessons) writeFileSync(path.join(dir, 'in', `${l}.txt`), render(load(l)));
  writeFileSync(path.join(dir, 'BRIEF.md'), BRIEF.replaceAll('DIR', path.resolve(dir)).replaceAll('VOCA', path.resolve(import.meta.dirname, '..')));
  console.log(lessons.join(' '));
} else if (mode === '검사') {
  const [run, lesson] = rest;
  const file = answerFile(run!, lesson!);
  if (!existsSync(file)) { console.log(`${file} 없음`); process.exit(1); }
  const { errors } = readAnswer(load(lesson!), file);
  console.log(errors.length ? errors.join('\n') : '통과');
  process.exit(errors.length ? 1 : 0);
} else if (mode === '합침') {
  const [lesson, r1, r2] = rest as [string, string, string];
  const q = load(lesson);
  const [a, b] = [r1, r2].map((r) => readAnswer(q, answerFile(r, lesson))) as [Read, Read];
  for (const x of [a, b]) if (x.errors.length) { console.log(x.errors.join('\n')); process.exit(1); }
  mkdirSync(path.join(dir, 'out/c'), { recursive: true });
  const file = path.join(dir, 'out/c', `${lesson}.txt`);
  if (existsSync(file)) { console.log(`${file}이 이미 있음`); process.exit(1); }
  writeFileSync(file, merge(q, a, b, [r1, r2]));
} else if (mode === '읽기') {
  readings(rest[0]!);
} else if (mode === '말투') {
  tone(dir, rest[0]!);
} else if (mode === '넣기') {
  apply(rest[0]!, rest[1]!.split(','));
} else if (mode === '견줌') {
  const [lesson, ...runs] = rest;
  const q = load(lesson!);
  const got = runs.map((r) => ({ r: r.startsWith('기준=') ? '기준' : r, ...readAnswer(q, answerFile(r, lesson!)) }));
  for (const g of got) if (g.errors.length) { console.log(`${g.r}: ${g.errors.join('\n')}`); process.exit(1); }
  const [a, b, mine] = got;
  const total = new Map<string, number[]>();
  for (const d of q.dialogues) {
    const [x, y, m] = [a!, b!, mine].map((g) => g?.dialogues.get(d.id)) as [Answer, Answer, Answer | undefined];
    console.log(`\n[${d.id}]`);
    for (const g of got) for (const p of g.dialogues.get(d.id)!.pieces) console.log(`  제목 ${g.r}: ${p.from}-${p.to} ${p.title} / ${p.titleKo}`);
    for (const g of got) for (const p of g.dialogues.get(d.id)!.people) console.log(`  사람 ${g.r}: ${p.name} | ${p.ko} | ${p.lines.join(' ')} | ${p.sure} | ${p.why}`);
    const ps = points(d, x, y);
    const base = m ? [points(d, x, m), points(d, y, m)] : null;
    const key = (p: Point) => `${p.kind} ${p.at}`;
    for (const p of ps) {
      const t = total.get(p.kind) ?? [0, 0, 0, 0, 0];
      t[0]!++;
      if (p.same) t[1]!++;
      total.set(p.kind, t);
      const line = d.lines.find((l: Row) => l.no === p.line);
      if (!p.same) console.log(`  갈림 ${p.kind} ${p.at}: ${p.a}  <>  ${p.b}${line ? `   「${line.text} / ${line.ko}」` : ''}`);
    }
    if (base) {
      const [mx, my] = base.map((list) => new Map(list.map((p) => [key(p), p]))) as [Map<string, Point>, Map<string, Point>];
      const same = new Map(ps.map((p) => [key(p), p.same]));
      for (const k of uniq([...mx.keys(), ...my.keys()])) {
        const kind = (mx.get(k) ?? my.get(k))!.kind;
        const t = total.get(kind) ?? [0, 0, 0, 0, 0];
        if (mx.get(k)?.same) t[2]!++;
        if (my.get(k)?.same) t[3]!++;
        const p = mx.get(k) ?? my.get(k)!;
        // 둘이 같은데 기준과 다른 것: 견주기로는 드러나지 않는다
        if (same.get(k) !== false && !mx.get(k)?.same && !my.get(k)?.same) { t[4]!++; console.log(`  둘 다 기준과 다름 ${k}: ${p.a} / 기준 ${p.b}`); }
        total.set(kind, t);
      }
    }
  }
  console.log('\n[예문]');
  const ex = (g: (typeof got)[number]) => g.examples;
  const flagged = uniq([...ex(a!).keys(), ...ex(b!).keys()]).sort();
  for (const k of flagged) {
    const e = q.examples.find((z: Row) => short(z.id, lesson!) === k);
    console.log(`  ${k} ${e.zh} / ${e.ko}\n${got.map((g) => (g.examples.get(k) ? `      ${g.r}: ${g.examples.get(k)!.kind} ${g.examples.get(k)!.now} (${g.examples.get(k)!.why})` : `      ${g.r}: 그대로`)).join('\n')}`);
  }
  console.log(`\n종류 | 자리 | 둘이 같음${mine ? ' | 첫째 = 기준 | 둘째 = 기준 | 둘 다 기준과 다름(드러나지 않음)' : ''}`);
  for (const [k, t] of total) console.log(`${k} | ${t[0]} | ${pct(t[1]!, t[0]!)}${mine ? ` | ${pct(t[2]!, t[0]!)} | ${pct(t[3]!, t[0]!)} | ${t[4]}` : ''}`);
  console.log(`예문 ${q.examples.length} 가운데 표시한 것 ${flagged.length}, 둘 다 표시 ${flagged.filter((k) => ex(a!).has(k) && ex(b!).has(k)).length}`);
} else {
  console.error('node tools/dialogues.ts 틀|검사|견줌 <폴더> …');
  process.exit(1);
}
