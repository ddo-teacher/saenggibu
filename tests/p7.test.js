const test = require('node:test');
const assert = require('node:assert');
const { createGas } = require('./fakeGas');

const KEY = { year: '2026', semester: '2', area: '행특', subjectId: '' };
let seq = 0;

/* notes: { 학생ID: [[내용, 성향, 더 넣을 값]] } */
function ready(notes) {
  const gas = createGas();
  gas.setup();
  gas.ok = (name, args) => {
    const r = gas.api(name, { ...KEY, ...args });
    assert.ok(r.ok, name + ': ' + r.error);
    return r.data;
  };
  gas.no = (name, args, reason) => {
    const r = gas.api(name, { ...KEY, ...args });
    assert.strictEqual(r.ok, false, name + '이 막히지 않음');
    assert.match(r.error, reason);
  };
  gas.ok('createTestData');
  gas.sheet('관찰').data.splice(1);
  gas.note = (studentId, text, tone = '긍정', more = {}) => {
    const id = 'O' + String(++seq).padStart(8, '0');
    assert.deepStrictEqual(gas.ok('saveObservations', { records: [{ ...KEY, id, studentId, text, tone, ...more }] }).failed, []);
    return id;
  };
  gas.ids = Object.fromEntries(Object.entries(notes).map(([id, list]) => [id, list.map((n) => gas.note(id, ...n))]));
  gas.see = (id, more) => gas.ok('previewPackage', { kind: 'draft', targetChars: 100, studentIds: [id], ...more }).students[0];
  gas.pack = (id, more) => JSON.parse(gas.ok('createPackage', { kind: 'draft', targetChars: 100, studentIds: [id], ...more }).file);
  gas.answer = (p, sentences) => gas.ok('importResult', { text: JSON.stringify({ packageId: p.packageId, results: [{ code: 'S01', sentences, missing: ['더 필요'] }] }) });
  gas.work = (id, more) => gas.ok('getWork', more).students.find((s) => s.id === id);
  gas.args = (id) => ({ studentId: id, baseVersion: gas.work(id).draft.version });
  gas.save = (id, sentences) => gas.ok('saveDraft', { ...gas.args(id), sentences }).students.find((s) => s.id === id);
  return gas;
}
const NOTES = { TEST1: [['과제를 자주 늦게 냄', '부정', { date: '2026-10-15' }], ['학급 회의에서 의견을 자주 냄']] };

test('부정적 기록은 순화가 기본이고, 교사가 확인하기 전에는 요청을 만들지 않는다', () => {
  const gas = ready(NOTES);
  const [bad] = gas.ids.TEST1;
  const n = gas.see('TEST1').negatives;
  assert.deepStrictEqual(n.map((x) => [x.ref, x.handling, x.decided, x.date]), [[bad, '순화', false, '2026-10-15']]);
  gas.no('createPackage', { studentIds: ['TEST1'], targetChars: 100 }, /부정적 기록을 어떻게/);
  const p = gas.pack('TEST1', { handling: { [bad]: '순화' } });
  assert.deepStrictEqual(p.students[0].evidence.map((e) => e.handling), ['순화', undefined]);
  assert.ok(!JSON.stringify(p).includes('2026-10-15'), '날짜는 보내지 않음');
  assert.ok(!p.instructions.includes('{{'));
  assert.strictEqual(gas.pack('TEST1', { handling: { [bad]: '사실 중심' } }).students[0].evidence[0].handling, '사실 중심');
  gas.no('previewPackage', { studentIds: ['TEST1'], targetChars: 100, handling: { [bad]: '칭찬' } }, /처리 방식을 확인/);
});

test('제외한 기록은 초안에 보내지 않고, 사실 점검에는 넣어 반대로 읽히는지 본다', () => {
  const gas = ready(NOTES);
  const [bad, good] = gas.ids.TEST1;
  const p = gas.pack('TEST1', { handling: { [bad]: '제외' } });
  assert.deepStrictEqual(p.students[0].evidence.map((e) => e.text), ['학급 회의에서 의견을 자주 냄']);
  gas.answer(p, [{ text: '맡은 과제를 책임감 있게 수행함.', evidence: ['O1'] }]);
  assert.deepStrictEqual(gas.work('TEST1').draft.handling, { [bad]: '제외' });
  const f = gas.pack('TEST1', { kind: 'factcheck' });
  assert.deepStrictEqual(f.students[0].evidence.map((e) => [e.text, e.handling]), [['과제를 자주 늦게 냄', '제외'], ['학급 회의에서 의견을 자주 냄', undefined]]);
  assert.match(f.instructions, /반대로 읽히는 문장은 다른 근거에 연결되어 있어도 적습니다/);
  assert.strictEqual(gas.work('TEST1').draft.factChecked, false);
  gas.ok('importResult', { text: JSON.stringify({ packageId: f.packageId, results: [{ code: 'S01', issues: [{ sentence: 1, detail: '늦게 낸 사실과 반대' }] }] }) });
  const d = gas.work('TEST1').draft;
  assert.strictEqual(d.factChecked, true);
  assert.match(d.sentences[0].flags.join(), /늦게 낸 사실과 반대/);
  const s = gas.save('TEST1', [{ text: '회의에서 의견을 냄.', evidence: [good] }]);
  assert.deepStrictEqual([s.draft.factChecked, s.draft.handling], [false, { [bad]: '제외' }], '고치면 점검은 풀리고 처리 방식은 남음');
});

test('문안을 쓴 뒤 처리 방식을 바꾸면 해당 문장만 고치도록 요청한다', () => {
  const gas = ready(NOTES);
  const [bad] = gas.ids.TEST1;
  gas.answer(gas.pack('TEST1', { handling: { [bad]: '순화' } }), [
    { text: '의견을 자주 냄.', evidence: ['O2'] }, { text: '기한을 지키는 데 지도가 필요함.', evidence: ['O1'] }
  ]);
  const fix = (h) => gas.see('TEST1', { kind: 'revise', handling: { [bad]: h } });
  assert.match(fix('순화').skip, /고칠 점이 없습니다/);
  assert.deepStrictEqual(fix('사실 중심').problems, ['2번째 문장 - 연결된 부정적 근거를 "사실 중심" 방식으로 다시 쓸 것']);
  const p = gas.pack('TEST1', { kind: 'revise', handling: { [bad]: '제외' } });
  assert.deepStrictEqual(p.students[0].problems, ['2번째 문장 - 이번 글에서 빼기로 한 내용이므로 뺄 것']);
  assert.ok(!JSON.stringify(p.students[0].evidence).includes('늦게'));
  gas.answer(p, [{ text: '의견을 자주 냄.', evidence: ['O1'] }]);
  assert.deepStrictEqual(fix('순화').problems, ['아직 쓰지 않은 부정적 근거를 handling의 방식대로 반영할 것']);
});

test('부정적 기록만 있는데 모두 제외하면 요청을 만들지 않는다', () => {
  const gas = ready({ TEST1: [['과제를 자주 늦게 냄', '부정']] });
  const s = gas.see('TEST1', { handling: { [gas.ids.TEST1[0]]: '제외' } });
  assert.match(s.skip, /제외한 기록을 빼면/);
  assert.strictEqual(s.negatives.length, 1, '다시 고를 수 있어야 함');
});

test('민감한 내용은 처리 방식을 묻지 않고 빼며, 문안에 있으면 따로 확인해야 한다', () => {
  const gas = ready({ TEST1: [['상담 뒤 수업을 거부함', '부정'], ['학급 게시판을 정성껏 꾸밈']] });
  const s = gas.see('TEST1');
  assert.deepStrictEqual([s.dropped[0].word, s.negatives.length, s.evidence.length], ['상담', 0, 1]);
  assert.strictEqual(gas.work('TEST1').evidence[0].sensitive, '상담');
  gas.answer(gas.pack('TEST1'), [{ text: '게시판을 꾸밈.', evidence: ['O1'] }]);
  const good = gas.ids.TEST1[1];
  const d = gas.save('TEST1', [{ text: '또래 상담 게시판을 꾸밈.', evidence: [good] }]).draft;
  assert.strictEqual(d.checks.length, 4);
  assert.match(d.checks[2], /반대로 읽히는/);
  assert.match(d.checks[3], /"상담"/);
  gas.no('reviewDraft', { ...gas.args('TEST1'), checks: [true, true, true] }, /모두 체크/);
  const r = gas.ok('reviewDraft', { ...gas.args('TEST1'), checks: [true, true, true, true] }).students[0];
  assert.strictEqual(r.draft.canCopy, true);
  assert.strictEqual(gas.sheet('검토기록').data.length, 5);
});

test('성격 낱말만 있는 학생에게만 장면을 묻는다', () => {
  const gas = ready({
    TEST1: [['성실함']], TEST2: [['성실함'], ['모둠 활동에서 자료를 정리함']], TEST3: [['학급회장 맡음', '긍정', { kind: '학급 역할' }]],
    TEST4: [['다른 사람을 잘 배려하는 성격', '긍정', { kind: '성격' }]], TEST5: [['과제를 자주 늦게 냄', '부정']]
  });
  const ask = (id) => gas.see(id).scenes;
  assert.deepStrictEqual(['TEST1', 'TEST2', 'TEST3', 'TEST4', 'TEST5'].map((id) => ask(id).length), [1, 0, 0, 1, 0]);
  gas.note('TEST1', '청소 시간에 끝까지 남아 정리함', '긍정', { kind: '있었던 일' });
  assert.deepStrictEqual(ask('TEST1'), []);
  assert.strictEqual(gas.pack('TEST4').students.length, 1, '장면이 없어도 짧게 쓸 수 있음');
});

test('행특 한도는 기재규정 시트에서 읽고, 두 학기에서 같은 문안을 본다', () => {
  const gas = ready(NOTES);
  const work = gas.ok('getWork');
  assert.deepStrictEqual([work.limit.maxChars, work.limit.maxBytes], [300, 900]);
  const [head, ...rows] = gas.sheet('기재규정').data;
  const row = rows.find((r) => r[head.indexOf('영역')] === '행특');
  row[head.indexOf('최대글자')] = '250';
  row[head.indexOf('최대바이트')] = '700';
  const [bad, good] = gas.ids.TEST1;
  gas.no('createPackage', { studentIds: ['TEST1'], targetChars: 300 }, /50~250자/);
  const p = gas.pack('TEST1', { targetChars: 250, handling: { [bad]: '순화' } }).students[0];
  assert.deepStrictEqual([p.maxChars, p.maxBytes], [250, 700]);
  gas.ok('saveDraft', { studentId: 'TEST1', baseVersion: 0, sentences: [{ text: '가'.repeat(240), evidence: [good] }] });
  assert.ok(gas.work('TEST1').draft.blockers.some((b) => /한도/.test(b)), '글자는 남아도 바이트를 넘으면 막음');
  assert.strictEqual(gas.work('TEST1', { semester: '1' }).draft.version, 1);
});

test('세특에는 처리 방식, 장면 질문, 추가 확인이 생기지 않는다', () => {
  const gas = ready({});
  const t = { area: '세특', subjectId: 'TESTSB1' };
  gas.note('TEST1', '준비물을 자주 빠뜨림', '부정', t);
  gas.note('TEST2', '꼼꼼함', '긍정', t);
  const [a, b] = ['TEST1', 'TEST2'].map((id) => gas.see(id, t));
  assert.deepStrictEqual([a.negatives, a.scenes, b.scenes], [[], [], []]);
  const p = gas.pack('TEST1', t);
  assert.strictEqual(p.students[0].evidence[0].handling, undefined);
  gas.answer(p, [{ text: '상담으로 준비물을 챙김.', evidence: ['O1'] }]);
  assert.strictEqual(gas.work('TEST1', t).draft.checks.length, 2);
});
