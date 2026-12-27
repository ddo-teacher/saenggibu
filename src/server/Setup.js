/* 초기 설정. 몇 번을 실행해도 이미 있는 시트와 자료는 바꾸지 않는다. */
App.Setup = (function () {
  function defaults(version) {
    return {
      '앱버전': version,
      '학년도목록': '2026,2027',
      '현재학년도': '2026',
      '현재학기': '2',
      '학교명': ''
    };
  }

  function run(info) {
    return App.Repo.withLock(function () {
      const created = [];
      const warnings = [];
      App.Schema.names.forEach(function (name) {
        const result = App.Repo.ensureSheet(name);
        if (result.created) created.push(name);
        if (result.missing.length) warnings.push(name + ' 시트에 없는 열: ' + result.missing.join(', '));
      });
      App.Repo.saveSettings(defaults(info.version), true);
      const kept = App.Schema.names.length - created.length;
      let message = '새로 만든 시트 ' + created.length + '개, 그대로 둔 시트 ' + kept + '개';
      if (warnings.length) message += '. 확인 필요: ' + warnings.join(' / ');
      return { created: created, kept: kept, warnings: warnings, message: message };
    });
  }

  return {
    run: run,
    isReady: function () {
      return App.Schema.names.every(App.Repo.hasSheet);
    }
  };
})();
