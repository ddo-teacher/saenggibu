const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createGas, ROOT } = require('./fakeGas');
const Check = require('../src/shared/check');
const { make } = require('../tools/make-work-folder');

const KEY = { year: '2026', semester: '2', area: '자율활동', subjectId: '', range: '1년' };

function ready() {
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
  gas.ok('saveSchool', { school: '가상공업고등학교' });
  gas.work = (id, more) => gas.ok('getWork', more).students.find((s) => s.id === id);
  gas.pack = (studentIds, more) => JSON.parse(gas.ok('createPackage', { kind: 'draft', targetChars: 100, cautionOk: true, studentIds, ...more }).file);
  gas.answer = (p, list) => gas.ok('importResult', { text: JSON.stringify({ packageId: p.packageId, results: p.students.map((s, i) => ({ code: s.code, sentences: list[i], missing: ['더 필요'] })) }) });
  gas.save = (id, sentences, more) => {
    const d = gas.work(id, more).draft;
    return gas.ok('saveDraft', { ...more, studentId: id, baseVersion: d ? d.version : 0, sentences }).students.find((s) => s.id === id);
  };
  gas.scan = (studentIds, more) => gas.ok('createTranscribePackage', { activityId: 'TESTA3', studentIds, ...more });
  gas.read = (made, results) => gas.ok('importResult', { text: JSON.stringify({ packageId: made.packageId, results }) });
  gas.record = (activity, id) => gas.ok('getActivities').activities.find((a) => a.id === activity).records[id];
  return gas;
}
const texts = (s) => s.evidence.map((e) => e.text);
const acts = (s) => s.evidence.filter((e) => e.kind === '활동').map((e) => e.activity);

test('범위 안에서 참여한 활동만 근거가 되고, 불참한 활동은 들어가지 않는다', () => {
  const gas = ready();
  const of = (range) => gas.pack(['TEST4', 'TEST6'], { range }).students.map(acts);
  assert.deepStrictEqual(of('1년'), [['TESTA2', 'TESTA3'], ['TESTA1', 'TESTA2']]);
  assert.deepStrictEqual(of('1'), [['TESTA2'], ['TESTA1', 'TESTA2']]);
  gas.no('createPackage', { range: '2', targetChars: 100, studentIds: ['TEST6'] }, /보낼 관찰 기록이 없습니다/);
  assert.deepStrictEqual(gas.pack(['TEST4'], { range: '2' }).students.map(acts), [['TESTA3']]);
  gas.no('getWork', { range: '' }, /작성 범위/);
  assert.deepStrictEqual(gas.pack(['TEST1'], { activities: ['TESTA3'] }).students.map(acts), [['TESTA3']], '1년에서 활동 고르기');
});

test('날짜는 자리표시로 보내고 가져올 때 활동 등록 정보로 넣는다', () => {
  const gas = ready();
  gas.ok('setDateFormat', { format: 'M월 D일' });
  const p = gas.pack(['TEST2']);
  assert.deepStrictEqual(p.dates, { 'D:TESTA1': '5월 14일', 'D:TESTA2': '6월 10일', 'D:TESTA3': '10월 20일' });
  assert.ok(!JSON.stringify(p.students).includes('5월'));
  assert.strictEqual(p.students[0].evidence[0].date, '[[D:TESTA1]]');
  const id = (a) => p.students[0].evidence.find((e) => e.kind === '활동' && e.activity === a).id;
  gas.answer(p, [[{ text: '안전 교육([[D:TESTA1]])에서 보호구를 익힘.', evidence: [id('TESTA1')] }, { text: '특강(6월 10일)에 참여함.', evidence: [id('TESTA3')] }]]);
  const d = gas.work('TEST2').draft;
  assert.strictEqual(d.sentences[0].text, '안전 교육(5월 14일)에서 보호구를 익힘.');
  assert.deepStrictEqual(d.sentences.map((s) => s.flags), [[], ['이 문장의 활동 날짜가 아님: 6월 10일']]);
  assert.strictEqual(d.chars, Check.count(d.text).chars);
  const r = gas.pack(['TEST2'], { kind: 'revise' }).students[0];
  assert.strictEqual(r.current[0].text, '안전 교육([[D:TESTA1]])에서 보호구를 익힘.', '고치기 요청에서는 날짜를 다시 자리표시로');
});

test('11월 2일을 1월 2일 활동의 날짜로 잘못 되돌리지 않는다', () => {
  const gas = ready();
  gas.ok('setDateFormat', { format: 'M월 D일' });
  const add = (date) => gas.ok('saveActivity', { topic: '행사', date, activitySemester: '2', joined: { TEST2: true } }).result;
  const [nov, jan] = [add('2026-11-02'), add('2027-01-02')];
  gas.save('TEST2', [{ text: '행사(11월 2일)에 참여함.', evidence: [jan] }]);
  assert.strictEqual(gas.pack(['TEST2'], { kind: 'revise' }).students[0].current[0].text, '행사([[D:' + nov + ']])에 참여함.');
});

test('날짜 형식은 내 예시에서 찾고, 고르면 그것을 쓴다', () => {
  const gas = ready();
  assert.deepStrictEqual([gas.ok('getActivities').detected, gas.ok('getActivities').sample], ['', '2026.05.04.']);
  gas.ok('addExamples', { text: '안전 교육(2025.04.10.)을 받음.\n\n진로 특강(2025.09.03.)에 참여함.\n\n봉사(4월 2일)를 함.' });
  assert.deepStrictEqual([gas.ok('getActivities').detected, gas.ok('getActivities').sample], ['(YYYY.MM.DD.)', '(2026.05.04.)']);
  assert.strictEqual(gas.ok('setDateFormat', { format: 'YYYY. M. D.' }).sample, '2026. 5. 4.');
  gas.no('setDateFormat', { format: '아무거나' }, /날짜 형식/);
});

test('활동을 등록하고 고친다. 참여 여부를 정하지 않은 학생은 빠진다', () => {
  const gas = ready();
  const a = { topic: '나눔 봉사', goal: '나눔을 실천한다.', form: '실천', date: '2026-11-02', activitySemester: '2' };
  gas.no('saveActivity', { ...a, topic: ' ' }, /주제/);
  gas.no('saveActivity', { ...a, date: '2026-02-30' }, /날짜를 확인/);
  gas.no('saveActivity', { ...a, date: '2026-01-10' }, /학년도/);
  gas.ok('saveActivity', { ...a, date: '2027-02-05', joined: {} });
  const r = gas.ok('saveActivity', { ...a, joined: { TEST1: true, TEST2: false, ST99: true } });
  const saved = r.activities.find((x) => x.id === r.result);
  assert.deepStrictEqual(Object.keys(saved.records), ['TEST1', 'TEST2']);
  assert.ok(acts(gas.pack(['TEST1']).students[0]).includes(r.result));
  assert.ok(!acts(gas.pack(['TEST2']).students[0]).includes(r.result));
  assert.strictEqual(gas.work('TEST3').pending.unknown, 2);
  gas.ok('saveSheets', { activityId: r.result, sheets: [{ studentId: 'TEST1', text: '뿌듯했다.', confirmed: true }] });
  gas.no('saveSheets', { activityId: r.result, sheets: [{ studentId: 'TEST2', text: 'x' }] }, /참여하지 않은/);
  gas.ok('saveActivity', { ...a, id: r.result, joined: { TEST1: false } });
  assert.ok(!texts(gas.pack(['TEST1']).students[0]).includes('뿌듯했다.'), '불참으로 바꾸면 기록지도 쓰지 않음');
  gas.ok('removeActivity', { id: r.result });
  gas.no('removeActivity', { id: r.result }, /찾지 못했습니다/);
});

test('학기만 쓰면 다른 학기 문안과 이어 붙일 한 칸을 뺀 한도를 쓴다', () => {
  const gas = ready();
  const e = gas.work('TEST1', { range: '1' }).evidence[0].id;
  gas.save('TEST1', [{ text: '가'.repeat(300), evidence: [e] }], { range: '1' });
  assert.deepStrictEqual(gas.work('TEST1', { range: '2' }).limit, { maxChars: 199, maxBytes: 599, usedChars: 301, usedBytes: 901 });
  assert.strictEqual(gas.work('TEST1', { range: '1' }).limit.maxChars, 500);
  assert.strictEqual(gas.work('TEST1').limit.maxChars, 500, '1년 전체는 따로 계산');
  assert.strictEqual(gas.work('TEST1').draft, null, '범위마다 문안이 따로 있음');
  const s = gas.pack(['TEST1', 'TEST2'], { range: '2', targetChars: 500 }).students;
  assert.deepStrictEqual(s.map((x) => [x.targetChars, x.maxChars, x.maxBytes]), [[199, 199, 599], [500, 500, 1500]]);
  gas.save('TEST1', [{ text: '함.', evidence: [], fact: true }], { range: '1' });
  const [head, ...rows] = gas.sheet('관찰').data;
  assert.strictEqual(rows.find((r) => r[head.indexOf('출처')] === '사실확인')[head.indexOf('학기')], '1', '1학기 글의 확인 기록은 1학기에 남음');
});

test('기록지가 있는 학생과 없는 학생의 근거를 구분하고, 기록지를 베끼면 표시한다', () => {
  const gas = ready();
  const p = gas.pack(['TEST1', 'TEST8'], { range: '1' });
  assert.deepStrictEqual(p.students.map((s) => s.evidence.map((e) => e.kind)), [['활동', '기록지', '활동', '기록지'], ['활동', '활동']]);
  assert.match(p.instructions, /기록지가 없으면 주제와 학습목표에 근거해/);
  const sheet = p.students[0].evidence[1];
  assert.match(sheet.text, /보안경을 꼭 쓰고/);
  const r = gas.answer(p, [[{ text: '앞으로 보안경을 꼭 쓰고 실습하겠다고 다짐함.', evidence: [sheet.id] }], [{ text: '학교폭력 예방 교육에 참여함.', evidence: [p.students[1].evidence[1].id] }]]);
  assert.match(r.report[0].notes.join(), /기록지와 15자 이상 같음/);
  assert.deepStrictEqual(gas.work('TEST1', { range: '1' }).draft.sentences[0].flags, ['기록지와 15자 이상 같음']);
  assert.deepStrictEqual(gas.work('TEST8', { range: '1' }).draft.sentences[0].flags, []);
  const long = '학생이 함께 만드는 가상 안전 문화 교육';
  const same = (text) => Check.copiedSheet(text, [{ source: '활동', text: '주제: ' + long + ' / 학습목표: x' }, { source: '기록지', text: long + '을 들었다. 좋았다.' }]);
  assert.strictEqual(same(long + '에 참여함.'), false, '활동 주제가 같은 것은 베낀 것이 아님');
});

test('민감한 낱말: 활동 주제는 보내고, 기록지는 확인받고, 그 밖의 것은 뺀다', () => {
  const gas = ready();
  const see = (id) => gas.ok('previewPackage', { kind: 'draft', targetChars: 100, studentIds: [id] }).students[0];
  const one = see('TEST1');
  assert.ok(one.evidence.some((e) => /^주제: 학교폭력 예방 교육/.test(e.text)));
  assert.deepStrictEqual(one.cautions.map((c) => c.word), ['학교폭력']);
  gas.no('createPackage', { targetChars: 100, studentIds: ['TEST1'] }, /학생 본인의 일이 아닌지/);
  assert.deepStrictEqual(see('TEST3').dropped.map((d) => d.word), ['병원']);
  const p = gas.pack(['TEST1', 'TEST3', 'TEST5']);
  const all = JSON.stringify(p);
  ['병원', '이가상', '가상공업'].forEach((w) => assert.ok(!all.includes(w), w));
  assert.ok(texts(p.students[2]).some((t) => t.includes('[다른학생1]과 같이')));
  const e = gas.work('TEST1').evidence.find((x) => x.id === 'TESTA2').id;
  const d = gas.save('TEST1', [{ text: '학교폭력 예방 교육에서 신고 방법을 익힘.', evidence: [e] }]).draft;
  assert.strictEqual(d.checks.length, 2, '활동 주제의 낱말은 따로 묻지 않음');
  assert.strictEqual(gas.save('TEST1', [{ text: '상담 신고 방법을 익힘.', evidence: [e] }]).draft.checks.length, 3);
});

test('검토한 뒤 활동 날짜가 바뀌거나 불참으로 바꾸면 복사를 막는다', () => {
  const gas = ready();
  const a = { id: 'TESTA3', topic: '산업 현장 직업인 특강', goal: '산업 현장의 일을 알고 필요한 준비를 정리할 수 있다.', form: '특강', activitySemester: '2' };
  gas.save('TEST2', [{ text: '특강에 참여함.', evidence: ['TESTA3'] }]);
  const review = () => gas.ok('reviewDraft', { studentId: 'TEST2', baseVersion: 1, checks: [true, true] });
  review();
  assert.strictEqual(gas.work('TEST2').draft.canCopy, true);
  gas.ok('saveActivity', { ...a, date: '2026-10-21' });
  assert.strictEqual(gas.work('TEST2').draft.canCopy, false);
  review();
  gas.ok('saveActivity', { ...a, date: '2026-10-21', joined: { TEST2: false } });
  assert.deepStrictEqual(gas.work('TEST2').draft.sentences[0].flags, ['근거 없음']);
});

test('옮겨 적기: 이름 없이 코드만 보내고, 확인하기 전에는 근거로 쓰지 않는다', () => {
  const gas = ready();
  gas.no('createTranscribePackage', { activityId: 'TESTA3', studentIds: ['TEST6'] }, /참여하지 않은/);
  const made = gas.scan(['TEST3', 'TEST2']);
  assert.deepStrictEqual(made.codes, { TEST3: 'S01', TEST2: 'S02' });
  assert.ok(!/가상|TEST[0-9]/.test(made.file) && !/가상|TEST[0-9]/.test(made.text));
  assert.strictEqual(JSON.parse(made.file).students[0].image, made.packageId + '-S01.jpg');
  const r = gas.read(made, [{ code: 'S01', text: '현장에서 [?] 중요하다.', unclear: 1 }, { code: 'S02', text: '도면을 연습하겠다.', unclear: 0 }, { code: 'S09', text: 'x' }]);
  assert.deepStrictEqual(r.report.map((x) => [x.name, x.state]), [['S09', '거절'], ['박가상', '확인 전'], ['이가상', '확인 전']]);
  assert.match(r.report[1].notes.join(), /읽지 못한 글자 1곳/);
  assert.deepStrictEqual(gas.record('TESTA3', 'TEST3'), { joined: true, how: '종이', text: '현장에서 [?] 중요하다.', confirmed: false });
  assert.strictEqual(gas.work('TEST3').pending.sheets, 1);
  assert.ok(!texts(gas.pack(['TEST2']).students[0]).includes('도면을 연습하겠다.'));
  const save = (studentId, text) => gas.ok('saveSheets', { activityId: 'TESTA3', sheets: [{ studentId, text, confirmed: true }] }).result;
  assert.strictEqual(save('TEST3', '현장에서 [?] 중요하다.').unclear, 1);
  assert.strictEqual(gas.record('TESTA3', 'TEST3').confirmed, false, '[?]가 남으면 확인 완료가 아님');
  save('TEST2', '도면을 매일 연습하겠다.');
  assert.deepStrictEqual(gas.record('TESTA3', 'TEST2').how, '종이');
  assert.ok(texts(gas.pack(['TEST2']).students[0]).includes('도면을 매일 연습하겠다.'));
  const again = gas.scan(['TEST2']);
  assert.match(gas.read(again, [{ code: 'S01', text: '다른 글' }]).report[0].notes.join(), /이미 확인한/);
  assert.strictEqual(gas.record('TESTA3', 'TEST2').text, '도면을 매일 연습하겠다.');
});

test('승인된 규정이 없으면 실제 학생의 기록지를 옮겨 적는 요청도 만들 수 없다', () => {
  const gas = ready();
  gas.ok('saveRoster', { rows: gas.ok('previewRoster', { text: '1\t1\t1\t최실제' }), homeroom: true });
  gas.ok('saveActivity', { id: 'TESTA3', topic: '특강', date: '2026-10-20', activitySemester: '2', joined: { ST1: true } });
  gas.no('createTranscribePackage', { activityId: 'TESTA3', studentIds: ['ST1'] }, /승인하기 전/);
});

test('기록지가 없는 학생의 느낀 점은 후보를 확인해야만 근거가 된다', () => {
  const gas = ready();
  const args = { kind: 'candidates', decisions: {} };
  assert.ok(gas.ok('createSubjectPackage', args).ask.length === 3);
  const p = gas.ok('createSubjectPackage', { ...args, confirmed: true });
  gas.ok('importResult', { text: JSON.stringify({ packageId: p.packageId, results: [{ text: '안전 점검을 습관으로 삼겠다고 다짐함', material: 'M1' }] }) });
  const w = gas.ok('getWork');
  assert.strictEqual(w.candidates.length, 1);
  assert.ok(!JSON.stringify(gas.pack(['TEST8'])).includes('습관으로'));
  assert.strictEqual(gas.ok('getMaterials', { area: '세특', subjectId: 'TESTSB1' }).candidates.length, 0, '세특 후보와 섞이지 않음');
  gas.ok('removeMaterial', { subjectId: '자율활동:2026', id: w.candidates[0].id });
  assert.strictEqual(gas.ok('getActivities').candidates.length, 0);
});

test('방식 B에서도 옮겨 적기와 날짜 자리표시를 검사한다', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = make(path.join(base, 'work'));
  const run = (id) => spawnSync(process.execPath, ['tools/check.js', id], { cwd: dir, encoding: 'utf8' }).stdout;
  const put = (d, id, value) => fs.writeFileSync(path.join(dir, d, id + '.json'), typeof value === 'string' ? value : JSON.stringify(value));
  const gas = ready();
  const made = gas.scan(['TEST2', 'TEST3']);
  put('requests', made.packageId, made.file);
  put('results', made.packageId, { packageId: made.packageId, results: [{ code: 'S01', text: '글', unclear: 0 }] });
  assert.match(run(made.packageId), /transcribe, 자율활동\) 통과 1명, 쓰지 않음 1명/);
  const p = gas.pack(['TEST1'], { range: '1' });
  put('requests', p.packageId, p);
  const e = p.students[0].evidence;
  const write = (text) => { put('results', p.packageId, { packageId: p.packageId, results: [{ code: 'S01', sentences: [{ text, evidence: [e[1].id] }], missing: ['더'] }] }); return run(p.packageId); };
  assert.match(write('[[D:TESTA1]] 교육을 받음.'), /근거 부족.*19자\/29바이트/s);
  assert.match(write('앞으로 보안경을 꼭 쓰고 실습하겠다고 함.'), /기록지와 15자 이상 같음/);
});

test('가상 자료를 지우면 활동과 기록지도 지우고, 실제 학생이 참여한 활동은 남긴다', () => {
  const gas = ready();
  gas.ok('saveRoster', { rows: gas.ok('previewRoster', { text: '1\t1\t1\t최실제' }), homeroom: true });
  gas.ok('saveActivity', { id: 'TESTA3', topic: '특강', date: '2026-10-20', activitySemester: '2', joined: { ST1: true } });
  gas.ok('saveSheets', { activityId: 'TESTA3', sheets: [{ studentId: 'ST1', text: '좋았다.', confirmed: true }] });
  gas.no('removeStudent', { id: 'ST1' }, /기록지가 있는/);
  gas.scan(['TEST2']);
  gas.ok('removeTestData');
  const left = gas.ok('getActivities').activities;
  assert.deepStrictEqual(left.map((a) => [a.id, Object.keys(a.records)]), [['TESTA3', ['ST1']]]);
  const [head, ...rows] = gas.sheet('꾸러미').data;
  assert.ok(rows.every((r) => r[head.indexOf('삭제여부')] === 'Y'));
});

test('스캔 이미지는 서버로 보내지 않는다', () => {
  const scan = fs.readFileSync(path.join(ROOT, 'src/client/pages/scan.js'), 'utf8');
  const calls = [...scan.matchAll(/UI\.call\('(\w+)', (.*)\)/g)].map((m) => m[1]);
  assert.deepStrictEqual([...new Set(calls)].sort(), ['createTranscribePackage', 'importResult']);
  assert.ok(!/toDataURL|fetch\(|XMLHttp|localStorage|indexedDB/.test(scan));
  assert.match(scan, /integrity: f\[1\]/);
  assert.match(scan, /isEvalSupported: false/);
});
