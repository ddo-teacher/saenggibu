/**
 * 생기부 작성 도우미 - Loader
 *
 * 앱스 스크립트에는 이 파일만 둔다. 실제 기능은 GitHub의 지정된 버전 태그에서 불러온다.
 * 버전은 「설정」 시트의 앱버전에서 읽고, 시트가 아직 없으면 FIRST_VERSION을 쓴다.
 * 새 버전을 불러오지 못하면 「코드보관」 시트에 있는 마지막 성공 버전을 쓴다.
 */
const LOADER = {
  BASE: 'https://raw.githubusercontent.com/ddo-teacher/saenggibu/refs/tags/',
  FIRST_VERSION: 'v1.0-dev.1',
  VERSION_RULE: /^v\d+\.\d+(-dev\.\d+)?$/,
  STORE_SHEET: '코드보관',
  STORE_HEADERS: ['버전', '파일', '순번', '내용', '저장일시'],
  CELL_SIZE: 45000,
  CACHE_SIZE: 90000,
  CACHE_SECONDS: 21600
};

/** 처음 한 번 실행하는 함수. 여러 번 실행해도 기존 자료는 바뀌지 않는다. */
function setup() {
  const app = loadApp_();
  const result = app.call('setup', {});
  const text = result.message;
  console.log(text);
  SpreadsheetApp.getActiveSpreadsheet().toast(text, '초기 설정', 10);
}

/** 웹앱 화면 */
function doGet() {
  try {
    return loadApp_().render();
  } catch (e) {
    return HtmlService.createHtmlOutput(
      '<meta charset="utf-8"><h2>앱을 불러오지 못했습니다</h2><p>' + escapeHtml_(e.message) +
      '</p><p>이 내용을 캡처해 클로드 코드에 보여 주세요.</p>'
    ).setTitle('생기부 작성 도우미');
  }
}

/** 화면이 서버 기능을 부르는 단 하나의 창구. 결과는 JSON 글자로 돌려준다. */
function api(name, argsJson) {
  try {
    const data = loadApp_().call(String(name), JSON.parse(argsJson || '{}'));
    return JSON.stringify({ ok: true, data: data === undefined ? null : data });
  } catch (e) {
    return JSON.stringify({ ok: false, error: e.message });
  }
}

/* ---------- 코드 불러오기 ---------- */

function loadApp_() {
  const problems = [];
  let wanted = null;
  try {
    wanted = readVersion_();
  } catch (e) {
    problems.push(e.message);
  }

  const sources = [];
  if (wanted) {
    sources.push({ read: function () { return readCache_(wanted); } });
    sources.push({ read: function () { return readStore_(wanted); }, cache: true });
    sources.push({ read: function () { return fetchBundle_(wanted); }, cache: true, store: true });
  }
  sources.push({ read: function () { return readStore_(null); }, fallback: true });

  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    try {
      const bundle = source.read();
      if (!bundle) continue;
      const app = compile_(bundle, {
        version: bundle.version,
        wantedVersion: wanted,
        fallback: !!source.fallback,
        problem: source.fallback ? problems.join(' / ') : ''
      });
      if (source.store || source.cache) keep_(bundle, source);
      return app;
    } catch (e) {
      problems.push(e.message);
    }
  }
  throw new Error(problems.join(' / ') || '불러올 코드가 없습니다.');
}

function readVersion_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('설정');
  if (!sheet || sheet.getLastRow() < 2) return LOADER.FIRST_VERSION;
  const rows = sheet.getDataRange().getValues();
  const keyCol = rows[0].indexOf('키');
  const valueCol = rows[0].indexOf('값');
  if (keyCol < 0 || valueCol < 0) return LOADER.FIRST_VERSION;
  const row = rows.find(function (r) { return String(r[keyCol]).trim() === '앱버전'; });
  const version = row ? String(row[valueCol]).trim() : '';
  if (!version) return LOADER.FIRST_VERSION;
  if (!LOADER.VERSION_RULE.test(version)) {
    throw new Error('설정 시트의 앱버전 "' + version + '"이 올바르지 않습니다(예: v1.0).');
  }
  return version;
}

function fetchBundle_(version) {
  const base = LOADER.BASE + version + '/src/';
  const manifest = JSON.parse(download_([base + 'manifest.json'], version)[0]);
  const paths = manifest.server.concat(manifest.client);
  const texts = download_(paths.map(function (p) { return base + p; }), version);
  const files = {};
  paths.forEach(function (p, i) { files[p] = texts[i]; });
  return { version: version, manifest: manifest, files: files };
}

function download_(urls, version) {
  const responses = UrlFetchApp.fetchAll(urls.map(function (url) {
    return { url: url, muteHttpExceptions: true };
  }));
  return responses.map(function (res) {
    const code = res.getResponseCode();
    if (code !== 200) {
      throw new Error('GitHub에서 ' + version + ' 코드를 읽지 못했습니다(오류 ' + code + ').');
    }
    return res.getContentText('UTF-8');
  });
}

function compile_(bundle, info) {
  const code = 'const App = {};\n' + bundle.manifest.server.map(function (p) {
    return bundle.files[p];
  }).join('\n') + '\nreturn App.start(info, files);';
  return new Function('info', 'files', code)(info, bundle.files);
}

/* ---------- 성공한 코드 보관 ---------- */

function pack_(bundle) {
  const blob = Utilities.newBlob(JSON.stringify(bundle), 'application/json', 'code.json');
  return Utilities.base64EncodeWebSafe(Utilities.gzip(blob).getBytes());
}

function unpack_(text) {
  const blob = Utilities.newBlob(Utilities.base64DecodeWebSafe(text), 'application/x-gzip', 'code.gz');
  return JSON.parse(Utilities.ungzip(blob).getDataAsString('UTF-8'));
}

function split_(text, size) {
  const parts = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts;
}

/** 보관은 속도와 비상용이므로 실패해도 앱은 계속 실행한다. */
function keep_(bundle, source) {
  const packed = pack_(bundle);
  try {
    writeCache_(bundle.version, packed);
  } catch (e) {
    console.log('임시 저장 실패: ' + e.message);
  }
  if (!source.store) return;
  try {
    writeStore_(bundle.version, packed);
  } catch (e) {
    console.log('코드보관 실패: ' + e.message);
  }
}

function writeCache_(version, packed) {
  const parts = split_(packed, LOADER.CACHE_SIZE);
  const values = {};
  parts.forEach(function (part, i) { values['code:' + version + ':' + i] = part; });
  values['code:' + version] = String(parts.length);
  CacheService.getScriptCache().putAll(values, LOADER.CACHE_SECONDS);
}

function readCache_(version) {
  const cache = CacheService.getScriptCache();
  const count = Number(cache.get('code:' + version));
  if (!count) return null;
  const keys = [];
  for (let i = 0; i < count; i++) keys.push('code:' + version + ':' + i);
  const found = cache.getAll(keys);
  if (keys.some(function (k) { return !found[k]; })) return null;
  return unpack_(keys.map(function (k) { return found[k]; }).join(''));
}

/** 새 버전을 먼저 모두 적은 뒤 옛 버전을 지운다. 중간에 멈춰도 옛 버전이 남는다. */
function writeStore_(version, packed) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = book.getSheetByName(LOADER.STORE_SHEET);
    if (!sheet) {
      sheet = book.insertSheet(LOADER.STORE_SHEET, book.getSheets().length);
      sheet.getRange(1, 1, 1, LOADER.STORE_HEADERS.length).setValues([LOADER.STORE_HEADERS]);
      sheet.setFrozenRows(1);
      sheet.hideSheet();
    }
    const oldRows = sheet.getLastRow() - 1;
    const parts = split_(packed, LOADER.CELL_SIZE);
    const now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
    const rows = parts.map(function (part, i) {
      return [version, '묶음/' + parts.length, i + 1, 'c:' + part, now];
    });
    sheet.getRange(oldRows + 2, 1, rows.length, rows[0].length).setValues(rows);
    SpreadsheetApp.flush();
    if (oldRows > 0) sheet.deleteRows(2, oldRows);
  } finally {
    lock.releaseLock();
  }
}

/** version이 없으면 마지막으로 성공한 버전을 읽는다. */
function readStore_(version) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LOADER.STORE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const rows = sheet.getDataRange().getValues();
  const col = {};
  LOADER.STORE_HEADERS.forEach(function (h) { col[h] = rows[0].indexOf(h); });
  const body = rows.slice(1);
  for (let end = body.length - 1; end >= 0; end--) {
    const total = Number(String(body[end][col['파일']]).split('/')[1]);
    if (!total || Number(body[end][col['순번']]) !== total || end + 1 < total) continue;
    const name = String(body[end][col['버전']]);
    const group = body.slice(end + 1 - total, end + 1);
    const complete = group.every(function (r, i) {
      return String(r[col['버전']]) === name && Number(r[col['순번']]) === i + 1;
    });
    if (!complete || (version && name !== version)) continue;
    return unpack_(group.map(function (r) { return String(r[col['내용']]).slice(2); }).join(''));
  }
  return null;
}

function escapeHtml_(text) {
  return String(text).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
}
