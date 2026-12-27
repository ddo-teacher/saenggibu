/* 자율활동 메뉴: 활동 등록과 참여 학생, 기록지 입력과 확인. 스캔은 scan.js, 요청과 검토는 packages.js와 write.js를 쓴다. */
const Act = { tab: 'list', range: '1년', activityId: '', editing: null, candidates: null };

function activitiesPage(root) {
  const tabs = [['list', '1. 활동 등록'], ['sheets', '2. 기록지 입력'], ['scan', '3. 종이 스캔'], ['pack', '4. 클로드 요청'], ['write', '5. 문안 검토']];
  root.appendChild(UI.box('chips', tabs.map(function (t) {
    const b = UI.button(t[1], function () {
      if (!UI.leave()) return;
      Act.tab = t[0];
      UI.show('activity');
    }, 'tab');
    b.setAttribute('aria-pressed', String(Act.tab === t[0]));
    return b;
  })));
  if (!homeroomStudents().length) {
    root.appendChild(UI.el('p', '담임반 학생이 없습니다. 「학생 명단」에서 담임반 학생으로 등록해 주세요.'));
    return;
  }
  if (Act.tab === 'pack' || Act.tab === 'write') {
    const range = UI.select([['1년', '1년 전체'], ['1', '1학기만'], ['2', '2학기만']], Act.range);
    range.addEventListener('change', function () {
      if (!UI.leave()) { range.value = Act.range; return; }
      Act.range = range.value;
      UI.show('activity');
    });
    root.append(UI.box('row', [UI.field('작성 범위', range)]),
      UI.el('p', '한도는 학년 단위입니다. 학기만 쓰면 다른 학기 문안의 분량을 빼고 계산합니다. 1년 전체로 쓴 글과 학기별로 쓴 글은 따로 저장되니 한 가지로 정해 쓰세요.', 'muted'),
      Act.tab === 'pack' ? packagePanel('자율활동', '', Act.range) : writePanel('자율활동', '', Act.range));
    return;
  }
  root.appendChild(ownDataPage(function () { return UI.call('getActivities', UI.term()); }, function (data, run, redraw) {
    if (Act.tab === 'list') return activityList(data, run, redraw);
    const all = data.activities;
    if (!all.length) return [UI.el('p', '「1. 활동 등록」에서 활동을 먼저 등록해 주세요.')];
    if (!all.some(function (a) { return a.id === Act.activityId; })) Act.activityId = all[0].id;
    const pick = UI.select(all.map(function (a) { return [a.id, a.date + ' ' + a.topic]; }), Act.activityId);
    pick.addEventListener('change', function () {
      if (!UI.leave()) { pick.value = Act.activityId; return; }
      Act.activityId = pick.value;
      redraw();
    });
    const now = all.find(function (a) { return a.id === Act.activityId; });
    return [UI.box('row', [UI.field('활동', pick)]), Act.tab === 'sheets' ? sheetPanel(now, run) : scanPanel(now, redraw)];
  }));
}

function homeroomStudents() {
  return UI.data.students.filter(function (s) { return s.homeroom && s.status !== '전출'; });
}

function joinedStudents(activity) {
  return homeroomStudents().filter(function (s) { return activity.records[s.id] && activity.records[s.id].joined; });
}

/* ---------- 1. 활동 등록 ---------- */

function activityList(data, run, redraw) {
  const parts = [];
  if (!Act.editing) parts.push(activityForm(null, run, redraw));
  const students = homeroomStudents();
  parts.push(UI.panel('등록한 활동 ' + data.activities.length + '개', data.activities.map(function (a) {
    if (Act.editing === a.id) return activityForm(a, run, redraw);
    const joined = joinedStudents(a);
    const absent = students.filter(function (s) { return a.records[s.id] && !a.records[s.id].joined; });
    const unknown = students.filter(function (s) { return !a.records[s.id]; });
    const sheets = joined.filter(function (s) { return a.records[s.id].text; }).length;
    const parts = [
      UI.el('strong', a.date + ' ' + a.topic),
      UI.el('p', [a.semester + '학기', a.form, '참여 ' + joined.length + '명', '기록지 ' + sheets + '명'].filter(Boolean).join(' · '), 'muted')
    ];
    if (a.goal) parts.push(UI.el('p', '학습목표: ' + a.goal));
    if (absent.length) parts.push(UI.el('p', '불참: ' + absent.map(function (s) { return s.name; }).join(', '), 'muted'));
    if (unknown.length) parts.push(UI.el('p', '참여 여부를 정하지 않은 학생: ' + unknown.map(function (s) { return s.name; }).join(', ') + ' (정할 때까지 문안에서 빠집니다)', 'bad'));
    parts.push(UI.box('row', [
      UI.button('고치기·참여 학생', function () { Act.editing = a.id; redraw(); }),
      UI.button('삭제', function (b) {
        if (confirm('"' + a.topic + '" 활동을 삭제할까요?' + (sheets ? '\n기록지 ' + sheets + '명분도 함께 삭제됩니다.' : ''))) run(b, 'removeActivity', { ...UI.term(), id: a.id }, '활동을 삭제했습니다.');
      })
    ]));
    return UI.box('item', parts);
  })), dateFormatPanel(data, run), activityCandidates(data, run, redraw));
  return parts;
}

function activityForm(old, run, redraw) {
  const a = old || { date: '', topic: '', goal: '', form: '', semester: UI.state.semester, records: {} };
  const date = UI.input(a.date, { type: 'date' });
  const semester = UI.select([['1', '1학기'], ['2', '2학기']], a.semester);
  const topic = UI.input(a.topic, { maxLength: 200 });
  const goal = UI.input(a.goal, { maxLength: 500 });
  const form = UI.input(a.form, { maxLength: 40, placeholder: '예: 시청각 교육' });
  const students = homeroomStudents();
  const boxes = students.map(function (s) {
    const r = a.records[s.id];
    return UI.check(s.number + ' ' + s.name, r ? r.joined : true);
  });
  const buttons = [UI.button(old ? '고친 내용 저장' : '활동 등록', async function (b) {
    const joined = {};
    students.forEach(function (s, i) { joined[s.id] = boxes[i].box.checked; });
    const editing = Act.editing;
    Act.editing = null;
    if (!await run(b, 'saveActivity', Object.assign(UI.term(), {
      id: old ? old.id : '', date: date.value, activitySemester: semester.value, topic: topic.value, goal: goal.value, form: form.value, joined: joined
    }), '활동을 저장했습니다.')) Act.editing = editing;
  }, 'action')];
  if (old) buttons.push(UI.button('취소', function () { Act.editing = null; redraw(); }));
  const parts = [
    UI.box('row', [UI.field('날짜', date), UI.field('학기', semester), UI.field('활동 형태(선택)', form)]),
    UI.box('entry', [UI.field('주제', topic)]), UI.box('entry', [UI.field('학습목표', goal)]),
    UI.el('h3', '참여한 학생'), UI.el('p', '결석 등으로 참여하지 않은 학생은 체크를 풀어 주세요. 그 학생의 문안에서 이 활동이 빠집니다.', 'muted'),
    UI.box('people', boxes), UI.box('row', buttons)
  ];
  return old ? UI.box('item', parts) : UI.panel('활동 등록', parts);
}

function dateFormatPanel(data, run) {
  const auto = data.detected ? '내 예시에서 찾은 형식(' + data.detected + ')' : '자동(예시에 날짜가 없어 YYYY.MM.DD.)';
  const format = UI.select([['', auto]].concat(data.formats), data.format);
  return UI.panel('날짜 형식', [
    UI.el('p', '문안의 날짜는 클로드가 아니라 앱이 활동 날짜로 넣습니다. 지금은 5월 4일이 "' + data.sample + '"로 들어갑니다. 정해진 표기 방식이 있는지는 기재요령 확인이 필요합니다.', 'muted'),
    UI.box('row', [UI.field('형식', format), UI.button('형식 저장', function (b) {
      run(b, 'setDateFormat', Object.assign(UI.term(), { format: format.value }), '날짜 형식을 저장했습니다. 이미 가져온 문안의 날짜는 바뀌지 않습니다.');
    })])
  ]);
}

/* 기록지가 없는 학생의 느낀 점은 후보를 교사가 확인한 뒤에만 쓴다. */
function activityCandidates(data, run, redraw) {
  if (!Act.candidates) Act.candidates = newAsk();
  const args = Object.assign(UI.term(), { area: '자율활동', range: '1년' });
  const parts = [UI.el('p', '기록지가 없는 학생은 참여한 교육 내용만 씁니다. 느낀 점이나 다짐을 넣고 싶으면 후보를 만들고, 「문안 검토」에서 실제로 해당하는 것만 골라 주세요.', 'muted')];
  data.candidates.forEach(function (m) {
    parts.push(UI.box('item', [UI.el('p', m.text), UI.button('삭제', async function (b) {
      b.disabled = true;
      try {
        await UI.call('removeMaterial', Object.assign(UI.term(), { subjectId: '자율활동:' + UI.state.year, id: m.id }));
        UI.say('삭제했습니다.');
        UI.show('activity');
      } catch (e) {
        UI.say(e.message, true);
        b.disabled = false;
      }
    })]));
  });
  return UI.panel('기록지가 없는 학생용 후보 ' + data.candidates.length + '개', parts.concat(askClaude('candidates', Act.candidates, '후보 요청 보기', redraw, args)));
}

/* ---------- 2. 기록지 입력과 확인 ---------- */

function sheetPanel(activity, run) {
  const students = joinedStudents(activity);
  if (!students.length) return UI.el('p', '참여한 학생이 없습니다. 「1. 활동 등록」에서 참여 학생을 확인해 주세요.');
  const rows = students.map(function (s) {
    const r = activity.records[s.id];
    const text = UI.el('textarea');
    text.rows = 3;
    text.maxLength = 3000;
    text.value = r.text;
    text.setAttribute('aria-label', s.name + ' 기록지 내용');
    const waiting = !!r.text && !r.confirmed;
    const ok = waiting ? UI.check('원본과 비교해 확인했습니다', false) : null;
    text.addEventListener('input', function () { UI.dirty = true; });
    if (ok) ok.box.addEventListener('change', function () { UI.dirty = true; });
    const page = scanPageOf(activity.id, s.id);
    const parts = [UI.el('strong', s.number + ' ' + s.name + ' · ' + (waiting ? '확인 전' : r.text ? '저장됨' : '없음'), waiting ? 'bad' : '')];
    if (waiting && r.text.indexOf('[?]') >= 0) parts.push(UI.el('p', '읽지 못한 글자가 [?]로 표시되어 있습니다. 원본을 보고 고쳐 주세요. 알 수 없으면 그 부분을 지우세요.', 'bad'));
    parts.push(page ? UI.box('compare', [scanCrop(page, 'content', 900), text]) : text);
    if (waiting && !page) parts.push(UI.el('p', '스캔 원본은 저장하지 않으므로 여기에 없습니다. 종이 기록지와 비교해 주세요.', 'muted'));
    if (ok) parts.push(ok);
    return { student: s, record: r, text: text, ok: ok, node: UI.box('item', parts) };
  });
  const save = function () {
    return UI.button('기록지 저장', async function (b) {
      const sheets = rows.filter(function (r) { return r.text.value !== r.record.text || (r.ok && r.ok.box.checked); }).map(function (r) {
        return { studentId: r.student.id, text: r.text.value, confirmed: r.ok ? r.ok.box.checked : true };
      });
      if (!sheets.length) { UI.say('바뀐 내용이 없습니다.'); return; }
      UI.dirty = false;
      const ok = await run(b, 'saveSheets', Object.assign(UI.term(), { activityId: activity.id, sheets: sheets }), '기록지 ' + sheets.length + '명분을 저장했습니다. [?]가 남은 글은 「확인 전」으로 둡니다.');
      if (!ok) UI.dirty = true;
    }, 'action');
  };
  return UI.box('', [sheetPaste(rows), UI.panel('기록지 ' + students.length + '명', [
    UI.el('p', '학생이 쓴 내용을 적습니다. 문안에는 그대로 옮기지 않고 교사 시점으로 정리합니다. 이름은 클로드에 보내기 전에 가립니다.', 'muted'), save()
  ].concat(rows.map(function (r) { return r.node; }), [save()]))]);
}

/* 엑셀에서 복사한 표를 칸으로 나눈다. 따옴표로 묶인 칸 안의 줄바꿈은 그대로 둔다. */
function splitTable(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const src = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === '\t' || c === '\n') {
      rows[rows.length - 1].push(cell.trim());
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell.trim());
  return rows.filter(function (r) { return r.some(Boolean); });
}

function sheetPaste(rows) {
  const text = UI.el('textarea');
  text.rows = 3;
  return UI.panel('표에서 채우기(선택)', [
    UI.field('번호나 이름, 내용이 있는 표를 엑셀에서 복사해 붙여넣으세요', text),
    UI.button('빈칸에 채우기', function () {
      let filled = 0;
      let kept = 0;
      let missed = 0;
      splitTable(text.value).forEach(function (cells) {
        const content = cells.reduce(function (a, b) { return b.length > a.length ? b : a; }, '');
        const rest = cells.filter(function (c) { return c !== content; });
        const named = rows.filter(function (r) { return rest.indexOf(r.student.name) >= 0; });
        const numbered = rows.filter(function (r) { return rest.some(function (c) { return c.replace(/번$/, '') === String(r.student.number); }); });
        const both = named.filter(function (r) { return numbered.indexOf(r) >= 0; });
        const found = both.length ? both : named.length ? named : numbered;
        if (found.length !== 1 || !content) { missed += 1; return; }
        if (found[0].text.value.trim()) { kept += 1; return; }
        found[0].text.value = content;
        filled += 1;
      });
      if (filled) UI.dirty = true;
      UI.say(filled + '명을 채웠습니다.' + (kept ? ' 이미 글이 있는 ' + kept + '명은 그대로 두었습니다.' : '') + (missed ? ' 학생을 찾지 못한 줄 ' + missed + '개.' : '') + (filled ? ' 확인한 뒤 「기록지 저장」을 누르세요.' : ''), !filled);
    })
  ]);
}
