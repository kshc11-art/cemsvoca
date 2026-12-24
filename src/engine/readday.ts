// 읽는 날의 사건(4.6): 뜻을 엶, 뜻 선택과 바꾸기, 거두기, 뜻 입력, 다 읽음, 끊어 읽기의 다음
import type { Clock, DayEvent, DayState, Item, Line, Pack, PackProgress, Range } from './types.ts';
import { cardKey, keyOf, lineRef, must } from './util.ts';
import { evidenceWithUndo, putCard, undoEvidence } from './grading.ts';
import { current, wordsIn } from './lesson.ts';
import { TEXT } from './reading.ts';
import { wordsOf } from './forms.ts';
import { libKey } from './libkeys.ts';
import { promote } from './decks.ts';

/** 누른 곳에 항목을 걸고 그 문장과 함께 읽기 후보로 한다(5.18) */
function hang(d: DayState, c: Clock, pack: Pack, p: PackProgress, lineAt: number, item: Item, r: Range[], first: boolean): void {
  const line = must(pack.lines[lineAt]);
  if (!line.spans.some((sp) => sp.item === item.id && sp.r.join() === r.join())) {
    line.spans.push({ item: item.id, r });
    // 오늘 선택해 건 자리: 거둘 때 이 표시만 없앤다(넣을 때 찾아 건 것은 남는다)
    d.looked.push(hungKey(pack, line, item.id, r));
  }
  // 오늘 이 자리에서 선택했다는 표시: 한 곳을 거둘 때 카드의 문장을 옮길 다른 곳을 찾는 데 쓴다
  if (!d.looked.includes(pickedKey(pack, line, item.id, r))) d.looked.push(pickedKey(pack, line, item.id, r));
  if (!pack.items.some((it) => it.id === item.id)) pack.items.push(item);
  (d.changes.packs ??= []).push(pack);
  const met = d.items[item.id] !== undefined && d.met.includes(item.id);
  d.items[item.id] ??= item;
  const fresh = !d.looked.includes(item.id);
  if (fresh) {
    d.looked.push(item.id);
    // 그 자리를 연 때 이미 셌으면 다시 세지 않는다
    const here = openKey(pack, line, '');
    if (!d.looked.some((k) => k.startsWith(here) && r.some(([a, b]) => a <= Number(k.slice(here.length)) && Number(k.slice(here.length)) < b))) p.lookups++;
    // 이 자리를 센 것으로 적어 둔다: 뜻을 바꿔 선택해도 한 번이다
    for (const [a] of r) if (!d.looked.includes(openKey(pack, line, a))) d.looked.push(openKey(pack, line, a));
    if (met) p.relookups++;
    if (!first) p.notFirst = (p.notFirst ?? 0) + 1;
  }
  if (!item.name) evidenceWithUndo(d, c, item.id, 'read', 3, lineRef(pack.id, line.id));
  d.changes.progress.push(p);
}

const pickedKey = (pack: Pack, line: Line, itemId: string, r: Range[]): string => `picked:${lineRef(pack.id, line.id)}:${itemId}:${r.join(';')}`;
const hungKey = (pack: Pack, line: Line, itemId: string, r: Range[]): string => `hung:${lineRef(pack.id, line.id)}:${itemId}:${r.join(';')}`;

/** 뜻을 연 자리: 하루에 한 번만 센다 */
const openKey = (pack: Pack, line: Line, at: number | ''): string => `open:${lineRef(pack.id, line.id)}:${at}`;

/**
 * 이 줄의 r에서 이 글을 읽다가 선택한 뜻을 거둔다(keep은 남긴다). 카드가 되기 전의 후보만이다: 복습한 기록은 지우지 않는다.
 * 이 자리에서 생긴 항목은 함께 없어지고, 넣을 때 찾은 표현과 전에 만난 말은 걸린 채로 남는다
 */
function takeBack(d: DayState, c: Clock, pack: Pack, line: Line, r: Range[], keep?: string): boolean {
  let any = false;
  const drop = (sp: Line['spans'][number]) => {
    line.spans.splice(line.spans.indexOf(sp), 1);
    if (!pack.lines.some((l) => l.spans.some((x) => x.item === sp.item))) pack.items = pack.items.filter((it) => it.id !== sp.item);
  };
  for (const sp of line.spans.filter((x) => x.item !== keep && x.r.some(([a, b]) => r.some(([c, e]) => a < e && c < b)))) {
    const key = keyOf(sp.item, 'read');
    const card = d.cards[key];
    const item = d.items[sp.item];
    const raised = d.raised?.[sp.item];
    // 이 자리에서 생긴 것: 사전과 직접 넣은 뜻, 오늘 여기서 올라온 자료실의 행, 전에 만난 적 없는 단어
    // 북마크나 메모를 남긴 말은 항목을 남긴다(사전과 직접 넣은 뜻은 글이 항목을 들고 있어 자리도 남는다)
    const noted = d.noted?.includes(sp.item) === true;
    const hung = d.looked.includes(hungKey(pack, line, sp.item, sp.r));
    const made = raised !== undefined || (!noted && (hung || item?.by === 'dict' || item?.by === 'user' || (item?.kind === 'word' && !d.met.includes(sp.item))));
    if (card?.status !== 'candidate') {
      // 복습 중이거나 쉬어 가는 말: 오늘 이 선택으로 적힌 판정은 되돌리고(그 뒤에 다른 판정이 없을 때), 오늘 건 표시를 거둔다
      const undone = card !== undefined && undoEvidence(d, c, key);
      if (undone) any = true;
      if (!hung) continue;
      drop(sp);
      d.looked = d.looked.filter((x) => x !== hungKey(pack, line, sp.item, sp.r));
      any = true;
      continue;
    }
    const here = card.srcRef === lineRef(pack.id, line.id);
    d.looked = d.looked.filter((x) => x !== pickedKey(pack, line, sp.item, sp.r) && x !== hungKey(pack, line, sp.item, sp.r));
    if (!here) {
      // 카드의 문장은 다른 글이나 다른 줄이다: 카드는 두고 오늘 건 이 자리의 표시만 거둔다
      if (!hung) continue;
      drop(sp);
      any = true;
      continue;
    }
    // 오늘 같은 글의 다른 곳(같은 줄의 다른 자리도)에서도 선택했으면 카드는 남고, 다른 줄이면 처음 묻는 문장이 그곳으로 옮겨 간다
    const other = pack.lines.find((l) => l.spans.some((x) => x !== sp && x.item === sp.item && d.looked.includes(pickedKey(pack, l, x.item, x.r))));
    // 이 자리의 표시를 없애는 때: 오늘 선택해 건 것, 또는 이 줄에서 지난날 선택해 생긴 것. 넣을 때 찾아 건 표시는 남는다
    // 북마크나 메모를 남긴 사전·직접 넣은 뜻은 글이 그 항목을 들고 있으므로 자리도 남긴다
    const pinnedHere = noted && (item?.by === 'dict' || item?.by === 'user');
    const mine = !pinnedHere && (hung || (made && card.evidenceAt[0] !== d.day));
    if (other) {
      if (mine) drop(sp);
      if (other !== line) putCard(d, { ...card, srcRef: lineRef(pack.id, other.id) });
      any = true;
      continue;
    }
    delete d.undo?.[key];
    delete d.cards[key];
    d.changes.cards = d.changes.cards.filter((x) => cardKey(x) !== key);
    d.changes.removedCards.push({ itemId: sp.item, dir: 'read' });
    if (card.evidenceAt[0] === d.day) d.tally.added = Math.max(0, d.tally.added - 1);
    d.looked = d.looked.filter((x) => x !== sp.item);
    if (mine || raised) drop(sp);
    if (raised) {
      // 오늘 이 글에서 올라온 자료실의 행은 항목과 예문까지 거둔다: 남으면 덱이 만난 말로 센다(8.1)
      delete d.raised![sp.item];
      if (!noted) {
        (d.changes.removedItems ??= []).push(sp.item);
        (d.changes.removedVariants ??= []).push(...raised);
        delete d.items[sp.item];
      }
    }
    any = true;
  }
  if (any) (d.changes.packs ??= []).push(pack);
  return any;
}

/** 읽기 단계의 사건: 뜻을 엶, 뜻 선택, 뜻 입력, 다 읽음, 끊어 읽기의 다음 */
export function readEvent(d: DayState, e: DayEvent, c: Clock, pack: Pack, p: PackProgress, finish: () => true): boolean {
  const { st } = current(d);
  if (e.type === 'pick') {
    const line = pack.lines[e.line];
    const sense = e.sense;
    if (!line || !sense.r.length || sense.r.some(([a, b]) => a < 0 || b > line.text.length || a >= b)) return false;
    let item: Item | undefined = (sense.itemId ? d.items[sense.itemId] : undefined) ?? sense.item;
    if (item && !d.items[item.id]) {
      // 전에 만났지만 오늘의 하루가 싣지 않은 항목(글을 넣은 뒤에 덱에서 배운 말): 그 카드를 받아 그 위에 적는다. 받지 않으면 빈 후보가 복습한 카드를 덮는다
      d.items[item.id] = item;
      if (!d.met.includes(item.id)) d.met.push(item.id);
      const key = keyOf(item.id, 'read');
      if (!d.cards[key] && sense.card?.itemId === item.id && sense.card.dir === 'read') {
        d.cards[key] = sense.card;
        if (d.elsewhere) d.elsewhere = d.elsewhere.filter((k) => k !== key);
      }
    }
    if (!item && sense.entry) {
      // 자료실의 행: 올라와 만난 항목이 되고 예문은 교체 문장이 된다
      const up = promote(sense.entry, '', d.day);
      item = d.items[up.item.id] ?? up.item;
      if (!d.items[up.item.id]) {
        (d.changes.items ??= []).push(up.item);
        (d.changes.variants ??= []).push(...up.variants);
        (d.raised ??= {})[up.item.id] = up.variants.map((v) => v.id);
      }
    }
    if (!item && sense.newId && sense.ko.trim()) {
      item = { id: sense.newId, rev: 1, kind: sense.kind, lemma: sense.lemma, ko: sense.ko, by: 'dict', lang: pack.lang, met: d.day };
      if (sense.band !== undefined) item.attrs = { level: { v: String(sense.band), by: 'source', src: '사전' } };
    }
    if (!item) return false;
    // 같은 자리에서 앞서 선택한 다른 뜻은 이 뜻으로 바뀐다
    takeBack(d, c, pack, line, sense.r, item.id);
    hang(d, c, pack, p, e.line, item, sense.r, (e.rank ?? 0) === 0);
    d.seq++;
    return true;
  }
  if (e.type === 'open' || e.type === 'unpick') {
    const line = pack.lines[e.line];
    if (!line || !wordsOf(line.text).some((t) => t.at === e.word[0] && t.end === e.word[1])) return false;
    if (e.type === 'open') {
      const key = openKey(pack, line, e.word[0]);
      if (d.looked.includes(key)) return false;
      d.looked.push(key);
      p.lookups++;
      d.changes.progress.push(p);
      return true;
    }
    const marks = p.unknown ?? [];
    const at = marks.findIndex((u) => u.line === line.id && u.r[0] === e.word[0]);
    if (at >= 0) marks.splice(at, 1);
    if (!takeBack(d, c, pack, line, [e.word]) && at < 0) return false;
    d.changes.progress.push(p);
    d.seq++;
    return true;
  }
  if (e.type === 'gloss') {
    const line = pack.lines[e.line];
    const tok = line ? wordsOf(line.text).find((t) => t.at === e.r[0] && t.end === e.r[1]) : undefined;
    if (!line || !tok) return false;
    const ko = e.ko.trim();
    const marks = (p.unknown ??= []);
    const at = marks.findIndex((u) => u.line === line.id && u.r[0] === e.r[0]);
    if (!ko) {
      // 뜻 없이 표시만: 뜻이 생길 때까지 후보가 아니다
      if (at >= 0) return false;
      marks.push({ line: line.id, r: e.r, word: tok.text });
      d.changes.progress.push(p);
      d.seq++;
      return true;
    }
    if (at >= 0) marks.splice(at, 1);
    const lemma = e.lemma.trim() || tok.text;
    const item: Item = { id: `${pack.lang}:${libKey(pack.lang, lemma)}:m${c.ms.toString(36)}`, rev: 1, kind: /\s/.test(lemma) ? 'expr' : 'word', lemma, ko, by: 'user', lang: pack.lang, met: d.day };
    takeBack(d, c, pack, line, [e.r], item.id);
    hang(d, c, pack, p, e.line, item, [e.r], true);
    d.seq++;
    return true;
  }
  if (st.sec === 'text' && st.kind === 'CHUNK') {
    if (e.type !== 'next') return false;
    if (d.pos >= (p.chunks?.length ?? 0) - 1) return finish();
    d.pos++;
    d.seq++;
    return true;
  }
  if (e.type !== 'read') return false;
  const again = st.sec === 'tryout';
  const from = again ? 1 : p.para ?? 1;
  const last = Math.max(1, ...pack.lines.map((l) => l.para ?? 1));
  const upTo = again || e.upTo === undefined ? last : Math.min(last, Math.max(from, e.upTo));
  const words = wordsIn(pack, from, upTo);
  const wpm = e.activeMs > 0 ? Math.round(words / (e.activeMs / 60000)) : 0;
  const timed = wpm >= TEXT.minWpm && wpm <= TEXT.maxWpm ? wpm : null;
  const before = p.wpm.at(-1) ?? null;
  // 글을 끝까지 읽은 것만 속도로 남긴다. 나누어 읽은 글은 마지막 토막의 속도다
  if (timed !== null && upTo === last) p.wpm.push(timed);
  if (!again) {
    if (upTo < last) p.para = upTo + 1;
    else delete p.para;
  }
  (d.read ??= []).push({ packId: pack.id, again, words, wpm: timed, lastWpm: before, lookups: p.lookups });
  return finish();
}
