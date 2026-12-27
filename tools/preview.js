/* 구글에 올리기 전에 화면을 확인하는 미리보기. 가짜 시트를 쓰며 끄면 모두 사라진다. */
const http = require('http');
const { createGas } = require('../tests/fakeGas');

let gas = createGas();
const BRIDGE = `<script>
window.google = { script: { get run() {
  let ok, fail;
  const run = {
    withSuccessHandler(f) { ok = f; return run; },
    withFailureHandler(f) { fail = f; return run; },
    api(name, args) {
      fetch('/api', { method: 'POST', body: JSON.stringify({ name, args: JSON.parse(args) }) })
        .then((r) => r.text()).then(ok, fail);
    }
  };
  return run;
} } };
</script>`;

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api') {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const { name, args } = JSON.parse(body);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(gas.api(name, args)));
    });
    return;
  }
  gas.cache.clear();
  gas = createGas({ sheets: gas.sheets.filter((s) => s.name !== '코드보관') });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(gas.doGet().html.replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1">' + BRIDGE));
}).listen(8765, '127.0.0.1', () => console.log('http://localhost:8765'));
