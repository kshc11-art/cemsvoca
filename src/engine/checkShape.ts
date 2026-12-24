// K1: 필수 필드, 형, 허용 값, 길이 상한. 통과하면 나머지 검사가 Pack으로 다룰 수 있다
type Err = (rule: string, where: string, message: string) => void;
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const MAX = { text: 600, note: 80, any: 2000 };

export function shape(json: unknown, err: Err): void {
  const bad = (where: string, message: string) => err('K1', where, message);
  if (!isObj(json)) return bad('', '묶음이 객체가 아님');
  const str = (o: Obj, k: string, where: string, need = true, max = MAX.any) => {
    const v = o[k];
    if (v === undefined) return need ? (bad(`${where}${k}`, '필수 필드 없음'), false) : true;
    if (typeof v !== 'string' || (need && v === '')) return bad(`${where}${k}`, '문자열이 아니거나 비어 있음'), false;
    if (v.length > max) return bad(`${where}${k}`, `길이 상한 ${max}자 초과`), false;
    return true;
  };
  const int = (o: Obj, k: string, where: string, need = true, min = 0, max = Number.MAX_SAFE_INTEGER) => {
    const v = o[k];
    if (v === undefined) return need ? bad(`${where}${k}`, '필수 필드 없음') : undefined;
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) bad(`${where}${k}`, '정수가 아니거나 범위 밖');
  };
  const one = (o: Obj, k: string, where: string, allowed: string[], need = true) => {
    const v = o[k];
    if (v === undefined && !need) return;
    if (typeof v !== 'string' || !allowed.includes(v)) bad(`${where}${k}`, `허용 값: ${allowed.join(', ')}`);
  };
  const list = (o: Obj, k: string, where: string, need: boolean, each: (x: Obj, where: string) => void) => {
    const v = o[k];
    if (v === undefined && !need) return;
    if (!Array.isArray(v)) return bad(`${where}${k}`, '배열이 아님');
    v.forEach((x, i) => (isObj(x) ? each(x, `${where}${k}.${typeof x.id === 'string' ? x.id : i}.`) : bad(`${where}${k}.${i}`, '객체가 아님')));
  };
  const strs = (o: Obj, k: string, where: string, need: boolean) => {
    const v = o[k];
    if (v === undefined && !need) return;
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) bad(`${where}${k}`, '문자열 배열이 아님');
  };
  const ranges = (v: unknown, where: string) => {
    const ok = Array.isArray(v) && v.every((r) => Array.isArray(r) && r.length === 2 && r.every((n) => Number.isInteger(n) && n >= 0));
    if (!ok) bad(where, '위치 쌍의 배열이 아님');
  };
  const give = (o: Obj, where: string) =>
    list(o, 'give', where, false, (g, w) => {
      str(g, 'text', w);
      str(g, 'ko', w);
    });

  if (json.format !== 'cems-pack-1') return bad('format', '형식이 cems-pack-1이 아님');
  str(json, 'id', '');
  int(json, 'rev', '', true, 1);
  one(json, 'lang', '', ['zh-TW', 'en']);
  one(json, 'kind', '', ['dialogue', 'reading']);
  str(json, 'title', '', true, 200);
  str(json, 'titleKo', '', false, 200);
  int(json, 'level', '', true, 1, 6);
  if (json.order !== undefined && typeof json.order !== 'number') bad('order', '수가 아님');
  one(json, 'coverage', '', ['all', 'selected']);
  for (const k of ['heldOut', 'draft']) if (json[k] !== undefined && typeof json[k] !== 'boolean') bad(k, '불 값이 아님');
  if (!isObj(json.source)) bad('source', '필수 필드 없음');
  else {
    one(json.source, 'type', 'source.', ['textbook', 'ai', 'pasted', 'original']);
    if (typeof json.source.private !== 'boolean') bad('source.private', '불 값이 아님');
  }
  const draft = json.draft === true;
  const zh = json.lang === 'zh-TW';
  const dialogue = json.kind === 'dialogue';
  if (draft && dialogue) bad('draft', '초안은 글 묶음만');
  if (dialogue) list(json, 'speakers', '', true, (s, w) => (str(s, 'id', w), str(s, 'name', w), str(s, 'roleKo', w)));

  list(json, 'lines', '', true, (l, w) => {
    str(l, 'id', w);
    str(l, 'text', w, true, MAX.text);
    if (dialogue) str(l, 'sp', w);
    else int(l, 'para', w);
    if (draft) return;
    str(l, 'ko', w);
    str(l, 'cueKo', w, false);
    strs(l, 'seg', w, zh);
    strs(l, 'read', w, zh);
    list(l, 'spans', w, true, (sp, sw) => {
      str(sp, 'item', sw);
      ranges(sp.r, `${sw}r`);
      str(sp, 'cue', sw, false);
    });
    if (l.core !== undefined) ranges(l.core, `${w}core`);
    if (l.chunks !== undefined && !(Array.isArray(l.chunks) && l.chunks.every((n) => Number.isInteger(n)))) bad(`${w}chunks`, '정수 배열이 아님');
  });
  list(json, 'items', '', !draft, (it, w) => {
    str(it, 'id', w);
    int(it, 'rev', w, true, 1);
    one(it, 'kind', w, ['word', 'expr', 'pattern']);
    str(it, 'lemma', w);
    str(it, 'ko', w);
    str(it, 'read', w, zh);
    str(it, 'note', w, false, MAX.note);
    if (it.name !== undefined && typeof it.name !== 'boolean') bad(`${w}name`, '불 값이 아님');
  });
  list(json, 'questions', '', false, (q, w) => {
    str(q, 'id', w);
    str(q, 'qKo', w);
    strs(q, 'options', w, true);
    if (typeof q.answer !== 'number') bad(`${w}answer`, '수가 아님');
  });
  const model = (m: unknown, w: string) => {
    if (!isObj(m)) return bad(w, '필수 필드 없음');
    str(m, 'text', `${w}.`, true, MAX.text);
    str(m, 'ko', `${w}.`);
    strs(m, 'seg', `${w}.`, zh);
    strs(m, 'read', `${w}.`, zh);
  };
  list(json, 'tryouts', '', false, (t, w) => {
    str(t, 'id', w);
    one(t, 'when', w, ['now', 'd3', 'd14']);
    str(t, 'promptKo', w);
    model(t.model, `${w}model`);
    strs(t, 'items', w, true);
    give(t, w);
    if (Array.isArray(t.give) && t.give.length > 2) bad(`${w}give`, '힌트는 2개 이하');
  });
  list(json, 'variants', '', false, (v, w) => {
    str(v, 'id', w);
    str(v, 'item', w);
    str(v, 'text', w, true, MAX.text);
    str(v, 'ko', w);
    str(v, 'cueKo', w, false);
    strs(v, 'seg', w, zh);
    strs(v, 'read', w, zh);
    ranges(v.r, `${w}r`);
    give(v, w);
  });
}
