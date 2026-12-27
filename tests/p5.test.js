const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createGas } = require('./fakeGas');
const Check = require('../src/shared/check');
const { make } = require('../tools/make-work-folder');

const KEY = { year: '2026', semester: '2', area: '세특', subjectId: 'TESTSB1' };
const ALL = Array.from({ length: 10 }, (_, i) => 'TEST' + (i + 1));
let seq = 0;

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
  gas.pack = (studentIds, more) => JSON.parse(gas.ok('createPackage', { kind: 'draft', targetChars: 100, studentIds, ...more }).file);
  /* texts: { 학생ID: [문장] }. 첫 근거를 모든 문장에 붙인다. */
  gas.draft = (texts, more) => {
    const ids = Object.keys(texts);
    const p = gas.pack(ids, more);
    return gas.ok('importResult', { text: JSON.stringify({
      packageId: p.packageId,
      results: p.students.map((s, i) => ({ code: s.code, sentences: texts[ids[i]].map((text) => ({ text, evidence: [s.evidence[0].id] })), missing: ['더 필요'] }))
    }) });
  };
  gas.save = (id, sentences, more) => {
    const d = gas.work(id).draft;
    return gas.ok('saveDraft', { studentId: id, baseVersion: d ? d.version : 0, sentences, ...more }).students.find((s) => s.id === id);
  };
  gas.args = (id) => ({ studentId: id, baseVersion: gas.work(id).draft.version });
  return gas;
}
const OK = { checks: [true, true] };

test('평가계획서를 정리해 가져오고, 교사가 확인한 자료만 문안 요청에 넣는다', () => {
  const gas = ready();
  const args = { kind: 'materials', text: '가상공업고등학교 평가계획\n[가상02] 부품을 조립한다. 담당 이가상' };
  const seen = gas.ok('createSubjectPackage', args);
  assert.match(seen.ask[0].text, /^\[학교\] 평가계획[\s\S]*담당 \[다른학생1\]$/, '확인 전에는 요청이 만들어지지 않음');
  assert.strictEqual(seen.packageId, undefined);
  const p = gas.ok('createSubjectPackage', { ...args, confirmed: true });
  assert.ok(!p.text.includes('가상공업') && !p.text.includes('이가상'));
  const answer = JSON.stringify({ packageId: p.packageId, results: [
    { type: '성취기준', code: '가상02', text: '부품을 조립한다.' }, { type: '활동', code: '', text: '부품 조립 실습' },
    { type: '이상함', text: 'x' }, { type: '활동', text: '측정 도구로 부품 치수 재기' }
  ] });
  assert.strictEqual(gas.ok('importResult', { text: answer }).saved, 2);
  gas.no('importResult', { text: answer }, /이미 가져온/);
  const texts = () => gas.pack(['TEST1']).materials.map((m) => m.text);
  assert.ok(!texts().includes('부품을 조립한다.'));
  const added = gas.ok('getMaterials').items.filter((m) => !m.confirmed);
  assert.strictEqual(added.length, 2);
  gas.ok('confirmMaterials', { ids: added.map((m) => m.id) });
  assert.ok(texts().includes('부품을 조립한다.'));
});

test('수행한 활동과 성취수준을 요청에 넣는다. 활동만으로는 초안을 요청하지 않는다', () => {
  const gas = ready();
  const items = gas.ok('getMaterials').items;
  const act = items.find((m) => m.type === '활동').id;
  gas.no('saveStudentWorks', { works: { TEST1: [items.find((m) => m.type === '성취기준').id] } }, /확인하지 않은/);
  gas.no('saveStudentWorks', { levels: { TEST1: 'Z' } }, /성취수준/);
  const r = gas.ok('saveStudentWorks', { works: { TEST1: [act], TEST10: [act], ST99: [act] }, levels: { TEST1: 'B' } });
  assert.deepStrictEqual(r.works, { TEST1: [act], TEST10: [act] });
  const s = gas.pack(['TEST1']).students[0];
  assert.strictEqual(s.level, 'B');
  assert.ok(s.evidence.some((e) => e.text === '수행한 활동: 측정 도구로 부품 치수 재기'));
  gas.no('createPackage', { kind: 'draft', studentIds: ['TEST10'] }, /관찰 기록이 없습니다/);
  gas.no('removeMaterial', { id: act }, /수행한 학생/);
  assert.deepStrictEqual(gas.ok('saveStudentWorks', { works: { TEST1: [], TEST10: [] } }).works, {});
});

test('기록이 없는 학생은 후보를 확인해야만 초안을 쓸 수 있다', () => {
  const gas = ready();
  const p = gas.ok('createSubjectPackage', { kind: 'candidates', confirmed: true });
  assert.match(p.text, /후보 문장을 8개/);
  gas.ok('importResult', { text: JSON.stringify({ packageId: p.packageId, results: [{ text: '치수를 바르게 잼', material: 'M1' }, { text: '(어떤 부품?)의 치수를 잼', material: 'M1' }] }) });
  const w = gas.ok('getWork');
  assert.strictEqual(w.candidates.length, 2);
  const s = w.students.find((x) => x.id === 'TEST10');
  assert.deepStrictEqual([s.count, s.draft, s.evidence.length], [0, null, 0]);
  assert.ok(!gas.pack(['TEST1']).materials.some((m) => /재|잼/.test(m.text) && m.type === '후보'));
  const save = (text, source) => gas.ok('saveObservations', { records: [{ ...KEY, id: 'O' + String(++seq).padStart(8, '0'), studentId: 'TEST10', text, tone: '긍정', source }] });
  assert.match(save('(어떤 부품?)의 치수를 잼', '후보확인').failed[0].error, /빈칸/);
  assert.match(save('치수를 잼', '사실확인').failed[0].error, /출처/);
  assert.strictEqual(save('치수를 바르게 잼', '후보확인').saved.length, 1);
  assert.strictEqual(gas.work('TEST10').evidence[0].source, '후보확인');
  assert.strictEqual(gas.pack(['TEST10']).students.length, 1);
});

test('고치지 않은 AI 초안은 검토 완료할 수 없고, 띄어쓰기만 바꾼 것도 막는다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 꼼꼼히 살핌.', '치수를 바르게 기입함.'] });
  let s = gas.work('TEST1');
  assert.strictEqual(s.draft.canCopy, false);
  gas.no('reviewDraft', { ...gas.args('TEST1'), ...OK }, /AI 초안 그대로/);
  const own = s.draft.sentences.map((x) => ({ text: x.text, evidence: x.evidence }));
  s = gas.save('TEST1', [{ ...own[0], text: '도면을  꼼꼼히살핌.' }, own[1]]);
  gas.no('reviewDraft', { ...gas.args('TEST1'), ...OK }, /AI 초안 그대로/);
  s = gas.save('TEST1', [{ ...own[0], text: '도면의 세부를 꼼꼼히 살핌.' }, own[1]]);
  assert.deepStrictEqual([s.draft.status, s.draft.version, s.draft.blockers], ['수정 중', 3, []]);
  gas.no('setDraftStatus', { ...gas.args('TEST1'), status: '나이스 입력 완료' }, /검토 완료된/);
  gas.no('reviewDraft', { ...gas.args('TEST1'), checks: [true, false] }, /모두 체크/);
  s = gas.ok('reviewDraft', { ...gas.args('TEST1'), ...OK }).students[0];
  assert.deepStrictEqual([s.draft.status, s.draft.canCopy], ['검토 완료', true]);
  assert.strictEqual(gas.ok('setDraftStatus', { ...gas.args('TEST1'), status: '나이스 입력 완료' }).students[0].draft.canCopy, true);
  assert.strictEqual(gas.sheet('검토기록').data.length, 3);
  s = gas.save('TEST1', [own[1]]);
  assert.deepStrictEqual([s.draft.status, s.draft.canCopy], ['수정 중', false], '고치면 검토 완료가 풀림');
  const versions = gas.ok('getVersions', { studentId: 'TEST1' });
  assert.deepStrictEqual(versions.map((v) => v.version), [4, 3, 2, 1]);
  gas.save('TEST1', versions[3].sentences);
  gas.no('reviewDraft', { ...gas.args('TEST1'), ...OK }, /AI 초안 그대로/);
});

test('검토한 뒤 근거로 쓴 기록이 바뀌면 복사를 막고, 다시 검토하면 풀린다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 살핌.'] });
  const e = gas.work('TEST1').evidence;
  gas.save('TEST1', [{ text: '도면을 꼼꼼히 살핌.', evidence: [e[0].id] }]);
  gas.ok('reviewDraft', { ...gas.args('TEST1'), ...OK });
  const edit = (id, text) => gas.ok('editObservation', { id, text, tone: '긍정' });
  edit(e[1].id, '쓰지 않은 기록을 고침');
  assert.strictEqual(gas.work('TEST1').draft.canCopy, true);
  edit(e[0].id, '도면을 대충 봄');
  assert.strictEqual(gas.work('TEST1').draft.canCopy, false);
  gas.no('setDraftStatus', { ...gas.args('TEST1'), status: '나이스 입력 완료' }, /검토 완료된/);
  assert.strictEqual(gas.ok('reviewDraft', { ...gas.args('TEST1'), ...OK }).students[0].draft.canCopy, true);
  gas.ok('removeObservation', { id: e[0].id });
  assert.deepStrictEqual(gas.work('TEST1').draft.sentences[0].flags, ['근거 없음']);
});

test('근거 없는 문장은 「사실임」을 눌러야 교사 확인 기록이 되고 근거가 붙는다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 살핌.'] });
  const other = gas.work('TEST2').evidence[0].id;
  let s = gas.save('TEST1', [{ text: '발표를 맡아 함.', evidence: [other, 'O없음'] }]);
  assert.deepStrictEqual(s.draft.sentences[0], { text: '발표를 맡아 함.', evidence: [], flags: ['근거 없음'], near: [] }, '다른 학생의 근거는 붙지 않음');
  gas.no('reviewDraft', { ...gas.args('TEST1'), ...OK }, /빨간색/);
  s = gas.save('TEST1', [{ text: '발표를 맡아 함.', evidence: [], fact: true }]);
  const fact = s.evidence.find((e) => e.source === '사실확인');
  assert.strictEqual(fact.text, '발표를 맡아 함.');
  assert.deepStrictEqual(s.draft.sentences[0].evidence, [fact.id]);
  gas.ok('reviewDraft', { ...gas.args('TEST1'), ...OK });
});

test('금지 표현, 이름, 한도 초과는 검토를 막고, 이름과 같은 낱말은 따로 확인한다', () => {
  const gas = ready();
  gas.sheet('학생').data.find((r) => r[0] === 'TEST2')[1] = '김하늘';
  gas.draft({ TEST1: ['도면을 살핌.'] });
  const id = gas.work('TEST1').evidence[0].id;
  const attempt = (text, reason) => {
    gas.save('TEST1', [{ text, evidence: [id] }]);
    gas.no('reviewDraft', { ...gas.args('TEST1'), ...OK }, reason);
  };
  attempt('토익 공부를 함.', /빨간색/);
  attempt('[학생]이 도면을 봄.', /빨간색/);
  attempt('박가상과 도면을 봄.', /이름이나 학교명/);
  attempt('가상공업고 도면을 봄.', /이름이나 학교명/);
  attempt('가'.repeat(501), /한도/);
  attempt('하늘색 도면을 봄.', /"하늘"이 이름이 아닌지/);
  assert.deepStrictEqual(gas.work('TEST1').draft.words, ['하늘']);
  gas.ok('reviewDraft', { ...gas.args('TEST1'), ...OK, notNames: ['하늘'] });
});

test('두 화면에서 함께 고치면 나중에 저장한 쪽을 막는다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 살핌.'] });
  const args = { ...gas.args('TEST1'), sentences: [{ text: '고침.', evidence: [] }] };
  gas.ok('saveDraft', args);
  gas.no('saveDraft', args, /다른 곳에서/);
  gas.no('saveDraft', { ...args, studentId: 'ST99' }, /명단에 없는/);
});

test('다른 학생 문안과 비슷한 문장을 찾고, 과목 용어가 겹친 것은 뺀다', () => {
  const common = Check.commonWords(['간단한 부품의 도면 작성']);
  const similar = (a, list, first) => Check.similar(Check.shape(a, common), list.map((x) => Check.shape(x, common)), first);
  assert.strictEqual(similar('모르는 점을 바로 질문하며 해결하는 태도를 보임.', ['모르는 점을 바로 질문하며 해결하는 모습을 보임.'], false), true);
  assert.strictEqual(similar('간단한 부품의 도면 작성에서 기호를 익힘.', ['간단한 부품의 도면 작성에서 선을 그림.'], false), false);
  assert.strictEqual(similar('실습에서 꾸준히 세부를 살피는 태도가 돋보임.', ['실습에서 꾸준히 안전을 지키며 정리하는 모습이 돋보임.'], true), true);
  assert.strictEqual(similar('측정값을 표로 정리함.', ['안전 수칙을 지키며 실습함.'], true), false);

  const gas = ready();
  const same = '모르는 점을 바로 질문하며 끝까지 해결함.';
  gas.draft({ TEST4: [same], TEST5: [same], TEST8: ['측정값을 표로 정리함.'] });
  const d = gas.work('TEST4').draft;
  assert.deepStrictEqual([d.sentences[0].flags, d.sentences[0].near], [['다른 학생 문안과 비슷함'], ['TEST5']]);
  assert.ok(!d.problems.join().includes('가상'), '고치기 요청에 다른 학생 이름을 넣지 않음');
  assert.deepStrictEqual(gas.work('TEST8').draft.sentences[0].flags, []);
  const avoid = gas.pack(['TEST1']).students[0].avoid;
  assert.ok(avoid.includes('모르는 점을 바로'), avoid.join());
  const p = gas.pack(['TEST4'], { kind: 'revise' });
  assert.deepStrictEqual(p.students[0].problems, ['1번째 문장 - 다른 학생 문안과 비슷함']);
});

test('문체 예시를 15자 이상 옮긴 문장을 표시한다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['작업 순서를 이해하고 안전 수칙을 지키며 도면을 그림.'] });
  assert.deepStrictEqual(gas.work('TEST1').draft.sentences[0].flags, ['문체 예시와 15자 이상 같음']);
});

test('문장 하나 또는 전체를 다시 쓰도록 요청할 수 있다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 살핌.', '질문을 함.'] });
  const ask = (asks) => gas.pack(['TEST1'], { kind: 'revise', asks: { TEST1: [asks] } }).students[0];
  const p = ask({ type: 'sentence', sentence: 2 });
  assert.match(p.problems[0], /^2번째 문장만/);
  assert.strictEqual(p.current.length, 2);
  assert.match(ask({ type: 'all' }).problems[0], /전체를 다르게/);
  gas.no('previewPackage', { kind: 'revise', studentIds: ['TEST1'], asks: { TEST1: [{ type: 'sentence', sentence: 3 }] } }, /찾지 못했습니다/);
});

test('사실 점검 결과를 문장에 표시하고, 그 사이 문안이 바뀌면 붙이지 않는다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 세 번 고침.', '질문을 함.'], TEST2: ['꼼꼼함.'] });
  const p = gas.pack(['TEST1', 'TEST2'], { kind: 'factcheck' });
  assert.match(p.instructions, /근거에 없는 세부 사실만/);
  assert.deepStrictEqual([p.style.examples, p.students[0].problems], [[], undefined]);
  const e = gas.work('TEST2').evidence[0].id;
  gas.save('TEST2', [{ text: '꼼꼼하게 그림.', evidence: [e] }]);
  const result = { packageId: p.packageId, results: [{ code: 'S01', issues: [{ sentence: 1, detail: '세 번' }] }, { code: 'S02', issues: [] }, { code: 'S09', issues: [] }] };
  const r = gas.ok('importResult', { text: JSON.stringify(result) });
  assert.deepStrictEqual(r.report.map((x) => x.state), ['거절', '확인할 문장 1개', '거절']);
  const d = gas.work('TEST1').draft;
  assert.deepStrictEqual([d.version, d.sentences[0].flags], [1, ['근거에 없는 세부 사실일 수 있음: 세 번']]);
  const own = d.sentences.map((x) => ({ text: x.text, evidence: x.evidence }));
  const s = gas.save('TEST1', [own[0], { ...own[1], text: '질문을 자주 함.' }]);
  assert.strictEqual(s.draft.sentences[0].flags.length, 1, '고치지 않은 문장의 표시는 남음');
  assert.strictEqual(Check.issues({ issues: [{ sentence: 3, detail: 'x' }] }, 2), null);
});

test('민감한 내용이 든 문안은 고치기나 점검으로도 보내지 않는다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 살핌.'] });
  gas.save('TEST1', [{ text: '상담을 받고 도면을 살핌.', evidence: [] }]);
  ['revise', 'factcheck'].forEach((kind) => gas.no('createPackage', { kind, targetChars: 100, studentIds: ['TEST1'] }, /민감한 내용/));
});

test('합산 과목은 다른 학기 문안의 글자와 바이트를 뺀 한도로 쓴다', () => {
  const gas = ready();
  const first = { semester: '1', name: '가상 과목', grade: '1', type: '기타', group: '가상합산' };
  gas.ok('saveSubject', first);
  gas.ok('saveSubject', { id: 'TESTSB1', name: '가상 과목', grade: '1', type: '기타', group: '가상합산' });
  const one = { semester: '1', subjectId: 'SB1' };
  gas.ok('setSubjectStudents', { ...one, id: 'SB1', studentIds: ALL });
  gas.ok('saveDraft', { ...one, studentId: 'TEST1', baseVersion: 0, sentences: [{ text: '가'.repeat(400), evidence: [] }] });
  gas.ok('saveDraft', { ...one, studentId: 'TEST2', baseVersion: 0, sentences: [{ text: '가'.repeat(460), evidence: [] }] });
  assert.deepStrictEqual(gas.work('TEST1').limit, { maxChars: 100, maxBytes: 300, usedChars: 400, usedBytes: 1200 });
  assert.strictEqual(gas.work('TEST4').limit.maxChars, 500);
  const p = gas.pack(['TEST1', 'TEST4'], { targetChars: 500 });
  assert.deepStrictEqual(p.students.map((s) => [s.targetChars, s.maxChars, s.maxBytes]), [[100, 100, 300], [500, 500, 1500]]);
  gas.no('createPackage', { kind: 'draft', targetChars: 500, studentIds: ['TEST2'] }, /40자뿐/);
  const e = gas.work('TEST1').evidence[0].id;
  const s = gas.save('TEST1', [{ text: '나'.repeat(101), evidence: [e] }]);
  assert.ok(s.draft.blockers.some((b) => /한도/.test(b)));
});

test('승인된 규정이 없으면 실제 학생의 문안을 검토 완료할 수 없다', () => {
  const gas = ready();
  gas.ok('saveRoster', { rows: gas.ok('previewRoster', { text: '1\t1\t1\t최실제' }) });
  gas.ok('setSubjectStudents', { id: 'TESTSB1', studentIds: [...ALL, 'ST1'] });
  gas.ok('saveDraft', { studentId: 'ST1', baseVersion: 0, sentences: [{ text: '성실히 실습함.', evidence: [], fact: true }] });
  gas.no('reviewDraft', { studentId: 'ST1', baseVersion: 1, ...OK }, /기재규정/);
});

test('가상 학생 10명: 방식 A와 B의 결과를 모두 가져오고, 빠진 학생만 다시 고른다', () => {
  const gas = ready();
  const ids = ALL.slice(0, 9);
  const p = gas.pack(ids);
  const text = JSON.stringify(p);
  ['가상공업', '이가상', '병원'].forEach((w) => assert.ok(!text.includes(w), w));
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'saenggibu-')), 'work');
  make(dir);
  fs.writeFileSync(path.join(dir, 'requests', p.packageId + '.json'), text);
  const result = { packageId: p.packageId, results: p.students.slice(0, 8).map((s, i) => ({
    code: s.code, sentences: [{ text: ['도면', '선반', '공구', '치수', '부품', '기호', '순서', '표'][i] + '에 관한 실습 내용을 정리함.', evidence: [s.evidence[0].id] }], missing: ['장면'] })) };
  fs.writeFileSync(path.join(dir, 'results', p.packageId + '.json'), JSON.stringify(result));
  const run = () => spawnSync(process.execPath, ['tools/check.js'], { cwd: dir, encoding: 'utf8' });
  assert.match(run().stdout, /근거 부족 8명, 쓰지 않음 1명/);
  gas.ok('importResult', { text: JSON.stringify(result) });
  const left = gas.ok('getWork').students.filter((s) => s.count && !s.draft).map((s) => s.id);
  assert.deepStrictEqual(left, ['TEST9']);
  const f = gas.pack(['TEST1'], { kind: 'factcheck' });
  fs.writeFileSync(path.join(dir, 'requests', f.packageId + '.json'), JSON.stringify(f));
  fs.writeFileSync(path.join(dir, 'results', f.packageId + '.json'), JSON.stringify({ packageId: f.packageId, results: [{ code: 'S01', issues: [] }] }));
  assert.match(run().stdout, /factcheck, 세특\) 통과 1명/);
});

test('가상 자료를 지우면 새로 생긴 자료까지 함께 지운다', () => {
  const gas = ready();
  gas.draft({ TEST1: ['도면을 살핌.'] });
  gas.save('TEST1', [{ text: '도면을 꼼꼼히 살핌.', evidence: [gas.work('TEST1').evidence[0].id] }]);
  gas.ok('reviewDraft', { ...gas.args('TEST1'), ...OK });
  gas.ok('createSubjectPackage', { kind: 'candidates', confirmed: true });
  gas.no('removeSubject', { id: 'TESTSB1' }, /문안이 있는|관찰 기록이 있는/);
  gas.ok('removeTestData');
  ['문안', '검토기록', '과목자료', '수행기록', '꾸러미', '관찰', '학생', '과목'].forEach((name) => {
    const [head, ...rows] = gas.sheet(name).data;
    assert.ok(rows.every((r) => r[head.indexOf('삭제여부')] === 'Y'), name);
  });
});
