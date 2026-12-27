/* 시험용 가상 학생. ID가 TEST로 시작하는 자료만 만들고 지운다. */
App.TestData = (function () {
  const R = App.Repo;
  const isTest = function (id) { return id.indexOf('TEST') === 0; };

  function create(args) {
    const year = String(args.year);
    const semester = String(args.semester);
    App.requireTerm(year, semester);
    return R.withLock(function () {
      if (R.list('학생').some(function (s) { return isTest(s['학생ID']); })) {
        throw new Error('가상 학생이 이미 있습니다. 먼저 지워 주세요.');
      }
      const nextStudent = R.idMaker('학생', '학생ID', 'TEST');
      const subject = R.idMaker('과목', '과목ID', 'TESTSB')();
      const people = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임'].map(function (family) {
        return { '학생ID': nextStudent(), '이름': family + '가상', '상태': '재학' };
      });
      R.insert('학생', people);
      R.insert('학적', people.map(function (s, i) {
        return { '학년도': year, '학생ID': s['학생ID'], '학년': '1', '반': '99', '번호': String(i + 1), '담임반여부': 'Y' };
      }));
      R.insert('과목', [{ '과목ID': subject, '학년도': year, '학기': semester, '학년': '1', '과목명': '가상 과목', '유형': '기타' }]);
      R.insert('수강', people.map(function (s) { return { '과목ID': subject, '학생ID': s['학생ID'] }; }));
    });
  }

  /* 가상 과목에 실제 학생이 있으면 그 과목은 남긴다. */
  function remove() {
    return R.withLock(function () {
      ['관찰', '수강', '학적', '학생'].forEach(function (name) {
        R.remove(name, R.list(name).filter(function (r) { return isTest(r['학생ID']); }));
      });
      const used = R.list('수강').concat(R.list('관찰')).map(function (r) { return r['과목ID']; });
      R.remove('과목', R.list('과목').filter(function (s) {
        return isTest(s['과목ID']) && used.indexOf(s['과목ID']) < 0;
      }));
    });
  }

  return { create: create, remove: remove };
})();
