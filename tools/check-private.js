/*
 * 커밋 전에 올라갈 파일을 보여 주고 개인정보·키·시트 주소를 찾는다.
 * 사용: node tools/check-private.js        커밋하려는 파일만
 *       node tools/check-private.js --all  저장소의 모든 파일
 * 학생 이름은 자동으로 찾을 수 없으므로 목록을 사람이 직접 확인해야 한다.
 */
const { execFileSync } = require('child_process');

const RULES = [
  ['이메일', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/],
  ['휴대전화', /(?<!\d)01[016789][-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/],
  ['주민등록번호', /(?<!\d)\d{6}-[1-4]\d{6}(?!\d)/],
  ['구글 문서·시트 주소', /(?:docs|drive|script)\.google\.com\/(?:a\/|macros\/|spreadsheets\/|document\/|file\/|drive\/|home\/projects\/)/],
  ['시트·파일 ID', /(?<![A-Za-z0-9_-])1[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/],
  ['웹앱 배포 ID', /AKfy[A-Za-z0-9_-]{20,}/],
  ['API 키·토큰', /AIza[A-Za-z0-9_-]{30,}|sk-ant-[A-Za-z0-9_-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|ya29\.[A-Za-z0-9_-]{20,}/],
  ['비밀 열쇠', /-----BEGIN [A-Z ]*PRIVATE KEY-----/]
];
const BLOCKED = /(^|\/)(design|requests|results|images|saenggibu-work)\/|(^|\/)\.env|생기부백업|\.clasp(rc)?\.json$|\.(xls[xmb]?|csv|tsv|hwpx?|pdf|docx?|png|jpe?g|gif|bmp|webp|tiff?|hei[cf]|key|pem|p12|pfx)$/i;

function scan(path, text) {
  const found = [];
  if (BLOCKED.test(path)) found.push({ path, line: 0, name: '올리면 안 되는 파일' });
  text.split('\n').forEach((line, i) => {
    RULES.forEach(([name, rule]) => {
      if (rule.test(line)) found.push({ path, line: i + 1, name });
    });
  });
  return found;
}

function main() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const list = process.argv.includes('--all')
    ? git('ls-files', '-z')
    : git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z');
  const paths = list.split('\0').filter(Boolean);
  console.log('올라갈 파일 ' + paths.length + '개');
  paths.forEach((p) => console.log('  ' + p));
  const found = paths.flatMap((p) => scan(p, git('show', ':' + p)));
  if (found.length) {
    console.log('\n멈춤: 개인정보나 비밀 정보로 보이는 내용이 있습니다.');
    found.forEach((f) => console.log('  ' + f.path + (f.line ? ':' + f.line : '') + ' - ' + f.name));
    process.exit(1);
  }
  console.log('개인정보·키·시트 주소: 발견되지 않음(학생 이름은 직접 확인 필요)');
}

if (require.main === module) main();
module.exports = { scan };
