const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createGas, Sheet, localFetch, ROOT } = require('./fakeGas');
const { scan } = require('../tools/check-private');

const down = () => ({ code: 404, text: '' });
const snapshot = (gas) => JSON.stringify(gas.sheets.map((s) => [s.name, s.data]));
function setVersion(gas, version) {
  gas.sheet('설정').data.find((r) => r[0] === '앱버전')[1] = version;
}

test('초기 설정이 PRD 7장의 모든 시트와 머리글을 만든다', () => {
  const gas = createGas();
  gas.setup();
  const prd = fs.readFileSync(path.join(ROOT, 'docs/PRD.md'), 'utf8');
  const section = prd.split('## 7. ')[1].split('## 8. ')[0];
  const rows = [...section.matchAll(/^\| ([^|]+) \| ([^|]+) \|$/gm)].filter((m) => m[1] !== '시트');
  assert.strictEqual(rows.length, 18);
  rows.forEach(([, name, columns]) => {
    const sheet = gas.sheet(name);
    assert.ok(sheet, name);
    const wanted = columns.replace(/\([^)]*\)/g, '').split(',').map((c) => c.trim());
    if (name !== '코드보관') wanted.push('생성일시', '수정일시', '삭제여부');
    wanted.forEach((c) => assert.ok(sheet.data[0].includes(c), name + ' - ' + c));
    assert.strictEqual(new Set(sheet.data[0]).size, sheet.data[0].length, name + ' 머리글 중복');
  });
});

test('초기 설정을 두 번 실행해도 자료와 바꾼 설정이 그대로다', () => {
  const gas = createGas();
  gas.setup();
  gas.sheet('학생').data.push(['ST1', '가상학생', '재학', '', '', '']);
  gas.api('setTerm', { year: '2027', semester: '1' });
  const before = snapshot(gas);
  gas.setup();
  assert.strictEqual(snapshot(gas), before);
  assert.match(gas.toast, /새로 만든 시트 0개/);
});

test('원래 있던 시트는 머리글이 달라도 고치지 않고 알려 준다', () => {
  const mine = new Sheet('학생');
  mine.data = [['이름', '메모'], ['가상학생', '내 자료']];
  const gas = createGas({ sheets: [new Sheet('시트1'), mine] });
  const result = gas.api('setup');
  assert.deepStrictEqual(mine.data, [['이름', '메모'], ['가상학생', '내 자료']]);
  assert.match(result.data.message, /학생 시트에 없는 열: 학생ID/);
});

test('지정한 태그의 코드만 부르고, 두 번째부터는 다시 내려받지 않는다', () => {
  const gas = createGas();
  gas.setup();
  assert.ok(gas.fetched.every((u) => u.includes('/refs/tags/v1.0-dev.1/')));
  const count = gas.fetched.length;
  gas.api('getState');
  gas.cache.clear();
  gas.api('getState');
  assert.strictEqual(gas.fetched.length, count);
});

test('새 버전이 없거나 고장 나면 마지막 성공 버전으로 실행한다', () => {
  const broken = (url) => (url.endsWith('Api.js') ? { code: 200, text: 'App.start = (' } : localFetch(url));
  [down, broken].forEach((fetch) => {
    const gas = createGas();
    gas.setup();
    setVersion(gas, 'v1.1');
    gas.fetch = fetch;
    const state = gas.api('getState').data;
    assert.strictEqual(state.fallback, true);
    assert.strictEqual(state.version, 'v1.0-dev.1');
    assert.ok(state.problem);
    gas.fetch = localFetch;
    const next = gas.api('getState').data;
    assert.strictEqual(next.fallback, false);
    assert.strictEqual(next.version, 'v1.1');
    assert.ok(gas.sheet('코드보관').data.slice(1).every((r) => r[0] === 'v1.1'));
  });
});

test('버전 칸에 잘못된 글이 있으면 그 주소로 접속하지 않는다', () => {
  const gas = createGas();
  gas.setup();
  const count = gas.fetched.length;
  setVersion(gas, '../../other/repo');
  assert.strictEqual(gas.api('getState').data.fallback, true);
  assert.strictEqual(gas.fetched.length, count);
});

test('보관 도중 멈춘 코드는 건너뛴다', () => {
  const gas = createGas();
  gas.setup();
  gas.cache.clear();
  gas.sheet('코드보관').data.push(['v1.1', '묶음/3', 1, 'c:abc', '']);
  setVersion(gas, 'v1.1');
  gas.fetch = down;
  assert.strictEqual(gas.api('getState').data.version, 'v1.0-dev.1');
});

test('처음부터 불러올 수 없으면 이유를 화면에 보여 준다', () => {
  const gas = createGas({ fetch: down });
  assert.match(gas.doGet().html, /앱을 불러오지 못했습니다.*404/);
});

test('화면이 완성되고 메뉴가 PRD 6장과 같다', () => {
  const gas = createGas();
  const html = gas.doGet().html;
  assert.ok(!/\/\*(STYLE|SCRIPT)\*\//.test(html));
  assert.strictEqual(html.match(/<\/script>/g).length, 1);
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(html));
  const prd = fs.readFileSync(path.join(ROOT, 'docs/PRD.md'), 'utf8');
  const wanted = [...prd.match(/^왼쪽 메뉴: (.+)$/m)[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const actual = [...html.matchAll(/title: '([^']+)', render/g)].map((m) => m[1]);
  assert.deepStrictEqual(actual, wanted);
});

test('학년도·학기는 등록된 값만 저장하고, 없는 기능은 부를 수 없다', () => {
  const gas = createGas();
  gas.setup();
  assert.strictEqual(gas.api('setTerm', { year: '2026', semester: '1' }).data.semester, '1');
  assert.strictEqual(gas.api('setTerm', { year: '1999', semester: '1' }).ok, false);
  assert.strictEqual(gas.api('setTerm', { year: '2026', semester: '3' }).ok, false);
  assert.strictEqual(gas.api('constructor').ok, false);
  assert.strictEqual(gas.api('getState').data.semester, '1');
});

test('권한은 이 시트와 GitHub 읽기뿐이다', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'loader/appsscript.json'), 'utf8'));
  assert.deepStrictEqual(m.oauthScopes.map((s) => s.split('/').pop()), ['spreadsheets.currentonly', 'script.external_request']);
  assert.deepStrictEqual(m.urlFetchWhitelist, ['https://raw.githubusercontent.com/ddo-teacher/saenggibu/']);
  assert.strictEqual(m.webapp.access, 'MYSELF');
});

test('개인정보 확인이 위험한 내용을 찾고 보통 글은 통과시킨다', () => {
  const id = '1' + 'a'.repeat(43);
  const bad = [
    'someone' + '@' + 'example.com', '010' + '-1234-5678', '080101' + '-3123456',
    'https://docs.google' + '.com/spreadsheets/d/x', id, 'AKfy' + 'c'.repeat(30), 'ghp' + '_' + 'a'.repeat(36)
  ];
  bad.forEach((text) => assert.ok(scan('a.md', text).length, text));
  ['design/a.txt', 'x/명단.XLSX', '.env.local', 'images/a.txt'].forEach((p) => assert.ok(scan(p, '').length, p));
  assert.deepStrictEqual(scan('a.md', '행특 300자(900바이트), 2026-12-27, P-20270105-0001'), []);
});
