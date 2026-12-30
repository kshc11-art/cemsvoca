// 엑셀·CSV의 표를 자료실의 행으로(자료실과 덱 계획 1.6, 1.8). 표는 저장 층이 읽어 준다
import type { AttrBy, ColumnUse, Known, LibEntry, LibExample, LibFile, Recognized, Table, Upload, UploadPlan, UploadProblem } from './libraryTypes.ts';
import type { Item, Lang } from './types.ts';
import { findForm, frameOf, isZh, libId, libKey, senseIn, tagsOf, tonelessRead, usableExample, type LibClass } from './libkeys.ts';
import { findInflected } from './forms.ts';

const HEADER_ROWS = 10;
const MIN_KNOWN_COLS = 3;
const CELL_MAX = 2000;
/** 같은 틀의 예문이 이만큼의 행에 있으면 틀 문장이다 */
export const FRAME_ROWS = 3;
const EXAMPLES_MAX = 3;

type Use = { to: ColumnUse; key?: string };
const lemmaCol = (kind: Recognized['kind']): Use & { kind: Recognized['kind'] } => ({ to: 'lemma', kind });
const attr = (key: string): Use => ({ to: 'attr', key });
const extra = (key: string): Use => ({ to: 'extra', key });
const IGNORE: Use = { to: 'ignore' };

/** 열 이름(괄호 앞까지, 공백·밑줄·붙임표 없이, 소문자) → 쓰임. 옛 학습 기록 열은 들이지 않는다 */
const COLUMNS: Record<string, Use & { kind?: Recognized['kind'] }> = {
  word: lemmaCol('word'),
  phrasalverb: lemmaCol('phrase'), idiom: lemmaCol('phrase'), collocation: lemmaCol('phrase'), expression: lemmaCol('phrase'),
  form: lemmaCol('pattern'),
  traditionalch: lemmaCol('zh'),
  id: { to: 'id' },
  pinyin: { to: 'read' },
  meaning1ko: { to: 'ko' }, meaningko: { to: 'ko' }, meaning: { to: 'ko' },
  example1: { to: 'ex' }, example2: { to: 'ex' }, example: { to: 'ex' }, examplecorrect1: { to: 'ex' }, examplecorrect2: { to: 'ex' },
  conversationexample: { to: 'ex' }, examplecht: { to: 'ex' },
  exampleko: { to: 'exKo' },
  cefr: attr('cefr'), frequency: attr('freq'), priority: attr('priority'), register: attr('register'), formality: attr('formality'),
  currency: attr('currency'), medium: attr('medium'), toeflrel: attr('toefl'), hsk: attr('hsk'), tocfl: attr('tocfl'), tbcl: attr('tbcl'),
  l1: attr('topic'), pos: attr('pos'), category: attr('category'), function: attr('function'), styletags: attr('style'),
  meaning1en: extra('en'), meaningen: extra('en'), meaning2ko: extra('ko2'), meaning2en: extra('en2'),
  synonyms: extra('syn'), synonymcht: extra('syn'), antonyms: extra('ant'), antonymsen: extra('ant'), antonymcht: extra('ant'), antonymsko: extra('antKo'),
  keycollocation: extra('colloc'), collocationcht: extra('colloc'), commonerror: extra('error'), koreanerror: extra('error'), correctform: extra('correct'),
  formalequivalent: extra('formal'), similarexpr: extra('similar'), literalmeaning: extra('literal'), origin: extra('origin'), koreanequiv: extra('koEquiv'),
  measurecht: extra('measure'), simplifiedch: extra('simp'), l2: extra('topic2'), l3: extra('topic3'), use: extra('use'), signalwords: extra('signal'),
  koreancomparison: extra('compare'), examplewrong: extra('wrong'), 비고: extra('memo'), baseverb: extra('base'), particle: extra('particle'),
  baseword: extra('base'), collocate: extra('collocate'), transparency: extra('transparency'), separable: extra('separable'),
  starred: { to: 'star' }, tags: { to: 'tags' },
};

export const columnName = (cell: string): string => cell.split(/[(（]/)[0]!.replace(/[\s_-]+/g, '').toLowerCase();

const KIND_ORDER: Recognized['kind'][] = ['zh', 'word', 'phrase', 'pattern'];

/** 시트마다 머리글 줄과 열의 쓰임을 정한다. 아는 열이 3개 미만이거나 기본형 열이 없으면 쓰지 않는 시트다 */
export function recognize(tables: Table[]): Recognized[] {
  return tables.map((t): Recognized => {
    let best: { row: number; uses: (Use & { kind?: Recognized['kind'] })[]; n: number } | null = null;
    for (let i = 0; i < Math.min(HEADER_ROWS, t.rows.length); i++) {
      const uses = t.rows[i]!.map((cell) => COLUMNS[columnName(String(cell ?? ''))] ?? IGNORE);
      const n = uses.filter((u) => u.to !== 'ignore').length;
      if (uses.some((u) => u.to === 'lemma') && n > (best?.n ?? 0)) best = { row: i, uses, n };
    }
    const names = (row: number) => t.rows[row]!.map((cell) => String(cell ?? '').trim());
    if (!best || best.n < MIN_KNOWN_COLS) return { sheet: t.name, kind: 'skip', headerRow: 0, cols: [] };
    const kind = KIND_ORDER.find((k) => best.uses.some((u) => u.kind === k))!;
    // 기본형 열은 하나: 시트의 종류를 정한 열. '문형' 시트의 Meaning만 뜻이고 낱말 시트의 Form은 쓰지 않는다
    let lemmaSeen = false;
    const cols = best.uses.map((u, i) => {
      const name = names(best.row)[i]!;
      if (u.to === 'lemma') {
        if (u.kind !== kind || lemmaSeen) return { name, to: 'ignore' as const };
        lemmaSeen = true;
      }
      return u.key === undefined ? { name, to: u.to } : { name, to: u.to, key: u.key };
    });
    return { sheet: t.name, kind, headerRow: best.row, cols };
  });
}

/** 내용의 확인값(FNV-1a). 같은 내용이면 같은 값이다 */
export function sumOf(e: Pick<LibEntry, 'lemma' | 'read' | 'ko' | 'kind' | 'pos' | 'note' | 'attrs' | 'by' | 'extra' | 'ex' | 'check' | 'z'> & { tags?: string[] }): string {
  const sorted = (o: Record<string, unknown> | undefined) => (o ? Object.keys(o).sort().map((k) => [k, o[k]]) : []);
  const text = JSON.stringify([e.lemma, e.read ?? '', e.ko, e.kind, e.pos ?? '', e.note ?? '', sorted(e.attrs), sorted(e.by), sorted(e.extra), e.ex, e.check ?? false, e.z ?? null, [...(e.tags ?? [])].sort()]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

const ERROR_VALUE = /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!|NULL!|NUM!)$/;
const HTML = /<\/?[a-zA-Z][^>]*>/;
const CLASS: Record<Exclude<Recognized['kind'], 'skip'>, LibClass> = { word: 'w', zh: 'w', phrase: 'p', pattern: 'g' };

export type UploadOptions = { lang: Lang; name: string; bytes: number; sha256: string; at: number; region?: 'TW' | 'CN'; known: Record<string, Known> };

/**
 * 가져오기 미리 보기에 보일 것과 저장할 것. 아무것도 저장하지 않는다.
 * 빈 속성 칸에 기본값을 넣지 않고, 속성은 모두 근거 없는 값(guess)으로 들인다.
 */
export function planUpload(rec: Recognized[], tables: Table[], opts: UploadOptions): UploadPlan {
  const { lang } = opts;
  const uploadId = `up:${lang}:${opts.name}`;
  const entries: LibEntry[] = [];
  const problems: UploadPlan['problems'] = [];
  const counts = { rows: 0, added: 0, changed: 0, same: 0, skipped: 0, deckable: 0 };
  const sheets: Upload['sheets'] = [];
  /** 같은 열쇠의 행: 뜻 번호를 나온 순서로 주고, 같은 뜻의 되풀이를 가린다 */
  const seen = new Map<string, { sense: number; read: string; ko: string }[]>();
  /** 정리본에 있는 말: ID에서 뜻 번호를 뗀 것 */
  const cleanKeys = new Set(Object.entries(opts.known).filter(([, k]) => k.clean).map(([id]) => id.replace(/\d+$/, '')));
  // 개선본 엑셀은 줄마다 ID가 있다. 같은 단어의 ID만 믿고, 그 번호는 ID 없는 줄에 주지 않는다
  const idIn = (value: string, key: string) => {
    const at = value.lastIndexOf(':u');
    const m = /^([wpg])([1-9]\d*)$/.exec(value.slice(at + 2));
    return at > 0 && m && value === libId(lang, m[1] as LibClass, key, Number(m[2])) ? { id: value, cls: m[1] as LibClass, sense: Number(m[2]) } : undefined;
  };
  const taken = new Set<string>();
  rec.forEach((r, ti) => {
    const [lemma, id] = (['lemma', 'id'] as const).map((to) => r.cols.findIndex((c) => c.to === to));
    if (r.kind === 'skip' || id! < 0) return;
    for (const row of tables[ti]!.rows.slice(r.headerRow + 1)) {
      const own = idIn(String(row[id!] ?? '').trim(), libKey(lang, String(row[lemma!] ?? '').trim()));
      if (own) taken.add(own.id);
    }
  });
  let n = 0;

  rec.forEach((r, ti) => {
    if (r.kind === 'skip') return;
    const table = tables[ti]!;
    const zh = r.kind === 'zh';
    if (zh !== isZh(lang)) return;
    const col = (to: ColumnUse) => r.cols.flatMap((c, i) => (c.to === to ? [i] : []));
    const [lemmaAt] = col('lemma');
    const koAt = col('ko');
    // 여러 낱말 표현은 기본형 열의 이름(phrasalverb, idiom, collocation, expression)까지 가린다. 정리본도 같은 이름을 쓴다
    const sheetTag = `sheet:${r.kind === 'phrase' ? columnName(r.cols[lemmaAt!]!.name) : r.kind}`;
    const readAt = col('read')[0];
    const idAt = col('id')[0];
    const exAt = col('ex');
    const exKoAt = col('exKo');
    const colBy: Record<string, AttrBy> = {};
    const cols: Upload['sheets'][number]['cols'] = {};
    for (const c of r.cols) {
      if (c.to === 'ignore') continue;
      cols[c.name] = { to: c.key ? `${c.to}:${c.key}` : c.to, by: 'guess' };
      if (c.to === 'attr') colBy[c.key!] = 'guess';
    }
    const data = table.rows.slice(r.headerRow + 1).map((row, i) => ({ row, no: r.headerRow + 2 + i }));
    const cell = (row: string[], i: number | undefined) => {
      const v = i === undefined ? '' : String(row[i] ?? '').trim();
      return ERROR_VALUE.test(v) ? '' : v;
    };

    // 틀 문장: 영어의 예문에서 기본형을 빈자리로 바꾼 틀이 같은 시트의 여러 행에서 같음
    const frames = new Map<string, number>();
    if (!zh) {
      for (const { row } of data) {
        const lemma = cell(row, lemmaAt);
        const own = new Set(exAt.map((i) => frameOf(lang, lemma, cell(row, i))).filter((f): f is string => f !== null));
        for (const f of own) frames.set(f, (frames.get(f) ?? 0) + 1);
      }
    }

    let rows = 0;
    for (const { row, no } of data) {
      if (row.every((v) => String(v ?? '').trim() === '')) continue;
      rows++;
      counts.rows++;
      const bad = (kind: UploadProblem) => problems.push({ sheet: r.sheet, row: no, kind });
      const skip = (kind: UploadProblem) => {
        bad(kind);
        counts.skipped++;
      };
      const rawLemma = String(row[lemmaAt!] ?? '').trim();
      const rawKo = koAt.map((i) => String(row[i] ?? '').trim()).find((v) => v !== '') ?? '';
      if (ERROR_VALUE.test(rawLemma) || ERROR_VALUE.test(rawKo)) { skip('error-value'); continue; }
      if (row.some((v) => String(v ?? '').length > CELL_MAX)) { skip('too-long'); continue; }
      const lemmaText = rawLemma.normalize('NFC').replace(/[\u00b9\u00b2\u00b3\u2070-\u2079]+$/u, '').replace(/(?<=[A-Za-z])\d+$/, '').trim();
      const key = libKey(lang, rawLemma);
      if (!key) { skip('no-lemma'); continue; }
      if (!rawKo) { skip('no-meaning'); continue; }
      const read = cell(row, readAt) || undefined;

      const own = idIn(cell(row, idAt), key);
      const cls = own?.cls ?? CLASS[r.kind as Exclude<Recognized['kind'], 'skip'>];
      const mapKey = `${cls}:${key}`;
      const list = seen.get(mapKey) ?? [];
      if (list.some((x) => x.ko === rawKo && x.read === tonelessRead(read))) { skip('duplicate-key'); continue; }
      const given = own?.sense ?? senseIn(rawLemma);
      let sense = given !== undefined && !list.some((x) => x.sense === given) ? given : Math.max(0, ...list.map((x) => x.sense)) + 1;
      while (sense !== own?.sense && taken.has(libId(lang, cls, key, sense))) sense++;
      list.push({ sense, read: tonelessRead(read), ko: rawKo });
      seen.set(mapKey, list);
      const id = libId(lang, cls, key, sense);
      const old = opts.known[id];
      // ID 열이 없는 시트(원래 워크북)의 행은 정리본에 같은 말이 있으면 다른 뜻 번호로 넣지 않는다: 정리본이 그 말의 뜻을 정했다.
      // ID 열이 있는 시트(개선본)에서 ID를 비운 줄은 사람이 새로 넣은 뜻이므로 남은 번호를 받는다
      if (old?.clean || (idAt === undefined && cleanKeys.has(libId(lang, cls, key, 0).slice(0, -1)))) { skip('in-clean'); continue; }

      const ex: LibExample[] = [];
      const why = new Set<UploadProblem>();
      exAt.forEach((at, j) => {
        const text = cell(row, at);
        if (!text || ex.length >= EXAMPLES_MAX) return;
        const use = usableExample(lang, lemmaText, text);
        const frame = zh ? null : frameOf(lang, lemmaText, text);
        if (use !== 'ok') why.add(use);
        else if (frame !== null && (frames.get(frame) ?? 0) >= FRAME_ROWS) why.add('frame-example');
        else {
          const ko = zh ? cell(row, exKoAt[j]) : '';
          ex.push(ko ? { text, ko } : { text });
        }
      });
      for (const kind of why) bad(kind);
      if (!ex.length && !why.size) bad('no-example');

      const attrs: Record<string, string> = {};
      const more: Record<string, string> = {};
      r.cols.forEach((c, i) => {
        const v = cell(row, i);
        if (!v || !c.key) return;
        if (c.to === 'attr') attrs[c.key] = c.key === 'style' ? v.split(/\s*[,;]\s*/).filter(Boolean).join('|') : v;
        else if (c.to === 'extra') more[c.key] = v;
      });
      const starAt = col('star')[0];
      if (/^(y|yes|true|1)$/i.test(cell(row, starAt))) more.star = 'Y';
      const tagText = cell(row, col('tags')[0]);
      if (tagText) more.tags = tagText;

      const kind: Item['kind'] = r.kind === 'word' ? 'word' : r.kind === 'pattern' ? 'pattern' : r.kind === 'phrase' ? 'expr' : [...key].length >= 4 || /\p{P}/u.test(key) ? 'expr' : 'word';
      const body = { lang, kind, lemma: lemmaText, key, read, ko: rawKo, pos: attrs.pos, attrs, extra: Object.keys(more).length ? more : undefined, ex };
      const tags = tagsOf({ lang, kind, attrs, ex }, colBy, [sheetTag]);
      const sum = sumOf({ ...body, tags });
      const same = old !== undefined && old.sum === sum;
      const entry: LibEntry = { id, rev: old ? (same ? old.rev : old.rev + 1) : 1, ...body, tags, upload: uploadId, n: n++, sum };
      if (sense > 1) entry.sense = sense;
      for (const k of ['read', 'pos', 'extra'] as const) if (entry[k] === undefined) delete entry[k];
      entries.push(entry);
      counts[old ? (same ? 'same' : 'changed') : 'added']++;
      if (ex.length) counts.deckable++;
    }
    sheets.push({ name: r.sheet, kind: r.kind, rows, cols });
  });

  const now = new Set(entries.map((e) => e.id));
  const removed = Object.entries(opts.known).filter(([id, k]) => k.upload === uploadId && !k.clean && !now.has(id)).map(([id]) => id).sort();
  const upload: Upload = { id: uploadId, name: opts.name, bytes: opts.bytes, sha256: opts.sha256, at: opts.at, lang, sheets };
  if (opts.region) upload.region = opts.region;
  return { entries, upload, removed, counts, problems };
}

const BY: AttrBy[] = ['source', 'calc', 'user', 'guess', 'ai'];
/** 속성에서 나오지 않는 토막: 시트 종류, 대만에서 다른 말 */
const EXTRA_TAG = /^(sheet:[a-z]+|tw:other)$/;
const KINDS: Item['kind'][] = ['word', 'expr', 'pattern'];

/** 정리본 파일의 검사. 통과한 것만 저장한다 */
export function checkLibFile(file: unknown): { ok: true; file: LibFile } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const err = (m: string) => {
    if (errors.length < 50) errors.push(m);
  };
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const str = (v: unknown): v is string => typeof v === 'string';
  const clean = (v: unknown, where: string) => {
    if (str(v) && HTML.test(v)) err(`${where}: 태그가 든 글자`);
  };
  if (!obj(file)) return { ok: false, errors: ['파일의 형식이 다름'] };
  if (file.format !== 'cems-lib-1') err(`format: ${String(file.format)}`);
  if (file.lang !== 'zh-TW' && file.lang !== 'en') err(`lang: ${String(file.lang)}`);
  if (!str(file.name) || !file.name) err('name 없음');
  if (!str(file.madeAt)) err('madeAt 없음');
  if (!obj(file.attrs)) err('attrs 없음');
  else {
    for (const [name, a] of Object.entries(file.attrs)) {
      if (!obj(a) || !str(a.label) || !Array.isArray(a.values) || !a.values.every(str)) err(`attrs.${name}: label과 values가 필요함`);
    }
  }
  if (!Array.isArray(file.entries)) return { ok: false, errors: [...errors, 'entries 없음'] };
  const ids = new Set<string>();
  file.entries.forEach((e: unknown, i: number) => {
    const w = `entries[${i}]`;
    if (!obj(e)) return err(`${w}: 형식이 다름`);
    if (!str(e.id) || !e.id) return err(`${w}: id 없음`);
    if (ids.has(e.id)) err(`${w}: id 중복 ${e.id}`);
    ids.add(e.id);
    if (e.lang !== file.lang) err(`${w}: lang이 파일과 다름`);
    if (!KINDS.includes(e.kind as Item['kind'])) err(`${w}: kind ${String(e.kind)}`);
    for (const k of ['lemma', 'key', 'ko'] as const) if (!str(e[k]) || !e[k]) err(`${w}: ${k} 없음`);
    if (!Number.isInteger(e.rev) || (e.rev as number) < 1) err(`${w}: rev`);
    for (const k of ['lemma', 'ko', 'read', 'note', 'pos'] as const) clean(e[k], `${w}.${k}`);
    if (!obj(e.attrs) || !Object.values(e.attrs).every(str)) err(`${w}: attrs는 글자 값이어야 함`);
    if (e.by !== undefined && (!obj(e.by) || !Object.values(e.by).every((b) => BY.includes(b as AttrBy)))) err(`${w}: by의 값`);
    if (e.extra !== undefined && (!obj(e.extra) || !Object.values(e.extra).every(str))) err(`${w}: extra는 글자 값이어야 함`);
    else if (obj(e.extra)) for (const [k, v] of Object.entries(e.extra)) clean(v, `${w}.extra.${k}`);
    if (!Array.isArray(e.tags) || !e.tags.every(str)) err(`${w}: tags`);
    if (!Array.isArray(e.ex)) err(`${w}: ex 없음`);
    else {
      e.ex.forEach((x: unknown, j: number) => {
        if (!obj(x) || !str(x.text) || !x.text) return err(`${w}.ex[${j}]: text 없음`);
        clean(x.text, `${w}.ex[${j}]`);
        clean(x.ko, `${w}.ex[${j}].ko`);
        // 다른 뜻으로 쓰인 예문(0.13.0)은 bad와 함께 와야 한다: 그 말의 문장이 되면 안 되고, 0.12.0도 쓰지 않아야 한다
        clean(x.otherKo, `${w}.ex[${j}].otherKo`);
        if (x.other && !x.bad) err(`${w}.ex[${j}]: other인데 bad가 없음`);
        // 자리를 찾지 못하는 예문은 화면이 밑줄을 그을 수 없어 문장으로 쓰이지 않는다(promote). use:deck 토막이 거짓이 되므로 받지 않는다
        const at = x.at === undefined ? (str(e.lemma) ? findForm(file.lang as Lang, e.lemma, x.text) ?? findInflected(file.lang as Lang, e.lemma, x.text) : [[0, 1]]) : [x.at];
        const placed = at?.length && at.every((r) => Array.isArray(r) && r.length === 2 && r.every(Number.isInteger) && r[0]! >= 0 && r[0]! < r[1]! && r[1]! <= (x.text as string).length);
        if (x.bad !== true && !placed) err(`${w}.ex[${j}]: 예문에서 '${String(e.lemma)}'을 찾지 못함. at 필요`);
        if (x.seg !== undefined || x.read !== undefined) {
          const { seg, read } = x;
          if (!Array.isArray(seg) || !Array.isArray(read) || !seg.every(str) || !read.every(str) || seg.length !== read.length || seg.join('') !== x.text) err(`${w}.ex[${j}]: seg를 이으면 text이고 read와 수가 같아야 함`);
          else if (seg.some((s, k) => /\p{Script=Han}/u.test(s) === (read[k] === ''))) err(`${w}.ex[${j}]: 한자에는 병음이 있고 문장부호에는 없어야 함`);
        }
      });
      const usable = e.ex.some((x: unknown) => obj(x) && x.bad !== true);
      if (Array.isArray(e.tags) && e.tags.includes('use:deck') !== usable) err(`${w}: use:deck 토막이 예문과 맞지 않음`);
    }
    // 토막은 덱의 조건과 필터가 읽는다: 속성에서 나오는 토막이 빠짐없이 있고, 그 밖에는 시트 종류와 대만 표시만
    if (Array.isArray(e.tags) && e.tags.every(str) && obj(e.attrs) && Object.values(e.attrs).every(str) && Array.isArray(e.ex) && KINDS.includes(e.kind as Item['kind'])) {
      const labels = obj(file.attrs) ? file.attrs : {};
      const colBy = Object.fromEntries(Object.keys(e.attrs).map((name) => [name, obj(labels[name]) && labels[name].src ? 'source' : 'guess'])) as Record<string, AttrBy>;
      const want = new Set(tagsOf(e as unknown as LibEntry, colBy));
      const have = new Set(e.tags as string[]);
      for (const t of want) if (!have.has(t)) err(`${w}: 토막 빠짐 ${t}`);
      for (const t of have) if (!want.has(t) && !EXTRA_TAG.test(t)) err(`${w}: 모르는 토막 ${t}`);
    }
  });
  return errors.length ? { ok: false, errors } : { ok: true, file: file as unknown as LibFile };
}
