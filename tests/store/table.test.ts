import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { inflate, readTable } from '../../src/store/table.ts';
import { book, zip } from './xlsx.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const fails = (code: string, details: string[] = []) => ({ name: 'FileError', code, details });
const csv = async (text: string | Uint8Array, name = 'a.csv') => (await readTable(typeof text === 'string' ? bytes(text) : text, name))[0]!.rows;

test('엑셀이 만든 파일과 같은 모양: 공유 문자열, 숨긴 줄과 시트, 날짜, 서식이 나뉜 글, 이모지와 확장 한자', async () => {
  const tables = await readTable(new Uint8Array(readFileSync(new URL('./fixtures/small.xlsx', import.meta.url))), 'small.xlsx');
  assert.deepEqual(tables, [
    { name: '낱말', rows: [
      ['연습용 낱말 & "표"'],
      ['Word', 'POS', 'Meaning1(KO)', 'Example1', 'Level'],
      ['apple', 'noun', '사과', 'I ate an apple & a pear.\nIt was <good>.', '1'],
      ['𠮷', 'noun', '길하다', '🍎 이모지', '2.5'],
      [],
      ['hidden', 'adjective', '숨긴', 'A hidden row.', 'TRUE'],
      ['date', 'noun', '날짜', '2026-12-24', '2026-12-24T09:30:00'],
      ['rich', 'adjective', '서식', 'some bold text'],
    ] },
    { name: '빈 시트', rows: [] },
    { name: '숨긴 시트', rows: [['a', '', 'c']] },
  ]);
});

test('inlineStr, 저장된 수식 값, 오류 값, 이름 공간 접두어, 줄과 칸 번호가 없는 시트', async () => {
  const inline = '<x:row><x:c t="inlineStr"><x:is><x:r><x:t>가</x:t></x:r><x:r><x:t xml:space="preserve"> 나</x:t></x:r><x:rPh><x:t>발음</x:t></x:rPh></x:is></x:c><x:c/><x:c t="str"><x:f>A1</x:f><x:v>A&amp;B&#x1F34E;&#32;_x000D_</x:v></x:c><x:c t="e"><x:v>#N/A</x:v></x:c></x:row><x:row/><x:row><x:c><x:v>1.50</x:v></x:c></x:row>';
  assert.deepEqual((await readTable(book(inline), 'a.xlsx'))[0]!.rows, [['가 나', '', 'A&B🍎 \n', '#N/A'], [], ['1.5']]);
  const shared = '<row r="2"><c r="C2" t="s"><v>1</v></c><c r="AA2" t="s"><v>0</v></c></row>';
  assert.deepEqual((await readTable(book(shared, { strings: '<si/><si><t>둘째</t></si>' }), 'a.xlsx'))[0]!.rows, [[], ['', '', '둘째']]);
  await assert.rejects(readTable(book(shared), 'a.xlsx'), fails('broken'), '글이 없는 자리를 빈 칸으로 읽지 않는다');
});

test('누르지 않은 zip도 읽는다', async () => {
  const file = book('<row r="1"><c r="A1"><v>7</v></c></row>', { edit: (f) => ({ ...f, stored: true }) });
  assert.deepEqual((await readTable(file, 'a.xlsx'))[0]!.rows, [['7']]);
});

test('손상된 파일은 틀린 내용을 돌려주지 않고 broken', async () => {
  const good = book('<row r="1"><c r="A1" t="inlineStr"><is><t>반듯한 내용</t></is></c></row>');
  let broken = 0;
  for (let at = 0; at < good.length; at += 1) {
    const bad = good.slice();
    bad[at]! ^= 0x10;
    let rows: string[][][] | null = null;
    try {
      rows = (await readTable(bad, 'a.xlsx')).map((t) => t.rows);
    } catch (error) {
      assert.equal((error as { name: string }).name, 'FileError', `${at}: ${String(error)}`);
      broken += 1;
    }
    if (rows) assert.deepEqual(rows, [[['반듯한 내용']]], `${at}`); // 읽는 데 쓰지 않는 자리
  }
  assert.ok(broken > good.length / 3, `${broken}`);
  await assert.rejects(readTable(good.slice(0, -30), 'a.xlsx'), fails('broken'));
});

test('읽지 못하는 파일은 이유를 알린다', async () => {
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array<number>(600).fill(0)];
  await assert.rejects(readTable(new Uint8Array(ole), 'a.xls'), fails('old-excel'));
  await assert.rejects(readTable(new Uint8Array([...ole, ...Buffer.from('EncryptedPackage', 'utf16le')]), 'a.xlsx'), fails('encrypted'));
  await assert.rejects(readTable(book('', { edit: (f) => ({ ...f, flags: 1 }) }), 'a.xlsx'), fails('encrypted'));
  const row = '<row r="1"><c r="A1"><v>1</v></c></row>';
  await assert.rejects(readTable(book(row, { edit: (f) => ({ ...f, size: 0xffffffff }) }), 'a.xlsx'), fails('zip64'));
  await assert.rejects(readTable(book(row, { edit: (f) => (f.name.includes('sheet1') ? { ...f, size: 100_000_000 } : f) }), 'a.xlsx'), fails('too-big'));
  await assert.rejects(readTable(zip([{ name: 'word/document.xml', text: '<w/>' }]), 'a.docx'), fails('not-table'));
  await assert.rejects(readTable(zip([{ name: '_rels/.rels', text: '<Relationship Type="x/officeDocument" Target="xl/workbook.bin"/>' }]), 'a.xlsb'), fails('old-excel'));
  await assert.rejects(readTable(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13]), 'a.csv'), fails('not-table'));
  await assert.rejects(readTable(new Uint8Array(10_000_001), 'a.csv'), fails('too-big'));
});

test('한도: 글자가 든 줄 20,000개와 열 60개까지. 서식만 있는 칸은 세지 않는다', async () => {
  const cell = (ref: string, value = '<v>1</v>') => `<row r="${ref.replace(/\D/g, '')}"><c r="${ref}">${value}</c></row>`;
  assert.equal((await readTable(book(cell('BH20000')), 'a.xlsx'))[0]!.rows.length, 20_000);
  assert.deepEqual((await readTable(book(cell('A1') + cell('XFD1048576', '')), 'a.xlsx'))[0]!.rows, [['1']]);
  await assert.rejects(readTable(book(cell('A20001'), { name: '큰 시트' }), 'a.xlsx'), fails('too-many-rows', ['큰 시트']));
  await assert.rejects(readTable(book(cell('BI1'), { name: '넓은 시트' }), 'a.xlsx'), fails('too-many-columns', ['넓은 시트']));
  assert.equal((await csv(`${'a,b\n'.repeat(20_000)}\n\n`)).length, 20_000);
  await assert.rejects(csv('a\n'.repeat(20_001), 'b.csv'), fails('too-many-rows', ['b']));
  await assert.rejects(csv(`${'a,'.repeat(60)}a`), fails('too-many-columns', ['a']));
  assert.deepEqual(await csv(`a${','.repeat(80)}\n`), [['a']]);
});

test('푼 크기가 한도를 넘으면 다 풀기 전에 멈춘다', async () => {
  const bomb = new Uint8Array(gzipSync(Buffer.alloc(30_000_000)));
  await assert.rejects(inflate(bomb, 'gzip', 20_000_000), fails('too-big'));
  await assert.rejects(inflate(bomb.slice(0, 200), 'gzip', 20_000_000), fails('broken'));
});

test('CSV: 따옴표, 줄바꿈, 빈 칸, 구분 글자, 줄 끝의 종류', async () => {
  const [table] = await readTable(bytes('a,b\n1,2'), '내 목록.csv');
  assert.equal(table!.name, '내 목록');
  assert.deepEqual(await csv('Word,Meaning,\r\n"say ""hi""","가,\r\n나"\r\n\r\n,x\r\n'), [['Word', 'Meaning'], ['say "hi"', '가,\n나'], [], ['', 'x']]);
  assert.deepEqual(await csv('a\tb,c\td\n1\t2\t3'), [['a', 'b,c', 'd'], ['1', '2', '3']]);
  assert.deepEqual(await csv('a;b\r1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(await csv('a,"끝나지 않은'), [['a', '끝나지 않은']]);
  assert.deepEqual(await csv(''), []);
});

test('CSV: UTF-8(BOM), UTF-16, 한국어 윈도우의 글자표', async () => {
  const text = '낱말,뜻\n杯,잔';
  const rows = [['낱말', '뜻'], ['杯', '잔']];
  assert.deepEqual(await csv(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(text)])), rows);
  assert.deepEqual(await csv(new Uint8Array([0xff, 0xfe, ...Buffer.from(text, 'utf16le')])), rows);
  assert.deepEqual(await csv(new Uint8Array([0xfe, 0xff, ...Buffer.from(text, 'utf16le').swap16()])), rows);
  assert.deepEqual(await csv(new Uint8Array([0xb3, 0xb9, 0xb8, 0xbb, 0x2c, 0xb6, 0xe6])), [['낱말', '뜻']]);
});
