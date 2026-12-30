// 단어(0.7.0, DESIGN 8.5): 단어 넣기, 모르는 단어와 문장을 기다리는 단어, 바깥 AI와 주고받기, 말하기로 넘어가기, 급수의 표.
// 카드는 언제나 문장 속에서 나온다(원칙 4): 문장은 낱말 파일의 예문, 내 글의 줄, 사용자가 적은 문장, 받은 답에서 오고, 없으면 기다린다
import type { Card, Changes, Clock, Deck, DictEntry, Item, Lang, LevelRow, LibEntry, Pack, Range, Snapshot, Variant, WordChoice, WordHit, WordLine, WordPlace } from './types.ts';
import { adopt, libCandidate, naturalDir } from './decks.ts';
import { findForm, isZh, libKey } from './libkeys.ts';
import { findInflected, lemmaKeys, phraseKeys } from './forms.ts';
import { cardsOn, emptyChanges, startedPacks, todayOf } from './plan.ts';
import { buildIndex, hasSentence, speakable, best } from './sentences.ts';
import { statusOf } from './notebook.ts';
import { aliasId, lineRef, packItems, sentenceId, OWN_ID } from './util.ts';
import { syllables } from './answers.ts';

export const WORDS_IN = { lines: 200, places: 2, speakPerDay: 2, speakReps: 3, speakDays: 7 };

export const HAN = /[\u3400-\u9fff]/;
export const sameLang = (a: Lang, b: Lang) => isZh(a) === isZh(b);
/** 찾을 열쇠: 적은 꼴, 영어 단어의 기본형, 활용된 표현의 기본형(gave up → give up) */
const keysOf = (l: Pick<WordLine, 'lang' | 'word'>): string[] => {
  const own = libKey(l.lang, l.word);
  if (isZh(l.lang)) return [own];
  if (!/\s/.test(l.word)) return [...new Set([own, ...lemmaKeys(l.lang, l.word)])];
  const whole = phraseKeys(l.lang, l.word, 0).filter((k) => k.r[0]![0] === 0 && k.r.at(-1)![1] === l.word.length).map((k) => k.key);
  return [...new Set([own, ...whole])];
};
export const placeOf = (lang: Lang, lemma: string, text: string): Range[] | null => findForm(lang, lemma, text) ?? findInflected(lang, lemma, text);

const HANGUL = /[\uac00-\ud7a3]/;
const langOf = (word: string): Lang | null => (HAN.test(word) ? 'zh-TW' : /[A-Za-z]/.test(word) ? 'en' : null);
const PY = "A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü";
const TONED = /[\u0300\u0301\u0304\u030c]/;
/**
 * 한 줄에서 단어와 뜻, 읽기를 가른다. 공책과 표에 적는 모양들: `단어: 뜻`, `단어<탭>뜻`, `단어<탭>병음<탭>뜻`, `단어 뜻`, `단어(뜻)`,
 * `단어 병음 뜻`, `단어(병음) 뜻`, `단어 [병음] 뜻`. 글머리표(①, ※, –), 낫표, 끝의 고리점, 주음 부호는 뗀다.
 * 가르고도 단어나 뜻에 병음이나 괄호가 남았으면 doubt: 화면이 그 줄을 미리 고르지 않는다
 */
function splitLine(body0: string): { words: string[]; ko: string; read?: string; doubt?: true } {
  const body = body0.replace(/^[\s①-⑳※·•*▶▷■□◆◇○●–—-]+/, '').replace(/[「」『』]/g, '').replace(/[。．]\s*$/, '').replace(/[\u3105-\u312f\u02ca\u02c7\u02cb\u02d9][\u3105-\u312f\u02ca\u02c7\u02cb\u02d9\s]*/g, ' ').trim();
  const cells = body.split('\t').map((x) => x.trim()).filter(Boolean);
  let word: string;
  let ko = '';
  let read: string | undefined;
  /** 그 단어의 병음이면 받는다: 성조 부호가 있으면 읽기로, 없으면 떼기만 한다. 병음이 아니면 false */
  const pinyin = (w: string, py: string): boolean => {
    const syl = syllables(w, py.trim());
    if (!syl) return false;
    if (syl.length === 1 || TONED.test(py.normalize('NFD'))) read = py.trim();
    return true;
  };
  if (cells.length >= 3 && HAN.test(cells[0]!) && pinyin(cells[0]!, cells[1]!)) [word, ko] = [cells[0]!, cells.slice(2).join(' ')];
  else if (cells.length >= 2) [word, ko] = [cells[0]!, cells.slice(1).join(' ')];
  else {
    const cut = /\s*[:：=]\s*|\s+[-–—]\s+/.exec(body);
    word = (cut ? body.slice(0, cut.index) : body).trim();
    ko = cut ? body.slice(cut.index + cut[0].length).trim() : '';
    // 한글로 끝나면 그것이 뜻이다. 뜻이 괄호 안에 있었으면 닫는 괄호도 뗀다
    const h = cut ? -1 : word.search(HANGUL);
    if (h > 0) {
      const opened = /[([（]\s*$/.test(word.slice(0, h));
      ko = word.slice(h).trim();
      if (opened) ko = ko.replace(/[)\]）]\s*$/, '').trim();
      word = word.slice(0, h).replace(/[([（,，]\s*$/, '').trim();
    }
  }
  // 뜻이 앞에 온 줄(위험: 危險, 지하철<탭>捷運): 한쪽이 한글뿐이고 다른 쪽이 한자일 때만 바꿔 읽는다
  if (HANGUL.test(word) && !HAN.test(word) && HAN.test(ko) && !HANGUL.test(ko)) [word, ko] = [ko, word];
  // 단어 뒤의 병음: 빈칸 뒤, 괄호 안. 영어 단어 뒤의 괄호(품사 같은 것)는 뗀다
  const py = HAN.test(word) && !/[,，、;]/.test(word) ? new RegExp(`^([\\u3400-\\u9fff]+)\\s*(?:[(\\[（]\\s*([${PY}\\s'’]+?)\\s*[)\\]）]|\\s+([${PY}\\s'’]+))$`).exec(word) : null;
  if (py && pinyin(py[1]!, py[2] ?? py[3]!)) word = py[1]!;
  if (!HAN.test(word)) word = word.replace(/\s*\([^)]*\)\s*$/, '').trim();
  // 쉼표로 이은 단어들: 뜻이 없고 모두 같은 언어의 단어일 때만 나눈다
  const parts = ko ? [] : word.split(/\s*[,，、;]\s*/).filter(Boolean);
  if (parts.length > 1 && parts.every((x) => langOf(x) === langOf(parts[0]!) && langOf(x) !== null && x.split(/\s+/).length <= 5) && !(langOf(parts[0]!) === 'zh-TW' && parts.some((x) => /[A-Za-z]/.test(x)))) return { words: parts, ko: '' };
  const doubt = (HAN.test(word) && /[^\u3400-\u9fff]/.test(word)) || /[[\]{}()（）]/.test(word) || /[[\]{}\t]/.test(ko) || TONED.test(ko.replace(/[\uac00-\ud7a3]/g, '').normalize('NFD'));
  return { words: [word], ko, ...(read ? { read } : {}), ...(doubt ? { doubt: true as const } : {}) };
}

/** 붙여 넣은 글을 줄로. 번호와 글머리표는 뗀다. 글자가 없는 줄과 겹친 단어는 빼고 200줄까지. 모르겠으면 줄을 그대로 둔다(raw에 적은 그대로가 있다) */
function scan(text: string): { lines: WordLine[]; skipped: { raw: string; why: string }[] } {
  const lines: WordLine[] = [];
  const skipped: { raw: string; why: string }[] = [];
  const seen = new Set<string>();
  for (const raw0 of text.split(/\r?\n/)) {
    const raw = raw0.trim();
    if (!raw) continue;
    const { words, ko, read, doubt } = splitLine(raw.replace(/^(?:[-*•·]|\d+[.)])\s*/, ''));
    for (const word of words) {
      const lang = langOf(word);
      const key = lang ? `${isZh(lang) ? 'zh' : 'en'}:${libKey(lang, word)}` : '';
      const why = !lang ? '글자 없음' : word.length > 60 ? '너무 긺' : seen.has(key) ? '같은 단어가 위에 있음' : lines.length >= WORDS_IN.lines ? `${WORDS_IN.lines}줄을 넘음` : '';
      if (why || !lang) { if (!skipped.some((x) => x.raw === raw)) skipped.push({ raw, why }); continue; }
      seen.add(key);
      lines.push({ lang, word, ...(ko ? { ko } : {}), ...(read ? { read } : {}), ...(doubt ? { doubt } : {}), raw });
    }
  }
  return { lines, skipped };
}

export const parseWords = (text: string): WordLine[] => scan(text).lines;
/** 읽지 못한 줄과 까닭(글자 없음, 너무 긺, 같은 단어가 위에 있음, 200줄을 넘음). 화면이 그 줄을 보여 준다 */
export const skippedWords = (text: string): { raw: string; why: string }[] => scan(text).skipped;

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
    const all = keysOf(line);
    const typed = all[0]!;
    // 확실한 기본형(불규칙 꼴: ran → run)은 적은 꼴보다 앞에 서고, 꼬리를 떼어 어림한 것은 적은 단어가 어디에도 없을 때만 쓴다(ladder를 lad로 보지 않게)
    const sure = isZh(line.lang) || /\s/.test(line.word) ? all.slice(1) : lemmaKeys(line.lang, line.word).slice(0, Math.max(0, lemmaKeys(line.lang, line.word).indexOf(typed)));
    const guessed = all.filter((k) => k !== typed && !sure.includes(k));
    const collect = (keys: string[]): { choices: WordChoice[]; found?: string } => {
      const choices: WordChoice[] = [];
      let found: string | undefined;
      const hit = (key: string, lemma: string) => { if (found === undefined && key !== typed) found = lemma; };
      for (const key of keys) for (const it of mine) {
        if (!it.lang || !sameLang(it.lang, line.lang) || libKey(it.lang, it.lemma) !== key) continue;
        choices.push({ from: 'mine', item: it, card: carded.has(it.id) });
        hit(key, it.lemma);
      }
      for (const e of lib.filter((x) => sameLang(x.lang, line.lang) && keys.includes(x.key) && !have.has(x.id)).sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key) || (a.sense ?? 1) - (b.sense ?? 1))) {
        choices.push({ from: 'library', entry: e, usable: e.ex.some((x) => !x.bad) });
        hit(e.key, e.lemma);
      }
      if (!isZh(line.lang)) {
        // 사전이 바탕말을 알려 준 단어(organisational → organization)는 바탕말의 뜻을 낸다
        const bases = keys.flatMap((k) => (byKey.get(k)?.base && !byKey.get(k)!.ko.length ? [byKey.get(k)!.base!] : []));
        for (const key of [...keys, ...bases]) {
          const d = byKey.get(key);
          (d?.ko ?? []).forEach((ko, i) => {
            // 사전의 뜻이 항목이 될 때의 id는 읽다가 선택할 때와 같다. 그 id가 다른 뜻으로 쓰였으면 100씩 민다
            let n = i + 1;
            const used = (id: string) => s.items.find((it) => it.id === id);
            // 그 뜻인지는 사전의 글로 견준다(사용자가 고친 항목이면 고치기 전의 값). 고친 적이 있는 뜻은 고친 글로 낸다
            const fixOf = (id: string) => s.marks.find((m) => m.itemId === id)?.fix?.ko;
            while (used(`${line.lang}:${key}:d${n}`) && (fixOf(`${line.lang}:${key}:d${n}`)?.old ?? used(`${line.lang}:${key}:d${n}`)!.ko) !== ko) n += 100;
            if (used(`${line.lang}:${key}:d${n}`) || choices.some((x) => x.from === 'dict' && x.lemma === key && x.ko === ko)) return;
            const fixed = fixOf(`${line.lang}:${key}:d${n}`);
            choices.push({ from: 'dict', newId: `${line.lang}:${key}:d${n}`, lemma: key, ko: fixed?.old === ko ? fixed.v : ko, ...(d!.band !== undefined ? { band: d!.band } : {}) });
            hit(key, key);
          });
        }
      }
      return { choices, ...(found !== undefined ? { found } : {}) };
    };
    let got = collect([...sure, typed]);
    if (!got.choices.length && guessed.length) got = collect([...sure, typed, ...guessed]);
    const found = got.found;
    const choices: WordChoice[] = [...(line.ko ? [{ from: 'typed' as const, ko: line.ko }] : []), ...got.choices];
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

export const merge = (a: Changes, b: Changes): Changes => {
  const out = { ...a, cards: [...a.cards, ...b.cards], removedCards: [...a.removedCards, ...b.removedCards], marks: [...a.marks, ...b.marks], flags: [...a.flags, ...b.flags] };
  for (const k of ['items', 'variants', 'packs', 'removedVariants'] as const) if (b[k]) (out[k] as unknown[] | undefined) = [...((a[k] as unknown[] | undefined) ?? []), ...(b[k] as unknown[])];
  if (b.settings) out.settings = { ...a.settings, ...b.settings };
  return out;
};
const byId = <T extends { id: string }>(old: T[], add: T[] = []): T[] => [...new Map([...old, ...add].map((x) => [x.id, x])).values()];
/** 변경을 넣은 모습(카드, 항목, 문장, 글, 설정만) */
export function after(s: Snapshot, ch: Changes): Snapshot {
  const cards = new Map(s.cards.map((c) => [`${c.itemId}|${c.dir}`, c]));
  for (const c of ch.cards) cards.set(`${c.itemId}|${c.dir}`, c);
  return { ...s, cards: [...cards.values()], items: byId(s.items, ch.items), variants: byId(s.variants, ch.variants).filter((v) => !ch.removedVariants?.includes(v.id)), packs: byId(s.packs, ch.packs), settings: ch.settings ? { ...s.settings, ...ch.settings } : s.settings };
}

/** 그 항목에 더하는 문장(사용자가 적었거나 받은 답의 것). ID는 `own:<항목>:<n>`(`v:`로 시작하지 않는다: sentenceId의 설명). 그 단어가 없는 문장은 null */
function ownSentence(s: Snapshot, item: Item, sentence: { text: string; ko?: string }, origin: 'user' | 'ai'): Variant | null {
  const text = sentence.text.trim();
  const r = item.lang && text ? placeOf(item.lang, item.lemma, text) : null;
  if (!r) return null;
  let n = 1;
  // 지운 문장의 번호는 다시 쓰지 않는다: 그 번호에 남은 제외 표시가 새 문장을 가리지 않게
  while (s.variants.some((v) => v.id === `own:${item.id}:${n}`) || s.flags.some((f) => f.sentenceRef === `own:${item.id}:${n}`)) n++;
  return { id: `own:${item.id}:${n}`, item: item.id, text, ko: sentence.ko?.trim() ?? '', r, origin };
}

/** 항목에 직접 넣은 후보를 만든다(카드가 하나도 없을 때만). 처음 문장은 주어진 것 */
export function candidate(s: Snapshot, item: Item, day: number, srcRef: string | undefined): Card[] {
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
    item = s.items.find((it) => it.id === id) ?? { id, rev: 1, kind: /\s/.test(key) ? 'expr' : 'word', lemma: pick.from === 'dict' ? pick.lemma : hit.line.word, ko: pick.ko, by: pick.from === 'dict' ? 'dict' : 'user', lang, met: day, ...(pick.from === 'typed' && hit.line.read ? { read: hit.line.read } : {}), ...(pick.from === 'dict' && pick.band !== undefined ? { attrs: { level: { v: String(pick.band), by: 'source' as const, src: '사전' } } } : {}) };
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
  let first: string | undefined = best(index.byItem[item.id] ?? [])?.ref;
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
  // 뜻이 생겼으니 물을 목록에 적어 둔 줄은 지운다
  const asked = s.settings.asked ?? [];
  const left = asked.filter((x) => !(sameLang(x.lang, item!.lang ?? lang) && libKey(x.lang, x.word) === libKey(item!.lang ?? lang, item!.lemma)) && !(sameLang(x.lang, lang) && libKey(x.lang, x.word) === libKey(lang, hit.line.word)));
  if (left.length !== asked.length) ch.settings = { asked: left };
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

export const itemOf = (s: Snapshot, id: string): Item | undefined => s.items.find((it) => it.id === id && it.by && it.lang) ?? packItems(s.packs).get(id);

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

/** 직접 만든 단어를 지운다(사용자가 이름으로 시킨 일). 파일, 사전, 대화의 단어는 지우지 않는다 */
export function removeWord(s: Snapshot, itemId: string, c: Clock): Changes {
  const ch = emptyChanges();
  if (s.items.find((it) => it.id === itemId)?.by !== 'user' || !OWN_ID.test(itemId)) return ch;
  ch.erased = [itemId];
  ch.removedItems = [itemId];
  ch.removedCards = s.cards.filter((k) => k.itemId === itemId).map((k) => ({ itemId, dir: k.dir }));
  ch.removedVariants = s.variants.filter((v) => v.item === itemId).map((v) => v.id);
  // 표시는 지우는 길이 없어 비운 것으로 덮는다
  if (s.marks.some((m) => m.itemId === itemId)) ch.marks = [{ itemId, at: c.ms }];
  ch.packs = s.packs.filter((p) => p.lines.some((l) => l.spans.some((sp) => sp.item === itemId))).map((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l, spans: l.spans.filter((sp) => sp.item !== itemId) })) }));
  return ch;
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
    if (k.reps < WORDS_IN.speakReps || (k.lastGrade ?? 0) < 3 || (k.dueDay ?? 0) - (k.lastDay ?? 0) < WORDS_IN.speakDays) continue;
    // 쓸 수 있는 첫 예문(제외한 것은 건너뛴다)
    const v = s.variants.filter((x) => x.item === k.itemId && speakable(x, 'zh-TW') && !s.flags.some((f) => f.sentenceRef === x.id && !f.resolved)).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
    if (!v) continue;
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
