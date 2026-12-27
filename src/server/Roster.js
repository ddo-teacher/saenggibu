/* 학생 명단(PRD 4.2). 학생ID는 바뀌지 않고, 학년·반·번호는 학년도별 학적에 둔다. */
App.Roster = (function () {
  const STATUS = ['재학', '전출', '기타'];
  const R = App.Repo;

  function byId() {
    const out = {};
    R.list('학생').forEach(function (s) { out[s['학생ID']] = s; });
    return out;
  }

  function students(year) {
    const people = byId();
    return R.list('학적').filter(function (e) {
      return e['학년도'] === year && people[e['학생ID']];
    }).map(function (e) {
      const s = people[e['학생ID']];
      return {
        id: s['학생ID'], name: s['이름'], status: s['상태'],
        grade: e['학년'], klass: e['반'], number: e['번호'], homeroom: e['담임반여부'] === 'Y'
      };
    }).sort(function (a, b) {
      return a.grade - b.grade || a.klass - b.klass || a.number - b.number;
    });
  }

  /* ---------- 붙여넣은 표 읽기 ---------- */

  function digits(value) {
    const m = String(value || '').match(/\d+/);
    return m ? String(Number(m[0])) : '';
  }

  function cleanName(value) {
    const name = String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ');
    return /^[가-힣 ]+$/.test(name) ? name.replace(/ /g, '') : name;
  }

  function parse(text, defaults) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); })
      .map(function (l) {
        return (l.indexOf('\t') >= 0 ? l.split('\t') : l.trim().split(/\s*,\s*|\s+/)).map(function (c) { return c.trim(); });
      });
    const tight = function (c) { return c.replace(/\s/g, ''); };
    const isName = function (c) { return /^(이름|성명|학생명|학생이름)$/.test(tight(c)); };
    const head = lines.slice(0, 10).findIndex(function (cells) { return cells.some(isName); });
    let col = null;
    if (head >= 0) {
      const find = function (rule) { return lines[head].findIndex(function (c) { return rule.test(tight(c)); }); };
      col = { grade: find(/^학년$/), klass: find(/^(반|학급)$/), number: find(/^(번호|번)$/), code: find(/^학번$/) };
      col.name = lines[head].findIndex(isName);
    }
    return lines.slice(head + 1).map(function (cells) {
      let c = col;
      if (!c) {
        if (cells.length >= 4) c = { grade: 0, klass: 1, number: 2, name: 3 };
        else if (cells.length === 3) c = { klass: 0, number: 1, name: 2 };
        else if (/^\d{4,5}$/.test(cells[0])) c = { code: 0, name: 1 };
        else c = { number: 0, name: 1 };
      }
      const pick = function (i) { return i === undefined || i < 0 ? '' : cells[i] || ''; };
      const code = pick(c.code).match(/^(\d)(\d{1,2})(\d{2})$/) || [];
      return {
        grade: digits(pick(c.grade)) || digits(code[1]) || digits(defaults.grade),
        klass: digits(pick(c.klass)) || digits(code[2]) || digits(defaults.klass),
        number: digits(pick(c.number)) || digits(code[3]),
        name: cleanName(pick(c.name))
      };
    }).filter(function (r) { return r.name || r.number; });
  }

  /* ---------- 이미 있는 학생과 비교 ---------- */

  function position(r) {
    return [r.grade, r.klass, r.number].join('-');
  }

  function problemOf(r) {
    if (!r.name) return '이름이 없습니다.';
    if (r.name.length > 40 || /\d/.test(r.name)) return '이름 칸을 확인해 주세요.';
    if (!r.grade) return '학년이 없습니다.';
    if (!r.klass) return '반이 없습니다.';
    if (!r.number) return '번호가 없습니다.';
    return '';
  }

  /* same: 이미 등록됨 / new: 새 학생 / ask: 같은 이름이 있어 교사가 골라야 함 / error */
  function classify(year, rows) {
    const people = byId();
    const enrolled = R.list('학적').filter(function (e) { return people[e['학생ID']]; });
    const seen = {};
    const out = rows.map(function (r) {
      const row = { grade: r.grade, klass: r.klass, number: r.number, name: r.name, kind: 'new' };
      const pos = position(r);
      row.problem = problemOf(r) || (seen[pos] ? '붙여넣은 표에 같은 번호가 두 번 있습니다.' : '');
      seen[pos] = true;
      if (row.problem) { row.kind = 'error'; return row; }
      const here = enrolled.find(function (e) {
        return e['학년도'] === year && [e['학년'], e['반'], e['번호']].join('-') === pos &&
          people[e['학생ID']]['이름'] === r.name;
      });
      if (here) { row.kind = 'same'; row.id = here['학생ID']; }
      return row;
    });
    const used = out.map(function (r) { return r.id; });
    out.forEach(function (row) {
      if (row.kind !== 'new') return;
      row.candidates = Object.keys(people).filter(function (id) {
        return people[id]['이름'] === row.name && used.indexOf(id) < 0;
      }).map(function (id) {
        const last = enrolled.filter(function (e) { return e['학생ID'] === id; })
          .sort(function (a, b) { return b['학년도'] - a['학년도']; })[0];
        return {
          id: id,
          label: last ? last['학년도'] + '학년도 ' + last['학년'] + '학년 ' + last['반'] + '반 ' + last['번호'] + '번' : '학적 없음'
        };
      });
      if (row.candidates.length) row.kind = 'ask';
    });
    return out;
  }

  function preview(args) {
    const rows = parse(args.text, args);
    if (!rows.length) throw new Error('읽을 수 있는 학생이 없습니다. 번호와 이름이 있는 표를 붙여넣어 주세요.');
    if (rows.length > 500) throw new Error('한 번에 500명까지 넣을 수 있습니다.');
    return classify(String(args.year), rows);
  }

  /* 저장한 뒤 같은 자리에 두 학생이 있게 되면 막는다. 전출 학생의 번호는 다시 쓸 수 있다. */
  function checkPositions(list) {
    const seen = {};
    list.forEach(function (s) {
      if (s.status === '전출') return;
      const pos = position(s);
      if (seen[pos]) {
        throw new Error(s.grade + '학년 ' + s.klass + '반 ' + s.number + '번에 ' + seen[pos] + ', ' + s.name +
          ' 두 학생이 있게 됩니다. 번호를 확인하거나 전출한 학생의 상태를 먼저 바꿔 주세요.');
      }
      seen[pos] = s.name;
    });
  }

  function save(args) {
    const year = String(args.year);
    if (App.years().indexOf(year) < 0) throw new Error('등록되지 않은 학년도입니다.');
    return R.withLock(function () {
      const input = (args.rows || []).map(function (r) {
        return { grade: digits(r.grade), klass: digits(r.klass), number: digits(r.number), name: cleanName(r.name) };
      });
      const rows = classify(year, input);
      const nextId = R.idMaker('학생', '학생ID', 'ST');
      const linked = {};
      const newPeople = [];
      rows.forEach(function (row, i) {
        if (row.kind === 'error') throw new Error((i + 1) + '번째 줄: ' + row.problem);
        if (row.kind === 'ask') {
          const choice = args.rows[i].choice;
          if (choice !== 'new' && !row.candidates.some(function (c) { return c.id === choice; })) {
            throw new Error(row.name + ' 학생이 이미 있는 학생인지 새 학생인지 골라 주세요.');
          }
          if (choice !== 'new') row.id = choice;
        }
        if (!row.id) {
          row.id = nextId();
          newPeople.push({ '학생ID': row.id, '이름': row.name, '상태': '재학' });
        }
        if (linked[row.id]) throw new Error(row.name + ' 학생 한 명에게 두 줄이 연결되었습니다.');
        linked[row.id] = row;
      });

      const now = students(year);
      const kept = now.filter(function (s) { return !linked[s.id]; });
      checkPositions(kept.concat(rows.map(function (r) {
        const old = now.find(function (s) { return s.id === r.id; });
        return { grade: r.grade, klass: r.klass, number: r.number, name: r.name, status: old ? old.status : '재학' };
      })));

      const changes = [];
      const added = [];
      const enrolled = R.list('학적').filter(function (e) { return e['학년도'] === year; });
      rows.forEach(function (row) {
        const values = { '학년': row.grade, '반': row.klass, '번호': row.number };
        if (args.homeroom) values['담임반여부'] = 'Y';
        const old = enrolled.find(function (e) { return e['학생ID'] === row.id; });
        if (!old) added.push(Object.assign({ '학년도': year, '학생ID': row.id }, values));
        else if (Object.keys(values).some(function (k) { return old[k] !== values[k]; })) changes.push({ i: old._i, values: values });
      });
      if (args.subjectId) App.Subjects.requireOpen(args.subjectId, year);
      R.insert('학생', newPeople);
      R.update('학적', changes);
      R.insert('학적', added);
      if (args.subjectId) App.Subjects.addStudents(args.subjectId, rows.map(function (r) { return r.id; }));
      return { added: newPeople.length, total: rows.length };
    });
  }

  function find(year, id) {
    const person = R.list('학생').find(function (s) { return s['학생ID'] === id; });
    const place = R.list('학적').find(function (e) { return e['학년도'] === year && e['학생ID'] === id; });
    if (!person || !place) throw new Error('학생을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
    return { person: person, place: place };
  }

  function edit(args) {
    const year = String(args.year);
    return R.withLock(function () {
      const found = find(year, args.id);
      const next = {
        name: cleanName(args.name), grade: digits(args.grade), klass: digits(args.klass),
        number: digits(args.number), status: args.status
      };
      const problem = problemOf(next);
      if (problem) throw new Error(problem);
      if (STATUS.indexOf(next.status) < 0) throw new Error('상태를 골라 주세요.');
      checkPositions(students(year).filter(function (s) { return s.id !== args.id; }).concat([next]));
      R.update('학생', [{ i: found.person._i, values: { '이름': next.name, '상태': next.status } }]);
      R.update('학적', [{ i: found.place._i, values: {
        '학년': next.grade, '반': next.klass, '번호': next.number, '담임반여부': args.homeroom ? 'Y' : ''
      } }]);
    });
  }

  /* 이 학년도의 명단에서만 뺀다. 관찰 기록이 있으면 막고 상태 변경을 안내한다. */
  function remove(args) {
    const year = String(args.year);
    return R.withLock(function () {
      const found = find(year, args.id);
      const has = R.list('관찰').some(function (o) { return o['학생ID'] === args.id && o['학년도'] === year; });
      if (has) throw new Error('관찰 기록이 있는 학생은 삭제할 수 없습니다. 상태를 「전출」로 바꿔 주세요.');
      if (R.list('활동기록').some(function (r) { return r['학생ID'] === args.id && r['기록지내용']; })) {
        throw new Error('활동 기록지가 있는 학생은 삭제할 수 없습니다. 상태를 「전출」로 바꿔 주세요.');
      }
      const subjects = App.Subjects.list(year).map(function (s) { return s.id; });
      R.remove('수강', R.list('수강').filter(function (e) {
        return e['학생ID'] === args.id && subjects.indexOf(e['과목ID']) >= 0;
      }));
      R.remove('학적', [found.place]);
      const elsewhere = R.list('학적').some(function (e) { return e['학생ID'] === args.id; });
      if (!elsewhere) R.remove('학생', [found.person]);
    });
  }

  return { students: students, preview: preview, save: save, edit: edit, remove: remove, statuses: STATUS };
})();
