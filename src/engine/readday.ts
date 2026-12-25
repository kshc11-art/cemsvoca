// 읽는 날의 사건(4.6): 뜻을 엶, 뜻 선택과 바꾸기, 거두기, 뜻 입력, 다 읽음, 끊어 읽기의 다음
import type { Clock, DayEvent, DayState, Item, Line, Pack, PackProgress, Range } from './types.ts';
import { cardKey, keyOf, lineRef, must } from './util.ts';
import { act, actsOf, putCard, unact } from './grading.ts';
import { current, wordsIn } from './lesson.ts';
import { TEXT } from './reading.ts';
import { wordsOf } from './forms.ts';
import { libKey } from './libkeys.ts';
import { promote } from './decks.ts';

const placeOf = (r: Range[]): string => r.join(';');
const overlaps = (a: Range[], b: Range[]): boolean => a.some(([x, y]) => b.some(([u, v]) => x < v && u < y));

/** 뜻을 연 자리: 하루에 한 번만 센다 */
const openKey = (pack: Pack, line: Line, at: number | ''): string => `open:${lineRef(pack.id, line.id)}:${at}`;

/** 누른 곳에 항목을 걸고 그 자리의 선택을 적는다. 그 카드의 오늘 첫 선택이면 그 문장과 함께 읽기 후보로 한다(4.6, 5.4) */
function hang(d: DayState, c: Clock, pack: Pack, p: PackProgress, lineAt: number, item: Item, r: Range[], first: boolean, made?: { items: string[]; variants: string[] }): void {
  const line = must(pack.lines[lineAt]);
  const ref = lineRef(pack.id, line.id);
  // 오늘 선택해 건 표시만 거둘 때 없앤다(넣을 때 찾아 건 것은 남는다)
  const hung = !line.spans.some((sp) => sp.item === item.id && sp.r.join() === r.join());
  if (hung) line.spans.push({ item: item.id, r });
  (d.changes.packs ??= []).push(pack);
  const met = d.items[item.id] !== undefined && d.met.includes(item.id);
  d.items[item.id] ??= item;
  const fresh = !d.looked.includes(item.id);
  if (!act(d, c, item.id, 'read', ref, { ref, r: placeOf(r), ...(hung ? { hung: true as const } : {}) }, { judge: !item.name, made })) return;
  if (fresh) {
    // 그 자리를 연 때 이미 셌으면 다시 세지 않는다
    const here = openKey(pack, line, '');
    if (!d.looked.some((k) => k.startsWith(here) && r.some(([a, b]) => a <= Number(k.slice(here.length)) && Number(k.slice(here.length)) < b))) p.lookups++;
    // 이 자리를 센 것으로 적어 둔다: 뜻을 바꿔 선택해도 한 번이다
    for (const [a] of r) if (!d.looked.includes(openKey(pack, line, a))) d.looked.push(openKey(pack, line, a));
    if (met) p.relookups++;
    if (!first) p.notFirst = (p.notFirst ?? 0) + 1;
  }
  d.changes.progress.push(p);
}

/** 이 자리에 거둘 선택이 있는가: 오늘 여기서 한 선택, 또는 이 줄에서 지난날 선택해 기다리는 후보. 화면의 [선택 취소]는 이것을 따른다 */
export function canTakeBack(d: DayState, pack: Pack, lineAt: number, word: Range): boolean {
  const line = pack.lines[lineAt];
  if (!line) return false;
  const ref = lineRef(pack.id, line.id);
  return line.spans.some((sp) => {
    if (!overlaps(sp.r, [word])) return false;
    const key = keyOf(sp.item, 'read');
    if (actsOf(d, key).some((a) => a.ref === ref && a.r === placeOf(sp.r))) return true;
    const card = d.cards[key];
    return !actsOf(d, key).length && card?.status === 'candidate' && card.srcRef === ref;
  });
}

/**
 * 이 줄의 r에 걸린 선택을 거둔다(keep은 남긴다). 오늘 이 자리에서 한 선택만 거둔다: 다른 자리의 선택이 서 있으면 카드는 그대로이고,
 * 마지막 선택을 거두면 그 카드는 선택 전의 모습으로 돌아간다(없던 카드였으면 후보와 이 자리에서 생긴 항목이 없어진다).
 * 넣을 때 찾아 건 표시와 전에 만난 말은 걸린 채로 남는다. 지난날 이 줄에서 선택해 기다리는 후보는 후보를 지운다
 */
function takeBack(d: DayState, c: Clock, pack: Pack, line: Line, r: Range[], keep?: string): boolean {
  let any = false;
  const ref = lineRef(pack.id, line.id);
  const drop = (sp: Line['spans'][number]) => {
    line.spans.splice(line.spans.indexOf(sp), 1);
    if (!dropped.includes(sp.item)) dropped.push(sp.item);
  };
  const dropped: string[] = [];
  for (const sp of line.spans.filter((x) => x.item !== keep && overlaps(x.r, r))) {
    const key = keyOf(sp.item, 'read');
    const item = d.items[sp.item];
    // 북마크나 메모를 남긴 사전·직접 넣은 뜻은 글이 그 항목을 들고 있으므로 자리도 남긴다
    const noted = d.noted?.includes(sp.item) === true;
    const pinnedHere = noted && (item?.by === 'dict' || item?.by === 'user');
    const born = d.undo?.[key]?.before === null;
    const res = unact(d, c, key, (a) => a.ref === ref && a.r === placeOf(sp.r));
    if (res) {
      if (res.removed.some((a) => a.hung) && !(pinnedHere && !res.left)) drop(sp);
      const card = d.cards[key];
      // 오늘 생긴 후보의 처음 문장이 이 줄이었으면 선택이 서 있는 다른 줄로 옮긴다
      if (res.left && born && card?.status === 'candidate' && card.srcRef === ref) {
        const other = actsOf(d, key).find((a) => a.r !== undefined && a.ref !== ref && a.ref.startsWith(`${pack.id}/`));
        if (other && !actsOf(d, key).some((a) => a.ref === ref)) putCard(d, { ...card, srcRef: other.ref });
      }
      any = true;
      continue;
    }
    // 오늘 여기서 한 선택이 아니다. 지난날 이 줄에서 선택해 아직 기다리는 후보만 거둔다
    const card = d.cards[key];
    if (actsOf(d, key).length || card?.status !== 'candidate' || card.srcRef !== ref) continue;
    // 0.4.0에서 시작한 하루: 선택이 looked의 열쇠로 적혀 있다. 다른 줄의 선택이 서 있으면 카드를 그 줄로 옮긴다
    const mine = `picked:${ref}:${sp.item}:`;
    const elsewhere = d.looked.find((k) => k.startsWith('picked:') && k.includes(`:${sp.item}:`) && !k.startsWith(mine));
    if (elsewhere && d.looked.some((k) => k.startsWith(mine))) {
      const to = pack.lines.find((l) => elsewhere.startsWith(`picked:${lineRef(pack.id, l.id)}:`));
      if (to) {
        const hung = d.looked.some((k) => k.startsWith(`hung:${ref}:${sp.item}:`));
        d.looked = d.looked.filter((k) => !k.startsWith(mine) && !k.startsWith(`hung:${ref}:${sp.item}:`));
        if (hung) drop(sp);
        putCard(d, { ...card, srcRef: lineRef(pack.id, to.id) });
        any = true;
        continue;
      }
    }
    delete d.undo?.[key];
    delete d.cards[key];
    d.changes.cards = d.changes.cards.filter((x) => cardKey(x) !== key);
    d.changes.removedCards.push({ itemId: sp.item, dir: 'read' });
    if (card.evidenceAt[0] === d.day) d.tally.added = Math.max(0, d.tally.added - 1);
    d.looked = d.looked.filter((x) => x !== sp.item);
    const raised = d.raised?.[sp.item];
    if (raised || (!noted && (item?.by === 'dict' || item?.by === 'user' || (item?.kind === 'word' && !d.met.includes(sp.item))))) drop(sp);
    if (raised) {
      // 0.4.0에서 시작한 하루에 올라온 자료실의 행
      delete d.raised![sp.item];
      if (!noted) {
        (d.changes.removedItems ??= []).push(sp.item);
        (d.changes.removedVariants ??= []).push(...raised);
        delete d.items[sp.item];
      }
    }
    any = true;
  }
  // 사전에서 선택한 뜻과 직접 넣은 뜻은 저장소에 있다(글은 항목을 들지 않는다). 거두어 카드가 하나도 남지 않으면 그 항목도 없앤다.
  // 카드가 남으면 항목도 남는다(다른 글에서 생긴 카드, 쉬게 해 되돌리지 못한 카드, 하루가 싣지 않은 카드). 북마크나 메모를 남긴 말, 오늘 지운 글에서 남긴 말도 남는다
  for (const id of dropped) {
    const item = d.items[id];
    if (!item || (item.by !== 'dict' && item.by !== 'user') || d.noted?.includes(id) || d.kept?.includes(id)) continue;
    if (Object.values(d.cards).some((k) => k.itemId === id) || d.elsewhere?.some((k) => k.startsWith(`${id}|`))) continue;
    if (Object.values(d.packs).some((p) => p.lines.some((l) => l.spans.some((sp) => sp.item === id)))) continue;
    if (!d.changes.removedItems?.includes(id)) (d.changes.removedItems ??= []).push(id);
    d.changes.items = d.changes.items?.filter((it) => it.id !== id);
    delete d.items[id];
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
    if (item) {
      // 하루가 싣지 않은 카드(글을 넣은 뒤에 덱에서 배운 말, 하루 도중에 넣은 글의 말): 그 카드를 받아 그 위에 적는다.
      // 받지 못하면 이 선택은 없던 일이다(빈 후보가 복습한 카드를 덮지 않게). 화면은 돌려받은 하루가 그대로임으로 안다
      const key = keyOf(item.id, 'read');
      if (!d.cards[key] && d.elsewhere?.includes(key)) {
        if (sense.card?.itemId !== item.id || sense.card.dir !== 'read') return false;
        d.cards[key] = sense.card;
        d.elsewhere = d.elsewhere.filter((k) => k !== key);
        // 완료 요약의 날짜별 수가 이 카드를 두 번 세지 않게, 싣지 않은 카드로 세어 둔 자리에서 뺀다
        const n = sense.card.status === 'active' && sense.card.dueDay !== undefined ? Math.max(1, Math.min(sense.card.dueDay, sense.card.checkDay ?? Infinity) - d.day) : 0;
        if (n >= 1 && n <= d.others.length && d.others[n - 1]! > 0) d.others[n - 1]!--;
        if (!d.met.includes(item.id)) d.met.push(item.id);
      }
      if (!d.items[item.id]) {
        d.items[item.id] = item;
        if (!d.met.includes(item.id)) d.met.push(item.id);
        // 하루가 모르던 사전·직접 넣은 뜻: 저장소에 있는지 하루는 알 수 없으므로 함께 쓴다(오늘 거두어 없앤 뜻을 다시 선택할 때 항목 없는 카드가 생기지 않게)
        if (item.by === 'dict' || item.by === 'user') (d.changes.items ??= []).push({ ...item, lang: item.lang ?? pack.lang });
      }
    }
    let made: { items: string[]; variants: string[] } | undefined;
    if (!item && sense.entry) {
      // 자료실의 행: 올라와 만난 항목이 되고 예문은 교체 문장이 된다
      // 뜻 찾기가 자료실의 행으로 낸 뜻은 아직 저장된 항목이 아니다(저장돼 있으면 '내 것'으로 나온다). 하루가 옛 사본을 들고 있어도 행의 것을 쓴다
      const up = promote(sense.entry, '', d.day);
      item = up.item;
      d.items[item.id] = item;
      (d.changes.items ??= []).push(item);
      (d.changes.variants ??= []).push(...up.variants);
      // 오늘 이 글에서 올라온 자료실의 행: 거두면 항목과 예문까지 없앤다(남으면 덱이 만난 말로 센다)
      made = { items: [item.id], variants: up.variants.map((v) => v.id) };
    }
    if (!item && sense.newId && sense.ko.trim()) {
      item = { id: sense.newId, rev: 1, kind: sense.kind, lemma: sense.lemma, ko: sense.ko, by: 'dict', lang: pack.lang, met: d.day };
      if (sense.band !== undefined) item.attrs = { level: { v: String(sense.band), by: 'source', src: '사전' } };
      // 사전에서 선택한 뜻은 저장소의 항목이 된다(0.6.0: 글은 항목을 들지 않는다)
      (d.changes.items ??= []).push(item);
    }
    if (!item) return false;
    // 같은 자리에서 앞서 선택한 다른 뜻은 이 뜻으로 바뀐다
    takeBack(d, c, pack, line, sense.r, item.id);
    hang(d, c, pack, p, e.line, item, sense.r, (e.rank ?? 0) === 0, made);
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
    (d.changes.items ??= []).push(item);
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
