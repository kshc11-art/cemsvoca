// 0.11.0 표현장의 정렬 여덟과 빼기 조건
import type { Filter, Item, Lang, Order, Row, Sort } from './types.ts';
import { isZh, libKey, tonelessRead } from './libkeys.ts';
import { PREFS, shuffled } from './prefs.ts';

const byId = (a: Row, b: Row): number => (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0);
const text = (r: Row): string => (r.item.lang && isZh(r.item.lang) && r.item.read ? tonelessRead(r.item.read) : r.item.lemma.toLowerCase());
/** 틀린 비율. 답한 적이 없으면 -1(어느 쪽 정렬에서도 맨 뒤) */
const missRate = (r: Row): number => (r.reps ? (r.miss ?? 0) / r.reps : -1);

/**
 * 정렬: 기한(이른 것부터), 최근(만난 날이 늦은 것부터), 가나다(영어는 알파벳, 중국어는 성조 뺀 병음), 넣은 날(이른 것부터),
 * 틀린 비율(높은 것부터), 맞힌 비율(높은 것부터), 복습 횟수(많은 것부터), 무작위(씨앗). 답한 적이 없는 말은 비율의 정렬에서 뒤에 선다
 */
export function sortRows(rows: Row[], sort: Sort, seed = 0): Row[] {
  const list = [...rows].sort(byId);
  const rated = (dir: 1 | -1) => (a: Row, b: Row) => Number(missRate(a) < 0) - Number(missRate(b) < 0) || dir * (missRate(b) - missRate(a)) || (b.reps ?? 0) - (a.reps ?? 0);
  switch (sort) {
    case 'due': return list.sort((a, b) => (a.nextDay ?? Infinity) - (b.nextDay ?? Infinity));
    case 'recent': return list.sort((a, b) => b.metDay - a.metDay);
    case 'alpha': return list.sort((a, b) => (text(a) < text(b) ? -1 : text(a) > text(b) ? 1 : 0));
    case 'added': return list.sort((a, b) => a.metDay - b.metDay);
    case 'missRate': return list.sort(rated(1));
    case 'hitRate': return list.sort(rated(-1));
    case 'reps': return list.sort((a, b) => (b.reps ?? 0) - (a.reps ?? 0));
    case 'random': return shuffled(list, seed);
  }
}

/** 빼기 조건을 칸 하나씩의 조건으로 가른다: 그 가운데 하나에라도 맞는 말은 결과에서 빠진다(칸끼리는 '또는') */
export function notParts(f: Filter): Filter[] {
  const out: Filter[] = [];
  for (const [k, v] of Object.entries(f.not ?? {})) {
    if (v === undefined || v === false || (Array.isArray(v) && !v.length)) continue;
    if (k === 'attrs') for (const [name, want] of Object.entries(v as Record<string, string[]>)) { if (want.length) out.push({ attrs: { [name]: want }, sure: f.not?.sure }); }
    else if (k !== 'sure') out.push({ [k]: v } as Filter);
  }
  return out;
}

export const langOfItem = (it: Pick<Item, 'id' | 'lang'>): Lang => it.lang ?? (it.id.startsWith('zh') ? 'zh-TW' : 'en');
/** 같은 단어의 열쇠: 언어와 기본형의 열쇠(글자가 같으면 같은 단어다. 읽기가 다른 것도 모아 보이고 합칠지는 사용자가 정한다) */
export const dupKey = (it: Pick<Item, 'id' | 'lang' | 'lemma'>): string => { const lang = langOfItem(it); return `${lang}|${libKey(lang, it.lemma)}`; };

/**
 * 연습과 플래시카드 한 판의 차례. list는 급한 순서로 온다. urgent: 그대로. weak: 약한 것(weak이 큰 것)부터. added: 넣은 차례.
 * random: 씨앗으로 섞되 최근 7일에 낸 것(recent)은 뒤로 보낸다(같은 것만 되풀이하지 않게). first: 앞으로 당길 것(새로 넣은 말 먼저)
 */
export function ordered<T>(list: T[], how: Order['practice'], seed: number, o: { weak: (x: T) => number; added: (x: T) => number; recent?: (x: T) => boolean; first?: (x: T) => boolean }): T[] {
  const stable = (xs: T[], key: (x: T) => number): T[] => xs.map((x, i) => ({ x, i })).sort((a, b) => key(a.x) - key(b.x) || a.i - b.i).map((y) => y.x);
  let out = how === 'weak' ? stable(list, (x) => -o.weak(x)) : how === 'added' ? stable(list, o.added) : how === 'random' ? stable(shuffled(list, seed), (x) => Number(o.recent?.(x) ?? false)) : list;
  if (o.first) out = stable(out, (x) => Number(!o.first!(x)));
  return out;
}

/**
 * 섞어서 복습: 급한 순서로 정한 화면을 여덟씩의 칸으로 나눠 칸 안에서만 섞는다. 실제 시간이 상한에 닿아 뒤가 잘려도 잘리는 것은 덜 급한 쪽이다.
 * 섞은 뒤 헷갈리는 짝(near: 같은 단어의 다른 뜻, 비슷한 말·반대말로 적힌 말)이 붙어 있으면 뒤의 것을 가까운 다른 화면(앞뒤 여덟 안)과 바꾼다. 그래서 칸의 경계를 한 화면 넘을 수 있다
 */
export function mixed<T>(list: T[], seed: number, near: (a: T, b: T) => boolean): T[] {
  const out: T[] = [];
  for (let i = 0; i < list.length; i += PREFS.block) out.push(...shuffled(list.slice(i, i + PREFS.block), seed + i));
  // 그 자리와 앞뒤가 짝이 아닌가
  const clear = (i: number): boolean => (i === 0 || !near(out[i - 1]!, out[i]!)) && (i + 1 >= out.length || !near(out[i]!, out[i + 1]!));
  for (let i = 1; i < out.length; i++) {
    if (!near(out[i - 1]!, out[i]!)) continue;
    // 뒤의 화면과 바꿔 본다. 없으면 앞의 화면과(끝에 걸린 짝). 바꾼 두 자리가 모두 괜찮을 때만 둔다
    const tries = [...Array.from({ length: PREFS.block }, (_, k) => i + 1 + k), ...Array.from({ length: PREFS.block }, (_, k) => i - 2 - k)].filter((j) => j >= 0 && j < out.length);
    for (const j of tries) {
      [out[i], out[j]] = [out[j]!, out[i]!];
      if (clear(i) && clear(j)) break;
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
  }
  return out;
}
