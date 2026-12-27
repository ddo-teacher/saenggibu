/* 관찰 기록과 자주 쓰는 키워드(PRD 4.3) */
App.Observations = (function () {
  const AREAS = ['세특', '자율활동', '행특'];
  const TONES = ['긍정', '보통', '부정'];
  const KINDS = ['태도', '지식·이해', '실습·기능', '협력', '문제 해결', '성장·변화', '기타'];
  const BEHAVIOR_KINDS = ['성격', '있었던 일', '교우관계', '학급 역할', '성장·변화', '기타'];
  const SOURCES = ['직접입력', '후보확인'];
  const KEYWORD = '키워드:';
  const R = App.Repo;

  function list(year, semester) {
    return R.list('관찰').filter(function (o) {
      return o['학년도'] === year && o['학기'] === semester;
    }).map(function (o) {
      return {
        id: o['관찰ID'], studentId: o['학생ID'], area: o['영역'], subjectId: o['과목ID'],
        date: o['날짜'], kind: o['분류'], text: o['내용'], tone: o['성향'], source: o['출처']
      };
    });
  }

  function cleanText(value) {
    return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  }

  /* 「성실함」처럼 성격만 나타내는 기록인지. 분류를 고르지 않았으면 두 어절까지를 그렇게 본다. */
  function isTrait(o) {
    if (o.kind === '성격') return true;
    return !o.kind && o.text.split(/[\s,]+/).filter(Boolean).length <= 2;
  }

  function realDate(text) {
    const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }

  /* 교사가 고칠 수 있는 네 칸을 확인해 시트 값으로 바꾼다. */
  function contentOf(o) {
    const text = cleanText(o.text);
    const date = String(o.date || '');
    const kind = String(o.kind || '');
    if (!text) throw new Error('내용이 비어 있습니다.');
    if (text.length > 1000) throw new Error('관찰 기록 하나는 1,000자까지 쓸 수 있습니다.');
    if (TONES.indexOf(o.tone) < 0) throw new Error('긍정·보통·부정 중에서 골라 주세요.');
    if (kind && KINDS.concat(BEHAVIOR_KINDS).indexOf(kind) < 0) throw new Error('분류를 확인해 주세요.');
    if (date && !realDate(date)) throw new Error('날짜를 확인해 주세요.');
    return { '날짜': date, '분류': kind, '내용': text, '성향': o.tone };
  }

  /*
   * 한 건에 문제가 있어도 나머지는 저장한다. ID는 화면에서 만들어 보내므로
   * 연결이 끊겨 같은 기록을 다시 보내도 두 번 저장되지 않는다.
   */
  function save(args) {
    const records = args.records || [];
    if (records.length > 200) throw new Error('한 번에 200건까지 저장할 수 있습니다.');
    return R.withLock(function () {
      const known = {};
      R.list('관찰', true).forEach(function (o) { known[o['관찰ID']] = true; });
      const enrolled = App.Subjects.enrollments();
      const cache = {};
      const inYear = function (year) {
        return cache[year] || (cache[year] = {
          students: App.Roster.students(year).map(function (s) { return s.id; }),
          subjects: App.Subjects.list(year)
        });
      };
      const rows = [];
      const saved = [];
      const failed = [];
      records.forEach(function (o) {
        try {
          if (!/^O[0-9a-z]{6,24}$/.test(o.id)) throw new Error('기록 번호가 올바르지 않습니다.');
          if (!known[o.id]) {
            const year = String(o.year);
            const semester = String(o.semester);
            App.requireTerm(year, semester);
            const term = inYear(year);
            const source = o.source || '직접입력';
            if (SOURCES.indexOf(source) < 0) throw new Error('출처를 확인해 주세요.');
            if (source === '후보확인' && /\([^()]*\?\)/.test(String(o.text))) throw new Error('"(?)" 빈칸을 채우거나 지워 주세요.');
            if (AREAS.indexOf(o.area) < 0) throw new Error('영역을 확인해 주세요.');
            if (term.students.indexOf(o.studentId) < 0) throw new Error('명단에 없는 학생입니다.');
            if (o.area === '세특') {
              const subject = term.subjects.find(function (s) { return s.id === o.subjectId; });
              if (!subject || subject.semester !== semester) throw new Error('이 학기의 과목이 아닙니다.');
              if ((enrolled[o.subjectId] || []).indexOf(o.studentId) < 0) throw new Error('이 과목을 듣는 학생이 아닙니다.');
            }
            rows.push(Object.assign({
              '관찰ID': o.id, '학년도': year, '학기': semester, '학생ID': o.studentId, '영역': o.area,
              '과목ID': o.area === '세특' ? o.subjectId : '', '출처': source
            }, contentOf(o)));
            known[o.id] = true;
          }
          saved.push(o.id);
        } catch (e) {
          failed.push({ id: o.id, error: e.message });
        }
      });
      R.insert('관찰', rows);
      return { saved: saved, failed: failed };
    });
  }

  function find(id) {
    const found = R.list('관찰').find(function (o) { return o['관찰ID'] === id; });
    if (!found) throw new Error('관찰 기록을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
    return found;
  }

  function edit(args) {
    const values = contentOf(args);
    return R.withLock(function () {
      R.update('관찰', [{ i: find(args.id)._i, values: values }]);
    });
  }

  function remove(args) {
    return R.withLock(function () { R.remove('관찰', [find(args.id)]); });
  }

  /* 대상(target)은 「세특:과목ID」, 「행특」, 「자율활동」 */
  function keywords() {
    const all = R.readSettings();
    const out = {};
    Object.keys(all).forEach(function (key) {
      if (key.indexOf(KEYWORD) === 0) out[key.slice(KEYWORD.length)] = all[key].split('\n').filter(Boolean);
    });
    return out;
  }

  function saveKeywords(args) {
    const target = String(args.target);
    if (!/^(세특:[A-Z]+\d+|행특|자율활동)$/.test(target)) throw new Error('키워드를 저장할 곳을 찾지 못했습니다.');
    const words = String(args.text || '').split('\n').map(cleanText).filter(function (w, i, all) {
      return w && all.indexOf(w) === i;
    });
    if (words.length > 60) throw new Error('키워드는 60개까지 넣을 수 있습니다.');
    if (words.some(function (w) { return w.length > 100; })) throw new Error('키워드 하나는 100자까지 쓸 수 있습니다.');
    const value = {};
    value[KEYWORD + target] = words.join('\n');
    return R.withLock(function () { R.saveSettings(value, false); });
  }

  return {
    areas: AREAS, tones: TONES, kinds: KINDS, behaviorKinds: BEHAVIOR_KINDS, isTrait: isTrait, realDate: realDate,
    list: list, save: save, edit: edit, remove: remove, keywords: keywords, saveKeywords: saveKeywords
  };
})();
