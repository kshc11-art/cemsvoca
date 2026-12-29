// 0.10.0 답 화면과 카드 뒷면의 쓰임 줄: 낱말 파일의 칸(Item.extra)에서 고른다. 새로 쓰는 것은 없다(원칙 1)
import type { Item, Lang, Use, UseKind } from './types.ts';

export const USES = { lines: 3, parts: 3 };

/** 칸의 이름 → 줄의 종류. 조각으로 나누는 칸(쉼표)과 통째로 보이는 칸 */
const LISTS: [key: string, kind: UseKind][] = [['colloc', 'colloc'], ['syn', 'near'], ['similar', 'near'], ['ant', 'opposite'], ['measure', 'measure'], ['formal', 'formal']];
const PAIRS: UseKind[] = ['near', 'opposite', 'formal'];
const NOTES: [key: string, kind: UseKind][] = [['literal', 'literal'], ['usage', 'usage'], ['error', 'error'], ['tw', 'tw'], ['en', 'gloss']];

/** 몰랐을 때: 왜 그 뜻인지와 헷갈리는 말이 먼저. 알았을 때: 어떻게 쓰는지가 먼저. 대만에서 다른 말을 쓰면 언제나 맨 앞, 영어 풀이는 언제나 맨 뒤 */
const ORDER: Record<'ok' | 'miss', UseKind[]> = {
  miss: ['tw', 'literal', 'near', 'opposite', 'error', 'usage', 'colloc', 'measure', 'formal', 'gloss'],
  ok: ['tw', 'colloc', 'measure', 'formal', 'usage', 'literal', 'near', 'opposite', 'error', 'gloss'],
};

const hangul = (t: string): boolean => /[가-힣]/.test(t);
const split = (v: string): string[] => v.split(/[,，、;；]/).map((t) => t.trim()).filter(Boolean);

/**
 * 흔한 오류의 칸: `*틀린 꼴 (X)`와 그 뒤의 `= 맞는 꼴`, `→ 맞는 꼴`만 틀린 꼴로 읽는다. 괄호의 부호가 X가 아닌 줄(동일, O, 영국식, 명사)은
 * 오류가 아니라 설명이고, 그 밖의 모양도 확실하지 않으므로 적힌 대로 보인다(줄을 긋지 않는다)
 */
function errorOf(text: string): Use {
  const m = /^\*\s*([^()*]+?)\s*\(X\)(?:\s*(?:=|→|->)\s*([^()*=→]+))?$/.exec(text);
  if (!m) return { kind: 'error', parts: [{ text }], say: false, note: true };
  return { kind: 'error', parts: [m[2] ? { text: m[1]!, right: m[2].trim() } : { text: m[1]! }], say: false, wrong: true };
}

/**
 * 항목의 칸에서 쓰임 줄의 재료를 모두 뽑는다(종류마다 한 줄). 조각은 적힌 그대로다: 낱말 하나뿐인 연어에 기본형을 붙여 구를 짓지 않는다.
 * koOf는 비슷한 말과 반대말의 뜻을 아는 대로 준다. 같은 종류의 칸이 둘이면(비슷한 말, 비슷한 표현) 한 줄로 잇고 겹친 조각은 한 번만 낸다
 */
export function usesOf(item: Pick<Item, 'extra'>, _lang: Lang, koOf?: (lemma: string) => string | undefined): Use[] {
  const extra = item.extra ?? {};
  const out: Use[] = [];
  for (const [key, kind] of LISTS) {
    const texts = split(extra[key] ?? '');
    if (!texts.length) continue;
    const had = out.find((u) => u.kind === kind);
    const parts = texts.filter((t) => !had?.parts.some((p) => p.text === t)).map((text) => {
      const ko = PAIRS.includes(kind) ? koOf?.(text) : undefined;
      return ko ? { text, ko } : { text };
    });
    if (had) had.parts.push(...parts);
    else out.push({ kind, parts, say: true });
  }
  for (const [key, kind] of NOTES) {
    const text = (extra[key] ?? '').trim();
    if (!text) continue;
    // 대만에서 쓰는 말: 한자뿐이면 들을 수 있는 말이고, 설명이 섞였으면 적힌 대로
    if (kind === 'tw' && /^[\u4e00-\u9fff,，、/ ]+$/.test(text)) out.push({ kind, parts: text.split(/[,，、/ ]+/).filter(Boolean).map((t) => ({ text: t })), say: true });
    else out.push(kind === 'error' ? errorOf(text) : { kind, parts: [{ text }], say: false, note: true });
  }
  for (const u of out) if (!u.note && u.parts.some((p) => hangul(p.text))) u.say = false;
  return out;
}

/**
 * 보일 줄: 셋까지, 줄마다 조각 셋까지. 뜻을 아는 조각이 먼저다. 헷갈리는 말은 뜻과 함께 보여야 쓸모가 있어,
 * 뜻을 아는 조각이 하나도 없는 비슷한 말·반대말·격식의 짝은 다른 줄 뒤로 간다
 */
export function pickUses(uses: Use[], after: 'ok' | 'miss'): Use[] {
  const order = ORDER[after];
  const bare = (u: Use) => Number(PAIRS.includes(u.kind) && !u.parts.some((p) => p.ko));
  return [...uses]
    .sort((a, b) => bare(a) - bare(b) || order.indexOf(a.kind) - order.indexOf(b.kind))
    .slice(0, USES.lines)
    .map((u) => {
      if (u.note || u.wrong) return u;
      // 짝은 뜻을 아는 것만 보인다(하나도 모르면 적힌 대로). 뜻 없는 짝은 '자세히'에 있다
      const known = PAIRS.includes(u.kind) ? u.parts.filter((p) => p.ko) : [];
      return { ...u, parts: (known.length ? known : u.parts).slice(0, USES.parts) };
    });
}

/**
 * 저장 층이 찾은 짝의 뜻을 얹는다(`store.library.partnersOf`가 주는 그 항목의 표: 적힌 글 → 뜻). 엔진이 이미 아는 뜻은 둔다.
 * 화면은 `pickUses(withKo(target.uses, ko[item.id]), after)`로 쓴다: 하루와 판에 저장하지 않는다
 */
export function withKo(uses: Use[], ko: Record<string, string> | undefined): Use[] {
  if (!ko) return uses;
  return uses.map((u) => (PAIRS.includes(u.kind) ? { ...u, parts: u.parts.map((p) => (p.ko || !ko[p.text] ? p : { ...p, ko: ko[p.text] })) } : u));
}

/** 만난 말의 뜻을 기본형으로 찾는 표(같은 기본형이 여럿이면 앞의 것) */
export function koByLemma(items: Iterable<Pick<Item, 'lemma' | 'ko'>>): (lemma: string) => string | undefined {
  const map = new Map<string, string>();
  for (const it of items) if (!map.has(it.lemma.toLowerCase())) map.set(it.lemma.toLowerCase(), it.ko);
  return (lemma) => map.get(lemma.toLowerCase());
}
