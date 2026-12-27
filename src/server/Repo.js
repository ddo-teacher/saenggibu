/* 시트를 읽고 쓰는 유일한 곳. 열은 번호가 아니라 머리글 이름으로 찾는다. */
App.Repo = (function () {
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

  function table(name) {
    const sheet = book().getSheetByName(name);
    if (!sheet || sheet.getLastRow() < 1) return null;
    const values = sheet.getDataRange().getValues();
    const headers = values[0].map(String);
    return {
      sheet: sheet,
      headers: headers,
      rows: values.slice(1),
      col: function (header) {
        const i = headers.indexOf(header);
        if (i < 0) throw new Error(name + ' 시트에 "' + header + '" 열이 없습니다.');
        return i;
      }
    };
  }

  function readSettings() {
    const t = table('설정');
    const out = {};
    if (!t) return out;
    const k = t.col('키');
    const v = t.col('값');
    t.rows.forEach(function (r) {
      const key = String(r[k]).trim();
      if (key) out[key] = String(r[v]).trim();
    });
    return out;
  }

  /* onlyMissing이면 이미 있는 값은 그대로 둔다. withLock 안에서 부른다. */
  function saveSettings(values, onlyMissing) {
    const t = table('설정');
    if (!t) throw new Error('설정 시트가 없습니다. 초기 설정을 먼저 실행해 주세요.');
    const k = t.col('키');
    const v = t.col('값');
    const time = now();
    const added = [];
    Object.keys(values).forEach(function (key) {
      const at = t.rows.findIndex(function (r) { return String(r[k]).trim() === key; });
      if (at >= 0) {
        if (onlyMissing) return;
        const row = t.rows[at].slice();
        row[v] = values[key];
        if (t.headers.indexOf('수정일시') >= 0) row[t.headers.indexOf('수정일시')] = time;
        t.sheet.getRange(at + 2, 1, 1, row.length).setValues([row]);
        return;
      }
      const record = { '키': key, '값': values[key], '생성일시': time, '수정일시': time, '삭제여부': '' };
      added.push(t.headers.map(function (h) { return record[h] === undefined ? '' : record[h]; }));
    });
    if (added.length) {
      t.sheet.getRange(t.rows.length + 2, 1, added.length, t.headers.length).setValues(added);
    }
    return added.length;
  }

  return {
    withLock: withLock,
    ensureSheet: ensureSheet,
    readSettings: readSettings,
    saveSettings: saveSettings,
    hasSheet: function (name) { return !!book().getSheetByName(name); }
  };
})();
