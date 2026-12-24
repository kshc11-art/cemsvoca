// 자료 바로 받기의 목록(0.5.0). 파일 이름과 수는 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import type { FeedFile, FeedIndex } from '../../src/engine/index.ts';
import { FEED, feedKind, feedRows, newerApp } from '../../src/engine/index.ts';

const file = (name: string, sha: string, size = 1000): FeedFile => ({ name, path: `${FEED.dir}/${name}`, size, sha });
const index: FeedIndex = {
  format: 'cems-feed-1', madeAt: '2026-12-24',
  files: [
    { name: 'en.cemslib', kind: 'lib', lang: 'en', title: '영어 단어', count: 8268, madeAt: '2026-12-20' },
    { name: 'zh.lib.json.gz', kind: 'lib', lang: 'zh-TW', title: '중국어 단어', count: 8891, madeAt: '2026-12-24' },
    { name: 'talk.packs.json', kind: 'packs', lang: 'zh-TW', title: '교재 대화', count: 6, madeAt: '2026-12-24', minApp: '0.9.0' },
    { name: 'gone.lib.json', kind: 'lib', lang: 'en', title: '폴더에 없는 것', count: 1, madeAt: '2026-12-01' },
  ],
};

test('받는 곳의 기본값과 파일의 종류: 이름의 끝으로, 눌러 담은 것도', () => {
  assert.deepEqual(FEED, { repo: 'kshc11-art/cemszh', dir: 'for-app' });
  assert.deepEqual(['a.lib.json', 'a.lib.json.gz', 'a.cemslib', 'A.CEMSLIB', 'b.packs.json', 'b.packs.json.gz', 'index.json', 'README.md', 'a.json', 'x.cemslib.bak'].map(feedKind), ['lib', 'lib', 'lib', 'lib', 'packs', 'packs', null, null, null, null]);
});

test('목록의 줄: 새 자료, 받음, 앱이 낮음. 목록 파일에 없는 파일은 이름으로, 목록 파일에만 있는 것과 자료가 아닌 파일은 내지 않는다', () => {
  const files = [file('en.cemslib', 'a1'), file('zh.lib.json.gz', 'b2'), file('talk.packs.json', 'c3'), file('extra.lib.json', 'd4', 2048), file('index.json', 'e5'), file('README.md', 'f6')];
  const got = { [`${FEED.dir}/en.cemslib`]: { sha: 'a1', at: 111, size: 1000 }, [`${FEED.dir}/zh.lib.json.gz`]: { sha: 'old', at: 222, size: 900 } };
  const rows = feedRows(files, index, got, '0.5.0');
  assert.deepEqual(rows.map((r) => [r.file.name, r.kind, r.lang, r.title, r.count, r.madeAt, r.state, r.gotAt]), [
    ['en.cemslib', 'lib', 'en', '영어 단어', 8268, '2026-12-20', 'same', 111],
    ['zh.lib.json.gz', 'lib', 'zh-TW', '중국어 단어', 8891, '2026-12-24', 'new', 222],
    ['talk.packs.json', 'packs', 'zh-TW', '교재 대화', 6, '2026-12-24', 'too-new', null],
    ['extra.lib.json', 'lib', null, 'extra.lib.json', null, null, 'new', null],
  ]);
  // 앱이 그 버전이 되면 받을 수 있다
  assert.equal(feedRows(files, index, got, '0.9.0')[2]!.state, 'new');
  assert.equal(feedRows(files, index, got, '0.10.0')[2]!.state, 'new');
  // 목록 파일이 없어도 폴더 목록만으로 줄이 나온다
  assert.deepEqual(feedRows(files, null, got, '0.5.0').map((r) => [r.title, r.state]), [['en.cemslib', 'same'], ['zh.lib.json.gz', 'new'], ['talk.packs.json', 'new'], ['extra.lib.json', 'new']]);
  assert.deepEqual(feedRows([], index, {}, '0.5.0'), []);
  // 새 자료의 수: 화면의 '새 자료 n'
  assert.equal(rows.filter((r) => r.state === 'new').length, 2);
});

test('앱 버전 견주기: 자리마다 수로', () => {
  assert.deepEqual([newerApp('0.10.0', '0.9.0'), newerApp('0.5.0', '0.5.0'), newerApp('0.5.1', '0.5.0'), newerApp('0.4.9', '0.5.0'), newerApp('1.0.0', '0.99.9'), newerApp('이상한 값', '0.5.0')], [true, false, true, false, true, true]);
});
