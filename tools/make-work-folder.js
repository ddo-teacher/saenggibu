/*
 * 방식 B 작업 폴더를 저장소 밖에 만든다.
 * 사용: node tools/make-work-folder.js C:\Users\내이름\saenggibu-work
 * 다시 실행하면 규칙과 검사 코드만 새것으로 바꾸고 requests·results·images는 건드리지 않는다.
 */
const fs = require('fs');
const path = require('path');

const repo = path.resolve(__dirname, '..');
const FILES = [
  ['work-template/CLAUDE.md', 'CLAUDE.md'],
  ['work-template/.claude/commands/write-record.md', '.claude/commands/write-record.md'],
  ['work-template/tools/check.js', 'tools/check.js'],
  ['src/shared/check.js', 'tools/check-core.js']
];

function make(target) {
  const to = path.resolve(target);
  const inside = path.relative(repo, to);
  if (!inside || (!inside.startsWith('..') && !path.isAbsolute(inside))) throw new Error('저장소 안에는 만들 수 없습니다. 학생 자료가 GitHub에 올라갈 수 있습니다.');
  if (/onedrive|google drive|dropbox|icloud|naver ?mybox/i.test(to)) throw new Error('클라우드 동기화 폴더에는 만들 수 없습니다.');
  if (fs.existsSync(to) && fs.readdirSync(to).length && !fs.existsSync(path.join(to, 'tools/check-core.js'))) {
    throw new Error('다른 파일이 들어 있는 폴더입니다. 새 폴더 이름을 적어 주세요.');
  }
  ['requests', 'results', 'images'].forEach((d) => fs.mkdirSync(path.join(to, d), { recursive: true }));
  FILES.forEach(([from, name]) => {
    fs.mkdirSync(path.dirname(path.join(to, name)), { recursive: true });
    fs.copyFileSync(path.join(repo, from), path.join(to, name));
  });
  return to;
}

if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error('만들 위치를 적어 주세요.');
    console.log('작업 폴더를 준비했습니다: ' + make(process.argv[2]));
  } catch (e) {
    console.log(e.message);
    process.exitCode = 1;
  }
}
module.exports = { make };
