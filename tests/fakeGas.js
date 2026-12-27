/* 구글 서버 없이 Loader와 앱을 시험하기 위한 가짜 앱스 스크립트 환경 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');

class Sheet {
  constructor(name) { this.name = name; this.data = []; this.hidden = false; this.maxRows = 1000; }
  getLastRow() {
    for (let r = this.data.length; r > 0; r--) if (this.data[r - 1].some((v) => v !== '')) return r;
    return 0;
  }
  getLastColumn() {
    return this.data.reduce((max, row) => {
      for (let c = row.length; c > max; c--) if (row[c - 1] !== '') return c;
      return max;
    }, 0);
  }
  getMaxRows() { return this.maxRows; }
  insertRowsAfter(_, count) { this.maxRows += count; }
  setFrozenRows() {}
  hideSheet() { this.hidden = true; }
  deleteRows(start, count) { this.data.splice(start - 1, count); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(row, col, rows, cols) {
    const sheet = this;
    if (row + rows - 1 > this.maxRows) throw new Error('시트의 줄 수를 넘음');
    if (rows < 1 || cols < 1) throw new Error('빈 범위');
    const range = {
      getValues: () => Array.from({ length: rows }, (_, r) =>
        Array.from({ length: cols }, (_, c) => (sheet.data[row - 1 + r] || [])[col - 1 + c] ?? '')),
      setValues(values) {
        if (values.length !== rows || values.some((v) => v.length !== cols)) throw new Error('범위와 값의 크기가 다름');
        values.forEach((line, r) => {
          const at = row - 1 + r;
          while (sheet.data.length <= at) sheet.data.push([]);
          line.forEach((v, c) => {
            if (/^[=+]/.test(v)) throw new Error('글이 수식으로 바뀜: ' + v);
            if (String(v).length > 50000) throw new Error('셀 한도 초과');
            while (sheet.data[at].length < col + c) sheet.data[at].push('');
            sheet.data[at][col - 1 + c] = v;
          });
        });
        return range;
      },
      clearContent: () => range.setValues(Array.from({ length: rows }, () => Array(cols).fill(''))),
      setNumberFormat: () => range,
      setFontWeight: () => range
    };
    return range;
  }
}

function localFetch(url) {
  const m = url.match(/^https:\/\/raw\.githubusercontent\.com\/ddo-teacher\/saenggibu\/refs\/tags\/([^/]+)\/(src\/.+)$/);
  const file = m && path.join(ROOT, m[2]);
  return file && fs.existsSync(file) ? { code: 200, text: fs.readFileSync(file, 'utf8') } : { code: 404, text: '' };
}

function createGas(options = {}) {
  const sheets = options.sheets || [];
  const cache = new Map();
  const gas = { sheets, cache, fetched: [], fetch: options.fetch || localFetch, logs: [] };
  const book = {
    getSheets: () => sheets,
    getSheetByName: (n) => sheets.find((s) => s.name === n) || null,
    insertSheet(n, at) {
      if (book.getSheetByName(n)) throw new Error('같은 이름의 시트가 있음');
      const s = new Sheet(n);
      sheets.splice(at, 0, s);
      return s;
    },
    toast: (text) => { gas.toast = text; }
  };
  const blob = (data) => ({
    getBytes: () => [...Buffer.from(data)],
    getDataAsString: () => Buffer.from(data).toString('utf8')
  });
  const globals = {
    console: { log: (t) => gas.logs.push(t) },
    SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) ?? null,
        getAll: (keys) => Object.fromEntries(keys.filter((k) => cache.has(k)).map((k) => [k, cache.get(k)])),
        putAll: (values) => Object.entries(values).forEach(([k, v]) => {
          if (Buffer.byteLength(v) > 100000) throw new Error('캐시 한도 초과');
          cache.set(k, v);
        })
      })
    },
    UrlFetchApp: {
      fetchAll: (requests) => requests.map((r) => {
        gas.fetched.push(r.url);
        const res = gas.fetch(r.url);
        return { getResponseCode: () => res.code, getContentText: () => res.text };
      })
    },
    Utilities: {
      formatDate: () => '2026-12-27 10:00:00',
      newBlob: blob,
      gzip: (b) => blob(zlib.gzipSync(Buffer.from(b.getBytes()))),
      ungzip: (b) => blob(zlib.gunzipSync(Buffer.from(b.getBytes()))),
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: (text) => [...Buffer.from(text, 'base64url')]
    },
    HtmlService: {
      createHtmlOutput(html) {
        const out = { html, title: '', setTitle(t) { out.title = t; return out; }, addMetaTag: () => out };
        return out;
      }
    }
  };
  const context = vm.createContext(globals);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'loader/Loader.gs'), 'utf8'), context);
  gas.setup = context.setup;
  gas.doGet = context.doGet;
  gas.api = (name, args) => JSON.parse(context.api(name, JSON.stringify(args || {})));
  gas.sheet = (n) => book.getSheetByName(n);
  return gas;
}

module.exports = { createGas, Sheet, localFetch, ROOT };
