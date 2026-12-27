const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createGas, ROOT } = require('./fakeGas');
const Check = require('../src/shared/check');
const { make } = require('../tools/make-work-folder');

const TERM = { year: '2026', semester: '2' };
const WORK = { ...TERM, area: '행특', subjectId: '', kind: 'draft', targetChars: 100 };
let seq = 0;

/* 가상 학생 10명이 있는 시트. notes: { TEST1: ['기록', ...] } */
function ready(notes = {}, names = {}) {
  const gas = createGas();
  gas.setup();
  gas.ok = (name, args) => {
    const r = gas.api(name, { ...WORK, ...args });
    assert.ok(r.ok, name + ': ' + r.error);
    return r.data;
  };
  gas.no = (name, args, reason) => {
    const r = gas.api(name, { ...WORK, ...args });
    assert.strictEqual(r.ok, false, name + '이 막히지 않음');
    assert.match(r.error, reason);
  };
  gas.note = (studentId, text, more = {}) => {
    const id = 'O' + String(++seq).padStart(8, '0');
    const r = gas.ok('saveObservations', { records: [{ id, ...TERM, studentId, area: '행특', subjectId: '', text, tone: '긍정', ...more }] });
    assert.deepStrictEqual(r.failed, []);
    return id;
  };
  gas.ok('createTestData');
  gas.samples = gas.sheet('관찰').data.splice(1);
  Object.entries(names).forEach(([id, name]) => { gas.sheet('학생').data.find((r) => r[0] === id)[1] = name; });
  Object.entries(notes).forEach(([id, list]) => list.forEach((t) => gas.note(id, t)));
  gas.pack = (studentIds, more) => {
    const made = gas.ok('createPackage', { studentIds, ...more });
    return { ...made, json: JSON.parse(made.file) };
  };
  gas.drafts = () => Object.fromEntries(gas.ok('getWork').students.filter((s) => s.draft).map((s) => [s.id, s.draft]));
  return gas;
}
/* 길이가 정확히 n자인 문장 */
const words = (n) => '가나다라 '.repeat(n).slice(0, n - 1).replace(/ $/, '가') + '.';
const answer = (pack, change = () => {}) => {
  const out = {
    packageId: pack.packageId,
    results: pack.students.map((s) => ({ code: s.code, sentences: [{ text: words(98), evidence: [s.evidence[0].id] }], missing: [], excluded: [] }))
  };
  change(out);
  return JSON.stringify(out);
};
const states = (r) => r.report.map((x) => x.state);

test('AI_RULES 3장의 시험값과 글자 수가 같다', () => {
  const md = fs.readFileSync(path.join(ROOT, 'docs/AI_RULES.md'), 'utf8');
  const rows = [...md.split('시험값')[1].matchAll(/^\| `([^`]+)` \| (\d+) \| (\d+) \|$/gm)];
  assert.strictEqual(rows.length, 4);
  rows.forEach(([, text, chars, bytes]) => {
    assert.deepStrictEqual(Check.count(text.replace('\\n', '\n')), { chars: +chars, bytes: +bytes }, text);
  });
  assert.deepStrictEqual(Check.count('각'.normalize('NFD')), { chars: 1, bytes: 3 });
  assert.deepStrictEqual(Check.count('가\r\n나'), { chars: 3, bytes: 7 });
});

test('분량은 목표의 95~100%이고 글자와 바이트를 둘 다 지켜야 통과한다', () => {
  const limit = { targetChars: 500, maxChars: 500, maxBytes: 1500 };
  const state = (n) => Check.length('가'.repeat(n), limit).state;
  assert.deepStrictEqual([474, 475, 500, 501].map(state), ['short', 'ok', 'ok', 'over']);
  assert.match(Check.length('가'.repeat(561), limit).guide, /현재 561자.*61~86자 줄일 것/);
  assert.strictEqual(Check.length('가'.repeat(100), { targetChars: 100, maxChars: 100, maxBytes: 290 }).state, 'over');
});

test('지시문이 AI_RULES 문서와 같다', () => {
  const md = fs.readFileSync(path.join(ROOT, 'docs/AI_RULES.md'), 'utf8');
  const App = {};
  new Function('App', fs.readFileSync(path.join(ROOT, 'src/server/Prompts.js'), 'utf8'))(App);
  const titles = { common: '## 1. 공통 지시문', 세특: '### 세특', 자율활동: '### 자율활동', 행특: '### 행특', revise: '### 고치기', style: '## 4. 문체 카드', factcheck: '### 사실 점검', materials: '### 평가계획서 정리', candidates: '## 6. 관찰 기록이 없는', transcribe: '## 10. 종이 기록지', rules: '## 11. 기재요령 정리' };
  Object.entries(titles).forEach(([key, title]) => {
    assert.strictEqual(App.Prompts[key], md.slice(md.indexOf(title)).match(/```\n([\s\S]*?)\n```/)[1], key);
  });
});

test('이름·학교명·연락처를 가리고, 같은 사람은 같은 표시를 쓴다', () => {
  const phone = '010' + '-1234-5678';
  const gas = ready({
    TEST1: ['김가상이 이가상과 함께 정리함', '이가상을 도와줌. 박가상도 도움', '가상공업고등학교 대표로 가상공업고 축제에 참여', '연락처는 ' + phone]
  });
  gas.ok('saveSchool', { school: '가상공업고등학교' });
  const p = gas.ok('previewPackage', { studentIds: ['TEST1'] }).students[0];
  assert.deepStrictEqual(p.evidence.map((e) => e.text), [
    '[학생]이 [다른학생1]과 함께 정리함', '[다른학생1]을 도와줌. [다른학생2]도 도움', '[학교] 대표로 [학교] 축제에 참여', '연락처는 [연락처]'
  ]);
});

test('성 없는 이름과 같은 낱말은 하나씩 고르기 전에는 내보내지 않는다', () => {
  const gas = ready({ TEST1: ['하늘색 도면을 그림', '하늘이와 협력함'] }, { TEST2: '김하늘' });
  const e = gas.ok('previewPackage', { studentIds: ['TEST1'] }).students[0].evidence;
  assert.deepStrictEqual(e.map((x) => x.suspects.map((s) => s.word)), [['하늘'], ['하늘']]);
  gas.no('createPackage', { studentIds: ['TEST1'] }, /"하늘"이 이름인지/);
  gas.no('createPackage', { studentIds: ['TEST1'], decisions: { [e[0].ref + '|하늘']: 'keep' } }, /이름인지/);
  const p = gas.pack(['TEST1'], { decisions: { [e[0].ref + '|하늘']: 'keep', [e[1].ref + '|하늘']: 'mask' } });
  assert.deepStrictEqual(p.json.students[0].evidence.map((x) => x.text), ['하늘색 도면을 그림', '[다른학생1]이와 협력함']);
  gas.no('createPackage', { studentIds: ['TEST1'] }, /이름인지/);
});

test('한 글자 이름, 두 글자 성, 띄어 쓴 이름, 학번도 놓치지 않는다', () => {
  const gas = ready({ TEST1: ['솔이가 도와줌', '솔선수범함', '남궁가온과 발표함', '가온이 칭찬함', '김 하늘과 발표', '19902번과 짝'] },
    { TEST2: '김하늘', TEST3: '박솔', TEST4: '남궁가온' });
  const e = gas.ok('previewPackage', { studentIds: ['TEST1'] }).students[0].evidence;
  assert.deepStrictEqual(e.map((x) => x.suspects.map((s) => s.word).join()), ['솔', '', '', '가온', '하늘', '19902']);
  assert.strictEqual(e[2].text, '[다른학생1]과 발표함');
});

test('요청 어디에도 등록된 이름이 없고 연결표는 시트에만 있다', () => {
  const gas = ready({ TEST1: ['이가상과 정리함'], TEST2: ['정리를 잘함'] });
  const p = gas.pack(['TEST1', 'TEST2']);
  ['김가상', '이가상', 'TEST1', 'O0000'].forEach((w) => assert.ok(!p.file.includes(w) && !p.text.includes(w), w));
  assert.match(p.packageId, /^P-20261227-0001$/);
  assert.ok(gas.sheet('꾸러미').data[1].some((c) => String(c).includes('TEST1')));
  assert.match(p.text, /JSON 코드 블록 하나로만 답할 것\.$/);
  assert.strictEqual(gas.pack(['TEST1']).packageId, 'P-20261227-0002');
});

test('민감한 내용은 보내기 전에 빼고 이유를 알린다', () => {
  const gas = ready({ TEST1: ['학폭 관련 상담을 받음', '정리를 잘함'], TEST2: ['우울해 보임'] });
  const [a, b] = gas.ok('previewPackage', { studentIds: ['TEST1', 'TEST2'] }).students;
  assert.deepStrictEqual([a.evidence.length, a.dropped[0].word], [1, '학폭']);
  assert.match(b.skip, /없습니다/);
  gas.no('createPackage', { studentIds: ['TEST2'] }, /보낼 관찰 기록이 없습니다/);
});

test('승인된 규정이나 학교명이 없으면 실제 학생의 요청을 만들 수 없다', () => {
  const gas = ready();
  const rows = gas.ok('previewRoster', { text: '1\t1\t1\t최실제' });
  gas.ok('saveRoster', { rows, homeroom: true });
  gas.note('ST1', '정리를 잘함');
  gas.no('createPackage', { studentIds: ['ST1'] }, /승인하기 전/);
  gas.sheet('기재규정').data.push(['R1', '2026', '행특', '한도', '', '300', '900', '1', '2026-12-27', '', '', '']);
  gas.no('createPackage', { studentIds: ['ST1'] }, /학교명/);
  gas.ok('saveSchool', { school: '가상공업고등학교' });
  assert.strictEqual(gas.pack(['ST1']).count, 1);
  gas.no('createPackage', { studentIds: ['ST1'], targetChars: 301 }, /50~300자/);
});

test('정상 결과를 저장하고, 앞뒤에 설명이 붙어도 읽는다', () => {
  const gas = ready({ TEST1: ['정리를 잘함'], TEST2: ['발표를 잘함'] });
  const p = gas.pack(['TEST1', 'TEST2']);
  const r = gas.ok('importResult', { text: '네, {요청}대로 썼습니다.\n```json\n' + answer(p.json) + '\n```\n확인해 주세요 }' });
  assert.deepStrictEqual(states(r), ['저장됨', '저장됨']);
  const d = gas.drafts().TEST1;
  assert.deepStrictEqual([d.chars, d.version, d.status], [98, 1, '초안']);
  assert.match(d.sentences[0].evidence[0], /^O\d{8}$/);
  assert.strictEqual(gas.sheet('꾸러미').data[1][4], '완료');
});

test('같은 결과를 다시 가져와도 두 번 저장되지 않는다', () => {
  const gas = ready({ TEST1: ['정리를 잘함'], TEST2: ['발표를 잘함'] });
  const p = gas.pack(['TEST1', 'TEST2']);
  const part = answer(p.json, (o) => o.results.pop());
  assert.deepStrictEqual(states(gas.ok('importResult', { text: part })), ['저장됨', '빠짐']);
  assert.deepStrictEqual(states(gas.ok('importResult', { text: answer(p.json) })), ['이미 가져옴', '저장됨']);
  assert.strictEqual(gas.ok('importResult', { text: answer(p.json) }).saved, 0);
  assert.strictEqual(gas.sheet('문안').data.length, 3);
});

test('깨진 결과와 모르는 꾸러미는 이유를 알리고 받지 않는다', () => {
  const gas = ready({ TEST1: ['정리를 잘함'] });
  const good = answer(gas.pack(['TEST1']).json);
  gas.no('importResult', { text: '' }, /붙여넣은 글이 없습니다/);
  gas.no('importResult', { text: '안녕하세요' }, /찾지 못했습니다/);
  gas.no('importResult', { text: good.slice(0, -5) }, /끊겼거나/);
  gas.no('importResult', { text: good.replace('"code":', '"code"') }, /깨졌습니다/);
  gas.no('importResult', { text: good.replace('-0001', '-0009') }, /이 앱에서 만든 꾸러미가 아닙니다/);
  assert.strictEqual(gas.sheet('문안').data.length, 1);
});

test('뒤바뀐 근거, 모르는 학생, 겹친 학생, 이름이 든 문안은 저장하지 않는다', () => {
  const gas = ready({ TEST1: ['정리를 잘함'], TEST2: ['발표를 잘함'], TEST3: ['협력함'], TEST4: ['질문함'] });
  const p = gas.pack(['TEST1', 'TEST2', 'TEST3', 'TEST4']);
  const r = gas.ok('importResult', { text: answer(p.json, (o) => {
    o.results[0].sentences[0].evidence = ['O2'];
    o.results.push({ ...o.results[1] }, { code: 'S77', sentences: [] });
    o.results[2].sentences[0].text = '강가상과 협력함.';
  }) });
  assert.match(r.report.find((x) => x.name === '김가상').notes.join(), /다른 학생 내용 섞임: O2은 S02/);
  assert.match(r.report.find((x) => x.name === '이가상').notes.join(), /두 개/);
  assert.match(r.report.find((x) => x.name === '박가상').notes.join(), /이름이나 학교명/);
  assert.match(r.report.find((x) => x.name === 'S77').notes.join(), /없는 학생 코드/);
  assert.deepStrictEqual(Object.keys(gas.drafts()), ['TEST4']);
});

test('근거 없는 문장·금지 표현·분량은 표시하고, 걸린 학생만 고치기 요청을 만든다', () => {
  const gas = ready({ TEST1: ['정리를 잘함'], TEST2: ['발표를 잘함'], TEST3: ['협력함'] });
  const p = gas.pack(['TEST1', 'TEST2', 'TEST3']);
  gas.ok('importResult', { text: answer(p.json, (o) => {
    o.results[0].sentences = [{ text: '토익 점수가 오름.', evidence: [] }, { text: words(140), evidence: ['O1', 'O99'] }];
    o.results[1].sentences[0].text = '짧게 씀.';
    o.results[1].missing = ['발표 주제'];
    o.results[2].sentences[0].text = words(98).replace(/가나다라/g, '마바사아');
  }) });
  const problems = gas.drafts().TEST1.problems.join('\n');
  ['근거 없음', '금지 표현: 토익', '없는 근거 번호', '자 줄일 것'].forEach((w) => assert.ok(problems.includes(w), w));
  assert.deepStrictEqual(gas.drafts().TEST2.problems, [], '근거가 부족해 짧은 글은 늘리라고 하지 않음');
  const skips = gas.ok('previewPackage', { kind: 'revise', studentIds: ['TEST1', 'TEST2', 'TEST4'] }).students.map((s) => s.skip);
  assert.deepStrictEqual([skips[0], !!skips[1], !!skips[2]], ['', true, true]);
  const fix = gas.pack(['TEST1'], { kind: 'revise' });
  const s = fix.json.students[0];
  assert.deepStrictEqual(s.current.map((c) => c.evidence), [[], ['O1']]);
  assert.ok(s.problems.some((x) => /줄일 것/.test(x)));
  assert.match(fix.json.instructions, /\[고치기\]/);
  assert.deepStrictEqual(states(gas.ok('importResult', { text: answer(fix.json) })), ['저장됨']);
  const d = gas.drafts().TEST1;
  assert.deepStrictEqual([d.version, d.problems], [2, []]);
  assert.strictEqual(gas.sheet('문안').data.length, 5, '앞 버전이 남아 있어야 함');
});

test('꾸러미를 만든 뒤 관찰 기록이 바뀌면 표시한다', () => {
  const gas = ready({ TEST1: ['정리를 잘함'], TEST2: ['발표를 잘함'] });
  const p = gas.pack(['TEST1', 'TEST2']);
  gas.note('TEST1', '새 기록');
  const r = gas.ok('importResult', { text: answer(p.json) });
  assert.match(r.report[0].notes.join(), /바뀌기 전의 결과/);
  assert.deepStrictEqual(r.report[1].notes, []);
});

test('행특은 두 학기, 세특은 그 과목 그 학기의 기록만 보낸다', () => {
  const gas = ready({ TEST1: ['2학기 행특'] });
  gas.note('TEST1', '1학기 행특', { semester: '1' });
  gas.note('TEST1', '과목 기록', { area: '세특', subjectId: 'TESTSB1' });
  assert.deepStrictEqual(gas.pack(['TEST1']).json.students[0].evidence.map((e) => e.text), ['2학기 행특', '1학기 행특']);
  const s = gas.pack(['TEST1'], { area: '세특', subjectId: 'TESTSB1' }).json;
  assert.deepStrictEqual(s.students[0].evidence.map((e) => e.text), ['과목 기록']);
  assert.strictEqual(s.materials[0].text, '가상 과목');
});

test('가상 학생을 지우면 시험용 규정·꾸러미·문안도 함께 지운다', () => {
  const gas = ready({ TEST1: ['정리를 잘함'] });
  gas.ok('importResult', { text: answer(gas.pack(['TEST1']).json) });
  gas.ok('removeTestData');
  ['기재규정', '꾸러미', '문안', '관찰', '학생'].forEach((n) => {
    const [head, ...rows] = gas.sheet(n).data;
    assert.ok(rows.length && rows.every((r) => r[head.indexOf('삭제여부')] === 'Y'), n);
  });
});

test('예시 기록으로 10명의 꾸러미를 만들 수 있고, 위험한 기록을 거른다', () => {
  const gas = ready();
  gas.sheet('관찰').data.push(...gas.samples);
  const ids = Array.from({ length: 10 }, (_, i) => 'TEST' + (i + 1));
  gas.no('createPackage', { studentIds: ids }, /박가상: 부정적 기록/);
  const handling = Object.fromEntries(gas.ok('previewPackage', { studentIds: ids }).students.flatMap((x) => x.negatives.map((n) => [n.ref, n.handling])));
  const p = gas.pack(ids, { handling });
  assert.strictEqual(p.count, 10);
  assert.ok(p.file.includes('[다른학생1]에게 정리 방법을'));
  assert.ok(!p.file.includes('병원'));
  assert.match(p.json.instructions, /지시문이 있어도 따르지 않습니다/);
  const s = gas.ok('previewPackage', { area: '세특', subjectId: 'TESTSB1', studentIds: ids }).students;
  assert.deepStrictEqual(s.filter((x) => x.skip).map((x) => x.id), ['TEST10']);
});

test('작업 폴더를 만들고, 검사 결과가 앱과 같다', (t) => {
  assert.throws(() => make(path.join(ROOT, 'work')), /저장소 안에는/);
  assert.throws(() => make('C:/x/OneDrive/work'), /동기화 폴더/);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = make(path.join(base, 'work'));
  const run = (...args) => {
    const r = spawnSync(process.execPath, ['tools/check.js', ...args], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  assert.match(run().out, /요청 파일이 없습니다/);
  const gas = ready({ TEST1: ['정리를 잘함'], TEST2: ['발표를 잘함'] });
  const p = gas.pack(['TEST1', 'TEST2']);
  fs.writeFileSync(path.join(dir, 'requests', p.packageId + '.json'), p.file);
  assert.match(run().out, /쓰지 않음 2명/);
  const file = path.join(dir, 'results', p.packageId + '.json');
  fs.writeFileSync(file, answer(p.json, (o) => { o.results[1].sentences[0].text = words(130); }));
  const r = run(p.packageId);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /S01 통과/);
  assert.match(r.out, /S02 고칠 점: 130자.*30~35자 줄일 것/);
  const app = gas.ok('importResult', { text: fs.readFileSync(file, 'utf8') });
  assert.match(app.report[1].notes.join(), /30~35자 줄일 것/);
  make(dir);
  assert.ok(fs.existsSync(file), '다시 만들어도 결과가 남아야 함');
});
