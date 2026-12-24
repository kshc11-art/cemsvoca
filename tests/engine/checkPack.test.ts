import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFile, checkPack } from '../../src/engine/index.ts';
import type { Item, Pack } from '../../src/engine/index.ts';
import { builtin, fixture } from './helpers.ts';

const zh = () => fixture('zh.d.orig-0001');
const en = () => fixture('en.r.orig-0001');
const rules = (json: unknown, known: Item[] = []) => {
  const r = checkPack(json, known);
  return r.ok ? [] : [...new Set(r.errors.map((e) => e.rule))];
};
const broken = (edit: (p: any) => void, base = zh) => {
  const p = base();
  edit(p);
  return rules(p);
};

test('7.4 설계서의 예시 묶음 둘은 오류 0건, K15는 경고', () => {
  for (const p of [zh(), en()]) {
    const r = checkPack(p);
    assert.equal(r.ok, true, JSON.stringify(r));
    if (r.ok) assert.ok(r.warnings.every((w) => w.startsWith('K15')) && r.warnings.length > 0);
  }
});

test('7.4 내장 묶음 4편은 순서대로 모두 통과하고 파일 전체에서 K15 경고가 없음', (t) => {
  const packs = builtin();
  if (!packs) return t.skip('src/content 없음(Task 3과 합친 후 실행)');
  const r = checkFile([...packs].reverse());
  for (const x of r.results) assert.equal(x.ok, true, JSON.stringify(x).slice(0, 600));
  assert.deepEqual(r.warnings, []);
  const alone = checkPack(packs[0]);
  assert.ok(alone.ok && alone.warnings.length > 0, '한 편만으로는 문장이 모자란 항목이 있음');
});

test('K1 형식: 필수 필드, 허용 값, 다른 형식 번호', () => {
  assert.deepEqual(broken((p) => delete p.title), ['K1']);
  assert.deepEqual(broken((p) => (p.kind = 'song')), ['K1']);
  assert.deepEqual(broken((p) => (p.format = 'cems-pack-2')), ['K1']);
  assert.deepEqual(broken((p) => (p.level = 7)), ['K1']);
  assert.deepEqual(rules('글자'), ['K1']);
  assert.deepEqual(rules(null), ['K1']);
});

test('K1 정해지지 않은 선택 필드(scene 등)는 그대로 통과', () => {
  const p = zh() as Pack & { extra?: number };
  p.scene = 'cup';
  p.extra = 1;
  const r = checkPack(p);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.pack.scene, 'cup');
});

test('K2 글자 보존: seg를 이으면 text, 문장부호의 병음은 빈 문자열', () => {
  assert.ok(broken((p) => (p.lines[0].seg[0] = '您好')).includes('K2'));
  assert.ok(broken((p) => (p.lines[0].read[1] = 'x')).includes('K2'));
  assert.ok(broken((p) => p.lines[0].read.pop()).includes('K2'));
});

test('K3 ID 유일, 화자와 항목 참조가 존재', () => {
  assert.ok(broken((p) => (p.lines[1].id = 'L1')).includes('K3'));
  assert.ok(broken((p) => (p.lines[0].sp = 'C')).includes('K3'));
  assert.ok(broken((p) => (p.lines[0].spans[0].item = 'zh:없음:o1')).includes('K3'));
  assert.ok(broken((p) => (p.tryouts[0].items = ['zh:없음:o1'])).includes('K3'));
});

test('K4 항목 실재: 범위의 글자가 기본형과 같고 낱말 경계와 맞음', () => {
  assert.ok(broken((p) => (p.lines[1].spans[3].r = [[2, 3]])).includes('K4'));
  assert.ok(broken((p) => (p.lines[2].spans[6].r = [[3, 5]])).includes('K4'), '문형의 고정 부분 수');
  assert.ok(broken((p) => p.items.push({ id: 'zh:茶:o1', kind: 'word', lemma: '茶', read: 'chá', ko: '차', rev: 1 })).includes('K4'), '쓰인 곳 없는 항목');
  assert.ok(broken((p) => (p.lines[2].spans[0].r = [[30, 34]]), en).includes('K4'), '영어 낱말 경계');
});

test('K5 덮기: 문장부호가 아닌 모든 낱말에 항목이 정확히 하나', () => {
  assert.ok(broken((p) => p.lines[4].spans.pop()).includes('K5'));
  assert.ok(broken((p) => p.lines[4].spans.push({ item: 'zh:塊:o1', r: [[2, 3]] })).includes('K5'));
});

test('K8 번역: 한글이 있고 길이 비 0.3~4배', () => {
  assert.ok(broken((p) => (p.lines[0].ko = 'Hello')).includes('K8'));
  assert.ok(broken((p) => (p.lines[4].ko = '값은 '.repeat(10))).includes('K8'));
});

test('K9 질문: 보기 3개가 서로 다르고 정답 번호가 범위 안', () => {
  assert.ok(broken((p) => (p.questions[0].options[2] = p.questions[0].options[0])).includes('K9'));
  assert.ok(broken((p) => (p.questions[0].answer = 3)).includes('K9'));
});

test('K10 새 상황: 요구 항목이 모범 문장에 있고 새 낱말은 힌트에 있음', () => {
  assert.ok(broken((p) => (p.tryouts[0].items = ['zh:多少錢:o1'])).includes('K10'));
  assert.ok(broken((p) => (p.tryouts[0].give = [])).includes('K10'));
});

test('K10·K11 앞 묶음의 항목은 아는 낱말로 봄', () => {
  const p = zh();
  p.tryouts![0].give = [];
  const tea: Item = { id: 'zh:紅茶:o1', kind: 'word', lemma: '紅茶', read: 'hóngchá', ko: '홍차', rev: 1 };
  assert.deepEqual(rules(p), ['K10']);
  assert.deepEqual(rules(p, [tea]), []);
});

test('K11 교체 문장: 항목이 그 위치에 있고 기존 문장과 다르며 새 낱말은 1개 이하', () => {
  assert.ok(broken((p) => (p.variants[1].r = [[0, 1]])).includes('K4'));
  assert.ok(broken((p) => (p.variants[1].text = p.lines[1].text) && (p.variants[1].seg = p.lines[1].seg) && (p.variants[1].read = p.lines[1].read)).includes('K11'));
  assert.ok(broken((p) => (p.variants[0].give = [])).includes('K11'));
});

test('K12 크기: 대화 4~12줄, 새 항목 30개 이하', () => {
  assert.ok(broken((p) => (p.lines = p.lines.slice(0, 3))).includes('K12'));
  const many = zh();
  const known = many.items.slice(0, 5);
  for (let i = 0; i < 12; i++) many.items.push({ ...many.items[0], id: `zh:你好:x${i}` });
  assert.ok(rules(many).includes('K12'));
  assert.ok(!rules(many, [...known, ...many.items.slice(-12)]).includes('K12'), '앞 묶음의 항목은 새 항목이 아님');
});

test('K13 상황 문구: 표현·문형 위치마다 cue, 목표 언어 글자 없음', () => {
  assert.deepEqual(broken((p) => delete p.lines[3].spans[5].cue), ['K13']);
  assert.deepEqual(broken((p) => (p.lines[0].cueKo = '손님에게 你好 라고 인사')), ['K13']);
  assert.deepEqual(broken((p) => delete p.variants[0].cueKo), ['K13']);
});

test('K14 표시 안전: 문자열에 HTML 태그 없음', () => {
  assert.deepEqual(broken((p) => (p.lines[0].ko = '안녕하세요 <b>무엇</b>을 드시겠어요?')), ['K14']);
  assert.deepEqual(broken((p) => (p.items[0].ko = '<img src=x onerror=alert(1)>')), ['K14']);
});

test('K15 인명·지명 항목(name)은 문장 2개를 요구하지 않고 새 항목으로 세지 않음', () => {
  const p = zh();
  const lone = p.items.find((it) => it.id === 'zh:六十:o1')!;
  const before = checkPack(p);
  lone.name = true;
  const after = checkPack(p);
  assert.ok(before.ok && after.ok);
  if (before.ok && after.ok) {
    assert.ok(before.warnings.some((w) => w.includes(lone.id)));
    assert.ok(!after.warnings.some((w) => w.includes(lone.id)));
  }
});

test('7.4 초안 묶음에는 K1(줄의 id, para, text), K2, K3, K12, K14만 적용', () => {
  const draft = { format: 'cems-pack-1', id: 'en.r.d-1', rev: 1, lang: 'en', kind: 'reading', title: 'A note', level: 2, source: { type: 'pasted', private: false }, draft: true, coverage: 'selected', lines: [{ id: 'L1', para: 1, text: 'The shop opens at nine.' }] };
  assert.deepEqual(rules(draft), []);
  assert.deepEqual(rules({ ...draft, lines: [{ id: 'L1', para: 1, text: 'The <i>shop</i> opens.' }] }), ['K14']);
  assert.deepEqual(rules({ ...draft, lines: [{ id: 'L1', para: 1, text: 'a' }, { id: 'L1', para: 1, text: 'b' }] }), ['K3']);
});

test('7.4 오류는 규칙 번호, 위치, 이유를 담음', () => {
  const p = zh();
  p.lines[4].ko = 'sixty';
  const r = checkPack(p);
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(r.errors[0], { rule: 'K8', where: 'lines.L5', message: '번역에 한글 없음' });
});
