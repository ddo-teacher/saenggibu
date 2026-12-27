const test = require('node:test');
const assert = require('node:assert');
const { createGas } = require('./fakeGas');

const FILL = '이 쪽에는 규정과 관계없는 가상의 설명을 적는다. '.repeat(40);
const PAGES = [
  '2026학년도\n학교생활기록부 기재요령\n(고등학교)',
  FILL,
  '행동특성 및 종합의견\n최대 글자 수는 300자(900바이트)로 한다.\n입력할 수 없는 내용을 확인한다.',
  '교과 세부능력 및 특기사항\n최대 글자 수는 과목별로 500자로 한다. 공인어학시험(토익, 토\n플)은 어떠한 항목에도 입력할 수 없다. 글자 수 1바이트',
  '자율활동 특기사항의 최대 글자 수는 450자이다. 입력하지 않는다. 하늘이네 최실제 예시',
  FILL
];
function ready(pages) {
  const gas = createGas();
  gas.setup();
  gas.ok = (name, args) => {
    const r = gas.api(name, { year: '2026', semester: '2', ...args });
    assert.ok(r.ok, name + ': ' + r.error);
    return r.data;
  };
  gas.no = (name, args, reason) => {
    const r = gas.api(name, { year: '2026', semester: '2', ...args });
    assert.strictEqual(r.ok, false, name + '이 막히지 않음');
    assert.match(r.error, reason);
  };
  if (pages) gas.ok('saveRuleDoc', { name: '요령.pdf', pages });
  gas.json = (m) => JSON.parse(m.text.slice(m.text.indexOf('[자료]') + 4, m.text.lastIndexOf('}') + 1));
  gas.answer = (m, results) => gas.ok('importResult', { text: JSON.stringify({ packageId: m.packageId, results }) });
  return gas;
}
const LIMIT = { area: '행특', type: '한도', text: '최대 분량', maxChars: 300, maxBytes: '900', page: 3, quote: '최대 글자 수는 300자(900바이트)로 한다.' };
const BAN = { area: '공통', type: '금지', text: '공인어학시험: 토익, 토플', page: 4, quote: '공인어학시험(토익, 토플)은 어떠한 항목에도 입력할 수 없다' };

test('기재요령이 아니거나 글자를 읽을 수 없는 파일은 받지 않고, 학년도가 다르면 묻는다', () => {
  const gas = ready();
  assert.strictEqual(gas.ok('getRules').doc, null);
  gas.no('saveRuleDoc', { pages: [] }, /쪽인 파일/);
  gas.no('saveRuleDoc', { pages: ['', ' '] }, /글자를 읽지 못했습니다/);
  gas.no('saveRuleDoc', { pages: [FILL, FILL] }, /기재요령/);
  gas.no('saveRuleDoc', { year: '2030', pages: PAGES }, /등록되지 않은/);
  const old = PAGES.map((p) => p.replace('2026', '2025').replace('고등학교', '중학교'));
  const r = gas.ok('saveRuleDoc', { pages: old });
  assert.strictEqual(r.ask.length, 2);
  assert.strictEqual(gas.sheet('문서원문').data.length, 1, '물어볼 때는 저장하지 않음');
  assert.strictEqual(gas.ok('saveRuleDoc', { pages: old, force: true }).doc.pages, 6);
});

test('쪽마다 저장하고, 다시 등록하면 바꾸고, 학년도마다 따로 기억한다', () => {
  const long = '=가나다'.repeat(12000);
  const gas = ready([...PAGES, long]);
  const doc = gas.ok('getRules').doc;
  assert.deepStrictEqual([doc.name, doc.pages], ['요령.pdf', 7]);
  assert.strictEqual(gas.ok('findInRuleDoc', { page: 7 }).text, long);
  assert.ok(gas.sheet('문서원문').data.every((r) => r.every((c) => String(c).length <= 50000)));
  gas.ok('saveRuleDoc', { name: '새 파일.pdf', pages: PAGES });
  assert.strictEqual(gas.ok('findInRuleDoc', { page: 7 }).text, '');
  assert.strictEqual(gas.ok('getRules').doc.name, '새 파일.pdf');
  gas.no('findInRuleDoc', { year: '2027', word: '한도' }, /먼저 등록/);
  const backup = gas.ok('createBackup');
  assert.ok(gas.ok('previewRestore', { data: backup }).rows.some((r) => r.name === '문서원문'));
});

test('줄이 나뉜 낱말도 원문에서 찾는다', () => {
  const gas = ready(PAGES);
  const r = gas.ok('findInRuleDoc', { word: '토플' });
  assert.deepStrictEqual([r.total, r.hits[0].page], [1, 4]);
  assert.strictEqual(gas.ok('findInRuleDoc', { word: '없는 말' }).total, 0);
  assert.strictEqual(gas.ok('findInRuleDoc', { word: '(토' }).total, 1);
  gas.no('findInRuleDoc', { word: ' 가 ' }, /2~40자/);
});

test('관련 쪽만 나누어 보내고, 교사가 적은 쪽은 꼭 넣고, 이름은 가린다', () => {
  const gas = ready();
  gas.no('createRulePackages', {}, /먼저 등록/);
  gas.ok('saveRuleDoc', { pages: PAGES });
  gas.ok('saveRoster', { rows: gas.ok('previewRoster', { text: '1\t1\t1\t최실제\n1\t1\t2\t김하늘' }) });
  const [m] = gas.ok('createRulePackages').made;
  assert.deepStrictEqual(m.pages, [3, 4, 5]);
  assert.ok(!/최실제|하늘/.test(m.text));
  assert.strictEqual(gas.json(m).pages[0].text, PAGES[2]);
  assert.deepStrictEqual(gas.ok('createRulePackages', { pages: '1, 5-6, 99' }).made[0].pages, [1, 3, 4, 5, 6]);
  gas.no('createRulePackages', { pages: '3쪽부터' }, /35-42/);
  gas.ok('saveRuleDoc', { pages: [...PAGES, ...Array(30).fill(PAGES[3] + FILL.repeat(4))] });
  const made = gas.ok('createRulePackages', { pages: '2' }).made;
  assert.ok(made.length >= 2 && made.length <= 5);
  made.forEach((x) => assert.ok(gas.json(x).pages.reduce((n, p) => n + p.text.length, 0) <= 25000));
  assert.ok(made[0].pages.includes(2));
  assert.strictEqual(new Set(made.map((x) => x.packageId)).size, made.length);
});

test('원문에 있는 규정만 승인 전 상태로 넣는다', () => {
  const gas = ready(PAGES);
  const [m] = gas.ok('createRulePackages').made;
  const r = gas.answer(m, [LIMIT, { ...BAN, page: 3 }, { ...BAN, text: '지어낸 규정', quote: '이런 문장은 원문 어디에도 적혀 있지 않다' }, { ...BAN, text: '짧은 인용', quote: '한다' },
    { ...LIMIT, area: '공통' }, { ...LIMIT, area: '세특', maxChars: '500', maxBytes: '', page: 4, quote: '최대 글자 수는 과목별로 500자로 한다' }, null, BAN]);
  assert.deepStrictEqual(r.report.map((x) => x.state), ['추가함', '추가함', '넣지 않음', '넣지 않음', '넣지 않음', '추가함', '넣지 않음', '이미 있음']);
  const v = gas.ok('getRules');
  assert.strictEqual(v.rows.length, 3);
  assert.ok(v.rows.every((x) => !x.approved && x.quote));
  assert.strictEqual(v.rows.find((x) => x.type === '금지').page, 'PDF 4쪽', '쪽이 틀리면 실제로 있는 쪽으로 고침');
  assert.strictEqual(v.rows.find((x) => x.area === '세특').maxBytes, '1500');
  gas.no('importResult', { text: JSON.stringify({ packageId: m.packageId, results: [LIMIT] }) }, /이미 가져온/);
  const id = v.rows.find((x) => x.type === '금지').id;
  const done = gas.ok('approveRule', { id, page: 'PDF 4쪽' }).rows.find((x) => x.id === id);
  assert.ok(done.approved && done.quote);
  assert.strictEqual(gas.ok('saveRule', { ...done, text: '고침: 토익' }).rows.find((x) => x.id === id).quote, BAN.quote);
  assert.deepStrictEqual((({ page, quote }) => [page, quote])(gas.ok('approveRule', { id, page: '12쪽' }).rows.find((x) => x.id === id)), ['12쪽', '']);
});

test('이미 있는 한도는 바꾸지 않는다. 같으면 근거를 붙이고 다르면 알린다', () => {
  const gas = ready(PAGES);
  gas.ok('addDefaultRules');
  const [m] = gas.ok('createRulePackages').made;
  const r = gas.answer(m, [LIMIT, { ...LIMIT, area: '자율활동', maxChars: 450, maxBytes: '', page: 5, quote: '자율활동 특기사항의 최대 글자 수는 450자이다' }]);
  assert.deepStrictEqual(r.report.map((x) => x.state), ['이미 있음', '확인 필요']);
  assert.match(r.report[1].notes[0], /450자, 1350바이트.*500자, 1500바이트/);
  const rows = gas.ok('getRules').rows;
  assert.strictEqual(rows.find((x) => x.area === '행특' && x.type === '한도').page, 'PDF 3쪽');
  assert.strictEqual(rows.find((x) => x.area === '자율활동' && x.type === '한도').maxChars, '500');
});

test('가져온 규정은 승인한 뒤에만 작성 요청에 들어간다', () => {
  const gas = ready(PAGES);
  gas.ok('saveSchool', { school: '가상공업고등학교' });
  gas.ok('saveRoster', { rows: gas.ok('previewRoster', { text: '1\t1\t1\t최실제' }), homeroom: true });
  gas.ok('saveObservations', { records: [{ id: 'O00000001', year: '2026', semester: '2', area: '행특', subjectId: '', studentId: 'ST1', text: '맡은 일을 끝까지 해냄', tone: '긍정' }] });
  gas.answer(gas.ok('createRulePackages').made[0], [LIMIT, BAN]);
  const make = () => gas.api('createPackage', { year: '2026', semester: '2', area: '행특', subjectId: '', kind: 'draft', targetChars: 100, studentIds: ['ST1'] });
  assert.match(make().error, /승인/);
  gas.ok('getRules').rows.forEach((x) => gas.ok('approveRule', { id: x.id, page: x.page }));
  const p = JSON.parse(make().data.file);
  assert.deepStrictEqual(p.rules, [{ type: '금지', text: BAN.text }]);
  assert.strictEqual(p.students[0].maxChars, 300);
});
