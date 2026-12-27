/* 화면에서 부를 수 있는 기능 목록과 앱의 시작점 */
App.years = function () {
  return (App.Repo.readSettings()['학년도목록'] || '').split(',').map(function (y) { return y.trim(); }).filter(Boolean);
};

App.requireTerm = function (year, semester) {
  if (App.years().indexOf(year) < 0) throw new Error('등록되지 않은 학년도입니다.');
  if (['1', '2'].indexOf(semester) < 0) throw new Error('학기는 1 또는 2여야 합니다.');
};

App.start = function (info, files) {
  function getState() {
    const s = App.Repo.readSettings();
    return {
      ready: App.Setup.isReady(),
      years: App.years(),
      year: s['현재학년도'] || '',
      semester: s['현재학기'] || '',
      school: s['학교명'] || '',
      version: info.version,
      wantedVersion: info.wantedVersion,
      fallback: info.fallback,
      problem: info.problem
    };
  }

  function setTerm(args) {
    const year = String(args.year);
    const semester = String(args.semester);
    App.requireTerm(year, semester);
    App.Repo.withLock(function () {
      App.Repo.saveSettings({ '현재학년도': year, '현재학기': semester }, false);
    });
    return getState();
  }

  function saveSchool(args) {
    const names = String(args.school || '').split(',').map(function (s) { return s.normalize('NFC').trim(); }).filter(Boolean);
    if (names.some(function (n) { return n.length < 3 || n.length > 40; })) throw new Error('학교명은 3~40자로 적어 주세요.');
    App.Repo.withLock(function () { App.Repo.saveSettings({ '학교명': names.join(', ') }, false); });
    return getState();
  }

  /* 한 학기 화면에 필요한 자료를 한 번에 보낸다. */
  function getData(args) {
    const year = String(args.year);
    const semester = String(args.semester);
    App.requireTerm(year, semester);
    return {
      students: App.Roster.students(year),
      subjects: App.Subjects.list(year).filter(function (s) { return s.semester === semester; }),
      enrollments: App.Subjects.enrollments(),
      observations: App.Observations.list(year, semester),
      keywords: App.Observations.keywords(),
      options: {
        statuses: App.Roster.statuses, types: App.Subjects.types,
        tones: App.Observations.tones, kinds: App.Observations.kinds, behaviorKinds: App.Observations.behaviorKinds
      }
    };
  }

  /* 자료를 바꾼 뒤 새 자료를 함께 돌려준다. */
  function change(work) {
    return function (args) {
      const result = work(args);
      return { result: result === undefined ? null : result, data: getData(args) };
    };
  }

  const actions = {
    getState: getState,
    setTerm: setTerm,
    setup: function () { return App.Setup.run(info); },
    getData: getData,
    previewRoster: App.Roster.preview,
    saveRoster: change(App.Roster.save),
    editStudent: change(App.Roster.edit),
    removeStudent: change(App.Roster.remove),
    saveSubject: change(App.Subjects.save),
    setSubjectStudents: change(App.Subjects.setStudents),
    removeSubject: change(App.Subjects.remove),
    saveObservations: App.Observations.save,
    editObservation: change(App.Observations.edit),
    removeObservation: change(App.Observations.remove),
    saveKeywords: change(App.Observations.saveKeywords),
    getWork: App.Work.get,
    saveDraft: App.Work.save,
    getVersions: App.Work.versions,
    reviewDraft: App.Work.review,
    setDraftStatus: App.Work.setStatus,
    getMaterials: App.Materials.view,
    saveMaterial: App.Materials.save,
    confirmMaterials: App.Materials.confirm,
    removeMaterial: App.Materials.remove,
    saveStudentWorks: App.Materials.saveStudents,
    createSubjectPackage: App.AiGateway.createSubject,
    createTranscribePackage: App.AiGateway.createTranscribe,
    getActivities: App.Activities.view,
    saveActivity: App.Activities.save,
    removeActivity: App.Activities.remove,
    saveSheets: App.Activities.saveSheets,
    setDateFormat: App.Activities.setFormat,
    previewPackage: App.AiGateway.preview,
    createPackage: App.AiGateway.create,
    importResult: App.AiGateway.importResult,
    saveSchool: saveSchool,
    getRules: App.Rules.view,
    saveRuleDoc: App.RuleDoc.save,
    findInRuleDoc: App.RuleDoc.find,
    createRulePackages: App.AiGateway.createRules,
    addDefaultRules: App.Rules.addDefaults,
    saveRule: App.Rules.save,
    approveRule: App.Rules.approve,
    unapproveRule: App.Rules.unapprove,
    removeRule: App.Rules.remove,
    getStyle: App.Style.view,
    previewExamples: App.Style.preview,
    addExamples: App.Style.add,
    removeExample: App.Style.remove,
    saveStyleCard: App.Style.saveCard,
    createStylePackage: App.AiGateway.createStyle,
    createTestData: change(App.TestData.create),
    removeTestData: change(App.TestData.remove),
    createBackup: function () { return App.Backup.create(info.version); },
    previewRestore: App.Backup.preview,
    restoreBackup: App.Backup.restore
  };

  function render() {
    const parts = {
      '/*STYLE*/': files['client/style.css'],
      '/*SCRIPT*/': Object.keys(files).filter(function (p) { return /^client\/.+\.js$/.test(p); })
        .map(function (p) { return files[p]; }).join('\n')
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
