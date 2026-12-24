import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { fileKind, readLibFile } from '../../src/store/libfile.ts';
import { newDevice, openApp } from './device.ts';
import { entry, file } from './lib.ts';
import { book } from './xlsx.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const packed = (json: unknown) => new Uint8Array(gzipSync(JSON.stringify(json)));

test('정리본을 읽는다', async () => {
  const made = file([entry('badoki'), entry('lumeno', { ex: [] })]);
  assert.deepEqual(await readLibFile(packed(made)), JSON.parse(JSON.stringify(made)));
});

test('정리본이 아니거나 틀린 것은 사유와 함께 거절한다', async () => {
  const made = file([entry('badoki')]);
  const cases: [Uint8Array, string, RegExp?][] = [
    [bytes(JSON.stringify(made)), 'not-lib'],
    [packed(made).slice(0, -20), 'broken'],
    [new Uint8Array(gzipSync('{"format":')), 'broken'],
    [packed({ ...made, format: 'cems-lib-2' }), 'not-lib', /format/],
    [packed({ ...made, entries: [made.entries[0], made.entries[0]] }), 'not-lib', /중복/],
    [packed({ ...made, entries: [{ ...made.entries[0], ko: '<b>뜻</b>' }] }), 'not-lib', /태그/],
    [new Uint8Array(gzipSync(Buffer.alloc(20_000_001, 0x20))), 'too-big'],
    [new Uint8Array(10_000_001), 'too-big'],
  ];
  for (const [input, code, why] of cases) {
    await assert.rejects(readLibFile(input), (error: { name: string; code: string; details: string[] }) => {
      assert.deepEqual([error.name, error.code], ['FileError', code]);
      if (why) assert.match(error.details.join(), why);
      return true;
    });
  }
});

test('가져올 파일의 종류를 내용으로 가린다', async () => {
  const app = openApp(newDevice());
  await app.loadSnapshot();
  const { text } = await app.exportBackup();
  const { name, bytes: gz } = await app.exportBackupFile(new Date(2027, 0, 5, 12));
  assert.equal(name, 'cems-backup-20270105.json.gz');
  for (const [input, kind] of [
    [packed(file([entry('badoki')])), 'lib'], [bytes(text), 'backup'], [gz, 'backup'],
    [bytes('{"format":"cems-pack-1","id":"x"}'), 'packs'], [bytes(' {\n "format": "cems-bundle-1", "packs": []}'), 'packs'],
    [book(''), 'table'], [bytes('Word,Meaning'), 'table'], [bytes('{"a":1}'), 'table'], [new Uint8Array(), 'table'], [new Uint8Array([0x1f, 0x8b, 1, 2]), 'table'],
  ] as const) assert.equal(await fileKind(input), kind, String(kind));
});
