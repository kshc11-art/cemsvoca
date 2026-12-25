// 바깥 AI에 묻기(0.7.0, DESIGN 8.5): 물을 단어의 목록, 고정된 물음, 답 읽기와 넣기, 병음의 음절.
// 답 읽기는 너그럽게 읽고 버릴 때는 말없이 버리지 않는다: 버린 칸은 dropped에, 넣지 못한 줄은 extra에, 답이 없는 단어는 missing에 낸다
import type { Answer, AnswerSheet, Card, Changes, Clock, Item, Lang, MainlandReads, PackProgress, Snapshot, WordLine } from './types.ts';
import { sameMeaning } from './decks.ts';
import { isZh, libKey } from './libkeys.ts';
import { emptyChanges, startedPacks, todayOf } from './plan.ts';
import { buildIndex, hasSentence } from './sentences.ts';
import { aliasId, lineRef } from './util.ts';
import { HAN, addSentence, after, candidate, itemOf, merge, placeOf, sameLang } from './words.ts';

const HANGUL = /[\uac00-\ud7a3]/;
const keyOf = (x: { lang: Lang; word: string }) => `${isZh(x.lang) ? 'zh' : 'en'}:${libKey(x.lang, x.word)}`;

/**
 * 뜻을 모르는 단어를 물을 목록에 더하고 뺀다(`Settings.asked`). 글에서 뜻 없이 표시만 한 단어는 저장하지 않아도 목록에 나오므로,
 * 그것을 빼면 '묻지 않음'(off)으로 적어 둔다: 물음만 빠지고 글의 표시는 남는다
 */
export function askLater(s: Snapshot, lines: WordLine[], on: boolean): Changes {
  const drop = new Set(lines.map(keyOf));
  const rest = (s.settings.asked ?? []).filter((x) => !drop.has(keyOf(x)));
  const marked = new Set(marks(s).map((m) => keyOf(m)));
  const added = lines.flatMap(({ lang, word }) => (on ? [{ lang, word }] : marked.has(keyOf({ lang, word })) ? [{ lang, word, off: true as const }] : []));
  return { ...emptyChanges(), settings: { asked: [...rest, ...added] } };
}

/** 글에서 뜻 없이 표시만 한 자리(글이 남아 있는 것) */
function marks(s: Snapshot): { lang: Lang; word: string; p: PackProgress; line: string; r: [number, number] }[] {
  return s.progress.flatMap((p) => {
    const pack = p.unknown?.length ? s.packs.find((x) => x.id === p.packId) : undefined;
    return pack ? p.unknown!.map((u) => ({ lang: pack.lang, word: u.word, p, line: u.line, r: u.r })) : [];
  });
}

export function unknownWords(s: Snapshot): WordLine[] {
  const asked = s.settings.asked ?? [];
  // 그 열쇠의 항목이 생겼으면(목록, 검색, 글, 답: 어느 길로든 뜻이 생김) 더 묻지 않는다. 적어 둔 줄은 다음에 목록을 쓸 때 지워진다
  const have = new Set(s.items.filter((it) => it.by && it.lang).map((it) => keyOf({ lang: it.lang!, word: it.lemma })));
  const out: WordLine[] = asked.filter((x) => !x.off && !have.has(keyOf(x))).map((x) => ({ lang: x.lang, word: x.word }));
  const seen = new Set(asked.map(keyOf));
  // 글에서 뜻 없이 표시만 한 단어
  for (const m of marks(s)) {
    if (seen.has(keyOf(m)) || have.has(keyOf(m))) continue;
    seen.add(keyOf(m));
    out.push({ lang: m.lang, word: m.word });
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
    "- '단어 = 뜻'으로 적힌 것은 그 뜻으로 쓰인 예문을 써 주세요. 뜻 칸에는 받은 뜻을 그대로 적습니다. 같은 단어가 두 번 있으면 뜻마다 한 줄입니다.",
    '- 예문은 짧고 쉬운 한 문장. 그 단어가 그대로 들어 있어야 합니다.',
    ...(zh ? ['- 중국어: 번체자, 대만에서 쓰는 말과 읽기. 읽기는 성조 부호가 있는 병음(예: lèsè). 단어는 받은 글자 그대로 적습니다.'] : []),
    ...(en ? ['- 영어: 읽기 칸은 비워 둡니다.'] : []),
    '',
    ...lines.map((x) => (x.ko ? `${x.word} = ${x.ko}` : x.word)),
  ].join('\n');
}

// glyphs: off 화면에 나오지 않는 글자다: 앱을 설치할 때 이 글자들의 글꼴을 받지 않는다(tools/serviceWorker.ts)
// 자주 쓰는 글자 가운데 간체에만 있는 꼴과 그 번체(번체에서도 쓰는 글자는 넣지 않는다: 后 王后, 几 茶几, 据 拮据, 里, 云, 干, 只, 面, 台 등). 답이 간체로 돌아왔는지 알아보는 데만 쓴다(글자를 바꿔 넣지 않는다)
const SIMP = '们这个说时国会来为学么对发过还样开现见经头问长话进动种应关点业两实当气无门间东车书电机爱听让给买卖钱饭吗请谢认识语读写馆员师岁热难欢觉帮办运远边号网脑视亲乐医药钟场页题汉银饿紧张单与从众伤传体儿兴农决况击刚则创剧劳势区华协历压变团园图圆块坏处备复够妈孙宝宾导层岛带广庆库归录总恶惊战户护报担拥挂损换摆旧显晓术杀权条极构标树桥检楼毕汤沟济浅测满灯灵灾炼烦烧爷牵独环画疗盐监盖码确礼离积称窝竞笔签简类粮纪约级纸线练组细终结绝继续维绿罗罚职联肤脏脸节艺苏获营萝虑虽补装观规览计订讨训记讲许论设访证评词试诗该详误调谁谈课负贝财责败货质购费资赛赶跃践轻较辆输达迟选递逻遗邮钢铁错锁键镇闭闻队阳阴阶际陆随隐雾静顶项顺须顾预领频颜风飞饮饱饺驾验骑鱼鸟鸡麦黄齐龙';
const TRAD = '們這個說時國會來為學麼對發過還樣開現見經頭問長話進動種應關點業兩實當氣無門間東車書電機愛聽讓給買賣錢飯嗎請謝認識語讀寫館員師歲熱難歡覺幫辦運遠邊號網腦視親樂醫藥鐘場頁題漢銀餓緊張單與從眾傷傳體兒興農決況擊剛則創劇勞勢區華協歷壓變團園圖圓塊壞處備復夠媽孫寶賓導層島帶廣慶庫歸錄總惡驚戰戶護報擔擁掛損換擺舊顯曉術殺權條極構標樹橋檢樓畢湯溝濟淺測滿燈靈災煉煩燒爺牽獨環畫療鹽監蓋碼確禮離積稱窩競筆簽簡類糧紀約級紙線練組細終結絕繼續維綠羅罰職聯膚髒臉節藝蘇獲營蘿慮雖補裝觀規覽計訂討訓記講許論設訪證評詞試詩該詳誤調誰談課負貝財責敗貨質購費資賽趕躍踐輕較輛輸達遲選遞邏遺郵鋼鐵錯鎖鍵鎮閉聞隊陽陰階際陸隨隱霧靜頂項順須顧預領頻顏風飛飲飽餃駕驗騎魚鳥雞麥黃齊龍';
// glyphs: on
const toTrad = new Map([...SIMP].map((ch, i) => [ch, [...TRAD][i]!]));
const simplified = (x: string): boolean => [...x].some((ch) => toTrad.has(ch));
const asTrad = (x: string): string => [...x].map((ch) => toTrad.get(ch) ?? ch).join('');

const MARKS: Record<string, string> = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ', v: 'ǖǘǚǜ' };
/** 숫자로 적은 성조(jie2yun4)를 부호로. 부호는 a, e, ou의 o, 그 밖에는 마지막 모음에 붙는다. 5와 0은 경성이다 */
export function numberTones(read: string): string {
  return read.replace(/([a-zA-ZüÜ]+)([0-5])/g, (_m, syl: string, n: string) => {
    const t = Number(n);
    if (t < 1 || t > 4) return syl;
    const low = syl.toLowerCase();
    const at = low.includes('a') ? low.indexOf('a') : low.includes('e') ? low.indexOf('e') : low.includes('ou') ? low.indexOf('o') : Math.max(...[...'iouüv'].map((v) => low.lastIndexOf(v)));
    return at < 0 ? syl : syl.slice(0, at) + MARKS[low[at]!]![t - 1]! + syl.slice(at + 1);
    // 부호가 다른 모음에 붙었거나 경성이면 남은 v를 ü로 적는다(lve4 → lüè)
  }).replace(/([ln])v/gi, (_m, c: string) => `${c}ü`);
}
const toned = (read: string): boolean => /[\u0300\u0301\u0304\u030c]/.test(read.normalize('NFD'));

/** 답의 한 줄을 칸으로: 굵은 글씨와 글머리표, 번호를 떼고, 세로줄(전각 포함)이나 탭으로 나눈다. 칸이 나뉘지 않은 줄은 답이 아니다 */
function cellsOf(raw: string): string[] | null {
  const line = raw.replace(/\*\*|__|`/g, '').replace(/｜/g, '|').trim().replace(/^(?:[-*•·]|\d+[.)])\s+/, '');
  if (!/[|\t]/.test(line) || /^[\s|:-]+$/.test(line)) return null;
  return (line.includes('|') ? line.replace(/^\|/, '').replace(/\|$/, '').split('|') : line.split('\t')).map((x) => x.trim()).map((x) => (/^[-–—]+$/.test(x) ? '' : x));
}

const TONE_OF: Record<string, number> = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };
/** 글자마다의 읽기를 `qi1`처럼(성조 없는 음절 + 성조 번호, 경성 5) */
function perChar(lemma: string, read: string): [string, string][] | null {
  const syl = syllables(lemma, read);
  const chars = [...lemma].filter((ch) => HAN.test(ch));
  return syl ? syl.map((x, i) => [chars[i]!, `${bare(x)}${[...x.normalize('NFD')].reduce((t, ch) => TONE_OF[ch] ?? t, 5)}`]) : null;
}

/**
 * 글자마다의 '대륙 읽기': 낱말 파일이 대만 읽기와 다르다고 적어 둔 것(`extra.readCN`)에서 만든다. 새 표를 들이지 않는다.
 * rows는 그 글자들이 든 파일의 줄 전부다(저장 층이 준다). 경성만 다른 것과 一·不은 뺀다. 그 읽기가 그 글자의 파일 속 읽기의 4분의 1을 넘으면
 * 대만에서도 쓰는 읽기다(說 shuō는 說服에서만 shuì다): 표에 넣지 않는다.
 * [측정 2026.12.25. 사용자의 파일: 대륙 읽기가 적힌 줄 656, 글자 142, 표에 드는 짝 108. 파일의 대만 읽기 자체가 표시되는 줄 52/11,764(0.44%, 여럿은 파일 안의
 * 덜 고쳐진 읽기다), 알려진 차이 34개 가운데 19개를 잡는다. 파일의 읽기에 없는 것만으로 가리면 18개 가운데 2개였다: 파일에 대륙 읽기가 섞여 있다]
 */
export function mainlandReads(rows: { lemma: string; read?: string; extra?: Record<string, string> }[]): MainlandReads {
  const cn = new Map<string, Set<string>>();
  const seen = new Map<string, Map<string, number>>();
  for (const e of rows) {
    const tw = e.read ? perChar(e.lemma, e.read) : null;
    if (!tw) continue;
    for (const [ch, r] of tw) seen.set(ch, new Map(seen.get(ch) ?? [])).get(ch)!.set(r, (seen.get(ch)!.get(r) ?? 0) + 1);
    const other = e.extra?.readCN ? perChar(e.lemma, e.extra.readCN) : null;
    other?.forEach(([ch, r], i) => {
      const mine = tw[i]![1];
      if (r === mine || ch === '一' || ch === '不' || (r.slice(0, -1) === mine.slice(0, -1) && (r.endsWith('5') || mine.endsWith('5')))) return;
      cn.set(ch, (cn.get(ch) ?? new Set()).add(r));
    });
  }
  const out: MainlandReads = {};
  for (const [ch, list] of cn) {
    const total = [...(seen.get(ch)?.values() ?? [])].reduce((a, b) => a + b, 0);
    const only = [...list].filter((r) => (seen.get(ch)?.get(r) ?? 0) <= total * 0.25);
    if (only.length) out[ch] = only.sort();
  }
  return out;
}

export function readAnswer(text: string, asked: WordLine[], mainland?: MainlandReads): AnswerSheet {
  const sheet: AnswerSheet = { answers: [], missing: [], extra: [] };
  const done = new Set<WordLine>();
  for (const raw0 of text.split(/\r?\n/)) {
    const raw = raw0.trim();
    let cells = cellsOf(raw);
    if (!cells) continue;
    const word = (cells[0] ?? '').replace(/\s*=.*$/, '');
    // 머리글(단어 | 읽기 | …)
    if (!HAN.test(word) && !/[A-Za-z]/.test(word)) continue;
    // 읽기 칸이 빠진 줄: 둘째 칸이 한글이면 그것이 뜻이다
    if (HANGUL.test(cells[1] ?? '')) cells = [cells[0]!, '', ...cells.slice(1)];
    const [, read0 = '', ko = '', ex = '', exKo = ''] = cells;
    const lang: Lang = HAN.test(word) ? 'zh-TW' : 'en';
    const same = (x: WordLine) => sameLang(x.lang, lang) && (libKey(x.lang, x.word) === libKey(lang, word) || (isZh(lang) && x.word === asTrad(word)));
    const open = asked.filter((x) => same(x) && !done.has(x));
    if (!open.length) { sheet.extra.push({ raw, why: asked.some(same) ? '같은 단어의 답이 더 있음' : '묻지 않은 단어' }); continue; }
    // 같은 단어를 여러 뜻으로 물었으면 뜻으로 가른다. 맞는 뜻이 없으면 뜻 없이 물은 줄, 그것도 아니면 그 단어로 물은 것이 하나뿐일 때만 받는다
    // 글자 그대로 같은 뜻이 먼저다(한 뜻이 다른 뜻을 품을 때: 연기 / 고기를 그을리다; 연기를 쐬다)
    const exact = ko ? open.filter((x) => x.ko?.replace(/\s+/g, '') === ko.replace(/\s+/g, '')) : [];
    const byMeaning = exact.length === 1 ? exact : ko ? open.filter((x) => x.ko && sameMeaning(x.ko, ko)) : [];
    const bare = open.filter((x) => !x.ko);
    const line = byMeaning.length === 1 ? byMeaning[0] : !byMeaning.length && bare.length === 1 && ko ? bare[0] : asked.filter(same).length === 1 ? open[0] : undefined;
    if (!line) { sheet.extra.push({ raw, why: '어느 뜻인지 모름' }); continue; }
    if (!(line.ko ?? ko)) { sheet.extra.push({ raw, why: '뜻 없음' }); continue; }
    done.add(line);
    const dropped: Answer['dropped'] = [];
    const a: Answer = { word: line.word, lang: line.lang, ko: line.ko ?? ko, dropped, ...(line.itemId !== undefined ? { itemId: line.itemId } : {}) };
    if (line.ko && ko && !sameMeaning(line.ko, ko)) { dropped.push('ko: 다른 뜻'); a.said = ko; }
    const read = numberTones(read0);
    if (isZh(line.lang) && read) {
      const syl = syllables(line.word, read);
      // 성조 부호가 하나도 없는 읽기는 받지 않는다(0.8.0이 이 칸으로 성조를 채점한다). 경성뿐인 한 글자(嗎 ma)는 받는다
      if (!syl) dropped.push('read: 음절 수');
      else if (!toned(read) && syl.length > 1) dropped.push('read: 성조 없음');
      else {
        a.read = read;
        // 대륙의 읽기로 보이면 받되 표시한다(미리 보기의 '대만 읽기 확인')
        const off = mainland ? (perChar(line.word, read) ?? []).filter(([ch, r]) => mainland[ch]?.includes(r)).map(([ch]) => ch) : [];
        if (off.length) a.twCheck = off.join('');
      }
    }
    if (ex) {
      const r = placeOf(line.lang, line.word, ex);
      if (isZh(line.lang) && simplified(ex)) dropped.push('ex: 간체');
      else if (r) a.ex = { text: ex, ...(exKo ? { ko: exKo } : {}), r };
      else dropped.push('ex: 그 말 없음');
    }
    sheet.answers.push(a);
  }
  sheet.missing = asked.filter((x) => !done.has(x));
  return sheet;
}

export function takeAnswers(s: Snapshot, answers: Answer[], c: Clock): Changes {
  let all = emptyChanges();
  let now = s;
  const day = todayOf(s, c);
  answers.forEach((a, i) => {
    let ch = emptyChanges();
    let item: Item | undefined = a.itemId !== undefined ? itemOf(now, a.itemId) : undefined;
    if (a.itemId !== undefined && !item) return;
    const fresh = !item;
    if (!item) {
      // 받은 답으로 만든 항목: 직접 넣은 뜻이고 출처를 적는다(원칙 10)
      item = { id: `${a.lang}:${libKey(a.lang, a.word)}:m${(c.ms + i).toString(36)}`, rev: 1, kind: /\s/.test(a.word) ? 'expr' : 'word', lemma: a.word, ko: a.ko, by: 'user', lang: a.lang, met: day, attrs: { from: { v: 'answer', by: 'source', src: '받은 답' } }, ...(a.read ? { read: a.read } : {}) };
      ch.items = [item];
    }
    // 문장을 기다리던 단어에 읽기가 없으면 답의 읽기를 받는다(손으로 넣은 중국어 단어는 이 길로 병음을 얻는다). 있던 읽기는 사용자의 것이다
    if (!fresh && a.read && !item.read && item.by && isZh(a.lang)) {
      item = { ...item, read: a.read };
      ch.items = [item];
    }
    if (a.ex) ch = merge(ch, addSentence(after(now, ch), item.id, a.ex, c, 'ai'));
    // 글에서 뜻 없이 표시만 했던 단어: 그 자리에 이 뜻을 걸고 표시는 거둔다. 그 줄이 이 단어의 문장이 된다
    const first: string | undefined = ch.variants?.[0]?.id;
    let marked: string | undefined;
    if (fresh) {
      const mid = after(now, ch);
      // 여러 곳에 표시했으면 앞의 줄에서 시작하고 나머지는 걸기만 한다
      const lineNo = (x: { line: string }) => Number(x.line.replace(/\D/g, '')) || 0;
      for (const m of marks(mid).filter((x) => keyOf(x) === keyOf(a)).sort((x, y) => (x.p.packId === y.p.packId ? lineNo(x) - lineNo(y) : 0))) {
        const pack = structuredClone((ch.packs ?? []).find((p) => p.id === m.p.packId) ?? mid.packs.find((p) => p.id === m.p.packId)!);
        const line = pack.lines.find((l) => l.id === m.line);
        if (!line) continue;
        if (!line.spans.some((sp) => sp.item === item!.id)) line.spans.push({ item: item.id, r: [m.r] });
        const p = (ch.progress.find((x) => x.packId === m.p.packId) ?? m.p);
        const next: PackProgress = { ...p, unknown: (p.unknown ?? []).filter((u) => !(u.line === m.line && u.r[0] === m.r[0])) };
        ch.packs = [...(ch.packs ?? []).filter((x) => x.id !== pack.id), pack];
        ch.progress = [...ch.progress.filter((x) => x.packId !== next.packId), next];
        marked ??= lineRef(pack.id, line.id);
      }
    }
    // 글에서 만난 단어의 카드는 그 줄에서 시작한다: 글에서 찾아본 단어와 같은 읽기 후보다(받은 예문이 사용자가 읽은 줄 앞에 서지 않는다)
    if (marked !== undefined) ch.cards = [{ itemId: item.id, dir: 'read', status: 'candidate', priority: 3, evidenceAt: [day], srcRef: marked, reps: 0, lapses: 0, shown: {} }];
    else if (!ch.cards.length) ch.cards = candidate(after(now, ch), item, day, first);
    all = merge(all, ch);
    all.progress = [...all.progress.filter((x) => !ch.progress.some((y) => y.packId === x.packId)), ...ch.progress];
    now = { ...after(now, ch), progress: now.progress.map((x) => ch.progress.find((y) => y.packId === x.packId) ?? x) };
  });
  for (const k of ['packs'] as const) if (all[k]) all[k] = [...new Map(all[k]!.map((x) => [x.id, x])).values()];
  // 넣은 단어는 물을 목록에서 빠진다
  const took = answers.filter((a) => a.itemId === undefined);
  if (took.length) { const drop = new Set(took.map(keyOf)); all.settings = { asked: (now.settings.asked ?? []).filter((x) => !drop.has(keyOf(x))) }; }
  return all;
}

const INIT = 'zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw]';
const FIN = 'iang|iong|uang|ueng|ang|eng|ing|ong|iao|ian|uai|uan|van|ai|ei|ao|ou|an|en|er|ia|ie|iu|in|ua|uo|ui|un|ve|vn|ue|a|o|e|i|u|v';
const SYL = new RegExp(`^(?:(?:${INIT})?(?:${FIN})|ng|m|n|r)$`);
/** 성조 부호를 떼고 ü를 v로: 글자 수는 그대로다 */
const bare = (x: string): string => [...x.toLowerCase()].map((ch) => { const d = ch.normalize('NFD'); return d.includes('\u0308') ? 'v' : d[0]!; }).join('');

/** 병음을 글자마다의 음절로. 가장 긴 음절부터 맞추고, 모음 앞의 n과 g는 뒤 음절의 것이다(나눔표가 있으면 그대로). 나눌 수 없거나 글자 수와 다르면 null */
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
