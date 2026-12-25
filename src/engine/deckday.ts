// 하루 흐름 안의 낱말 확인(설계서 5.17): 복습 다음, 글·대화 앞
import type { CheckStep, Clock, DayEvent, DayState } from './types.ts';
import { libCandidate, naturalDir, promote } from './decks.ts';
import { putCard } from './grading.ts';
import { variantSentence } from './sentences.ts';
import { keyOf, must } from './util.ts';
import { groupOf } from './libkeys.ts';

/** 낱말 확인을 이어 갈지: 확인할 낱말이 있고, 기다리는 후보가 하루 몫의 2배가 안 되고, 시간이 남았을 때 */
export function checkOpen(d: DayState): boolean {
  const k = d.check;
  return k !== undefined && !d.more && k.at < k.feed.length && k.pending < (k.limit ?? 2 * Math.max(1, k.quota)) && k.secs < k.budget;
}

/** 지금 확인할 낱말. 낱말 확인 단계가 아니면 null */
export function checkOf(d: DayState): CheckStep | null {
  if (d.phase !== 'check' || !d.check) return null;
  const k = d.check;
  const entry = must(k.feed[k.at]);
  const { item, variants } = promote(entry, k.src, d.day);
  return { kind: 'check', deck: k.deck, entry, item, sentence: variantSentence(must(variants[0]), entry.lang), index: k.at, total: k.feed.length, ifMissed: d.day + 1 };
}

/**
 * 알았음: 항목으로 올라오고 카드는 없다. 몰랐음: 후보가 되어 다음 학습일에 그 예문으로 처음 묻는다.
 * 확인은 기억 상태의 판정이 아니다
 */
export function checkEvent(d: DayState, e: DayEvent, _c: Clock): boolean {
  const k = d.check;
  if (e.type !== 'check' || !k) return false;
  const entry = must(k.feed[k.at]);
  const { item, variants } = promote(entry, k.src, d.day);
  d.items[item.id] = item;
  (d.changes.items ??= []).push(item);
  (d.changes.variants ??= []).push(...variants);
  // 열쇠, 읽기, 뜻이 같은 다른 행은 이 낱말로 합쳐 함께 만난 것이 된다
  for (const twin of k.twins?.[entry.id] ?? []) d.changes.items.push({ ...promote(twin, k.src, d.day).item, aliasOf: item.id });
  // 이 낱말의 카드가 이미 저장되어 있으면(하루가 싣지 않은 것) 새로 쓰지 않는다
  if (!e.known && !d.elsewhere?.includes(keyOf(item.id, k.deck.dir ?? naturalDir(entry.lang)))) {
    putCard(d, libCandidate(item.id, k.deck.dir ?? naturalDir(entry.lang), d.day, must(variants[0]).id));
    d.tally.added++;
    k.pending++;
  }
  k.at++;
  d.record.checked = (d.record.checked ?? 0) + 1;
  // 덱마다, 구분마다(0.9.0). 0.8.0에서 하다 만 하루는 적지 않는다(그 하루는 0.8.0과 같은 기록을 남긴다)
  if (d.parts) {
    const mine = ((d.record.byDeck ??= {})[k.deck.id] ??= { checked: 0, deckNew: 0 });
    const g = groupOf(entry);
    mine.checked++;
    mine.by = { ...mine.by, [g]: (mine.by?.[g] ?? 0) + 1 };
  }
  if (!d.doneLabels.includes('낱말 확인')) d.doneLabels.push('낱말 확인');
  return true;
}
