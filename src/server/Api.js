/* 화면에서 부를 수 있는 기능 목록과 앱의 시작점 */
App.start = function (info, files) {
  function getState() {
    const s = App.Repo.readSettings();
    const years = (s['학년도목록'] || '').split(',').map(function (y) { return y.trim(); }).filter(Boolean);
    return {
      ready: App.Setup.isReady(),
      years: years,
      year: s['현재학년도'] || '',
      semester: s['현재학기'] || '',
      version: info.version,
      wantedVersion: info.wantedVersion,
      fallback: info.fallback,
      problem: info.problem
    };
  }

  function setTerm(args) {
    const year = String(args.year);
    const semester = String(args.semester);
    if (getState().years.indexOf(year) < 0) throw new Error('등록되지 않은 학년도입니다.');
    if (['1', '2'].indexOf(semester) < 0) throw new Error('학기는 1 또는 2여야 합니다.');
    App.Repo.withLock(function () {
      App.Repo.saveSettings({ '현재학년도': year, '현재학기': semester }, false);
    });
    return getState();
  }

  const actions = {
    getState: getState,
    setTerm: setTerm,
    setup: function () { return App.Setup.run(info); }
  };

  function render() {
    const parts = {
      '/*STYLE*/': files['client/style.css'],
      '/*SCRIPT*/': files['client/core.js'] + '\n' + files['client/pages.js']
    };
    const html = files['client/index.html'].replace(/\/\*(STYLE|SCRIPT)\*\//g, function (mark) {
      return parts[mark];
    });
    return HtmlService.createHtmlOutput(html)
      .setTitle('생기부 작성 도우미')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }

  return {
    render: render,
    call: function (name, args) {
      if (!Object.prototype.hasOwnProperty.call(actions, name)) throw new Error('없는 기능입니다: ' + name);
      return actions[name](args || {});
    }
  };
};
