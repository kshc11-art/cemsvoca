// 공개 사전: 조각을 나누어 읽기, 바탕말, 실제 파일의 형식
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { lemmaKeys, lookup, lookupKeys, planText } from '../../src/engine/index.ts';
import type { LibEntry, Snapshot } from '../../src/engine/index.ts';
import { BANDS, createDict, lookupWords, PHRASES, spellings, type Shard } from '../../src/store/dict.ts';

const DIR = new URL('../../src/public/dict/', import.meta.url);
const SMALL: Record<string, Shard> = {
  a: { arrange: 'v배열하다|n준비' }, c: { color: 'n색깔' }, h: { happy: 'a행복하다' }, i: { implement: 'n기구|v실시하다', implementation: '>vimplement' }, k: { kind: 'a친절하다|n종류' },
  o: { organization: 'n조직', organizational: '>norganization' }, r: { run: 'v달리다|n달리기' }, w: { wind: 'n바람|v감다' },
  [PHRASES]: { 'give up': 'v포기하다' }, [BANDS]: { 1: 'kind run color', 2: 'wind' },
};
function small(library: Record<string, string> = {}) {
  const loads: string[] = [];
  const store = createDict({
    load: async (name) => { loads.push(name); return SMALL[name] ?? {}; },
    inLibrary: async (keys) => keys.filter((k) => library[k]).map((key) => ({ key, ko: library[key]! })),
  });
  return { loads, dict: store.dict, all: store.dictAll, find: (word: string) => store.dict(lemmaKeys('en', word)) };
}

test('사전: 활용형의 열쇠로 찾고, 품사와 흔한 정도가 붙는다. 여러 단어 표현은 한 조각에 있다', async () => {
  const { dict, loads } = small();
  assert.deepEqual(await dict(['give up', 'gave up', 'give', 'gave']), [{ key: 'give up', ko: ['포기하다'], pos: 'v', band: 3 }]);
  assert.deepEqual(await dict(['run']), [{ key: 'run', ko: ['달리다', '달리기'], pos: 'vn', band: 1 }]);
  assert.deepEqual([...new Set(loads)].sort(), [BANDS, 'g', PHRASES, 'r']);
});

test('사전: 글자 조각은 셋까지만 들고, 읽지 못한 조각은 다음에 다시 읽는다', async () => {
  const { dict, loads } = small();
  for (const key of ['run', 'kind', 'color', 'run', 'wind', 'kind']) await dict([key]);
  assert.deepEqual(loads.filter((n) => n.length === 1), ['r', 'k', 'c', 'w', 'k'], 'run은 들고 있었고 kind는 버린 뒤다');
  let ok = false;
  const store = createDict({ load: async (name) => { if (!ok) throw new Error('offline'); return SMALL[name] ?? {}; }, inLibrary: async () => [] });
  await assert.rejects(store.dict(['run']));
  ok = true;
  assert.equal((await store.dict(['run'])).length, 1);
});

test('사전에 없는 말: 적힌 파생 관계, 영국식 철자, 규칙의 순서로 바탕말을 찾고 맞는 품사의 뜻을 먼저 준다', async () => {
  const { find } = small();
  const base = async (word: string) => { const [own, to] = await find(word); return own && to && [own.key, own.ko.length, own.base === to.key, to.key, to.ko[0]]; };
  assert.deepEqual(await base('implementations'), ['implementation', 0, true, 'implement', '실시하다']);
  assert.deepEqual(await base('colour'), ['colour', 0, true, 'color', '색깔']);
  assert.deepEqual(await base('organisational'), ['organisational', 0, true, 'organization', '조직']);
  assert.deepEqual(await base('happiness'), ['happiness', 0, true, 'happy', '행복하다']);
  assert.deepEqual(await base('unkind'), ['unkind', 0, true, 'kind', '친절하다']);
  assert.deepEqual(await base('rewind'), ['rewind', 0, true, 'wind', '감다']);
  assert.deepEqual(await base('rearranged'), ['rearranged', 0, true, 'arrange', '배열하다']);
  assert.deepEqual(await find('winner'), []);
  assert.deepEqual(await find('dentist'), [], '짧은 꼬리는 어림하지 않는다');
  assert.ok(spellings('organise').includes('organize') && spellings('travelled').includes('traveled') && spellings('centre').includes('center'));
});

test('자료실에 있는 말은 바탕말로 어림하지 않고, 바탕말이 자료실에만 있으면 그 뜻을 준다', async () => {
  const { find } = small({ happiness: '행복', scalable: '확장 가능한' });
  assert.deepEqual(await find('happiness'), []);
  assert.deepEqual(await find('scalability'), [{ key: 'scalability', ko: [], base: 'scalable' }, { key: 'scalable', ko: ['확장 가능한'] }]);
});

test('여러 말을 한 번에: 말마다 따로 찾은 것과 같고, 찾지 못한 말만 바탕말로 어림하며, 조각은 한 번씩만 읽는다', async () => {
  const words = ['running', 'implementations', 'organisational', 'colour', 'happiness', 'unkind', 'rewind', 'rearranged', 'winner', 'kinds', 'winds', 'scalability', 'badoki'];
  const library = { scalable: '확장 가능한', badoki: '물레방아' };
  const one = small(library);
  const want = new Map((await Promise.all(words.map(one.find))).flat().map((e) => [e.key, e]));
  // 스스로도 목록에 있는 말은 사전의 차례 그대로다. 바탕말로 닿은 것은 파생형에 맞는 품사가 앞이다(unkind → kind, rewind → wind)
  for (const word of ['kind', 'wind']) want.set(word, (await one.dict([word]))[0]!);
  const { all, loads } = small(library);
  const got = await all([...words.map((w) => lemmaKeys('en', w)), ['give up', 'gave up'], []]);
  const byKey = (list: Iterable<{ key: string }>) => [...list].sort((a, b) => (a.key < b.key ? -1 : 1));
  assert.deepEqual(byKey(got), byKey([...want.values(), (await one.dict(['give up']))[0]!]));
  assert.deepEqual(loads, [...new Set(loads)], '조각마다 한 번');
  assert.ok(loads.length > 6);
  // 다 쓴 조각은 셋만 남긴다
  const before = loads.length;
  for (const w of ['arrange', 'color', 'happy', 'implement', 'kind', 'organization', 'run', 'wind']) await all([[w]]);
  assert.ok(loads.length - before >= 5);
});

test('단어 넣기의 찾기: 낱말 파일과 사전을 함께. 중국어는 사전을 보지 않고, 사전을 읽지 못하면 그렇다고 알린다', async () => {
  const { all, loads } = small();
  const asked: [string, string[]][] = [];
  const row = (key: string) => ({ id: `x:${key}`, key }) as LibEntry;
  const library = { lookup: async (lang: string, keys: string[]) => { asked.push([lang, keys]); return keys.filter((k) => k === 'kind' || k === '杯子').map(row); } };
  const groups = [{ lang: 'en' as const, keys: ['kinds', 'kind'] }, { lang: 'zh-TW' as const, keys: ['杯子'] }, { lang: 'en' as const, keys: ['run'] }];
  const found = await lookupWords(groups, library, all);
  assert.deepEqual(asked, [['en', ['kinds', 'kind', 'run']], ['zh-TW', ['杯子']]], '언어마다 한 번');
  assert.deepEqual([found.lib.map((e) => e.key), found.dict.map((e) => e.key), found.noDict], [['kind', '杯子'], ['kind', 'run'], undefined]);
  loads.length = 0;
  assert.deepEqual([(await lookupWords([groups[1]!], library, all)).dict, loads], [[], []]);
  const off = await lookupWords(groups, library, async () => { throw new Error('offline'); });
  assert.deepEqual([off.lib.length, off.dict, off.noDict], [2, [], true]);
  assert.deepEqual(await lookupWords([], library, all), { lib: [], dict: [] });
});

const NONE = { packs: [], items: [], variants: [], cards: [], progress: [], days: [], flags: [], marks: [], settings: { courses: [], minutes: 20, levels: {} } } as Snapshot;

test('실제 사전 파일: 조각 28개, 형식, 이용 조건의 고지, 찾기의 끝까지', async () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  assert.deepEqual(files, [...'abcdefghijklmnopqrstuvwxyz', BANDS, PHRASES].sort());
  const all = new Map(files.map((name) => [name, JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')) as Shard]));
  let words = 0;
  for (const [name, part] of all) {
    if (name === BANDS) continue;
    for (const [key, row] of Object.entries(part)) {
      words += 1;
      assert.ok(name === PHRASES ? key.includes(' ') : key[0] === name && !key.includes(' '), key);
      assert.ok(row[0] === '>' ? /^>[nvad][a-z'-]+$/.test(row) : row.split('|').every((s) => /^[nvadix]\S/.test(s)) && row.split('|').length <= 8, `${key}: ${row}`);
      assert.ok(!/[<>]/.test(row.slice(1)), key);
    }
  }
  assert.ok(words > 35_000);
  assert.match(readFileSync(new URL('LICENSE.txt', DIR), 'utf8'), /CC BY-SA 2\.0 KR[\s\S]*WordNet 3\.0 Copyright 2006 by Princeton University/);

  const { dict } = createDict({ load: async (name) => all.get(name)!, inLibrary: async () => [] });
  const text = 'The environmental group gave up its plan, although every member had voted for the reorganisation of the harbour in the spring.';
  const pack = planText(text, '', NONE, { ms: 1, tz: 540 }).packs[0]!;
  const tap = async (word: string) => {
    const at = text.indexOf(word);
    return lookup(pack, 0, at, NONE, [], await dict(lookupKeys(pack, 0, at)!.keys)).senses.map((s) => [s.from, s.lemma, s.ko].join(' '));
  };
  assert.deepEqual((await tap('gave'))[0], 'dict give up 포기하다');
  assert.match((await tap('environmental'))[0]!, /^dict-base environment /);
  assert.match((await tap('harbour'))[0]!, /^dict-base harbor 항구/);
  assert.ok((await tap('spring')).includes('dict spring 봄'));
});
