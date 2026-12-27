/* 과목 등록과 수강 학생(PRD 5.1) */
App.Subjects = (function () {
  const TYPES = ['보통교과', '전문교과', 'NCS 실무과목', '기타'];
  const R = App.Repo;

  function list(year) {
    return R.list('과목').filter(function (s) { return s['학년도'] === year; }).map(function (s) {
      return {
        id: s['과목ID'], semester: s['학기'], grade: s['학년'], name: s['과목명'], type: s['유형'], group: s['합산그룹']
      };
    });
  }

  /* { 과목ID: [학생ID] } */
  function enrollments() {
    const out = {};
    R.list('수강').forEach(function (e) {
      (out[e['과목ID']] = out[e['과목ID']] || []).push(e['학생ID']);
    });
    return out;
  }

  function requireOpen(id, year) {
    if (!list(year).some(function (s) { return s.id === id; })) throw new Error('과목을 찾지 못했습니다.');
  }

  function save(args) {
    const year = String(args.year);
    const semester = String(args.semester);
    App.requireTerm(year, semester);
    const name = String(args.name || '').normalize('NFC').trim();
    const grade = String(args.grade || '');
    if (!name || name.length > 60) throw new Error('과목명을 확인해 주세요.');
    if (!/^[1-3]$/.test(grade)) throw new Error('학년을 골라 주세요.');
    if (TYPES.indexOf(args.type) < 0) throw new Error('과목 유형을 골라 주세요.');
    const values = { '학년': grade, '과목명': name, '유형': args.type, '합산그룹': String(args.group || '').trim() };
    return R.withLock(function () {
      const same = list(year).some(function (s) {
        return s.id !== args.id && s.semester === semester && s.name === name && s.grade === grade;
      });
      if (same) throw new Error('이 학기에 같은 과목이 이미 있습니다.');
      if (args.id) {
        const old = R.list('과목').find(function (s) { return s['과목ID'] === args.id; });
        if (!old) throw new Error('과목을 찾지 못했습니다.');
        R.update('과목', [{ i: old._i, values: values }]);
        return;
      }
      const id = R.idMaker('과목', '과목ID', 'SB')();
      R.insert('과목', [Object.assign({ '과목ID': id, '학년도': year, '학기': semester }, values)]);
    });
  }

  /* withLock 안에서 부른다. 전에 뺐던 학생은 그 줄을 다시 살린다. */
  function addStudents(subjectId, ids) {
    const rows = R.list('수강', true).filter(function (e) { return e['과목ID'] === subjectId; });
    const revive = [];
    const added = [];
    ids.forEach(function (id) {
      const old = rows.find(function (e) { return e['학생ID'] === id; });
      if (!old) added.push({ '과목ID': subjectId, '학생ID': id });
      else if (old['삭제여부']) revive.push({ i: old._i, values: { '삭제여부': '' } });
    });
    R.update('수강', revive);
    R.insert('수강', added);
  }

  function setStudents(args) {
    const year = String(args.year);
    return R.withLock(function () {
      requireOpen(args.id, year);
      const known = App.Roster.students(year);
      const wanted = args.studentIds || [];
      wanted.forEach(function (id) {
        if (!known.some(function (s) { return s.id === id; })) throw new Error('명단에 없는 학생이 있습니다. 화면을 새로 고쳐 주세요.');
      });
      const out = R.list('수강').filter(function (e) {
        return e['과목ID'] === args.id && wanted.indexOf(e['학생ID']) < 0;
      });
      const blocked = known.filter(function (s) {
        return out.some(function (e) { return e['학생ID'] === s.id; }) &&
          R.list('관찰').some(function (o) { return o['학생ID'] === s.id && o['과목ID'] === args.id; });
      });
      if (blocked.length) {
        throw new Error('이 과목의 관찰 기록이 있어 뺄 수 없는 학생: ' + blocked.map(function (s) { return s.name; }).join(', '));
      }
      R.remove('수강', out);
      addStudents(args.id, wanted);
    });
  }

  function remove(args) {
    return R.withLock(function () {
      requireOpen(args.id, String(args.year));
      const has = R.list('관찰').some(function (o) { return o['과목ID'] === args.id; });
      const written = R.list('문안').some(function (d) { return d['과목ID'] === args.id; });
      if (written) throw new Error('문안이 있는 과목은 삭제할 수 없습니다.');
      if (has) throw new Error('관찰 기록이 있는 과목은 삭제할 수 없습니다.');
      R.remove('수강', R.list('수강').filter(function (e) { return e['과목ID'] === args.id; }));
      ['과목자료', '수행기록'].forEach(function (name) {
        R.remove(name, R.list(name).filter(function (m) { return m['과목ID'] === args.id; }));
      });
      R.remove('과목', R.list('과목').filter(function (s) { return s['과목ID'] === args.id; }));
    });
  }

  return {
    types: TYPES, list: list, enrollments: enrollments, requireOpen: requireOpen,
    save: save, addStudents: addStudents, setStudents: setStudents, remove: remove
  };
})();
