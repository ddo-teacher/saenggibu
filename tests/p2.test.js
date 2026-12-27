const test = require('node:test');
const assert = require('node:assert');
const { createGas } = require('./fakeGas');
const { scan } = require('../tools/check-private');

const TERM = { year: '2026', semester: '2' };
function ready() {
  const gas = createGas();
  gas.setup();
  gas.ok = (name, args) => {
    const r = gas.api(name, { ...TERM, ...args });
    assert.ok(r.ok, name + ': ' + r.error);
    return r.data;
  };
  gas.no = (name, args, reason) => {
    const before = JSON.stringify(gas.sheets.map((s) => s.data));
    const r = gas.api(name, { ...TERM, ...args });
    assert.strictEqual(r.ok, false, name + '이 막히지 않음');
    assert.match(r.error, reason);
    assert.strictEqual(JSON.stringify(gas.sheets.map((s) => s.data)), before, '막혔는데 자료가 바뀜');
  };
  gas.paste = (text, extra = {}, choose) => {
    const rows = gas.ok('previewRoster', { text, ...extra });
    if (choose) rows.forEach(choose);
    return gas.ok('saveRoster', { rows, ...extra });
  };
  return gas;
}
const obs = (id, studentId, more = {}) => ({
  id: 'O' + id.padEnd(8, '0'), ...TERM, studentId, area: '행특', subjectId: '', text: '정리를 잘함', tone: '긍정', kind: '', date: '', ...more
});

test('여러 모양의 표를 읽는다', () => {
  const gas = ready();
  const read = (text, extra) => gas.ok('previewRoster', { text, ...extra })
    .map((r) => [r.grade, r.klass, r.number, r.name, r.kind].join(' '));
  assert.deepStrictEqual(read('번호\t성 명\t성별\t학년\t반\r\n01\t김 가상\t남\t1학년\t2반\r\n\t\t\t\t\r\n'), ['1 2 1 김가상 new']);
  assert.deepStrictEqual(read('1\t2\t3\t이가상'), ['1 2 3 이가상 new']);
  assert.deepStrictEqual(read('학번\t이름\n10203\t박가상'), ['1 2 3 박가상 new']);
  assert.deepStrictEqual(read('3 최가상\n4 정가상', { grade: '2', klass: '1' }), ['2 1 3 최가상 new', '2 1 4 정가상 new']);
  assert.deepStrictEqual(read('3\t최가상'), ['  3 최가상 error']);
  assert.deepStrictEqual(read('1\t1\t1\t김가상\n1\t1\t1\t이가상'), ['1 1 1 김가상 new', '1 1 1 이가상 error']);
});

test('같은 명단을 다시 넣어도 중복되지 않고, 담임반과 수강을 함께 정한다', () => {
  const gas = ready();
  gas.ok('saveSubject', { name: '가상제도', grade: '1', type: '전문교과', group: '' });
  gas.paste('1\t1\t1\t김가상\n1\t1\t2\t이가상');
  const after = gas.paste('1\t1\t1\t김가상\n1\t1\t2\t이가상', { homeroom: true, subjectId: 'SB1' });
  assert.deepStrictEqual(after.result, { added: 0, total: 2 });
  assert.strictEqual(after.data.students.length, 2);
  assert.ok(after.data.students.every((s) => s.homeroom));
  assert.deepStrictEqual(after.data.enrollments.SB1, ['ST1', 'ST2']);
});

test('학년도가 바뀌어도 학생 ID를 유지하고, 동명이인은 반드시 묻는다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상');
  const next = { year: '2027', text: '2\t3\t5\t김가상\n2\t3\t6\t김가상' };
  const rows = gas.ok('previewRoster', next);
  assert.deepStrictEqual(rows.map((r) => r.kind), ['ask', 'ask']);
  assert.match(rows[0].candidates[0].label, /2026학년도 1학년 1반 1번/);
  gas.no('saveRoster', { year: '2027', rows }, /골라 주세요/);
  gas.no('saveRoster', { year: '2027', rows: rows.map((r) => ({ ...r, choice: 'ST1' })) }, /두 줄이 연결/);
  rows[0].choice = 'ST1';
  rows[1].choice = 'new';
  const saved = gas.ok('saveRoster', { year: '2027', rows });
  assert.deepStrictEqual(saved.data.students.map((s) => s.id + ' ' + s.number), ['ST1 5', 'ST2 6']);
  assert.strictEqual(gas.ok('getData').students[0].klass, '1');
});

test('같은 번호에 두 학생이 들어가지 않는다. 전출한 번호는 다시 쓸 수 있다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상');
  const rows = gas.ok('previewRoster', { text: '1\t1\t1\t이가상' });
  gas.no('saveRoster', { rows }, /두 학생이 있게 됩니다/);
  gas.ok('editStudent', { id: 'ST1', name: '김가상', grade: '1', klass: '1', number: '1', status: '전출' });
  assert.strictEqual(gas.ok('saveRoster', { rows }).data.students.length, 2);
});

test('관찰 기록이 있는 학생·과목·수강은 지울 수 없고, 없으면 지워진다', () => {
  const gas = ready();
  gas.ok('saveSubject', { name: '가상제도', grade: '1', type: '전문교과' });
  gas.no('saveSubject', { name: '가상제도', grade: '1', type: '전문교과' }, /같은 과목/);
  gas.paste('1\t1\t1\t김가상\n1\t1\t2\t이가상', { subjectId: 'SB1' });
  gas.ok('saveObservations', { records: [obs('a', 'ST1', { area: '세특', subjectId: 'SB1' })] });
  gas.no('removeStudent', { id: 'ST1' }, /전출/);
  gas.no('removeSubject', { id: 'SB1' }, /관찰 기록/);
  gas.no('setSubjectStudents', { id: 'SB1', studentIds: ['ST2'] }, /김가상/);
  assert.deepStrictEqual(gas.ok('setSubjectStudents', { id: 'SB1', studentIds: ['ST1'] }).data.enrollments.SB1, ['ST1']);
  assert.deepStrictEqual(gas.ok('setSubjectStudents', { id: 'SB1', studentIds: ['ST1', 'ST2'] }).data.enrollments.SB1, ['ST1', 'ST2']);
  assert.strictEqual(gas.sheet('수강').data.length, 3, '뺐던 학생을 다시 넣으면 줄이 늘지 않아야 함');
  assert.strictEqual(gas.ok('removeStudent', { id: 'ST2' }).data.students.length, 1);
  assert.strictEqual(gas.sheet('학생').data[2][5], 'Y', '지운 표시만 해야 함');
});

test('관찰 기록은 학기별로 나뉘고, 다시 보내도 한 번만 저장된다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상');
  const record = obs('a', 'ST1');
  gas.ok('saveObservations', { records: [record] });
  gas.ok('saveObservations', { records: [record, obs('b', 'ST1', { semester: '1' })] });
  assert.strictEqual(gas.ok('getData').observations.length, 1);
  assert.strictEqual(gas.ok('getData', { semester: '1' }).observations.length, 1);
  assert.strictEqual(gas.sheet('관찰').data.length, 3);
});

test('잘못된 기록만 빼고 나머지는 저장한다', () => {
  const gas = ready();
  gas.ok('saveSubject', { name: '가상제도', grade: '1', type: '전문교과' });
  gas.paste('1\t1\t1\t김가상');
  const r = gas.ok('saveObservations', { records: [
    obs('a', 'ST1'), obs('b', 'ST9'), obs('c', 'ST1', { text: '  ' }), obs('d', 'ST1', { tone: '좋음' }),
    obs('e', 'ST1', { date: '2026-02-30' }), obs('f', 'ST1', { area: '세특', subjectId: 'SB1' }), obs('g', 'ST1', { area: '기타' })
  ] });
  assert.deepStrictEqual(r.saved, ['Oa0000000']);
  assert.strictEqual(r.failed.length, 6);
});

test('수식처럼 보이는 글도 그대로 저장하고 읽는다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상');
  gas.ok('saveObservations', { records: [obs('a', 'ST1', { text: '=IMPORTXML("x")' }), obs('b', 'ST1', { text: '+열심히 함' })] });
  assert.deepStrictEqual(gas.ok('getData').observations.map((o) => o.text), ['=IMPORTXML("x")', '+열심히 함']);
  const edited = gas.ok('editObservation', { ...obs('a', 'ST1'), text: '고친 글', tone: '보통' });
  assert.strictEqual(edited.data.observations[0].text, '고친 글');
  assert.strictEqual(gas.ok('removeObservation', { id: 'Ob0000000' }).data.observations.length, 1);
});

test('기록이 1,000줄을 넘어도 저장된다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상');
  for (let i = 0; i < 6; i++) {
    gas.ok('saveObservations', { records: Array.from({ length: 200 }, (_, n) => obs('x' + i + 'n' + n + 'z', 'ST1')) });
  }
  assert.strictEqual(gas.ok('getData').observations.length, 1200);
});

test('키워드는 대상별로 저장되고 중복과 빈 줄을 없앤다', () => {
  const gas = ready();
  gas.ok('saveKeywords', { target: '행특', text: '성실함\n\n성실함\n 정리를 잘함 ' });
  assert.deepStrictEqual(gas.ok('getData').keywords, { 행특: ['성실함', '정리를 잘함'] });
  gas.no('saveKeywords', { target: '앱버전', text: 'x' }, /찾지 못/);
});

test('백업으로 되돌리면 자료가 똑같아지고 앱 버전은 유지된다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상\n1\t1\t2\t이가상');
  gas.ok('saveObservations', { records: [obs('a', 'ST1', { text: '=그대로' })] });
  const backup = gas.ok('createBackup');
  const wanted = gas.ok('getData');
  gas.paste('1\t1\t3\t박가상');
  gas.ok('saveObservations', { records: [obs('b', 'ST3')] });
  gas.ok('removeObservation', { id: 'Oa0000000' });
  gas.sheet('설정').data.find((r) => r[0] === '앱버전')[1] = 'v1.1';
  const p = gas.ok('previewRestore', { data: backup });
  assert.deepStrictEqual(p.rows.find((r) => r.name === '학생'), { name: '학생', before: 3, after: 2 });
  gas.ok('restoreBackup', { data: backup });
  assert.deepStrictEqual(gas.ok('getData'), wanted);
  assert.strictEqual(gas.ok('getState').version, 'v1.1');
  assert.strictEqual(gas.paste('1\t1\t3\t최가상').data.students[2].id, 'ST3');
});

test('손상된 백업은 거절하고, 되돌리다 실패하면 원래 자료로 복구한다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상');
  const backup = gas.ok('createBackup');
  const broken = (change) => { const b = structuredClone(backup); change(b); return { data: b }; };
  gas.no('restoreBackup', { data: { hello: 1 } }, /백업 파일이 아닙니다/);
  gas.no('restoreBackup', broken((b) => { b.format = 9; }), /읽을 수 없는/);
  gas.no('restoreBackup', broken((b) => { delete b.sheets['관찰']; }), /없는 시트/);
  gas.no('restoreBackup', broken((b) => { b.sheets['학생'].rows[0].pop(); }), /손상/);
  gas.no('restoreBackup', broken((b) => { b.sheets['학생'].headers[0] = '모름'; }), /없는 열/);
  gas.paste('1\t1\t2\t이가상');
  const before = gas.ok('getData');
  const sheet = gas.sheet('관찰');
  const real = sheet.getDataRange;
  let calls = 0;
  sheet.getDataRange = function () { if (++calls === 2) throw new Error('연결 끊김'); return real.call(this); };
  const r = gas.api('restoreBackup', { data: backup });
  assert.match(r.error, /원래 자료로 복구/);
  assert.deepStrictEqual(gas.ok('getData'), before);
});

test('가상 학생을 지워도 실제 자료는 그대로다', () => {
  const gas = ready();
  gas.paste('1\t1\t1\t김가상');
  gas.ok('saveObservations', { records: [obs('a', 'ST1')] });
  const before = gas.ok('getData');
  const made = gas.ok('createTestData').data;
  assert.strictEqual(made.students.length, 11);
  gas.no('createTestData', {}, /이미 있습니다/);
  gas.ok('saveObservations', { records: [obs('b', 'TEST1', { area: '세특', subjectId: 'TESTSB1' })] });
  assert.deepStrictEqual({ ...gas.ok('removeTestData').data, enrollments: {} }, { ...before, enrollments: {} });
  assert.strictEqual(gas.ok('createTestData').data.students.length, 11);
});

test('백업 파일은 GitHub에 올라가지 않는다', () => {
  assert.ok(scan('생기부백업_2026-12-27_100000.json', '').length);
});
