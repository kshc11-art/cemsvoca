// 0.10.0 답 화면과 카드 뒷면의 쓰임 줄: 낱말 파일의 칸(Item.extra)에서 고른다. 새로 쓰는 것은 없다(원칙 1)
import type { Item, Lang, Use, UseKind } from './types.ts';

export const USES = { lines: 3, parts: 3 };

/** 칸의 이름 → 줄의 종류. 조각으로 나누는 칸(쉼표)과 통째로 보이는 칸 */
const LISTS: [key: string, kind: UseKind][] = [['colloc', 'colloc'], ['syn', 'near'], ['similar', 'near'], ['ant', 'opposite'], ['measure', 'measure'], ['formal', 'formal']];
const NOTES: [key: string, kind: UseKind][] = [['literal', 'literal'], ['usage', 'usage'], ['error', 'error'], ['tw', 'tw']];

/** 몰랐을 때: 왜 그 뜻인지와 헷갈리는 말이 먼저. 알았을 때: 어떻게 쓰는지가 먼저. 대만에서 다른 말을 쓰면 언제나 맨 앞 */
const ORDER: Record<'ok' | 'miss', UseKind[]> = {
  miss: ['tw', 'literal', 'near', 'opposite', 'error', 'usage', 'colloc', 'measure', 'formal'],
  ok: ['tw', 'colloc', 'measure', 'formal', 'usage', 'literal', 'near', 'opposite', 'error'],
};

const hangul = (t: string): boolean => /[가-힣]/.test(t);
const split = (v: string): string[] => v.split(/[,，、;；]/).map((t) => t.trim()).filter(Boolean);

/**
 * 항목의 칸에서 쓰임 줄의 재료를 모두 뽑는다(종류마다 한 줄). koOf는 비슷한 말과 반대말의 뜻을 아는 대로 준다.
 * 같은 종류의 칸이 둘이면(비슷한 말, 비슷한 표현) 한 줄로 잇고 겹친 조각은 한 번만 낸다
 */
export function usesOf(item: Pick<Item, 'extra' | 'kind' | 'attrs'>, _lang: Lang, koOf?: (lemma: string) => string | undefined): Use[] {
  const extra = item.extra ?? {};
  const out: Use[] = [];
  for (const [key, kind] of LISTS) {
    const texts = split(extra[key] ?? '');
    if (!texts.length) continue;
    const had = out.find((u) => u.kind === kind);
    const parts = texts.filter((t) => !had?.parts.some((p) => p.text === t)).map((text) => {
      const ko = kind === 'near' || kind === 'opposite' || kind === 'formal' ? koOf?.(text) : undefined;
      return ko ? { text, ko } : { text };
    });
    if (had) had.parts.push(...parts);
    else out.push({ kind, parts, say: !texts.some(hangul) });
  }
  for (const [key, kind] of NOTES) {
    const text = (extra[key] ?? '').trim();
    if (text) out.push({ kind, parts: [{ text }], say: false, note: true });
  }
  for (const u of out) if (!u.note && u.parts.some((p) => hangul(p.text))) u.say = false;
  return out;
}

/** 보일 줄: 셋까지, 줄마다 조각 셋까지. 뜻을 아는 조각이 먼저다(헷갈리는 말은 뜻과 함께 보여야 쓸모가 있다) */
export function pickUses(uses: Use[], after: 'ok' | 'miss'): Use[] {
  const order = ORDER[after];
  return [...uses]
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .slice(0, USES.lines)
    .map((u) => (u.note ? u : { ...u, parts: [...u.parts].sort((a, b) => Number(!!b.ko) - Number(!!a.ko)).slice(0, USES.parts) }));
}

/** 만난 말의 뜻을 기본형으로 찾는 표(같은 기본형이 여럿이면 앞의 것) */
export function koByLemma(items: Iterable<Pick<Item, 'lemma' | 'ko'>>): (lemma: string) => string | undefined {
  const map = new Map<string, string>();
  for (const it of items) if (!map.has(it.lemma.toLowerCase())) map.set(it.lemma.toLowerCase(), it.ko);
  return (lemma) => map.get(lemma.toLowerCase());
}
