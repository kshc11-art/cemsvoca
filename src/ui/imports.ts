// 가져올 단어 파일을 읽어 미리 보기의 수를 센다. 여기서는 아무것도 저장하지 않는다.
import type { Known, Lang, LibEntry, LibFile, LibraryStore, Pack, Recognized, UploadPlan, UploadProblem } from '../engine/index.ts';
import type { Glyphs } from '../pwa.ts';
import type { PackReport } from '../store/index.ts';
import { planUpload, recognize, sumOf } from '../engine/index.ts';
import { FileError, type FileErrorCode } from '../store/index.ts';

export type Opened = { name: string; bytes: Uint8Array; kind: 'lib' | 'table' };
/** total: 가져온 후 그 언어의 자료실 전체 */
type Sums = { added: number; changed: number; have: number; gone: number; usable: number; rows: number; total: number };
export type Preview =
  | ({ kind: 'lib'; langs: Lang[]; file: LibFile; sha256: string } & Sums)
  | ({ kind: 'table'; langs: Lang[]; plans: UploadPlan[]; sheets: { name: string; kind: Recognized['kind']; rows: number }[]; problems: { kind: UploadProblem; n: number }[] } & Sums);

async function sha256Of(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle?.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return hash ? [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('') : '';
}

export async function previewOf(library: LibraryStore, { name, bytes, kind }: Opened): Promise<Preview> {
  return kind === 'lib' ? previewLib(library, bytes) : previewTable(library, name, bytes);
}

async function previewLib(library: LibraryStore, bytes: Uint8Array): Promise<Preview> {
  const file = await library.readLibFile(bytes);
  const known = await library.known(file.lang);
  const sums = { added: 0, changed: 0, have: 0 };
  for (const e of file.entries) {
    const old = known[e.id];
    sums[!old ? 'added' : old.clean && old.sum === sumOf(e) ? 'have' : 'changed'] += 1;
  }
  const now = new Set(file.entries.map((e) => e.id));
  const gone = Object.entries(known).filter(([id, k]) => k.upload === `lib:${file.lang}:${file.name}` && !now.has(id)).length;
  return {
    kind: 'lib', langs: [file.lang], file, sha256: await sha256Of(bytes), ...sums, gone, rows: file.entries.length,
    usable: file.entries.filter((e) => e.tags.includes('use:deck')).length, total: Object.keys(known).length + sums.added - gone,
  };
}

async function previewTable(library: LibraryStore, name: string, bytes: Uint8Array): Promise<Preview> {
  const tables = await library.readTable(bytes, name);
  const found = recognize(tables);
  const langs = [...new Set(found.filter((r) => r.kind !== 'skip').map((r): Lang => (r.kind === 'zh' ? 'zh-TW' : 'en')))];
  if (!langs.length) throw new FileError('not-table', ['no-sheet']);
  const [sha256, at] = [await sha256Of(bytes), Date.now()];
  const known: Record<string, Known>[] = [];
  for (const lang of langs) known.push(await library.known(lang));
  const plans = langs.map((lang, i) => planUpload(found, tables, { lang, name, bytes: bytes.length, sha256, at, known: known[i]! }));
  const problems = tally(plans.flatMap((p) => p.problems.map((x) => x.kind)));
  const sum = (of: (p: UploadPlan) => number) => plans.reduce((n, p) => n + of(p), 0);
  const kept = new Map(plans.flatMap((p) => p.upload.sheets.map((s) => [s.name, s.rows] as const)));
  return {
    kind: 'table', langs, plans,
    // 쓰지 않는 시트는 뒤에
    sheets: found.map((r) => ({ name: r.sheet, kind: r.kind, rows: kept.get(r.sheet) ?? 0 })).sort((a, b) => Number(a.kind === 'skip') - Number(b.kind === 'skip')),
    problems: [...problems].filter(([kind]) => kind !== 'in-clean').map(([kind, n]) => ({ kind, n })).sort((a, b) => b.n - a.n),
    rows: sum((p) => p.counts.rows), added: sum((p) => p.counts.added), changed: sum((p) => p.counts.changed), usable: sum((p) => p.counts.deckable),
    gone: sum((p) => p.removed.length), have: sum((p) => p.counts.same) + (problems.get('in-clean') ?? 0), total: known.reduce((n, k) => n + Object.keys(k).length, 0) + sum((p) => p.counts.added - p.removed.length),
  };
}

function tally<T>(list: T[]): Map<T, number> {
  const out = new Map<T, number>();
  for (const x of list) out.set(x, (out.get(x) ?? 0) + 1);
  return out;
}

const TROUBLE: Record<FileErrorCode, string> = {
  'too-big': '10MB 넘는 파일', 'old-excel': '옛 엑셀 형식 · xlsx로 저장 후 다시', encrypted: '암호 걸린 파일', zip64: '읽을 수 없는 엑셀 형식', broken: '손상된 파일',
  'too-many-rows': '20,000행 넘는 시트', 'too-many-columns': '60열 넘는 시트', 'not-table': '엑셀, CSV, 학습 자료 파일 아님', 'not-lib': '내용이 맞지 않는 자료 파일',
};
export function troubleOf(error: unknown): { text: string; details: string[] } {
  if (!(error instanceof FileError)) return { text: '파일 읽기 안 됨', details: [] };
  if (error.details[0] === 'no-sheet') return { text: '단어와 뜻 열이 있는 시트 없음', details: [] };
  // 사유는 파일을 만든 쪽이 읽을 것이지만 화면에는 화면의 말로 쓴다.
  return { text: TROUBLE[error.code], details: error.details.map((d) => d.replaceAll('토막', '표시')) };
}

export const PROBLEM: Record<UploadProblem, string> = {
  'no-lemma': '단어 없음', 'no-meaning': '뜻 없음', 'duplicate-key': '같은 단어와 뜻 반복', 'too-long': '2,000자 넘는 칸', 'error-value': '엑셀 오류값', 'in-clean': '이미 있음',
  'frame-example': '틀만 같은 예문', 'placeholder-example': '자리만 채운 예문', 'fragment-example': '너무 짧은 예문', 'example-without-word': '그 단어가 없는 예문', 'no-example': '예문 없음',
};
/** 행이 빠지는 문제. 나머지는 예문만 쓰지 않는다 */
export const DROPS = new Set<UploadProblem>(['no-lemma', 'no-meaning', 'duplicate-key', 'too-long', 'error-value']);
export const SHEET_KIND: Record<Recognized['kind'], string> = { word: '단어', phrase: '표현', pattern: '문형', zh: '중국어 단어', skip: '쓰지 않음' };

// ── 대화 묶음 ──────────────────────────────────

type Reported = PackReport & { source?: string };
/** 결과가 같은 묶음의 모음. 과의 이름(`교재 1권 3과`)은 권까지만 묶고 과의 범위를 적는다 */
export type PackGroup = { result: PackReport['result']; name: string; lessons: string | null; list: Reported[] };

/** 넣은 묶음이 많으면 하나씩 늘어놓지 않고 출처별로 모은다. 문제가 있는 것은 모으지 않고 앞에 둔다 */
export function groupPacks(reports: PackReport[], packs: Pack[]): { bad: PackReport[]; groups: PackGroup[] } {
  const byId = new Map(packs.map((p) => [p.id, p]));
  const isBad = (r: PackReport) => r.result === 'failed' || r.result === 'older';
  const groups = new Map<string, PackGroup & { nums: number[] }>();
  for (const report of reports.filter((r) => !isBad(r))) {
    const source = byId.get(report.id ?? '')?.source.name;
    const [, book = source ?? '대화', nth] = /^(.*?)\s*(\d+)과$/.exec(source ?? '') ?? [];
    const key = `${report.result}|${book}`;
    const group = groups.get(key) ?? { result: report.result, name: book, lessons: null, list: [], nums: [] };
    group.list.push({ ...report, source });
    if (nth) group.nums.push(Number(nth));
    groups.set(key, group);
  }
  return {
    bad: reports.filter(isBad),
    groups: [...groups.values()].map(({ nums, ...g }) => ({ ...g, lessons: !nums.length ? null : Math.min(...nums) === Math.max(...nums) ? `${nums[0]}과` : `${Math.min(...nums)}~${Math.max(...nums)}과` })),
  };
}

// ── 글꼴 ──────────────────────────────────────

/** 대화를 그리는 데 쓰는 중국어 글자. 줄은 보통 굵기, 제목과 표현은 굵은 글자 */
export function glyphsOfPacks(packs: Pack[]): Glyphs {
  const zh = packs.filter((p) => p.lang === 'zh-TW');
  return {
    400: zh.flatMap((p) => [p.title, ...(p.speakers ?? []).map((s) => s.name), ...p.lines.map((l) => l.text), ...(p.variants ?? []).map((v) => v.text), ...(p.tryouts ?? []).map((t) => t.model.text)]).join(''),
    700: zh.flatMap((p) => [p.title, ...(p.speakers ?? []).map((s) => s.name), ...p.items.map((it) => it.lemma)]).join(''),
  };
}
/** 단어 자료: 덱에 나올 수 있는 행의 예문과, 모든 행의 단어 */
export function glyphsOfEntries(entries: Pick<LibEntry, 'lang' | 'lemma' | 'ex'>[]): Glyphs {
  const zh = entries.filter((e) => e.lang === 'zh-TW');
  return { 400: zh.flatMap((e) => e.ex.map((x) => x.text)).join(''), 700: zh.map((e) => e.lemma).join('') };
}
