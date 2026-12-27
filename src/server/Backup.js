/* 파일로 백업하고 되돌리기. 드라이브 권한을 쓰지 않고 브라우저에서 내려받는다. */
App.Backup = (function () {
  const FORMAT = 1;
  const KEEP_SETTING = '앱버전';
  const R = App.Repo;

  function create(version) {
    const sheets = {};
    App.Schema.names.forEach(function (name) { sheets[name] = R.dump(name); });
    return { app: 'saenggibu', format: FORMAT, createdAt: R.now(), version: version, sheets: sheets };
  }

  function counts(sheets) {
    const out = {};
    Object.keys(sheets).forEach(function (name) {
      const deleted = sheets[name].headers.indexOf('삭제여부');
      out[name] = sheets[name].rows.filter(function (r) { return r[deleted] !== 'Y'; }).length;
    });
    return out;
  }

  /* 되돌리기 전에 파일 전체를 확인한다. 하나라도 이상하면 아무것도 바꾸지 않는다. */
  function check(data, current) {
    if (!data || data.app !== 'saenggibu' || !data.sheets) throw new Error('이 앱의 백업 파일이 아닙니다.');
    if (data.format !== FORMAT) throw new Error('이 버전에서 읽을 수 없는 백업 파일입니다.');
    Object.keys(data.sheets).forEach(function (name) {
      if (App.Schema.names.indexOf(name) < 0) throw new Error('알 수 없는 시트가 들어 있습니다: ' + name);
      const s = data.sheets[name];
      if (!Array.isArray(s.headers) || !Array.isArray(s.rows)) throw new Error(name + ' 자료가 손상되었습니다.');
      s.headers.forEach(function (h) {
        if (current[name].headers.indexOf(h) < 0) throw new Error(name + ' 시트에 없는 열입니다: ' + h);
      });
      s.rows.forEach(function (r) {
        if (!Array.isArray(r) || r.length !== s.headers.length ||
            r.some(function (v) { return typeof v !== 'string' || v.length > 50000; })) {
          throw new Error(name + ' 자료가 손상되었습니다.');
        }
      });
    });
    const missing = App.Schema.names.filter(function (name) { return !data.sheets[name]; });
    if (missing.length) throw new Error('백업 파일에 없는 시트가 있습니다: ' + missing.join(', '));
  }

  function preview(args) {
    const now = create('').sheets;
    check(args.data, now);
    const before = counts(now);
    const after = counts(args.data.sheets);
    return {
      createdAt: String(args.data.createdAt || ''),
      rows: App.Schema.names.filter(function (n) { return n !== '설정' && (before[n] || after[n]); })
        .map(function (n) { return { name: n, before: before[n], after: after[n] }; })
    };
  }

  function writeAll(sheets) {
    App.Schema.names.forEach(function (name) { R.replaceAll(name, sheets[name]); });
  }

  function restore(args) {
    return R.withLock(function () {
      const now = create('').sheets;
      check(args.data, now);
      const version = R.readSettings()[KEEP_SETTING];
      try {
        writeAll(args.data.sheets);
        const keep = {};
        keep[KEEP_SETTING] = version;
        R.saveSettings(keep, false);
        const result = counts(create('').sheets);
        const wanted = counts(args.data.sheets);
        App.Schema.names.forEach(function (n) {
          if (n !== '설정' && result[n] !== wanted[n]) throw new Error(n + ' 시트의 줄 수가 백업과 다릅니다.');
        });
      } catch (e) {
        writeAll(now);
        throw new Error('되돌리지 못해 원래 자료로 복구했습니다. ' + e.message);
      }
    });
  }

  return { create: create, preview: preview, restore: restore };
})();
