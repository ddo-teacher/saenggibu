/*
 * 결과 검사. 앱이 가져올 때 하는 검사와 같은 코드(check-core.js)를 쓴다.
 * node tools/check.js            모든 꾸러미의 남은 학생 보기
 * node tools/check.js 꾸러미ID   한 꾸러미를 자세히 검사
 */
const fs = require('fs');
const path = require('path');
const Check = require('./check-core');

const root = path.join(__dirname, '..');
const read = (dir, name) => fs.readFileSync(path.join(root, dir, name), 'utf8');
const only = process.argv[2] && path.basename(process.argv[2], '.json');

const names = fs.readdirSync(path.join(root, 'requests')).filter((n) => n.endsWith('.json') && (!only || n === only + '.json')).sort();
if (!names.length) {
  console.log(only ? only + ' 요청 파일이 없습니다.' : 'requests 폴더에 요청 파일이 없습니다.');
  process.exit(only ? 1 : 0);
}

let bad = 0;
for (const name of names) {
  const request = JSON.parse(read('requests', name));
  let results = [];
  if (fs.existsSync(path.join(root, 'results', name))) {
    try {
      const answer = Check.extract(read('results', name));
      if (answer.packageId !== request.packageId) throw new Error('packageId가 요청과 다릅니다.');
      if (!Array.isArray(answer.results)) throw new Error('results가 없습니다.');
      results = answer.results;
    } catch (e) {
      console.log(request.packageId + ': 결과 파일 오류 - ' + e.message);
      bad += 1;
      continue;
    }
  }
  const pack = { rules: request.rules, dates: request.dates, owners: request.kind === 'transcribe' ? {} : Check.owners(request.students) };
  const tally = { 통과: 0, '근거 부족': 0, '고칠 점': 0, '쓰지 않음': 0 };
  const lines = request.students.map((s) => {
    const mine = results.filter((r) => r && r.code === s.code);
    let state = '쓰지 않음';
    let notes = [];
    if (mine.length > 1) { state = '고칠 점'; notes = ['같은 학생의 결과가 두 개 있습니다.']; }
    if (mine.length === 1 && request.kind === 'transcribe') {
      state = typeof mine[0].text === 'string' ? '통과' : '고칠 점';
      if (state !== '통과') notes = ['text가 없습니다.'];
    } else if (mine.length === 1 && request.kind === 'factcheck') {
      state = Check.issues(mine[0], s.current.length) ? '통과' : '고칠 점';
      if (state !== '통과') notes = ['issues 형식이나 문장 번호가 올바르지 않습니다.'];
    } else if (mine.length === 1) {
      const c = Check.student(pack, s, mine[0]);
      notes = c.errors.concat(c.problems);
      const lack = c.missing.length > 0 && (!c.sentences.length || c.size.state === 'short');
      const onlyLack = lack && notes.every((n) => n.startsWith('근거가 부족해'));
      state = onlyLack ? '근거 부족' : notes.length ? '고칠 점' : '통과';
      if (c.size) notes.unshift(c.size.chars + '자/' + c.size.bytes + '바이트');
    }
    tally[state] += 1;
    return '  ' + s.code + ' ' + state + (notes.length ? ': ' + notes.join(' | ') : '');
  });
  const extra = results.filter((r) => !r || !request.students.some((s) => s.code === r.code)).length;
  console.log(request.packageId + ' (' + request.kind + ', ' + request.area + ') ' +
    Object.entries(tally).filter(([, n]) => n).map(([k, n]) => k + ' ' + n + '명').join(', ') +
    (extra ? ', 요청에 없는 학생 코드 ' + extra + '개' : ''));
  if (only || tally['쓰지 않음'] || tally['고칠 점']) console.log(lines.join('\n'));
  bad += tally['고칠 점'] + tally['쓰지 않음'] + extra;
}
process.exitCode = bad ? 1 : 0;
