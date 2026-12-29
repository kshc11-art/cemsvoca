// 교재 대화의 판단을 모델 둘이 따로 채우고, 스크립트가 보고 견준다. 교재의 글은 비공개 폴더와 임시 폴더에만 둔다.
//   1. node tools/textbook.ts <비공개 저장소> --물음=<폴더>/in --과=<과,과>     물음(json)
//   2. node tools/dialogues.ts 틀 <폴더>                                    모델이 읽을 BRIEF.md와 in/<과>.txt
//   3. 모델이 out/<이름>/<과>.txt를 쓰고 스스로 검사: node tools/dialogues.ts 검사 <폴더> <이름> <과>
//   4. node tools/dialogues.ts 견줌 <폴더> <과> <이름> <이름> [기준=<폴더>]           같은 것은 세기만, 갈린 것은 보임
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sameMeaning } from '../src/engine/decks.ts';

type Row = Record<string, any>;
const [mode, dir = '', ...rest] = process.argv.slice(2).map((a) => a.normalize('NFC'));
const load = (lesson: string): Row => JSON.parse(readFileSync(path.join(dir, 'in', `${lesson}.json`), 'utf8'));
const uniq = <T>(list: Iterable<T>): T[] => [...new Set(list)];
const short = (id: string, lesson: string) => id.replace(`${lesson}-`, '');

const BRIEF = `# Fill in the judgements for textbook dialogues (Chinese of Taiwan, for a Korean beginner)

Folder: DIR . For each LESSON given to you read \`in/LESSON.txt\` and write \`out/RUN/LESSON.txt\` (RUN is given to you). When a file is written run
\`cd VOCA && node tools/dialogues.ts 검사 DIR RUN LESSON\` and fix every line it reports until it says \`통과\`. Judge in your own head: no scripts that decide, no web, do not read other folders in out/. Write only your own files. The text is private: never copy it anywhere else.

The learner hears the dialogue, taps words for their meaning, then plays one role: sees the Korean of a line and must say the Chinese. So: the meaning must fit THAT line, and the Korean must be natural spoken Korean that leads to exactly this Chinese. Chinese is Taiwan usage. All Korean you write is short and natural.

## The answer file
Fields are separated by \` | \`. One section per dialogue, headed by its ID in brackets as in the input, then \`[예문]\`. Kinds of lines:

조각 | 1-7 | title | Korean title
  The whole dialogue in one piece if it has 12 lines or fewer. More than 12: cut where the scene or topic turns, each piece 4 to 12 lines, one line per piece. The title is a phrase of 2 to 7 characters copied from the lines of that piece. The Korean title says the situation in 4 to 12 characters (음료 사기, 공항 가는 버스표 사기).
사람 | name | Korean description | 1 3 5 | 확실 or 짐작 | evidence
  Every line belongs to exactly one person. Decide from the talk: who is addressed by name, who answers whom, 妳 = a woman is addressed. Kin words in the Korean show the sex of the person whose relative it is: 제 형 is said by a man; "언니예요?" is asked of a woman, whoever asks (so it is right from a man too). Name: the short name used in talk (志明, not 王志明; a Japanese by the name the others call him). A name is proved if the person says it or is called by it, or if it stands in the people list with THIS dialogue's word list (D1의 단어표) and there are as many such names as persons without a name; sex and origin then show who is who. If that leaves a choice, take the likelier one with 짐작. Without such evidence the role as a Chinese word (店員, 客人, 朋友, 同學, 老師): never guess a name from earlier lessons. Lines usually alternate, but not always: two sentences by one person can follow each other. 짐작 if a line could also belong to another person. Description like: 수진, 대만에 놀러 온 한국 사람 / 점원 / 친구. Evidence short, in Korean, with line numbers. Order: the two main speakers first.
뜻 | word | 1 3 | b
  One or more lines for every word under '뜻 물음', so that each of its line numbers is answered exactly once. Take the letter whose meaning the word has in that line. If two letters say the same, take the EARLIER letter. '배운 뜻' is what the textbook teaches there: a strong hint, but the line decides. Only if no letter fits, or the fitting letter only names the grammar (수식 관계 표지, 문장 끝 조사, …을 나타내는 보어): \`+ new meaning\` instead of the letter: what it does in Korean, a short dictionary-like Korean gloss (~한 지, …여, 조금 넘게), and after another \` | \` the part of speech (N, V, Vs, Vaux, Adv, Conj, Prep, M, Num, Ptc, Det).
이름 | word | pinyin | Korean
  For every word marked 이름: Korean spelling of the Taiwanese reading by the usual rules (志明 zhìmíng 즈밍, 西安 xī'ān 시안), of a Japanese name the Japanese reading.
단어 고침 | word | new meaning | reason
  Only if a meaning in the list '도구가 정한 새 단어' is wrong or misleading in its line, or only names the grammar (일반 양사, 문장 끝 조사): then write what it does for a Korean (개, 명(세는 말)).
고침 | 4 | 번역 | old words | new words | reason
  Correct the Korean of a line where it is wrong, unnatural in speech, or would lead a learner to another Chinese sentence (아침에 같이 아침 먹어요 → 아침에 같이 밥 먹어요; 60대만달러 → 60원; 그쪽은 어때요? for 你呢 → 그쪽은요?). Old words are copied exactly from the line and as few as possible. Keep who speaks how politely (해요 stays 해요), keep a question a question, and add nothing (no …대요, no …겠대). Do not polish what is fine: usually 0 to 3 per dialogue. Same with 병음 (pinyin contradicts the characters) and 글 (a clear misprint): rare.
나눔 | 3 | 我 要 一 杯 茶 | reason
  Only if the word borders shown for a line are wrong. All words of the line, without punctuation.
문형 | 太…了 | tài … le | 너무 …하다 | G04 | 3 5
  For each grammar point that really occurs in the lines of this dialogue and has fixed characters: the frame, with … for what changes (a leading … only if something always stands before it); no punctuation; fixed characters as in the lines; pinyin with the same … (tài … le); what it means as a frame, short; the grammar point; the lines. A point without fixed characters (word order) or that does not occur: no line. Do not repeat a frame from '이미 쓰는 문형'.
문형 아님 | 2 | 去…:t1 | reason
  Only if a frame shown under a line does not have its listed meaning there (去…:t1 is '…하러 가다', so not in 去哪裡, 去台北). If one frame is shown twice (…的…:t1 · …的…:t2) keep the one whose listed meaning fits and write 문형 아님 for the other.
앱 문형 | 2 | 我要…:o1 | 맞음 or 아님
  For every frame shown under '앱의 문형?': does the line use it in exactly that meaning?

[예문]
G01-E03 | 번역 | full corrected Korean | reason
G02-E05 | 안 씀 | reason
  The examples become exercises: the learner sees the Korean alone and says the Chinese. Read all of them, write a line only for the bad ones: wrong or unnatural Korean, Korean that leads to other Chinese (translate again), or a sentence nobody would say alone (안 씀). 해요 style, the same kind of sentence, nothing added. Two words with a slash (형/오빠, 누나/언니) cannot be said: take 형 and 누나. Usually 2 to 8 per lesson.
끝

When all files pass, answer with one line per LESSON: number of lines you guessed (짐작), corrections, new meanings (+), and the one or two decisions you were least sure of. No other report.
`;

// ── 물음을 글로 ────────────────────────────────────────
function render(q: Row): string {
  const out: string[] = [`# ${q.lesson}`, '', '## 사람 (교재의 단어표. 과 = 처음 나온 과)'];
  for (const p of q.people) out.push(`${p.name} ${p.read} ${p.ko} (${p.lesson % 100}과${p.dialogue ? `, ${p.dialogue.split('-').at(-1)}의 단어표` : ''})`);
  if (q.spoke.length) out.push(`앞 과에서 말한 사람: ${uniq(q.spoke.map((s: Row) => `${s.name} ${s.roleKo.split(',')[0]}`)).join(' / ')}`);
  out.push('', '## 문법 항목');
  for (const g of q.grammar) out.push(`${short(g.id, q.lesson)} ${g.zh} | ${g.ko} | ${g.form ?? ''} | ${g.use ?? ''}`);
  out.push('', `## 이미 쓰는 문형`, q.patterns.map((p: Row) => `${p.lemma} ${p.ko}`).join(' / '));
  for (const d of q.dialogues) {
    out.push('', `[${d.id}]`);
    for (const l of d.lines) {
      out.push(`${l.no}  ${l.text}`, `    ${l.words.map(([w, r]: string[]) => (r ? `${w}/${r}` : w)).join('  ')}`, `    ${l.ko}`);
      if (l.patterns.length) out.push(`    문형: ${uniq(l.patterns).join(' · ')}`);
      if (l.offered.length) out.push(`    앱의 문형?: ${l.offered.map((o: Row) => `${o.id} ${o.ko}`).join(' · ')}`);
    }
    out.push('', '뜻 물음');
    for (const a of d.asks.filter((x: Row) => !x.name)) out.push(`${a.word} ${a.read} | 줄 ${a.lines.join(' ')} | ${a.cands.map((c: Row) => `${c.key}) ${c.ko}`).join('  ') || '후보 없음'}${a.told ? ` | 배운 뜻: ${a.told.join('; ')}` : ''}`);
    const names = d.asks.filter((x: Row) => x.name);
    if (names.length) out.push('', '이름', ...names.map((a: Row) => `${a.word} ${a.read} | 줄 ${a.lines.join(' ')}${a.hint ? ` | 단어표: ${a.hint}` : ''}`));
    out.push('', '도구가 정한 새 단어 (틀린 것만 고침)', d.fixed.map((f: Row) => `${f.word} ${f.read} ${f.ko} (${f.lines.join(' ')})`).join(' / '));
  }
  out.push('', '[예문]', ...q.examples.map((e: Row) => `${short(e.id, q.lesson)} ${e.zh} | ${e.ko}`), '');
  return out.join('\n');
}

// ── 답 읽기와 검사 ──────────────────────────────────────
type Answer = {
  pieces: Row[]; people: Row[]; senses: Map<string, string>; names: Map<string, Row>; words: Map<string, Row>; fixes: Map<string, Row>;
  seg: Map<number, string>; frames: Map<string, Row>; notFrames: Set<string>; appFrames: Map<string, string>;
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
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const err = (m: string) => errors.push(`${i + 1}줄: ${m}: ${line.slice(0, 90)}`);
    if (line === '끝') { ended = true; return; }
    const head = /^\[(.+)\]$/.exec(line)?.[1];
    if (head) {
      inExamples = head === '예문';
      d = q.dialogues.find((x: Row) => x.id === head) ?? null;
      if (!inExamples && !d) err('모르는 대화');
      if (d) dialogues.set(head, (a = { pieces: [], people: [], senses: new Map(), names: new Map(), words: new Map(), fixes: new Map(), seg: new Map(), frames: new Map(), notFrames: new Set(), appFrames: new Map() }));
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
    const L = (n: number) => d!.lines.find((l: Row) => l.no === n);
    const known = (list: number[]) => { if (!list.length || list.some((n) => !L(n))) err('없는 줄 번호'); };
    switch (c[0]) {
      case '조각': { const ns = nums(c[1] ?? ''); known(ns); if (!ns.some((n) => L(n)?.text.includes(c[2]!))) err('제목이 그 줄들에 없는 말'); if (!hangul(c[3] ?? '')) err('한국어 제목'); a.pieces.push({ from: ns[0], to: ns.at(-1), title: c[2], titleKo: c[3] }); break; }
      case '사람': { const ns = nums(c[3] ?? ''); known(ns); if (!hangul(c[2] ?? '')) err('한국어 설명'); if (!['확실', '짐작'].includes(c[4] ?? '')) err('확실 또는 짐작'); if (!c[5]) err('근거'); a.people.push({ name: c[1], ko: c[2], lines: ns, sure: c[4], why: c[5] }); break; }
      case '뜻': {
        const ask = d.asks.find((x: Row) => x.word === c[1] && !x.name);
        if (!ask) return err('묻지 않은 단어');
        const pick = c[3] ?? '';
        if (pick.startsWith('+')) { if (!hangul(pick.slice(1))) err('새 뜻은 한국어'); if (!POS.includes(c[4] ?? '')) err('품사'); } else if (!ask.cands.some((x: Row) => x.key === pick)) err('후보에 없는 글자');
        for (const n of nums(c[2] ?? '')) { if (!ask.lines.includes(n)) err(`물은 줄이 아님 ${n}`); if (a.senses.has(`${c[1]} ${n}`)) err(`줄 ${n}을 두 번 답함`); a.senses.set(`${c[1]} ${n}`, pick.startsWith('+') ? `+${pick.slice(1).trim()}${c[4] ? `|${c[4]}` : ''}` : pick); }
        break;
      }
      case '이름': if (!d.asks.some((x: Row) => x.word === c[1] && x.name)) return err('묻지 않은 이름'); if (!TONED.test(c[2] ?? '')) err('병음'); if (!hangul(c[3] ?? '')) err('한국어'); a.names.set(c[1]!, { read: c[2], ko: c[3] }); break;
      case '단어 고침': if (!d.fixed.some((x: Row) => x.word === c[1])) return err('목록에 없는 단어'); if (!hangul(c[2] ?? '')) err('한국어'); a.words.set(c[1]!, { ko: c[2], why: c[3] }); break;
      case '고침': { const l = L(Number(c[1])); if (!l) return err('없는 줄'); const old = { 번역: l.ko, 병음: l.pinyin ?? '', 글: l.text }[c[2] as '글']; if (old === undefined) return err('번역, 병음, 글'); if (!c[3] || !old.includes(c[3])) err('원래 말이 그 줄에 없음'); if (!c[4]) err('고친 말'); a.fixes.set(`${c[1]} ${c[2]}`, { old, now: old.replace(c[3]!, c[4] ?? ''), part: [c[3], c[4]], why: c[5] }); break; }
      case '나눔': { const l = L(Number(c[1])); if (!l) return err('없는 줄'); if ((c[2] ?? '').replace(/\s/g, '') !== l.words.map((w: string[]) => w[0]).join('')) err('글자가 줄과 다름'); a.seg.set(Number(c[1]), c[2]!.split(/\s+/).join(' ')); break; }
      case '문형': {
        const parts = (c[1] ?? '').split('…').map((x) => x.trim()).filter(Boolean);
        if (!parts.length || !(c[1] ?? '').includes('…') || /[，。？！、]/.test(c[1]!)) err('문형은 고정 글자와 …');
        if (!q.grammar.some((g: Row) => short(g.id, q.lesson) === c[4])) err('문법 항목의 번호');
        if (q.patterns.some((p: Row) => p.lemma === c[1])) err('이미 쓰는 문형');
        if (!hangul(c[3] ?? '')) err('한국어');
        // 병음에도 …이 같은 자리에: 앱이 문형의 병음을 그대로 보인다
        if (!TONED.test(c[2] ?? '') || (c[2] ?? '').split('…').map((x) => (x.trim() ? 'x' : '')).join('…') !== c[1]!.split('…').map((x) => (x.trim() ? 'x' : '')).join('…')) err('문형의 병음은 문형과 같은 자리에 …');
        const ns = nums(c[5] ?? ''); known(ns);
        for (const n of ns) { let at = 0; for (const p of parts) { const k = (L(n)?.text ?? '').indexOf(p, at); if (k < 0) { err(`${n}번 줄에 고정 글자가 없음`); break; } at = k + p.length; } }
        a.frames.set(c[1]!, { read: c[2], ko: c[3], grammar: c[4], lines: ns }); break;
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
    for (const p of y.pieces) { const n = p.to - p.from + 1; if (n < 4 || n > 12) say(`조각 ${p.from}-${p.to}은 ${n}줄(4~12줄)`); }
    const spoken = y.people.flatMap((p) => p.lines as number[]).sort((m, n) => m - n);
    if (spoken.join() !== all.join()) say(`말하는 사람: 없거나 둘인 줄 ${all.filter((n: number) => spoken.filter((m) => m === n).length !== 1).join(' ')}`);
    for (const k of x.asks.filter((z: Row) => !z.name)) { const left = k.lines.filter((n: number) => !y.senses.has(`${k.word} ${n}`)); if (left.length) say(`뜻 ${k.word} 줄 ${left.join(' ')} 답 없음`); }
    for (const k of x.asks.filter((z: Row) => z.name)) if (!y.names.has(k.word)) say(`이름 ${k.word} 답 없음`);
    for (const l of x.lines) for (const o of l.offered) if (!y.appFrames.has(`${l.no} ${o.id}`)) say(`앱 문형 ${l.no} ${o.id} 답 없음`);
  }
  if (!ended) errors.push("마지막 줄 '끝' 없음");
  return { dialogues, examples, errors };
}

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
  // 줄마다: 이름이 같거나, 이름이 달라도 줄을 같은 사람들로 나눴는가
  const group = (z: Answer, n: number) => (who(z, n).lines as number[]).join(' ');
  for (const l of d.lines) put('말하는 사람', `${l.no}`, who(a, l.no).name, who(b, l.no).name, group(a, l.no) === group(b, l.no), l.no, [who(a, l.no), who(b, l.no)].some((p) => p.sure === '짐작') ? '짐작' : undefined);
  for (const p of a.people) { const y = b.people.find((z) => z.lines.join() === p.lines.join()); if (y) put('사람의 이름', p.lines.join(' '), p.name, y.name, p.name === y.name); }
  const gloss = (word: string, v: string | undefined) => (!v ? '-' : v.startsWith('+') ? v : `${v}) ${d.asks.find((x: Row) => x.word === word).cands.find((c: Row) => c.key === v)?.ko}`);
  for (const k of a.senses.keys()) { const [w, n] = k.split(' '); put('뜻', k, gloss(w!, a.senses.get(k)), gloss(w!, b.senses.get(k)), alike(a.senses.get(k), b.senses.get(k)), Number(n)); }
  for (const [w, x] of a.names) put('이름', w, `${x.read} ${x.ko}`, `${b.names.get(w)?.read} ${b.names.get(w)?.ko}`, x.ko === b.names.get(w)?.ko && x.read === b.names.get(w)?.read);
  const two = <V>(kind: string, x: Map<string, V>, y: Map<string, V>, show: (v: V) => string, same: (m: V, n: V) => boolean, lineOf?: (k: string) => number) => {
    for (const k of uniq([...x.keys(), ...y.keys()])) { const [m, n] = [x.get(k), y.get(k)]; put(kind, k, m ? show(m) : '-', n ? show(n) : '-', !!m && !!n && same(m, n), lineOf?.(k)); }
  };
  two('단어 고침', a.words, b.words, (v) => `${v.ko} (${v.why})`, (m, n) => sameMeaning(m.ko, n.ko));
  two('고침', a.fixes, b.fixes, (v) => `${v.part[0]} → ${v.part[1]} (${v.why})`, (m, n) => m.now === n.now, (k) => Number(k.split(' ')[0]));
  two('나눔', new Map([...a.seg].map(([k, v]) => [String(k), v])), new Map([...b.seg].map(([k, v]) => [String(k), v])), (v) => v, (m, n) => m === n, Number);
  two('문형', a.frames, b.frames, (v) => `${v.read} ${v.ko} ${v.grammar} 줄 ${v.lines.join(' ')}`, (m, n) => m.grammar === n.grammar);
  const set = (s: Set<string>) => new Map([...s].map((k) => [k, k]));
  two('문형 아님', set(a.notFrames), set(b.notFrames), () => '아님', () => true, (k) => Number(k.split(' ')[0]));
  two('앱 문형', a.appFrames, b.appFrames, (v) => v, (m, n) => m === n, (k) => Number(k.split(' ')[0]));
  return out;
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
