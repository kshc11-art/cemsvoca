// 0.11.0 표현장의 정렬 여덟과 빼기 조건
import type { Filter, Item, Lang, Row, Sort } from './types.ts';
import { isZh, libKey, tonelessRead } from './libkeys.ts';
import { shuffled } from './prefs.ts';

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
