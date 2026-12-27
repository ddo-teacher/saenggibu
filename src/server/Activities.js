/* 자율활동의 활동 등록, 참여 여부, 기록지(PRD 5.2). 스캔 원본은 받지 않고 글만 저장한다. */
App.Activities = (function () {
  const R = App.Repo;
  const MAX_SHEET = 3000;
  /* 예시에서 찾을 때 앞의 것부터 맞춰 본다. */
  const FORMATS = ['(YYYY.MM.DD.)', '(YYYY. M. D.)', 'YYYY.MM.DD.', 'YYYY. M. D.', 'YYYY-MM-DD', 'YYYY년 M월 D일', '(M월 D일)', 'M월 D일', '(M.D.)'];
  const DEFAULT_FORMAT = 'YYYY.MM.DD.';
  const FORMAT_KEY = '날짜형식';

  function clean(value) {
    return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  }

  /* ---------- 날짜 ---------- */

  function write(date, format) {
    const p = date.split('-');
    const values = { YYYY: p[0], MM: p[1], DD: p[2], M: String(Number(p[1])), D: String(Number(p[2])) };
    return format.replace(/YYYY|MM|DD|M|D/g, function (k) { return values[k]; });
  }

  /* 문체 예시에 가장 많이 나온 날짜 형식 */
  function detect() {
    const rules = FORMATS.map(function (f) {
      const body = f.replace(/[.()]/g, '\\$&').replace(/YYYY|MM|DD|M|D/g, function (k) {
        return k === 'YYYY' ? '\\d{4}' : k.length === 2 ? '\\d{2}' : '\\d{1,2}';
      });
      return new RegExp('(?<!\\d)' + body);
    });
    const seen = {};
    App.Style.textsOf('자율활동', '').forEach(function (t) {
      const at = rules.findIndex(function (r) { return r.test(t); });
      if (at >= 0) seen[FORMATS[at]] = (seen[FORMATS[at]] || 0) + 1;
    });
    return Object.keys(seen).sort(function (a, b) { return seen[b] - seen[a]; })[0] || '';
  }

  function format() {
    const chosen = R.readSettings()[FORMAT_KEY] || '';
    return FORMATS.indexOf(chosen) >= 0 ? chosen : detect() || DEFAULT_FORMAT;
  }

  /* ---------- 읽기 ---------- */

  function list(year) {
    return R.list('활동').filter(function (a) { return a['학년도'] === year; }).map(function (a) {
      return { id: a['활동ID'], semester: a['학기'], date: a['날짜'], topic: a['주제'], goal: a['학습목표'], form: a['형태'], _i: a._i };
    }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  function records(activities) {
    const ids = activities.map(function (a) { return a.id; });
    return R.list('활동기록').filter(function (r) { return ids.indexOf(r['활동ID']) >= 0; });
  }

  /* 범위(1, 2, 1년) 안에서 참여한 활동과 확인한 기록지만 학생별 근거로 돌려준다. */
  function evidence(year, range) {
    const activities = list(year).filter(function (a) { return range === '1년' || a.semester === range; });
    const byId = {};
    activities.forEach(function (a) { byId[a.id] = a; });
    const rows = records(activities).filter(function (r) { return r['참여여부'] === 'Y'; });
    const out = {};
    activities.forEach(function (a) {
      rows.filter(function (r) { return r['활동ID'] === a.id; }).forEach(function (r) {
        const mine = out[r['학생ID']] || (out[r['학생ID']] = []);
        const base = { tone: '', observed: true, date: a.date, semester: a.semester, act: a.id, topic: a.topic + ' ' + a.goal };
        mine.push(Object.assign({}, base, {
          id: a.id, source: '활동',
          text: '주제: ' + a.topic + (a.goal ? ' / 학습목표: ' + a.goal : '') + (a.form ? ' / 형태: ' + a.form : '')
        }));
        if (r['기록지내용'] && r['확인일시']) mine.push(Object.assign({}, base, { id: a.id + 'S', source: '기록지', text: r['기록지내용'] }));
      });
    });
    return out;
  }

  /* 학생마다 아직 확인하지 않은 기록지와 참여 여부를 정하지 않은 활동의 수 */
  function pending(year, range, studentIds) {
    const activities = list(year).filter(function (a) { return range === '1년' || a.semester === range; });
    const out = {};
    studentIds.forEach(function (id) { out[id] = { sheets: 0, unknown: activities.length }; });
    records(activities).forEach(function (r) {
      const p = out[r['학생ID']];
      if (!p) return;
      if (r['참여여부']) p.unknown -= 1;
      if (r['참여여부'] === 'Y' && r['기록지내용'] && !r['확인일시']) p.sheets += 1;
    });
    return out;
  }

  function view(args) {
    const year = String(args.year);
    const activities = list(year);
    const rows = records(activities);
    return {
      formats: FORMATS, format: R.readSettings()[FORMAT_KEY] || '', detected: detect(), sample: write(year + '-05-04', format()),
      candidates: App.Materials.candidates(App.Materials.activityKey(year)),
      activities: activities.map(function (a) {
        const mine = {};
        rows.filter(function (r) { return r['활동ID'] === a.id; }).forEach(function (r) {
          mine[r['학생ID']] = { joined: r['참여여부'] === 'Y', how: r['입력방식'], text: r['기록지내용'], confirmed: !!r['확인일시'] };
        });
        return { id: a.id, semester: a.semester, date: a.date, topic: a.topic, goal: a.goal, form: a.form, records: mine };
      })
    };
  }

  /* ---------- 저장 ---------- */

  function change(work) {
    return function (args) {
      const year = String(args.year);
      App.requireTerm(year, String(args.semester));
      const result = R.withLock(function () { return work(args, year); });
      return Object.assign(view(args), { result: result || null });
    };
  }

  function find(year, id) {
    const found = list(year).find(function (a) { return a.id === id; });
    if (!found) throw new Error('활동을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
    return found;
  }

  function homeroom(year) {
    return App.Roster.students(year).filter(function (s) { return s.homeroom && s.status !== '전출'; });
  }

  /* 학년도는 3월부터 다음 해 2월까지다. */
  function requireDate(date, year) {
    if (!App.Observations.realDate(date)) throw new Error('날짜를 확인해 주세요.');
    if (date < year + '-03-01' || date > (Number(year) + 1) + '-02-29') throw new Error(year + '학년도(3월~다음 해 2월)의 날짜가 아닙니다.');
  }

  /* joined: { 학생ID: true | false }. 불참으로 바꿔도 적어 둔 기록지는 지우지 않고 쓰지만 않는다. */
  const save = change(function (args, year) {
    const topic = clean(args.topic);
    const goal = clean(args.goal);
    const date = String(args.date || '');
    const semester = String(args.activitySemester);
    if (!topic || topic.length > 200) throw new Error('활동 주제를 1~200자로 적어 주세요.');
    if (goal.length > 500) throw new Error('학습목표는 500자까지 쓸 수 있습니다.');
    requireDate(date, year);
    if (['1', '2'].indexOf(semester) < 0) throw new Error('학기를 골라 주세요.');
    const values = { '학기': semester, '날짜': date, '주제': topic, '학습목표': goal, '형태': clean(args.form).slice(0, 40) };
    let id = args.id;
    if (id) R.update('활동', [{ i: find(year, id)._i, values: values }]);
    else {
      id = R.idMaker('활동', '활동ID', 'A')();
      R.insert('활동', [Object.assign({ '활동ID': id, '학년도': year }, values)]);
    }
    const joined = args.joined || {};
    const old = R.list('활동기록').filter(function (r) { return r['활동ID'] === id; });
    const added = [];
    const changed = [];
    homeroom(year).forEach(function (s) {
      if (typeof joined[s.id] !== 'boolean') return;
      const value = joined[s.id] ? 'Y' : 'N';
      const row = old.find(function (r) { return r['학생ID'] === s.id; });
      if (!row) added.push({ '활동ID': id, '학생ID': s.id, '참여여부': value });
      else if (row['참여여부'] !== value) changed.push({ i: row._i, values: { '참여여부': value } });
    });
    R.update('활동기록', changed);
    R.insert('활동기록', added);
    return id;
  });

  const remove = change(function (args, year) {
    const a = find(year, args.id);
    R.remove('활동기록', records([a]));
    R.remove('활동', [a]);
  });

  /* 참여한 학생의 기록지 줄만 돌려준다. */
  function rowsFor(activityId) {
    const out = {};
    R.list('활동기록').forEach(function (r) {
      if (r['활동ID'] === activityId && r['참여여부'] === 'Y') out[r['학생ID']] = r;
    });
    return out;
  }

  /*
   * 교사가 적거나 확인한 기록지. sheets: [{ studentId, text, confirmed }]
   * 읽지 못한 글자([?])가 남아 있으면 확인 완료로 바꾸지 않는다.
   */
  const saveSheets = change(function (args, year) {
    const rows = rowsFor(find(year, args.activityId).id);
    const sheets = Array.isArray(args.sheets) ? args.sheets : [];
    const time = R.now();
    let unclear = 0;
    R.update('활동기록', sheets.map(function (s) {
      const row = rows[s.studentId];
      if (!row) throw new Error('참여하지 않은 학생이 있습니다. 화면을 새로 고쳐 주세요.');
      const text = clean(s.text);
      if (text.length > MAX_SHEET) throw new Error('기록지 하나는 ' + MAX_SHEET + '자까지 넣을 수 있습니다.');
      const open = text.indexOf('[?]') >= 0;
      if (open) unclear += 1;
      return { i: row._i, values: {
        '기록지내용': text, '입력방식': text ? row['입력방식'] || '직접' : '', '확인일시': text && s.confirmed && !open ? time : ''
      } };
    }));
    return { saved: sheets.length, unclear: unclear };
  });

  /* 클로드가 옮겨 적은 글을 확인 전 상태로 넣는다. withLock 안에서 부른다. */
  function addTranscript(activityId, items) {
    const rows = rowsFor(activityId);
    const changes = [];
    const states = items.map(function (it) {
      const row = rows[it.studentId];
      const text = clean(it.text);
      if (!row) return '참여하지 않은 학생입니다.';
      if (row['기록지내용'] && row['확인일시']) return '이미 확인한 기록지가 있어 바꾸지 않았습니다.';
      if (text.length > MAX_SHEET) return '글이 너무 깁니다. 답을 확인해 주세요.';
      changes.push({ i: row._i, values: { '기록지내용': text, '입력방식': '종이', '확인일시': '' } });
      return '';
    });
    R.update('활동기록', changes);
    return states;
  }

  const setFormat = change(function (args) {
    const value = String(args.format || '');
    if (value && FORMATS.indexOf(value) < 0) throw new Error('날짜 형식을 골라 주세요.');
    const out = {};
    out[FORMAT_KEY] = value;
    R.saveSettings(out, false);
  });

  /* 문장 속 날짜 가운데 활동 날짜가 아닌 것. dates는 'YYYY-MM-DD' 목록이다. */
  function wrongDates(text, dates) {
    const out = [];
    const rule = /(?<!\d)(?:\d{4}\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})일?|(\d{1,2})월\s*(\d{1,2})일|\((\d{1,2})\.\s*(\d{1,2})\.\))/g;
    let m;
    while ((m = rule.exec(text))) {
      const month = Number(m[1] || m[3] || m[5]);
      const day = Number(m[2] || m[4] || m[6]);
      if (!dates.some(function (d) { return Number(d.slice(5, 7)) === month && Number(d.slice(8)) === day; })) out.push(m[0]);
    }
    return out;
  }

  return {
    view: view, save: save, remove: remove, saveSheets: saveSheets, setFormat: setFormat, addTranscript: addTranscript,
    list: list, find: find, rowsFor: rowsFor, evidence: evidence, pending: pending, format: format, write: write, wrongDates: wrongDates
  };
})();
