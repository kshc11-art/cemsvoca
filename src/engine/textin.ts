// 글 넣기(4.6): 붙여 넣은 글을 문단과 문장으로 나누어 초안 묶음으로. 줄마다 꺾인 글을 잇고 제목을 뗀다
import type { Clock, Line, Pack, Snapshot, TextPlan } from './types.ts';
import { countWords } from './forms.ts';
import { TEXT } from './reading.ts';

const MONTH = new Set(['jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec']);
const ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'st', 'vs', 'etc', 'e.g', 'i.e', 'no', 'inc', 'ltd', 'jr', 'sr', 'mt', 'u.s', 'u.k', 'a.m', 'p.m', 'fig', 'gen', 'col', 'sen', 'rep', 'gov', 'approx']);

/** 문단 하나를 문장으로. 마침표·물음표·느낌표 다음에 빈칸과 대문자·따옴표·숫자가 오면 끊는다. 약어와 머리글자는 예외 */
export function sentencesOf(para: string): string[] {
  const out: string[] = [];
  let from = 0;
  const re = /[.!?]+["'\u2019\u201d)\]]*\s+(?=["'\u2018\u201c(\[]?[A-Z0-9])/g;
  for (let m = re.exec(para); m; m = re.exec(para)) {
    const head = para.slice(from, m.index);
    const last = /([A-Za-z.]+)$/.exec(head)?.[1]?.toLowerCase() ?? '';
    if (m[0].startsWith('.') && m[0][1] !== '.' && (ABBR.has(last) || /^[a-z]$/.test(last))) continue;
    // Jan. 3처럼 달의 약어 뒤에 날짜가 오면, 그리고 목록의 번호(1. Pack early)에서는 끊지 않는다
    if (m[0].startsWith('.') && MONTH.has(last) && /\d/.test(para[m.index + m[0].length] ?? '')) continue;
    if (m[0] === '. ' && /^\s*\(?\d{1,3}$/.test(head)) continue;
    const end = m.index + m[0].length;
    out.push(para.slice(from, end).trim());
    from = end;
  }
  const rest = para.slice(from).trim();
  if (rest) out.push(rest);
  return out;
}

const ENDS = /[.!?:]["'\u2019\u201d)\]]*$/;
const LIST = /^(?:[-*\u2022\u2013]|\(?\d{1,3}[.)])\s/;

/**
 * 줄마다 꺾인 덩어리인가(PDF, 메일): 줄이 셋 이상이고, 마지막 줄을 뺀 줄의 길이가 가장 긴 줄의 6할 이상으로 고르며(100자 이하),
 * 그 가운데 문장으로 끝나는 줄이 절반이 안 된다. 줄이 둘이면 첫 줄이 문장 중간이고 다음 줄이 소문자로 이어질 때
 */
export function isWrapped(lines: string[]): boolean {
  const body = lines.filter((l) => !LIST.test(l));
  if (body.length < 2) return false;
  const head = body.slice(0, -1);
  if (body.length === 2) return !ENDS.test(head[0]!) && /^[a-z]/.test(body[1]!) && head[0]!.length >= 20;
  const longest = Math.max(...head.map((l) => l.length));
  return longest <= 100 && head.filter((l) => l.length >= longest * 0.6).length >= head.length * 0.7 && head.filter((l) => ENDS.test(l)).length < head.length / 2;
}

/** 꺾인 줄을 잇는다. 붙임표로 끝난 줄은 다음 줄이 소문자로 시작하면 낱말을 잇는다(commit-/tee) */
/**
 * 꺾인 글 위에 빈 줄 없이 놓인 제목: 첫 줄이 눈에 띄게 짧고(가장 긴 줄의 6할 미만) 문장으로 끝나지 않으며 다음 줄이 대문자로 시작하고,
 * 그 아래가 꺾인 글이다. 이만큼 분명할 때만 제목으로 본다
 */
function headed(lines: string[]): boolean {
  if (lines.length < 4 || LIST.test(lines[0]!)) return false;
  const rest = lines.slice(1);
  const longest = Math.max(...rest.map((l) => l.length));
  return lines[0]!.length < longest * 0.6 && !/[.,;:!?]["'\u2019\u201d)]*$/.test(lines[0]!) && /^["'\u2018\u201c(]?[A-Z0-9]/.test(rest[0]!) && isWrapped(rest);
}

const joinLines = (lines: string[]): string => lines.reduce((out, l) => (out === '' ? l : /[A-Za-z]-$/.test(out) && /^[a-z]/.test(l) ? out.slice(0, -1) + l : `${out} ${l}`), '');

/**
 * 문단: 빈 줄이 있으면 빈 줄이 경계이고 그 안의 줄바꿈은 이어 붙인다. 빈 줄이 없으면 줄마다 문단이되,
 * 줄마다 꺾인 글이면 이어 붙이고 짧게 끝난 문장 뒤에서만 문단을 나눈다. 목록의 줄(-, 1.)은 언제나 제 문단이다
 */
function parasOf(clean: string): string[] {
  const out: string[] = [];
  const blocks = /\n\s*\n/.test(clean) ? clean.split(/\n\s*\n/) : [clean];
  const single = blocks.length === 1;
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const title = headed(lines);
    const wrapped = title || isWrapped(lines);
    const longest = Math.max(0, ...lines.map((l) => l.length));
    let run: string[] = [];
    const flush = () => {
      if (run.length) out.push(joinLines(run));
      run = [];
    };
    lines.forEach((line, k) => {
      if (LIST.test(line)) flush();
      run.push(line);
      const next = lines[k + 1];
      // 문장 중간에서 끝나고 다음 줄이 소문자로 이어지면 어떤 글에서든 한 문단이다(고르지 않게 꺾인 글, 붙임표로 꺾인 낱말)
      const goesOn = next !== undefined && !LIST.test(next) && /^[a-z]/.test(next) && !ENDS.test(line);
      if (title && k === 0) return flush();
      if (goesOn || !single) return;
      // 빈 줄 없는 글: 꺾이지 않았으면 줄마다 문단, 꺾였으면 눈에 띄게 짧게 끝난 문장 뒤에서 문단
      if (LIST.test(line) || !wrapped || (ENDS.test(line) && line.length < longest * 0.6)) flush();
    });
    flush();
  }
  return out;
}

/**
 * 붙여 넣은 글에서 제목을 뗀다: 첫 줄이 짧고(90자 이하) 문장부호로 끝나지 않고 아래에 글이 더 있을 때. 다음 줄이 소문자로 이어지거나
 * 꺾인 글의 첫 줄(문장의 앞 토막)이면 제목이 아니다. 꺾인 글 위에 놓인 눈에 띄게 짧은 첫 줄은 제목이다(headed).
 * 떼지 않으면 제목은 비우고 글을 그대로 둔다. 제목과 글을 합치면 붙여 넣은 낱말이 모두 있다
 */
export function titleOf(text: string): { title: string; body: string } {
  const clean = text.replace(/\r\n?/g, '\n').trimStart();
  const end = clean.indexOf('\n');
  const first = (end < 0 ? clean : clean.slice(0, end)).trim();
  const body = end < 0 ? '' : clean.slice(end + 1).trim();
  const block = clean.split(/\n\s*\n/)[0]!.split('\n').map((l) => l.trim()).filter(Boolean);
  const title = body !== '' && [...first].length <= 90 && !/[.,;:]["'\u2019\u201d)]*$/.test(first) && !LIST.test(first) && !/^[a-z]/.test(body) && (headed(block) || !(block.length > 1 && isWrapped(block)));
  return title ? { title: first, body } : { title: '', body: clean };
}

/** 붙여 넣은 글을 문단과 문장으로 나누고 600단어 이하의 초안 묶음으로. 줄을 문단마다 빈칸으로 이으면 정리한 원문이다 */
export function planText(text: string, title: string, s: Snapshot, c: Clock): TextPlan {
  const clean = text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\t\u00a0 ]+/g, ' ').replace(/ *\n */g, '\n').trim();
  const words = countWords(clean);
  if (!clean) return { packs: [], words: 0, problem: 'empty' };
  const letters = clean.replace(/\s/g, '');
  if ((letters.match(/[A-Za-z]/g)?.length ?? 0) < letters.length * 0.6) return { packs: [], words, problem: 'not-english' };
  if (words < TEXT.minWords) return { packs: [], words, problem: 'short' };
  if (words > TEXT.maxWords) return { packs: [], words, problem: 'long' };
  // 로마자로 쓴 다른 말: 그 말의 흔한 말(프랑스어, 독일어, 스페인어의 관사와 접속사)이 100단어에 여덟 넘게 있고 영어의 흔한 말이 그보다 적을 때만이다.
  // 영어의 흔한 말이 적다는 것만으로는 막지 않는다: 조리법이나 제목의 목록 같은 짧은 영어가 걸린다
  const count = (re: RegExp) => clean.match(re)?.length ?? 0;
  const english = count(/\b(?:the|and|of|to|is|that|it|was|for|with|this|are|from|have|not|but|they|you|his|her|were|had|by|at)\b/gi);
  const other = count(/\b(?:le|la|les|des|et|est|une|dans|pour|que|qui|avec|der|die|das|und|ist|nicht|dem|den|mit|auf|el|los|las|por|para|una|del)\b/gi);
  if (other > words * 0.08 && english < other) return { packs: [], words, problem: 'not-english' };
  const paras = parasOf(clean);
  const units = paras.map((p) => sentencesOf(p));
  // 문단 경계에서 나눈다. 한 문단이 600단어를 넘으면 문장 경계에서 나눈다
  const groups: { para: number; text: string }[][] = [[]];
  let size = 0;
  units.forEach((sentences, pi) => {
    const n = sentences.reduce((a, x) => a + countWords(x), 0);
    if (size > 0 && size + n > TEXT.packWords) {
      groups.push([]);
      size = 0;
    }
    for (const sentence of sentences) {
      const k = countWords(sentence);
      if (size > 0 && size + k > TEXT.packWords) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1)!.push({ para: pi + 1, text: sentence });
      size += k;
    }
  });
  const base = `en.r.pasted-${c.ms.toString(36)}`;
  const taken = new Set(s.packs.map((p) => p.id));
  const name = title.trim() || (units[0]?.[0] ?? '').slice(0, 60);
  const packs = groups.filter((g) => g.length).map((g, i, all): Pack => {
    let id = `${base}-${i + 1}`;
    while (taken.has(id)) id += 'x';
    return {
      format: 'cems-pack-1', id, rev: 1, lang: 'en', kind: 'reading', title: all.length > 1 ? `${name} (${i + 1}/${all.length})` : name,
      level: s.settings.levels['en.reading'] ?? 1, order: c.ms + i, source: { type: 'pasted', private: true }, draft: true, coverage: 'selected',
      lines: g.map((x, k): Line => ({ id: `L${k + 1}`, para: x.para, text: x.text, ko: '', spans: [] })), items: [],
    };
  });
  return { packs, words };
}
