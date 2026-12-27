const test = require('node:test');
const assert = require('node:assert');
const { createGas } = require('./fakeGas');

const TERM = { year: '2026', semester: '2', area: '행특', subjectId: '' };
let seq = 0;
function ready(testData) {
  const gas = createGas();
  gas.setup();
  gas.ok = (name, args) => {
    const r = gas.api(name, { ...TERM, ...args });
    assert.ok(r.ok, name + ': ' + r.error);
    return r.data;
  };
  gas.no = (name, args, reason) => {
    const r = gas.api(name, { ...TERM, ...args });
    assert.strictEqual(r.ok, false, name + '이 막히지 않음');
    assert.match(r.error, reason);
  };
  gas.ok('saveSchool', { school: '가상공업고등학교' });
  if (testData) gas.ok('createTestData');
  gas.real = () => {
    const rows = gas.ok('previewRoster', { text: '1\t1\t1\t최실제' });
    gas.ok('saveRoster', { rows, homeroom: true });
    const id = 'O' + String(++seq).padStart(8, '0');
    gas.ok('saveObservations', { records: [{ id, ...TERM, studentId: 'ST1', text: '맡은 일을 끝까지 해냄', tone: '긍정' }] });
  };
  return gas;
}
const card = (packageId, text) => JSON.stringify({ packageId, results: [{ card: text }] });

test('초기값은 승인 전 상태로 들어가고, 확인 필요 항목은 고치기 전에 승인할 수 없다', () => {
  const gas = ready();
  const r = gas.ok('addDefaultRules');
  assert.ok(r.rows.length > 5 && r.rows.every((x) => !x.approved));
  assert.ok(r.status.every((s) => !s.ready));
  const limit = r.rows.find((x) => x.area === '행특' && x.type === '한도');
  assert.deepStrictEqual([limit.maxChars, limit.maxBytes], ['300', '900']);
  gas.no('approveRule', { id: limit.id, page: ' ' }, /근거 쪽/);
  gas.no('approveRule', { id: r.rows.find((x) => x.unsure).id, page: '1쪽' }, /확인 필요/);
  gas.no('addDefaultRules', {}, /이미 규정이/);
  gas.no('addDefaultRules', { year: '2027' }, /초기값이 없습니다/);
});

test('영역과 공통 규정을 모두 승인해야 실제 학생의 요청을 만들 수 있고, 고치면 다시 잠긴다', () => {
  const gas = ready(true);
  gas.real();
  let r = gas.ok('addDefaultRules');
  const make = () => gas.api('createPackage', { ...TERM, kind: 'draft', targetChars: 100, studentIds: ['ST1'] });
  const mine = r.rows.filter((x) => ['공통', '행특'].includes(x.area));
  mine.forEach((x, i) => {
    assert.match(make().error, /승인하기 전/, i + '줄 승인한 상태');
    if (x.unsure) gas.ok('saveRule', { ...x, text: '원문 확인함', year: '2026' });
    r = gas.ok('approveRule', { id: x.id, page: '10쪽' });
  });
  assert.deepStrictEqual(r.status.map((s) => s.ready), [false, false, true]);
  const made = make();
  assert.ok(made.ok, made.error);
  const pack = JSON.parse(made.data.file);
  assert.strictEqual(pack.students[0].maxChars, 300);
  assert.ok(pack.rules.some((x) => x.text.includes('토익')) && !made.data.file.includes('시험용'));
  assert.deepStrictEqual(pack.style.examples, [], '가상 예시는 실제 학생에게 쓰지 않음');
  const limit = r.rows.find((x) => x.area === '행특' && x.type === '한도');
  r = gas.ok('saveRule', { ...limit, maxChars: '250', maxBytes: '750' });
  assert.strictEqual(r.rows.find((x) => x.id === limit.id).approved, '');
  const answer = JSON.stringify({ packageId: pack.packageId, results: [{ code: 'S01', sentences: [{ text: '책임감이 있음.', evidence: ['O1'] }], missing: ['x'] }] });
  gas.no('importResult', { text: answer }, /승인하지 않은 기재규정/);
  gas.ok('approveRule', { id: limit.id, page: '10쪽' });
  assert.strictEqual(gas.ok('importResult', { text: answer }).saved, 1);
  gas.no('createPackage', { kind: 'draft', targetChars: 300, studentIds: ['ST1'] }, /50~250자/);
});

test('잘못된 규정은 저장하지 않는다', () => {
  const gas = ready();
  const base = { area: '행특', type: '한도', text: '최대', maxChars: '300', maxBytes: '900', page: '' };
  gas.no('saveRule', { ...base, maxChars: '삼백' }, /숫자로/);
  gas.no('saveRule', { ...base, area: '공통' }, /하나에/);
  gas.no('saveRule', { ...base, text: ' ' }, /1~1,000자/);
  gas.ok('saveRule', base);
  gas.no('saveRule', base, /이미 있습니다/);
  assert.strictEqual(gas.ok('removeRule', { id: 'R1' }).rows.length, 0);
});

test('예시는 이름을 가린 뒤에만 저장한다. 명단에 없는 이름도 짐작해 묻는다', () => {
  const gas = ready();
  gas.real();
  const args = {
    text: '홍길동 학생은 가상공업고등학교에서 책임감을 보임.\n최실제와 협력함.\n\n이순신은 성실함. 이해가 빠르고 정리가 꼼꼼함.', hide: '길순'
  };
  const items = gas.ok('previewExamples', args).items;
  assert.strictEqual(items.length, 2);
  assert.deepStrictEqual(items.map((i) => i.suspects.map((s) => s.word)), [['홍길동'], ['이순신']]);
  assert.match(items[0].text, /\[학교\].*\[다른학생1\]와 협력/);
  gas.no('addExamples', args, /이름인지 먼저/);
  const r = gas.ok('addExamples', { ...args, decisions: { '0|홍길동': 'mask', '1|이순신': 'mask' } });
  assert.deepStrictEqual(r.examples.map((e) => e.id), ['E1', 'E2']);
  const sheet = JSON.stringify(gas.sheet('문체예시').data);
  ['홍길동', '이순신', '최실제', '가상공업'].forEach((w) => assert.ok(!sheet.includes(w), w));
  assert.strictEqual(gas.ok('removeExample', { id: 'E1' }).examples.length, 1);
  assert.match(gas.ok('previewExamples', { text: '김철수가 한 일. 철수는 성실함', hide: '김철수, 철수' }).items[0].text, /^\[학생\]가 한 일\. \[학생\]는/);
});

test('학교명을 적기 전에는 예시를 저장할 수 없다', () => {
  const gas = ready();
  gas.ok('saveSchool', { school: '' });
  gas.no('previewExamples', { text: '성실함.' }, /학교명/);
});

test('문체 카드를 요청하고 가져와 고칠 수 있고, 앞의 카드는 남는다', () => {
  const gas = ready();
  gas.no('createStylePackage', {}, /예시를 먼저/);
  gas.ok('addExamples', { text: '성실함이 돋보임.\n\n책임감이 강함.' });
  const p = gas.ok('createStylePackage');
  assert.match(p.text, /문체만 분석/);
  assert.match(p.text, /성실함이 돋보임/);
  gas.no('importResult', { text: card(p.packageId, ' ') }, /문체 카드가 없습니다/);
  gas.ok('importResult', { text: '답입니다\n' + card(p.packageId, '종결: ~함\n길이: 40자') });
  assert.strictEqual(gas.ok('getStyle').card, '종결: ~함\n길이: 40자');
  gas.no('importResult', { text: card(p.packageId, '다시') }, /이미 가져온/);
  assert.strictEqual(gas.ok('saveStyleCard', { card: '고친 카드' }).card, '고친 카드');
  assert.strictEqual(gas.sheet('문체카드').data.length, 3);
});

test('예시를 저장한 뒤 등록된 학생 이름과 같은 낱말은 보내기 전에 다시 묻는다', () => {
  const gas = ready();
  gas.ok('addExamples', { text: '푸른 하늘을 닮은 성품임.' });
  gas.ok('saveRoster', { rows: gas.ok('previewRoster', { text: '1\t1\t1\t김하늘' }) });
  const r = gas.ok('createStylePackage');
  assert.strictEqual(r.ask[0].suspects[0].word, '하늘');
  assert.ok(gas.ok('createStylePackage', { decisions: { 'E1|하늘': 'keep' } }).packageId);
});

test('문안 요청에 문체 카드와 가장 비슷한 예시 3개까지 넣고, 화면에서 본 예시만 보낸다', () => {
  const gas = ready(true);
  gas.ok('addExamples', { text: '공구를 정돈하고 청소 구역을 정리하는 습관이 있음.' });
  gas.ok('saveStyleCard', { card: '종결: ~함' });
  const args = { kind: 'draft', targetChars: 300, studentIds: ['TEST1'] };
  const p = gas.ok('previewPackage', args);
  assert.strictEqual(p.style.examples.length, 3);
  assert.strictEqual(p.style.examples[0].ref, 'E1', '근거와 가장 비슷한 예시가 먼저');
  const pack = JSON.parse(gas.ok('createPackage', { ...args, exampleIds: ['E1'] }).file);
  assert.deepStrictEqual([pack.style.card, pack.style.examples.length], ['종결: ~함', 1]);
});

test('가상 자료를 지우면 가상 예시와 그것으로 만든 카드만 지운다', () => {
  const gas = ready(true);
  gas.ok('saveStyleCard', { card: '가상 카드' });
  gas.ok('saveStyleCard', { area: '자율활동', card: '내 카드' });
  gas.ok('addExamples', { text: '내가 쓴 예시임.' });
  gas.ok('removeTestData');
  assert.deepStrictEqual(gas.ok('getStyle'), { ...gas.ok('getStyle'), card: '', examples: [{ id: 'E1', text: '내가 쓴 예시임.', standard: '' }] });
  assert.strictEqual(gas.ok('getStyle', { area: '자율활동' }).card, '내 카드');
});
