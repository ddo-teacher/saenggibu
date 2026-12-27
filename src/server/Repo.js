/* 시트를 읽고 쓰는 유일한 곳. 열은 번호가 아니라 머리글 이름으로 찾는다. */
App.Repo = (function () {
  const DELETED = 'Y';

  function book() {
    return SpreadsheetApp.getActiveSpreadsheet();
  }

  function now() {
    return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
  }

  function withLock(work) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) throw new Error('다른 저장 작업이 진행 중입니다. 잠시 뒤 다시 해 주세요.');
    try {
      const result = work();
      SpreadsheetApp.flush();
      return result;
    } finally {
      lock.releaseLock();
    }
  }

  /* 입력한 글이 =이나 +로 시작해도 수식으로 바뀌지 않게 한다. */
  function toCell(value) {
    const text = value === undefined || value === null ? '' : String(value);
    return /^[=+]/.test(text) ? "'" + text : text;
  }

  function fromCell(value) {
    if (Object.prototype.toString.call(value) === '[object Date]') {
      return Utilities.formatDate(value, 'Asia/Seoul', 'yyyy-MM-dd');
    }
    return String(value).replace(/^'(?=[=+])/, '');
  }

  /* 시트가 없거나 완전히 비어 있을 때만 머리글을 쓴다. 자료가 있으면 읽기만 한다. */
  function ensureSheet(name) {
    const headers = App.Schema.headers(name);
    const b = book();
    let sheet = b.getSheetByName(name);
    if (sheet && sheet.getLastRow() > 0) {
      const current = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
      return { created: false, missing: headers.filter(function (h) { return current.indexOf(h) < 0; }) };
    }
    if (!sheet) sheet = b.insertSheet(name, b.getSheets().length);
    sheet.getRange(1, 1, sheet.getMaxRows(), headers.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return { created: true, missing: [] };
  }

  /* 시트 전체를 한 번에 읽는다. rows[i]는 시트의 i + 2번째 줄이다. */
  function table(name) {
    const sheet = book().getSheetByName(name);
    if (!sheet || sheet.getLastRow() < 1) {
      throw new Error(name + ' 시트가 없습니다. 「설정」에서 초기 설정을 실행해 주세요.');
    }
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(String);
    const missing = App.Schema.headers(name).filter(function (h) { return headers.indexOf(h) < 0; });
    if (missing.length) throw new Error(name + ' 시트에 없는 열이 있습니다: ' + missing.join(', '));
    return {
      sheet: sheet,
      headers: headers,
      rows: values.slice(1).map(function (r) { return r.map(fromCell); })
    };
  }

  function writeRows(sheet, startRow, rows) {
    if (!rows.length) return;
    const lack = startRow + rows.length - 1 - sheet.getMaxRows();
    if (lack > 0) sheet.insertRowsAfter(sheet.getMaxRows(), lack);
    sheet.getRange(startRow, 1, rows.length, rows[0].length)
      .setNumberFormat('@')
      .setValues(rows.map(function (r) { return r.map(toCell); }));
  }

  function toRow(headers, record) {
    return headers.map(function (h) { return record[h] === undefined ? '' : record[h]; });
  }

  /* 줄마다 {머리글: 값}으로 돌려준다. _i는 update에서 쓰는 위치다. */
  function list(name, includeDeleted) {
    const t = table(name);
    const out = [];
    t.rows.forEach(function (r, i) {
      if (r.every(function (v) { return v === ''; })) return;
      const record = { _i: i };
      t.headers.forEach(function (h, c) { if (h) record[h] = r[c]; });
      if (includeDeleted || record['삭제여부'] !== DELETED) out.push(record);
    });
    return out;
  }

  function insert(name, records) {
    if (!records.length) return;
    const t = table(name);
    const time = now();
    writeRows(t.sheet, t.rows.length + 2, records.map(function (r) {
      return toRow(t.headers, Object.assign({}, r, { '생성일시': time, '수정일시': time, '삭제여부': '' }));
    }));
  }

  /* changes: [{ i: 위치, values: {머리글: 새 값} }]. withLock 안에서 읽은 위치만 쓴다. */
  function update(name, changes) {
    if (!changes.length) return;
    const t = table(name);
    const time = now();
    const at = changes.map(function (c) { return c.i; });
    changes.forEach(function (c) {
      const values = Object.assign({ '수정일시': time }, c.values);
      Object.keys(values).forEach(function (h) { t.rows[c.i][t.headers.indexOf(h)] = values[h]; });
    });
    const first = Math.min.apply(null, at);
    writeRows(t.sheet, first + 2, t.rows.slice(first, Math.max.apply(null, at) + 1));
  }

  function remove(name, records) {
    update(name, records.map(function (r) { return { i: r._i, values: { '삭제여부': DELETED } }; }));
  }

  /* 지운 자료까지 포함해 가장 큰 번호 다음 번호를 만든다. */
  function idMaker(name, column, prefix) {
    let max = 0;
    list(name, true).forEach(function (r) {
      const m = r[column].match(/^([A-Z]+)(\d+)$/);
      if (m && m[1] === prefix) max = Math.max(max, Number(m[2]));
    });
    return function () { max += 1; return prefix + max; };
  }

  function readSettings() {
    const out = {};
    if (!book().getSheetByName('설정')) return out;
    list('설정').forEach(function (r) {
      const key = r['키'].trim();
      if (key) out[key] = r['값'].trim();
    });
    return out;
  }

  /* onlyMissing이면 이미 있는 값은 그대로 둔다. withLock 안에서 부른다. */
  function saveSettings(values, onlyMissing) {
    const current = list('설정');
    const added = [];
    const changed = [];
    Object.keys(values).forEach(function (key) {
      const found = current.find(function (r) { return r['키'].trim() === key; });
      if (!found) added.push({ '키': key, '값': values[key] });
      else if (!onlyMissing) changed.push({ i: found._i, values: { '값': values[key] } });
    });
    update('설정', changed);
    insert('설정', added);
  }

  /* 백업용. 지운 표시가 된 줄까지 그대로 읽는다. */
  function dump(name) {
    const t = table(name);
    return {
      headers: t.headers,
      rows: t.rows.filter(function (r) { return r.some(function (v) { return v !== ''; }); })
    };
  }

  /* 되돌리기용. 새 내용을 먼저 쓴 뒤 남는 줄을 비운다. */
  function replaceAll(name, data) {
    const t = table(name);
    const rows = data.rows.map(function (r) {
      const record = {};
      data.headers.forEach(function (h, c) { record[h] = r[c]; });
      return toRow(t.headers, record);
    });
    writeRows(t.sheet, 2, rows);
    const extra = t.rows.length - rows.length;
    if (extra > 0) t.sheet.getRange(rows.length + 2, 1, extra, t.headers.length).clearContent();
  }

  return {
    now: now,
    withLock: withLock,
    ensureSheet: ensureSheet,
    list: list,
    insert: insert,
    update: update,
    remove: remove,
    idMaker: idMaker,
    readSettings: readSettings,
    saveSettings: saveSettings,
    dump: dump,
    replaceAll: replaceAll,
    hasSheet: function (name) { return !!book().getSheetByName(name); }
  };
})();
