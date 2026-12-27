/* 수업 자료(성취기준·평가과제·활동·후보)와 학생별 수행 활동·성취수준(PRD 4.6, 5.1) */
App.Materials = (function () {
  const TYPES = ['성취기준', '평가과제', '활동'];
  const CANDIDATE = '후보';
  const LEVELS = ['', 'A', 'B', 'C', 'D', 'E'];
  const R = App.Repo;

  function clean(value) {
    return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  }

  /* 자율활동의 후보 문장은 과목이 없으므로 학년도별 이름 아래에 둔다. */
  function activityKey(year) {
    return '자율활동:' + year;
  }

  function requireOpen(id, year) {
    if (id !== activityKey(year)) App.Subjects.requireOpen(id, year);
  }

  function rowsOf(subjectId) {
    return R.list('과목자료').filter(function (m) { return m['과목ID'] === subjectId; });
  }

  function toView(m) {
    return { id: m['자료ID'], type: m['종류'], code: m['코드'], text: m['내용'], confirmed: m['교사확인'] === 'Y' };
  }

  /* 교사가 확인한 자료만 글쓰기에 쓴다. */
  function confirmed(subjectId) {
    return rowsOf(subjectId).map(toView).filter(function (m) { return m.confirmed && m.type !== CANDIDATE; });
  }

  function candidates(subjectId) {
    return rowsOf(subjectId).map(toView).filter(function (m) { return m.type === CANDIDATE; });
  }

  /* 수행한 활동. 지워진 자료에 연결된 것은 뺀다. */
  function works(subjectId) {
    const names = {};
    rowsOf(subjectId).map(toView).forEach(function (m) { names[m.id] = m; });
    return R.list('수행기록').filter(function (w) { return w['과목ID'] === subjectId && names[w['자료ID']]; }).map(function (w) {
      const m = names[w['자료ID']];
      const text = (m.type === '평가과제' ? '수행평가 과제: ' : '수행한 활동: ') + m.text;
      return {
        id: w['기록ID'], studentId: w['학생ID'], materialId: m.id,
        text: [text, w['평가결과'], w['내용']].filter(Boolean).join(' / ')
      };
    });
  }

  function levels(subjectId) {
    const out = {};
    R.list('수강').forEach(function (e) { if (e['과목ID'] === subjectId) out[e['학생ID']] = e['성취수준']; });
    return out;
  }

  function view(args) {
    const id = String(args.subjectId);
    requireOpen(id, String(args.year));
    const done = {};
    works(id).forEach(function (w) { (done[w.studentId] = done[w.studentId] || []).push(w.materialId); });
    return {
      types: TYPES, levelNames: LEVELS, levels: levels(id), works: done, candidates: candidates(id),
      items: rowsOf(id).map(toView).filter(function (m) { return m.type !== CANDIDATE; })
        .sort(function (a, b) { return TYPES.indexOf(a.type) - TYPES.indexOf(b.type); })
    };
  }

  function change(work) {
    return function (args) {
      R.withLock(function () {
        requireOpen(String(args.subjectId), String(args.year));
        work(args, String(args.subjectId));
      });
      return view(args);
    };
  }

  function find(subjectId, id) {
    const row = rowsOf(subjectId).find(function (m) { return m['자료ID'] === id; });
    if (!row) throw new Error('수업 자료를 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
    return row;
  }

  /* 교사가 직접 넣거나 고친 자료는 확인한 것으로 본다. */
  const save = change(function (args, subjectId) {
    const text = clean(args.text);
    if (TYPES.indexOf(args.type) < 0) throw new Error('종류를 골라 주세요.');
    if (!text || text.length > 500) throw new Error('내용을 1~500자로 적어 주세요.');
    const values = { '종류': args.type, '코드': clean(args.code).slice(0, 40), '내용': text, '교사확인': 'Y' };
    if (args.id) { R.update('과목자료', [{ i: find(subjectId, args.id)._i, values: values }]); return; }
    R.insert('과목자료', [Object.assign({ '자료ID': R.idMaker('과목자료', '자료ID', 'M')(), '과목ID': subjectId }, values)]);
  });

  const confirm = change(function (args, subjectId) {
    const ids = args.ids || [];
    R.update('과목자료', rowsOf(subjectId).filter(function (m) { return ids.indexOf(m['자료ID']) >= 0; })
      .map(function (m) { return { i: m._i, values: { '교사확인': 'Y' } }; }));
  });

  const remove = change(function (args, subjectId) {
    const row = find(subjectId, args.id);
    if (R.list('수행기록').some(function (w) { return w['자료ID'] === row['자료ID']; })) {
      throw new Error('이 활동을 수행한 학생이 있어 삭제할 수 없습니다. 「활동·성취수준」에서 먼저 빼 주세요.');
    }
    R.remove('과목자료', [row]);
  });

  /* works: { 학생ID: [자료ID] }, levels: { 학생ID: 성취수준 } */
  const saveStudents = change(function (args, subjectId) {
    const enrolled = R.list('수강').filter(function (e) { return e['과목ID'] === subjectId; });
    const usable = confirmed(subjectId).filter(function (m) { return m.type !== '성취기준'; }).map(function (m) { return m.id; });
    const wantedLevels = args.levels || {};
    const wantedWorks = args.works || {};
    R.update('수강', enrolled.filter(function (e) {
      const v = wantedLevels[e['학생ID']];
      if (v !== undefined && LEVELS.indexOf(v) < 0) throw new Error('성취수준을 확인해 주세요.');
      return v !== undefined && v !== e['성취수준'];
    }).map(function (e) { return { i: e._i, values: { '성취수준': wantedLevels[e['학생ID']] } }; }));
    const nextId = R.idMaker('수행기록', '기록ID', 'W');
    const old = R.list('수행기록').filter(function (w) { return w['과목ID'] === subjectId; });
    const added = [];
    const dropped = [];
    enrolled.forEach(function (e) {
      const id = e['학생ID'];
      const wanted = wantedWorks[id];
      if (!Array.isArray(wanted)) return;
      const mine = old.filter(function (w) { return w['학생ID'] === id; });
      mine.forEach(function (w) { if (wanted.indexOf(w['자료ID']) < 0) dropped.push(w); });
      wanted.forEach(function (m, i) {
        if (usable.indexOf(m) < 0) throw new Error('확인하지 않은 활동이 있습니다. 화면을 새로 고쳐 주세요.');
        if (wanted.indexOf(m) !== i || mine.some(function (w) { return w['자료ID'] === m; })) return;
        added.push({ '기록ID': nextId(), '과목ID': subjectId, '학생ID': id, '자료ID': m });
      });
    });
    R.remove('수행기록', dropped);
    R.insert('수행기록', added);
  });

  /* 클로드의 답을 확인 전 상태로 넣는다. withLock 안에서 부른다. */
  function addAnswer(subjectId, results, isCandidate) {
    const old = rowsOf(subjectId);
    const nextId = R.idMaker('과목자료', '자료ID', 'M');
    const seen = {};
    old.forEach(function (m) { seen[(m['종류'] === CANDIDATE) + m['내용']] = true; });
    const rows = [];
    results.slice(0, 150).forEach(function (r) {
      const text = clean(r && r.text);
      const type = isCandidate ? CANDIDATE : r && r.type;
      if (!text || text.length > 500 || (!isCandidate && TYPES.indexOf(type) < 0) || seen[isCandidate + text]) return;
      seen[isCandidate + text] = true;
      rows.push({ '자료ID': nextId(), '과목ID': subjectId, '종류': type, '코드': isCandidate ? '' : clean(r.code).slice(0, 40), '내용': text });
    });
    R.insert('과목자료', rows);
    return { saved: rows.length, skipped: results.length - rows.length };
  }

  return {
    activityKey: activityKey, requireOpen: requireOpen, view: view, save: save, confirm: confirm, remove: remove, saveStudents: saveStudents,
    confirmed: confirmed, candidates: candidates, works: works, levels: levels, addAnswer: addAnswer
  };
})();
