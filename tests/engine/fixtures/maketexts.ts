// 실제 0.4.0 / 0.5.0의 엔진으로 만든 기록: 붙여 넣은 글이 항목의 사본을 들고 있는 모습. 글과 자료실의 행은 모두 지어낸 것이다.
// 쓰는 법: (그 판의 폴더에서) node ../maketexts.ts <판> <나갈 파일>
import { writeFileSync } from 'node:fs';
const H = await import(`${process.cwd()}/tests/engine/helpers.ts`);
const E = await import(`${process.cwd()}/src/engine/index.ts`);
const [version, out] = process.argv.slice(2);
const DAY = 24000;
const who = ['baker', 'sailor', 'teacher', 'farmer', 'painter', 'driver'];
const story = (n: number) => `When the old ${who[n % 6]} of story ${n} came back to the harbour last spring, most of the neighbours believed that he would leave again within a month, because nobody had stayed for long. He did not leave.

He repaired the roof, planted beans behind the shed, and learned the names of every child on the street. By autumn nobody remembered why they had doubted him.`;
const row = (lemma: string, ko: string, kind: 'word' | 'expr', ex: string[]): any => {
  const e: any = { id: `en:${lemma}:u${kind === 'word' ? 'w' : 'p'}1`, rev: 1, lang: 'en', kind, lemma, key: E.libKey('en', lemma), ko, attrs: {}, ex: ex.map((text) => ({ text })), tags: [], upload: 'u', n: 0, sense: 1 };
  return { ...e, tags: E.tagsOf(e) };
};
const LIB = [
  row('come back', '돌아오다', 'expr', ['They came back before the rain.', 'Nobody comes back from that road early.']),
  row('within a month', '한 달 안에', 'expr', ['The bridge was mended within a month.']),
  row('roof', '지붕', 'word', ['The roof kept the rain out all winter.', 'A bird sat on the roof.']),
  row('neighbour', '이웃', 'word', ['Our neighbour keeps three goats.', 'Every neighbour brought bread.']),
  row('doubt', '의심하다', 'word', ['Few people doubt the old map.']),
  // 어느 글에서도 누르지 않는 표현(밑줄만 그어진다)
  row('stay for long', '오래 머물다', 'expr', ['The fog never stays for long.']),
];
const DICT = [
  { key: 'harbour', ko: ['항구', '피난처'] }, { key: 'spring', ko: ['봄', '샘'] }, { key: 'bean', ko: ['콩'] }, { key: 'autumn', ko: ['가을'] }, { key: 'street', ko: ['거리'] }, { key: 'child', ko: ['아이'] },
];
const w = H.world([]);
w.s.settings.courses = ['en.reading'];
// 덱에서 배워 복습 중인 말(roof)
{
  const up = E.promote(LIB[2], '', DAY - 20);
  w.s.items.push(up.item);
  w.s.variants.push(...up.variants);
  w.s.cards.push({ itemId: LIB[2].id, dir: 'read', status: 'active', pinned: true, evidenceAt: [DAY - 20], srcRef: up.variants[0].id, s: 12, d: 5, dueDay: DAY + 30, lastDay: DAY - 3, reps: 3, lapses: 0, shown: {} });
}
const paste = (n: number, day: number) => {
  const plain = E.planText(story(n), `글 ${n}`, w.s, H.at(day, n)).packs[0];
  const pack = E.applyFound(plain, E.findInText(plain, w.s, LIB), w.s);
  w.s.packs.push(pack);
  return pack.id as string;
};
const ids = [0, 1, 2, 3, 4, 5, 6].map((n) => paste(n, DAY - 1));
/** 그 판의 lookup이 준 뜻 가운데 하나를 선택한다 */
const pick = (pack: any, line: number, word: string, want: (x: any) => boolean, rank = 0) => {
  const a = pack.lines[line].text.indexOf(word);
  const l = E.lookup(pack, line, a, w.s, LIB, DICT);
  const sense = [...l.senses, ...l.more].find(want);
  if (!sense) throw new Error(`뜻 없음: ${word} ${JSON.stringify([...l.senses, ...l.more].map((x: any) => [x.from, x.lemma, x.ko]))}`);
  return { type: 'pick', line, sense, rank };
};
const readIds: string[] = [];
const reader = (plan: (pack: any) => any[], upTo?: number) => (r: any) => (r.kind === 'read' && !r.again && readIds.push(r.pack.id), r.kind === 'chunk' ? { e: { type: 'next' }, secs: 20 } : { before: r.again ? [] : plan(r.pack), e: { type: 'read', activeMs: r.words * 500, ...(upTo && !r.again ? { upTo } : {}) }, secs: r.words * 0.6 });
// 1일: 글 0. 사전의 뜻, 직접 넣은 뜻, 자료실의 뜻(올라옴), 밑줄 친 표현을 누름(come back). within a month는 누르지 않는다
H.runDay(w, DAY, H.ace, { read: reader((p) => [
  pick(p, 0, 'harbour', (x) => x.ko === '항구'),
  { type: 'gloss', line: 2, r: [p.lines[2].text.indexOf('shed'), p.lines[2].text.indexOf('shed') + 4], lemma: 'shed', ko: '헛간' },
  pick(p, 0, 'neighbours', (x) => x.from === 'library'),
  pick(p, 0, 'came', (x) => x.lemma === 'come back'),
]) });
// 2일: 글 1을 첫 문단까지. 밑줄 친 within a month를 누름(글 0에서는 누르지 않은 그 표현)
H.runDay(w, DAY + 1, H.ace, { read: reader((p) => [pick(p, 0, 'spring', (x) => x.ko === '봄'), pick(p, 0, 'within', (x) => x.lemma === 'within a month')], 1) });
// 3일: 글 1을 끝까지
H.runDay(w, DAY + 2, H.ace, { read: reader((p) => [pick(p, 2, 'beans', (x) => x.ko === '콩')]) });
// 4일: 글 2. 다 읽고 한 줄을 제외한 뒤 글을 지운다(문장이 남는다)
H.runDay(w, DAY + 3, H.ace, { read: reader((p) => [pick(p, 3, 'autumn', (x) => x.ko === '가을'), pick(p, 2, 'street', (x) => x.ko === '거리')]) });
const gone = readIds.at(-1)!;
w.s.flags.push({ sentenceRef: `${gone}/L3`, at: H.at(DAY + 3, 900).ms, kind: 'odd', resolved: false });
H.save(w, E.removeText(w.s, gone, H.at(DAY + 3, 901)));
// 북마크와 메모: 사전에서 선택한 말 하나에
H.save(w, E.markItem(w.s, 'en:harbour:d1', { star: true, note: '지어낸 메모' }, H.at(DAY + 3, 902)));
// 5일: 다음 글을 첫 문단까지(나누어 읽는 글)
H.runDay(w, DAY + 4, H.ace, { read: reader((p) => [pick(p, 0, 'neighbours', (x) => x.lemma === 'neighbour')], 1) });
// 6일: 하루를 열고 복습을 마친 뒤 그 글을 이어 읽다가 멈춘다(선택 셋이 서 있다). 뒤의 두 글은 시작하지 않았다
let d = E.startDay(w.s, H.at(DAY + 5));
H.save(w, d.changes);
let t = 0;
for (let guard = 0; guard < 500; guard++) {
  const r = E.readOf(d);
  if (r) {
    for (const e of [pick(r.pack, 3, 'doubted', (x) => x.from === 'library'), pick(r.pack, 2, 'child', (x) => x.ko === '아이'), pick(r.pack, 0, 'came', (x) => x.lemma === 'come back')]) {
      d = E.dispatch(d, { ...e, at: d.seq }, H.at(DAY + 5, (t += 5)));
      H.save(w, d.changes);
    }
    break;
  }
  const step = E.stepOf(d);
  if (step.kind === 'done') throw new Error('읽기에 닿지 못함');
  const move = H.ace(step, d);
  d = E.dispatch(d, { ...move.e, at: d.seq }, H.at(DAY + 5, (t += move.secs)));
  H.save(w, d.changes);
}
console.log(ids, readIds, gone);
console.log(version, 'packs', w.s.packs.map((p: any) => [p.id, p.items.map((it: any) => `${it.id}${it.by ? '(' + it.by + ')' : ''}`).join(' '), (p.variants ?? []).length]));
console.log('items', w.s.items.map((it: any) => it.id), 'variants', w.s.variants.map((v: any) => v.id));
console.log('cards', w.s.cards.map((c: any) => [c.itemId, c.status, c.srcRef, c.reps]));
console.log('day', d.phase, Object.keys(d.packs), d.acts ?? d.looked.filter((k: string) => k.startsWith('picked') || k.startsWith('hung')), d.raised);
// 그 판의 엔진이 보이던 것: 자리마다의 뜻, 표현장, 다음 날 묻는 문장과 읽는 글. 옮긴 뒤에 같아야 한다
const meanings: Record<string, string> = {};
for (const p of w.s.packs) p.lines.forEach((l: any, i: number) => {
  for (const m of l.text.matchAll(/[A-Za-z]+/g)) {
    const k = E.lookup(p, i, m.index, w.s, LIB, DICT);
    const all = [...k.senses, ...k.more];
    if (all.length) meanings[`${p.id}/${i}:${m.index}`] = all.map((x: any) => `${x.lemma}=${x.ko}`).join('|');
  }
});
const sel = E.notebook(w.s, [], {}, 'recent', H.at(DAY + 6));
const notebook = sel.rows.map((r: any) => [r.item.id, r.item.ko, r.status, r.metDay, r.cards.map((c: any) => `${c.dir}:${c.status}`).join()]);
const nd = E.startDay(w.s, H.at(DAY + 6));
const next = { screens: nd.screens.map((sc: any) => [sc.dir, sc.sentence.ref, sc.targets.join()]), stages: nd.stages.map((st: any) => `${st.kind}:${st.pack}`), nextPack: nd.nextPack };
console.log('views', Object.keys(meanings).length, notebook.length, next.screens.length, next.stages);
writeFileSync(out!, JSON.stringify({
  note: `실제 ${version}의 엔진으로 만든 기록. 지어낸 글 일곱(다 읽은 글 셋, 읽고 지운 글, 나누어 읽는 중인 글, 시작하지 않은 글 둘)과 지어낸 자료실의 행. 글이 항목의 사본을 들고 있다. day는 엿새째에 읽다가 멈춘 하루, lib과 dict는 뜻 찾기에 주던 것, views는 그 판의 엔진이 보이던 것(자리마다의 뜻, 표현장, 이레째에 묻는 문장과 읽는 글)`,
  day0: DAY, texts: ids, removed: gone, views: { meanings, notebook, next }, s: w.s, day: d, lib: LIB, dict: DICT,
}));
