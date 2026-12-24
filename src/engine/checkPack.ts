import type { Item, Pack, Range } from './types.ts';
import { langOf, type LangModule } from '../lang/index.ts';
import { shape } from './checkShape.ts';

export type CheckError = { rule: string; where: string; message: string };
export type CheckResult = { ok: true; pack: Pack; warnings: string[] } | { ok: false; errors: CheckError[] };

const HANGUL = /[\uAC00-\uD7A3]/;
const TAG = /<\/?[A-Za-z][^>]*>|<!--/;

/**
 * 7.4의 기계 검사 가운데 파일만으로 되는 것(K1~K5, K8~K14)과 K15 경고.
 * known: 앞서 가져온 묶음의 항목. 새 항목 수와 새 낱말을 셀 때 아는 것으로 본다.
 * 정해지지 않은 선택 필드는 그대로 둔다.
 */
export function checkPack(json: unknown, known: Item[] = []): CheckResult {
  const { result, placed } = check(json, known);
  if (result.ok) result.warnings.push(...fewSentences([result.pack], placed));
  return result;
}

/**
 * 묶음 파일 하나(여러 묶음): order 순서로 검사하며 앞 묶음의 항목을 아는 것으로 넘긴다.
 * K15는 파일 전체에서 센다.
 */
export function checkFile(packs: unknown[], known: Item[] = []): { results: CheckResult[]; warnings: string[] } {
  const seen = [...known];
  const all = new Map<string, Set<string>>();
  const good: Pack[] = [];
  const order = (p: unknown) => (typeof p === 'object' && p !== null && typeof (p as Pack).order === 'number' ? (p as Pack).order! : 0);
  const results = [...packs].sort((a, b) => order(a) - order(b)).map((json) => {
    const { result, placed } = check(json, seen);
    if (result.ok) {
      good.push(result.pack);
      seen.push(...(result.pack.items ?? []));
      for (const [id, refs] of placed) for (const ref of refs) all.set(id, (all.get(id) ?? new Set()).add(`${result.pack.id}/${ref}`));
    }
    return result;
  });
  return { results, warnings: fewSentences(good, all) };
}

/** K15: 교재와 자체 작성 묶음의 모든 항목이 문장 2개 이상(인명·지명 제외) */
function fewSentences(packs: Pack[], placed: Map<string, Set<string>>): string[] {
  const out = new Set<string>();
  for (const pack of packs) {
    if (pack.draft || (pack.source.type !== 'original' && pack.source.type !== 'textbook')) continue;
    for (const it of pack.items) if (!it.name && (placed.get(it.id)?.size ?? 0) < 2) out.add(`K15 문장 2개 미만: ${it.id}`);
  }
  return [...out];
}

function check(json: unknown, known: Item[]): { result: CheckResult; placed: Map<string, Set<string>> } {
  const placed = new Map<string, Set<string>>();
  const errors: CheckError[] = [];
  const err = (rule: string, where: string, message: string) => errors.push({ rule, where, message });
  shape(json, err);
  if (errors.length) return { result: { ok: false, errors }, placed };
  const pack = json as Pack;
  const lang = langOf(pack.lang)!;
  const draft = pack.draft === true;

  strings(json, '', (where, s) => {
    if (TAG.test(s)) err('K14', where, 'HTML 태그');
    if (s !== s.normalize('NFC')) err('K2', where, 'NFC 정규화 안 됨');
  });
  ids(pack, err);
  const sentences = [
    ...pack.lines.map((l) => ({ where: `lines.${l.id}`, s: l })),
    ...(pack.variants ?? []).map((v) => ({ where: `variants.${v.id}`, s: v })),
    ...(pack.tryouts ?? []).map((t) => ({ where: `tryouts.${t.id}.model`, s: t.model })),
  ];
  if (lang.hasReading && !draft) {
    for (const { where, s } of sentences) {
      if (!s.seg || !s.read) continue;
      if (s.seg.join('') !== s.text) err('K2', where, 'seg를 이은 것이 text와 다름');
      if (s.seg.length !== s.read.length) err('K2', where, 'seg와 read의 길이가 다름');
      else s.seg.forEach((tok, i) => lang.isPunct(tok) !== (s.read![i] === '') && err('K2', `${where}.read.${i}`, '문장부호의 병음은 빈 문자열, 낱말의 병음은 필수'));
    }
  }
  size(pack, lang, known, err);
  if (draft) return { result: done(pack, errors), placed };

  const items = new Map<string, Item>([...known, ...pack.items].map((it) => [it.id, it]));
  const place = (id: string, ref: string) => placed.set(id, (placed.get(id) ?? new Set()).add(ref));
  const spot = (where: string, id: string, text: string, r: Range[], seg?: string[]) => {
    const item = items.get(id);
    if (!item) return err('K3', where, `없는 항목: ${id}`);
    if (!r.length || r.some(([a, b]) => a < 0 || b > text.length || a >= b)) return err('K4', where, '범위가 글 밖');
    if (!lang.matchItem(item, text, r)) err('K4', where, `범위의 글자가 기본형과 다름: ${item.lemma}`);
    if (seg && lang.hasReading) {
      const edges = new Set([0]);
      seg.reduce((n, tok) => (edges.add(n + tok.length), n + tok.length), 0);
      if (r.some(([a, b]) => !edges.has(a) || !edges.has(b))) err('K4', where, '범위가 낱말 나눔 경계와 다름');
    }
  };
  const speakers = new Set((pack.speakers ?? []).map((s) => s.id));
  for (const l of pack.lines) {
    const where = `lines.${l.id}`;
    if (pack.kind === 'dialogue' && !speakers.has(l.sp ?? '')) err('K3', where, `없는 화자: ${l.sp}`);
    l.spans.forEach((sp, i) => {
      spot(`${where}.spans.${i}`, sp.item, l.text, sp.r, l.seg);
      place(sp.item, where);
      const item = items.get(sp.item);
      if (pack.kind === 'dialogue' && item && item.kind !== 'word' && !sp.cue) err('K13', `${where}.spans.${i}`, '표현·문형의 상황 문구(cue) 없음');
      if (sp.cue && lang.hasTargetChars(sp.cue)) err('K13', `${where}.spans.${i}.cue`, '상황 문구에 목표 언어 글자');
    });
    if (l.cueKo && lang.hasTargetChars(l.cueKo)) err('K13', `${where}.cueKo`, '상황 문구에 목표 언어 글자');
    if (pack.coverage === 'all' && l.seg) cover(l, where, items, lang, err);
  }
  const texts = new Set(pack.lines.map((l) => l.text));
  for (const v of pack.variants ?? []) {
    const where = `variants.${v.id}`;
    spot(where, v.item, v.text, v.r, v.seg);
    place(v.item, where);
    if (texts.has(v.text)) err('K11', where, '기존 문장과 같음');
    texts.add(v.text);
    if (lang.countTokens(v) > 25) err('K11', where, '25낱말 초과');
    const item = items.get(v.item);
    if (pack.kind === 'dialogue' && item && item.kind !== 'word' && !v.cueKo) err('K13', where, '표현·문형의 상황 문구(cueKo) 없음');
    if (v.cueKo && lang.hasTargetChars(v.cueKo)) err('K13', `${where}.cueKo`, '상황 문구에 목표 언어 글자');
    newWords(v, where, 'K11', 1, items, lang, err);
  }
  for (const it of pack.items) if (!placed.has(it.id)) err('K4', `items.${it.id}`, '쓰인 곳 없음');
  // 자료실의 행이 올라오면 같은 ID로 items에 저장된다. 묶음이 그 ID를 쓰면 서로 덮는다(붙여 넣은 글은 묶음만 저장하므로 괜찮다)
  for (const it of pack.items) if (/:u[wpg]\d+$/.test(it.id) || it.by === 'library') err('K3', `items.${it.id}`, '자료실의 ID로 항목을 정의할 수 없음');
  for (const { where, s } of sentences) {
    if (!HANGUL.test(s.ko)) err('K8', where, '번역에 한글 없음');
    const ratio = s.ko.length / Math.max(1, s.text.length);
    if (ratio < 0.3 || ratio > 4) err('K8', where, `번역 길이 비 ${ratio.toFixed(2)}`);
  }
  for (const it of pack.items) if (it.ko.trim() === '') err('K8', `items.${it.id}`, '뜻 없음');
  for (const q of pack.questions ?? []) {
    const where = `questions.${q.id}`;
    if (new Set(q.options).size !== 3) err('K9', where, '보기 3개가 서로 달라야 함');
    if (![0, 1, 2].includes(q.answer)) err('K9', where, '정답 번호가 범위 밖');
  }
  for (const t of pack.tryouts ?? []) {
    const where = `tryouts.${t.id}`;
    for (const id of t.items) {
      const item = items.get(id);
      if (!item) err('K3', where, `없는 항목: ${id}`);
      else if (lang.hasReading && !contains(t.model.text, item)) err('K10', where, `모범 문장에 요구 항목 없음: ${item.lemma}`);
    }
    newWords({ ...t.model, give: t.give }, where, 'K10', 2, items, lang, err);
  }

  return { result: done(pack, errors), placed };
}

function done(pack: Pack, errors: CheckError[]): CheckResult {
  return errors.length ? { ok: false, errors } : { ok: true, pack, warnings: [] };
}

type Err = (rule: string, where: string, message: string) => void;

function strings(v: unknown, where: string, visit: (where: string, s: string) => void): void {
  if (typeof v === 'string') visit(where, v);
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${where}.${i}`, visit));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, where ? `${where}.${k}` : k, visit);
}

function ids(pack: Pack, err: Err): void {
  const groups: [string, { id: string }[]][] = [
    ['lines', pack.lines], ['items', pack.items ?? []], ['questions', pack.questions ?? []],
    ['tryouts', pack.tryouts ?? []], ['variants', pack.variants ?? []], ['speakers', pack.speakers ?? []],
  ];
  for (const [name, list] of groups) {
    const seen = new Set<string>();
    for (const x of list) {
      if (seen.has(x.id)) err('K3', `${name}.${x.id}`, 'ID 중복');
      seen.add(x.id);
    }
  }
}

/** K12: 대화 4~12줄, 글 600낱말 이하, 새 항목 30개 이하(인명·지명 제외) */
function size(pack: Pack, lang: LangModule, known: Item[], err: Err): void {
  if (pack.kind === 'dialogue' && (pack.lines.length < 4 || pack.lines.length > 12)) err('K12', 'lines', `대화는 4~12줄: ${pack.lines.length}줄`);
  if (pack.kind === 'reading') {
    const n = pack.lines.reduce((sum, l) => sum + (lang.hasReading && !l.seg ? [...l.text].length : lang.countTokens(l)), 0);
    if (n > 600) err('K12', 'lines', `글은 600낱말 이하: ${n}낱말`);
  }
  const have = new Set(known.map((it) => it.id));
  const fresh = (pack.items ?? []).filter((it) => !have.has(it.id) && !it.name).length;
  if (fresh > 30) err('K12', 'items', `새 항목 30개 이하: ${fresh}개`);
}

/** K5: 문장부호가 아닌 모든 낱말에 낱말 또는 표현 항목이 정확히 하나 */
function cover(l: { text: string; seg?: string[]; spans: Pack['lines'][number]['spans'] }, where: string, items: Map<string, Item>, lang: LangModule, err: Err): void {
  let at = 0;
  for (const tok of l.seg ?? []) {
    const a = at;
    at += tok.length;
    if (lang.isPunct(tok)) continue;
    const n = l.spans.filter((sp) => items.get(sp.item)?.kind !== 'pattern' && sp.r.length === 1 && sp.r[0]?.[0] === a && sp.r[0]?.[1] === at).length;
    if (n !== 1) err('K5', where, `낱말 '${tok}'의 항목 ${n}개`);
  }
}

function contains(text: string, item: Item): boolean {
  const parts = item.kind === 'pattern' ? item.lemma.split('…').map((p) => p.trim()).filter(Boolean) : [item.lemma];
  let from = 0;
  for (const p of parts) {
    const i = text.indexOf(p, from);
    if (i < 0) return false;
    from = i + p.length;
  }
  return true;
}

/** K10, K11(중국어): 아는 낱말과 이 묶음 항목 밖의 낱말은 정해진 수 이하이고 모두 힌트에 있음 */
function newWords(s: { seg?: string[]; give?: { text: string }[] }, where: string, rule: string, max: number, items: Map<string, Item>, lang: LangModule, err: Err): void {
  if (!lang.hasReading || !s.seg) return;
  const lemmas = new Set([...items.values()].map((it) => it.lemma));
  const fresh = [...new Set(s.seg.filter((tok) => !lang.isPunct(tok) && !lemmas.has(tok)))];
  if (fresh.length > max) err(rule, where, `새 낱말 ${max}개 이하: ${fresh.join(', ')}`);
  const given = new Set((s.give ?? []).map((g) => g.text));
  for (const tok of fresh) if (!given.has(tok)) err(rule, where, `힌트에 없는 새 낱말: ${tok}`);
}
