// 단어(0.7.0, DESIGN 8.5): 단어 넣기, 모르는 단어와 문장을 기다리는 단어, 바깥 AI와 주고받기, 말하기로 넘어가기, 급수의 표.
// 카드는 언제나 문장 속에서 나온다(원칙 4): 문장은 낱말 파일의 예문, 내 글의 줄, 사용자가 적은 문장, 받은 답에서 오고, 없으면 기다린다
import type { Answer, Card, Changes, Clock, Deck, DictEntry, Item, Lang, LevelRow, LibEntry, Pack, Range, Snapshot, Variant, WordChoice, WordHit, WordLine, WordPlace } from './types.ts';
import { adopt, libCandidate, naturalDir } from './decks.ts';
import { findForm, isZh, libKey } from './libkeys.ts';
import { findInflected, lemmaKeys } from './forms.ts';
import { cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { buildIndex, hasSentence, speakable } from './sentences.ts';
import { statusOf } from './notebook.ts';
import { aliasId, lineRef, packItems, sentenceId } from './util.ts';

export const WORDS_IN = { lines: 200, places: 2, speakPerDay: 2, speakReps: 3, speakDays: 7 };

const HAN = /[\u3400-\u9fff]/;
const sameLang = (a: Lang, b: Lang) => isZh(a) === isZh(b);
const keysOf = (l: Pick<WordLine, 'lang' | 'word'>): string[] => (isZh(l.lang) || /\s/.test(l.word) ? [libKey(l.lang, l.word)] : [...new Set([libKey(l.lang, l.word), ...lemmaKeys(l.lang, l.word)])]);
const placeOf = (lang: Lang, lemma: string, text: string): Range[] | null => findForm(lang, lemma, text) ?? findInflected(lang, lemma, text);

/** 붙여 넣은 글을 줄로: `단어`, `단어: 뜻`, `단어<탭>뜻`. 번호와 글머리표는 뗀다. 글자가 없는 줄과 겹친 단어는 빼고 200줄까지 */
export function parseWords(text: string): WordLine[] {
  const out: WordLine[] = [];
  const seen = new Set<string>();
  for (const raw0 of text.split(/\r?\n/)) {
    const raw = raw0.trim();
    const body = raw.replace(/^(?:[-*•·]|\d+[.)])\s*/, '');
    const cut = /\t|\s*[:：=]\s*|\s+[-–—]\s+/.exec(body);
    const word = (cut ? body.slice(0, cut.index) : body).trim();
    const ko = cut ? body.slice(cut.index + cut[0].length).trim() : '';
    const lang: Lang | null = HAN.test(word) ? 'zh-TW' : /[A-Za-z]/.test(word) ? 'en' : null;
    if (!lang || word.length > 60) continue;
    const key = `${isZh(lang) ? 'zh' : 'en'}:${libKey(lang, word)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ lang, word, ...(ko ? { ko } : {}), raw });
    if (out.length >= WORDS_IN.lines) break;
  }
  return out;
}

export function wordKeys(lines: WordLine[]): { lang: Lang; keys: string[] }[] {
  return lines.map((l) => ({ lang: l.lang, keys: keysOf(l) }));
}

/** 저장된 항목과 대화 묶음의 항목(합쳐진 것은 뺀다) */
function known(s: Snapshot): Item[] {
  const started = startedPacks(s);
  return [...packItems(s.packs.filter((p) => started.has(p.id))).values(), ...s.items.filter((it) => it.by && it.lang && !aliasId(it))];
}

export function findWords(lines: WordLine[], s: Snapshot, lib: LibEntry[], dict: DictEntry[]): WordHit[] {
  const mine = known(s).filter((it) => !it.name && it.kind !== 'pattern');
  const have = new Set(s.items.map((it) => it.id));
  const carded = new Set(s.cards.map((c) => c.itemId));
  const started = startedPacks(s);
  const texts = s.packs.filter((p) => p.source.type === 'pasted' && started.has(p.id));
  const byKey = new Map(dict.map((d) => [d.key, d]));
  return lines.map((line): WordHit => {
    const keys = keysOf(line);
    const choices: WordChoice[] = [];
    let found: string | undefined;
    const hit = (key: string, lemma: string) => { if (found === undefined && key !== keys[0]) found = lemma; };
    if (line.ko) choices.push({ from: 'typed', ko: line.ko });
    for (const it of mine) {
      const k = it.lang ? libKey(it.lang, it.lemma) : '';
      if (!it.lang || !sameLang(it.lang, line.lang) || !keys.includes(k)) continue;
      choices.push({ from: 'mine', item: it, card: carded.has(it.id) });
      hit(k, it.lemma);
    }
    for (const e of lib.filter((x) => sameLang(x.lang, line.lang) && keys.includes(x.key) && !have.has(x.id)).sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key) || (a.sense ?? 1) - (b.sense ?? 1))) {
      choices.push({ from: 'library', entry: e, usable: e.ex.some((x) => !x.bad) });
      hit(e.key, e.lemma);
    }
    if (!isZh(line.lang)) {
      for (const key of keys) {
        const d = byKey.get(key);
        (d?.ko ?? []).forEach((ko, i) => {
          // 사전의 뜻이 항목이 될 때의 id는 읽다가 선택할 때와 같다. 그 id가 다른 뜻으로 쓰였으면 100씩 민다
          let n = i + 1;
          const used = (id: string) => s.items.find((it) => it.id === id);
          while (used(`${line.lang}:${key}:d${n}`) && used(`${line.lang}:${key}:d${n}`)!.ko !== ko) n += 100;
          if (used(`${line.lang}:${key}:d${n}`) || choices.some((x) => x.from === 'dict' && x.lemma === key && x.ko === ko)) return;
          choices.push({ from: 'dict', newId: `${line.lang}:${key}:d${n}`, lemma: key, ko, ...(d!.band !== undefined ? { band: d!.band } : {}) });
          hit(key, key);
        });
      }
    }
    // 내 글에서 그 단어가 든 줄(영어, 읽기 시작한 글)
    const places: WordPlace[] = [];
    if (!isZh(line.lang)) {
      const lemma = found ?? line.word;
      for (const p of texts) for (const l of p.lines) {
        const r = places.length < WORDS_IN.places ? placeOf(p.lang, lemma, l.text) : null;
        if (r) places.push({ packId: p.id, line: l.id, r });
      }
    }
    return { line, ...(found !== undefined ? { found } : {}), choices, places };
  });
}

const merge = (a: Changes, b: Changes): Changes => {
  const out = { ...a, cards: [...a.cards, ...b.cards], removedCards: [...a.removedCards, ...b.removedCards], marks: [...a.marks, ...b.marks], flags: [...a.flags, ...b.flags] };
  for (const k of ['items', 'variants', 'packs', 'removedVariants'] as const) if (b[k]) (out[k] as unknown[] | undefined) = [...((a[k] as unknown[] | undefined) ?? []), ...(b[k] as unknown[])];
  if (b.settings) out.settings = { ...a.settings, ...b.settings };
  return out;
};
const byId = <T extends { id: string }>(old: T[], add: T[] = []): T[] => [...new Map([...old, ...add].map((x) => [x.id, x])).values()];
/** 변경을 넣은 모습(카드, 항목, 문장, 글, 설정만) */
function after(s: Snapshot, ch: Changes): Snapshot {
  const cards = new Map(s.cards.map((c) => [`${c.itemId}|${c.dir}`, c]));
  for (const c of ch.cards) cards.set(`${c.itemId}|${c.dir}`, c);
  return { ...s, cards: [...cards.values()], items: byId(s.items, ch.items), variants: byId(s.variants, ch.variants).filter((v) => !ch.removedVariants?.includes(v.id)), packs: byId(s.packs, ch.packs), settings: ch.settings ? { ...s.settings, ...ch.settings } : s.settings };
}

/** 그 항목에 더하는 문장(사용자가 적었거나 받은 답의 것). ID는 `v:<항목>:own-<n>`. 그 단어가 없는 문장은 null */
function ownSentence(s: Snapshot, item: Item, sentence: { text: string; ko?: string }, origin: 'user' | 'ai'): Variant | null {
  const text = sentence.text.trim();
  const r = item.lang && text ? placeOf(item.lang, item.lemma, text) : null;
  if (!r) return null;
  let n = 1;
  while (s.variants.some((v) => v.id === `v:${item.id}:own-${n}`)) n++;
  return { id: `v:${item.id}:own-${n}`, item: item.id, text, ko: sentence.ko?.trim() ?? '', r, origin };
}

/** 항목에 직접 넣은 후보를 만든다(카드가 하나도 없을 때만). 처음 문장은 주어진 것 */
function candidate(s: Snapshot, item: Item, day: number, srcRef: string | undefined): Card[] {
  return s.cards.some((c) => c.itemId === item.id) || !item.lang ? [] : [libCandidate(item.id, naturalDir(item.lang), day, srcRef)];
}

export function takeWord(s: Snapshot, hit: WordHit, choice: number, c: Clock, sentence?: { text: string; ko?: string }): Changes {
  const pick = hit.choices[choice];
  if (!pick) return emptyChanges();
  const day = todayOf(s, c);
  const { lang } = hit.line;
  let ch = emptyChanges();
  let item: Item | undefined;
  if (pick.from === 'mine') item = pick.item.lang ? pick.item : { ...pick.item, lang };
  else if (pick.from === 'library') {
    // 낱말 파일의 행: 올라오고 예문과 함께 후보가 된다(검색의 '복습에 넣기'와 같다)
    ch = adopt(s, pick.entry, c);
    item = ch.items?.[0] ?? s.items.find((it) => it.id === pick.entry.id);
  } else {
    const key = pick.from === 'dict' ? pick.lemma : libKey(lang, hit.line.word);
    const id = pick.from === 'dict' ? pick.newId : `${lang}:${key}:m${c.ms.toString(36)}`;
    item = s.items.find((it) => it.id === id) ?? { id, rev: 1, kind: /\s/.test(key) ? 'expr' : 'word', lemma: pick.from === 'dict' ? pick.lemma : hit.line.word, ko: pick.ko, by: pick.from === 'dict' ? 'dict' : 'user', lang, met: day, ...(pick.from === 'dict' && pick.band !== undefined ? { attrs: { level: { v: String(pick.band), by: 'source' as const, src: '사전' } } } : {}) };
    if (!s.items.some((it) => it.id === id)) ch.items = [item];
  }
  if (!item) return ch;
  let now = after(s, ch);
  // 사용자가 적은 문장
  const own = sentence ? ownSentence(now, item, sentence, 'user') : null;
  if (own) ch.variants = [...(ch.variants ?? []), own];
  now = after(s, ch);
  // 쓸 문장이 없으면 내 글의 줄에 건다(영어). 문장의 사본은 만들지 않는다
  const index = buildIndex(now.packs, now.variants, startedPacks(now), now.flags, now.items);
  let first: string | undefined = (index.byItem[item.id] ?? [])[0]?.ref;
  if (own) first = own.id;
  if (first === undefined && hit.places.length) {
    const packs = new Map<string, Pack>();
    for (const pl of hit.places) {
      const p = packs.get(pl.packId) ?? structuredClone(now.packs.find((x) => x.id === pl.packId));
      const line = p?.lines.find((l) => l.id === pl.line);
      if (!p || !line) continue;
      if (!line.spans.some((sp) => sp.item === item!.id)) line.spans.push({ item: item.id, r: pl.r });
      packs.set(p.id, p);
      first ??= lineRef(p.id, line.id);
    }
    if (packs.size) ch.packs = [...packs.values()];
  }
  // 문장이 없어도 후보는 생긴다: 묻지 않고 기다리며, 문장을 기다리는 단어로 모인다
  if (!ch.cards.length) ch.cards = candidate(now, item, day, first);
  return ch;
}

export function takeWords(s: Snapshot, picks: { hit: WordHit; choice: number; sentence?: { text: string; ko?: string } }[], c: Clock): Changes {
  let all = emptyChanges();
  let now = s;
  picks.slice(0, WORDS_IN.lines * 2).forEach((p, i) => {
    // 같은 순간에 넣는 직접 넣은 뜻들의 ID가 겹치지 않게 순번만큼 민다
    const ch = takeWord(now, p.hit, p.choice, { ...c, ms: c.ms + i }, p.sentence);
    all = merge(all, ch);
    now = after(now, ch);
  });
  all.cards = [...new Map(all.cards.map((k) => [`${k.itemId}|${k.dir}`, k])).values()];
  for (const k of ['items', 'variants', 'packs'] as const) if (all[k]) (all[k] as { id: string }[]) = byId([], all[k] as { id: string }[]);
  return all;
}

const itemOf = (s: Snapshot, id: string): Item | undefined => s.items.find((it) => it.id === id && it.by && it.lang) ?? packItems(s.packs).get(id);

export function addSentence(s: Snapshot, itemId: string, sentence: { text: string; ko?: string }, c: Clock, origin: 'user' | 'ai' = 'user'): Changes {
  const item = itemOf(s, itemId);
  const v = item ? ownSentence(s, item, sentence, origin) : null;
  if (!item || !v) return emptyChanges();
  const ch = emptyChanges();
  ch.variants = [v];
  // 처음 문장이 없던 카드는 이 문장으로 처음 묻는다. 카드가 없는 저장된 단어는 후보가 된다
  ch.cards = s.cards.filter((k) => k.itemId === itemId && k.srcRef === undefined).map((k) => ({ ...k, srcRef: v.id }));
  if (!s.cards.some((k) => k.itemId === itemId) && item.by) ch.cards = candidate(s, item, todayOf(s, c), v.id);
  return ch;
}

export function removeSentence(s: Snapshot, sentenceRef: string, _c: Clock): Changes {
  if (sentenceId(sentenceRef).kind !== 'own' || !s.variants.some((v) => v.id === sentenceRef)) return emptyChanges();
  const ch = emptyChanges();
  ch.removedVariants = [sentenceRef];
  ch.cards = s.cards.filter((k) => k.srcRef === sentenceRef).map(({ srcRef: _s, ...k }) => k);
  return ch;
}

export function askLater(s: Snapshot, lines: WordLine[], on: boolean): Changes {
  const key = (x: { lang: Lang; word: string }) => `${isZh(x.lang) ? 'zh' : 'en'}:${libKey(x.lang, x.word)}`;
  const drop = new Set(lines.map(key));
  const rest = (s.settings.asked ?? []).filter((x) => !drop.has(key(x)));
  return { ...emptyChanges(), settings: { asked: on ? [...rest, ...lines.map(({ lang, word }) => ({ lang, word }))] : rest } };
}

export function unknownWords(s: Snapshot): WordLine[] {
  const out: WordLine[] = (s.settings.asked ?? []).map((x) => ({ lang: x.lang, word: x.word }));
  const seen = new Set(out.map((x) => `${x.lang}:${libKey(x.lang, x.word)}`));
  // 글에서 뜻 없이 표시만 한 단어
  for (const p of s.progress) {
    const pack = p.unknown?.length ? s.packs.find((x) => x.id === p.packId) : undefined;
    for (const u of pack ? p.unknown! : []) {
      const k = `${pack!.lang}:${libKey(pack!.lang, u.word)}`;
      if (!seen.has(k)) { seen.add(k); out.push({ lang: pack!.lang, word: u.word }); }
    }
  }
  // 뜻은 있는데 물을 문장이 없는 단어: 저장된 항목(낱말 파일, 사전, 직접 넣은 뜻) 가운데 카드가 있고 어느 카드에도 쓸 문장이 없는 것.
  // 대화 묶음(교재)의 단어는 넣지 않는다: 그 뜻은 밖으로 보내지 않는다
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const cards = new Map<string, Card[]>();
  for (const k of s.cards) cards.set(k.itemId, [...(cards.get(k.itemId) ?? []), k]);
  for (const it of s.items) {
    const own = it.by && it.lang && !aliasId(it) ? cards.get(it.id) : undefined;
    if (!own || own.some((k) => hasSentence(k, index)) || own.every((k) => k.status === 'suspended')) continue;
    out.push({ lang: it.lang!, word: it.lemma, ko: it.ko, itemId: it.id });
  }
  return out;
}

export function askFor(lines: WordLine[]): string {
  const zh = lines.some((x) => isZh(x.lang));
  const en = lines.some((x) => !isZh(x.lang));
  return [
    '아래 단어마다 한 줄씩, 이 모양으로만 답해 주세요. 다른 말은 쓰지 않습니다.',
    '단어 | 읽기 | 뜻 | 예문 | 예문의 번역',
    '- 뜻과 번역은 한국어. 뜻은 짧게.',
    "- '단어 = 뜻'으로 적힌 것은 그 뜻으로 쓰인 예문을 써 주세요. 뜻 칸에는 그 뜻을 그대로 적습니다.",
    '- 예문은 짧고 쉬운 한 문장. 그 단어가 그대로 들어 있어야 합니다.',
    ...(zh ? ['- 중국어: 번체자, 대만에서 쓰는 말과 읽기. 읽기는 성조 부호가 있는 병음(예: lèsè). 단어는 받은 글자 그대로 적습니다.'] : []),
    ...(en ? ['- 영어: 읽기 칸은 비워 둡니다.'] : []),
    '',
    ...lines.map((x) => (x.ko ? `${x.word} = ${x.ko}` : x.word)),
  ].join('\n');
}

export function readAnswer(text: string, asked: WordLine[]): Answer[] {
  const out: Answer[] = [];
  const done = new Set<WordLine>();
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.includes('|') || /^[\s|:-]+$/.test(raw)) continue;
    const cells = raw.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((x) => x.trim());
    const [word = '', read = '', ko = '', ex = '', exKo = ''] = cells;
    const lang: Lang = HAN.test(word) ? 'zh-TW' : 'en';
    const line = asked.find((x) => !done.has(x) && sameLang(x.lang, lang) && libKey(x.lang, x.word) === libKey(lang, word.replace(/\s*=.*$/, '')));
    // 묻지 않은 단어와 뜻이 빈 줄은 버린다. 뜻을 아는 단어는 사용자의 뜻을 둔다
    if (!line || !(line.ko ?? ko)) continue;
    done.add(line);
    const dropped: Answer['dropped'] = [];
    const a: Answer = { word: line.word, lang: line.lang, ko: line.ko ?? ko, dropped, ...(line.itemId !== undefined ? { itemId: line.itemId } : {}) };
    if (isZh(line.lang) && read) {
      if (syllables(line.word, read)) a.read = read;
      else dropped.push('read: 음절 수');
    }
    if (ex) {
      const r = placeOf(line.lang, line.word, ex);
      if (r) a.ex = { text: ex, ...(exKo ? { ko: exKo } : {}), r };
      else dropped.push('ex: 그 말 없음');
    }
    out.push(a);
  }
  return out;
}

export function takeAnswers(s: Snapshot, answers: Answer[], c: Clock): Changes {
  let all = emptyChanges();
  let now = s;
  const day = todayOf(s, c);
  answers.forEach((a, i) => {
    let ch = emptyChanges();
    let item = a.itemId !== undefined ? itemOf(now, a.itemId) : undefined;
    if (a.itemId !== undefined && !item) return;
    if (!item) {
      // 받은 답으로 만든 항목: 직접 넣은 뜻이고 출처를 적는다(원칙 10)
      item = { id: `${a.lang}:${libKey(a.lang, a.word)}:m${(c.ms + i).toString(36)}`, rev: 1, kind: /\s/.test(a.word) ? 'expr' : 'word', lemma: a.word, ko: a.ko, by: 'user', lang: a.lang, met: day, attrs: { from: { v: 'answer', by: 'source', src: '받은 답' } }, ...(a.read ? { read: a.read } : {}) };
      ch.items = [item];
    }
    const mid = after(now, ch);
    const more = a.ex ? addSentence(mid, item.id, a.ex, c, 'ai') : emptyChanges();
    ch = merge(ch, more);
    if (!ch.cards.length) ch.cards = candidate(after(now, ch), item, day, ch.variants?.[0]?.id);
    all = merge(all, ch);
    now = after(now, ch);
  });
  // 넣은 단어는 모르는 단어의 목록에서 빠진다
  const took = answers.filter((a) => a.itemId === undefined);
  if (took.length) all.settings = askLater(now, took.map((a) => ({ lang: a.lang, word: a.word })), false).settings;
  return all;
}

/**
 * 말하기로 넘어가기(중국어): 자료실의 단어의 듣기 카드가 익었으면(3번 이상 복습, 마지막이 알았음, 간격 7일 이상) 같은 단어의 말하기 후보.
 * 낼 문장은 번역이 있고 짧은 예문이다. 기다리는 말하기 후보가 있으면 그만큼 덜 만든다
 */
export function toSpeak(s: Snapshot, day: number, n: number): Card[] {
  const items = new Map(s.items.filter((it) => it.by === 'library' && it.lang && isZh(it.lang) && !aliasId(it)).map((it) => [it.id, it]));
  const spoken = new Set(s.cards.filter((k) => k.dir === 'produce').map((k) => k.itemId));
  const waiting = s.cards.filter((k) => k.dir === 'produce' && k.status === 'candidate' && items.has(k.itemId)).length;
  const out: Card[] = [];
  for (const k of [...s.cards].sort((a, b) => (a.lastDay ?? 0) - (b.lastDay ?? 0) || (a.itemId < b.itemId ? -1 : 1))) {
    if (out.length >= n - waiting) break;
    if (k.dir !== 'listen' || k.status !== 'active' || !items.has(k.itemId) || spoken.has(k.itemId)) continue;
    if (k.reps < WORDS_IN.speakReps || k.lastGrade !== 3 || (k.dueDay ?? 0) - (k.lastDay ?? 0) < WORDS_IN.speakDays) continue;
    const v = s.variants.filter((x) => x.item === k.itemId && speakable(x, 'zh-TW')).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    if (!v || s.flags.some((f) => f.sentenceRef === v.id && !f.resolved)) continue;
    out.push({ itemId: k.itemId, dir: 'produce', status: 'candidate', priority: 2, pinned: true, evidenceAt: [day], srcRef: v.id, reps: 0, lapses: 0, shown: {} });
  }
  return out;
}

/** 덱 시트의 급수마다 한 줄. 카드 없이 아는 단어(확인에서 알았음, 글에서 만남)는 익힘으로 센다 */
export function levelTable(s: Snapshot, _deck: Deck, m: { ids: string[]; keys: string[]; levels: string[] }, c: Clock): LevelRow[] {
  const today = todayOf(s, c);
  const items = new Map(s.items.map((it) => [it.id, it]));
  const index = buildIndex(s.packs, s.variants, startedPacks(s), s.flags, s.items);
  const cards = new Map<string, Card[]>();
  for (const k of cardsOn(s, today)) cards.set(k.itemId, [...(cards.get(k.itemId) ?? []), k]);
  const rows = new Map<string, LevelRow>();
  m.ids.forEach((id, i) => {
    const level = m.levels[i] ?? '';
    const row = rows.get(level) ?? { level, total: 0, stable: 0, learning: 0, waiting: 0, weak: 0, unseen: 0 };
    rows.set(level, row);
    row.total++;
    const it = items.get(id);
    if (!it) return void row.unseen++;
    const own = cards.get(aliasId(it) ?? id) ?? [];
    if (!own.length) return void row.stable++;
    const st = own.map((k) => statusOf(k, today, hasSentence(k, index)));
    if (st.some((x) => x === 'weak' || x === 'held')) row.weak++;
    else if (st.some((x) => x === 'due' || x === 'learning')) row.learning++;
    else if (st.some((x) => x === 'waiting' || x === 'empty')) row.waiting++;
    else row.stable++;
  });
  const rank = (x: string) => (x === '' ? [1, ''] : [0, x.replace(/\d+/g, (d) => d.padStart(3, '0'))]) as [number, string];
  return [...rows.values()].sort((a, b) => rank(a.level)[0] - rank(b.level)[0] || (rank(a.level)[1] < rank(b.level)[1] ? -1 : 1));
}

const INIT = 'zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw]';
const FIN = 'iang|iong|uang|ueng|ang|eng|ing|ong|iao|ian|uai|uan|van|ai|ei|ao|ou|an|en|er|ia|ie|iu|in|ua|uo|ui|un|ve|vn|ue|a|o|e|i|u|v';
const SYL = new RegExp(`^(?:(?:${INIT})?(?:${FIN})|ng|m|n|r)$`);
/** 성조 부호를 떼고 ü를 v로: 글자 수는 그대로다 */
const bare = (x: string): string => [...x.toLowerCase()].map((ch) => { const d = ch.normalize('NFD'); return d.includes('\u0308') ? 'v' : d[0]!; }).join('');

/** 병음을 글자마다의 음절로. 가장 긴 음절부터 맞추고, 모음 앞의 n과 g는 뒤 음절의 것이다(fāngàn은 fā-ngàn이 아니라 fān-gàn, 나눔표가 있으면 그대로) */
export function syllables(lemma: string, read: string): string[] | null {
  if (/[/…]/.test(read)) return null;
  const out: string[] = [];
  for (const chunk of read.trim().split(/[\s'’\-·]+/).filter(Boolean)) {
    const plain = bare(chunk);
    if (plain.length !== chunk.length) return null;
    const rec = (i: number): number[] | null => {
      if (i === plain.length) return [];
      for (let j = Math.min(plain.length, i + 6); j > i; j--) {
        const m = plain.slice(i, j);
        if (!SYL.test(m) || (j < plain.length && 'aeiouv'.includes(plain[j]!) && m.length > 1 && 'ng'.includes(m.at(-1)!))) continue;
        const rest = rec(j);
        if (rest) return [j, ...rest];
      }
      return null;
    };
    const cuts = rec(0);
    if (!cuts) return null;
    let at = 0;
    for (const j of cuts) { out.push(chunk.slice(at, j)); at = j; }
  }
  return out.length === [...lemma].filter((ch) => HAN.test(ch)).length ? out : null;
}
