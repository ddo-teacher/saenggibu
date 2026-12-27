/* 세특 메뉴: 탭과 과목 고르기, 과목 등록과 수강 학생. 나머지 탭은 materials.js, packages.js, write.js에 있다. */
const Subjects = { editing: null, choosing: null, current: '', tab: 'list' };

function subjectsPage(root) {
  const tabs = [['list', '1. 과목'], ['materials', '2. 수업 자료'], ['works', '3. 활동·성취수준'], ['pack', '4. 클로드 요청'], ['write', '5. 문안 검토']];
  const subjects = UI.data.subjects;
  if (!subjects.some(function (s) { return s.id === Subjects.current; })) Subjects.current = subjects.length ? subjects[0].id : '';
  root.appendChild(UI.box('chips', tabs.map(function (t) {
    const b = UI.button(t[1], function () {
      if (!UI.leave()) return;
      Subjects.tab = t[0];
      UI.show('subject');
    }, 'tab');
    b.setAttribute('aria-pressed', String(Subjects.tab === t[0]));
    return b;
  })));
  if (Subjects.tab === 'list') { root.append(subjectForm(), subjectList()); return; }
  if (!subjects.length) { root.appendChild(UI.el('p', '「1. 과목」에서 과목을 먼저 등록해 주세요.')); return; }
  const subject = UI.select(subjects.map(function (s) { return [s.id, s.grade + '학년 ' + s.name]; }), Subjects.current);
  subject.addEventListener('change', function () {
    if (!UI.leave()) { subject.value = Subjects.current; return; }
    Subjects.current = subject.value;
    Object.assign(Lesson, { editing: null, plan: null, candidates: null });
    UI.show('subject');
  });
  root.appendChild(UI.box('row', [UI.field('과목', subject)]));
  const panels = { materials: materialsPanel, works: worksPanel, write: function () { return writePanel('세특', Subjects.current); }, pack: function () { return packagePanel('세특', Subjects.current); } };
  root.appendChild(panels[Subjects.tab]());
}

function subjectForm() {
  const old = UI.data.subjects.find(function (s) { return s.id === Subjects.editing; });
  const s = old || { name: '', grade: '', type: '', group: '' };
  const name = UI.input(s.name, { maxLength: 60 });
  const grade = UI.select([['', '선택'], ['1', '1학년'], ['2', '2학년'], ['3', '3학년']], s.grade);
  const type = UI.select([['', '선택']].concat(UI.data.options.types), s.type);
  const group = UI.input(s.group, { placeholder: '해당할 때만' });
  const buttons = [UI.button(old ? '고친 내용 저장' : '과목 등록', async function (b) {
    const ok = await UI.change(b, 'saveSubject', {
      id: old ? old.id : '', name: name.value, grade: grade.value, type: type.value, group: group.value
    }, '과목을 저장했습니다.');
    if (ok) { Subjects.editing = null; UI.show('subject'); }
  }, 'action')];
  if (old) buttons.push(UI.button('취소', function () { Subjects.editing = null; UI.show('subject'); }));
  return UI.panel(old ? '과목 고치기' : UI.state.year + '학년도 ' + UI.state.semester + '학기 과목 등록', [
    UI.box('row', [UI.field('과목명', name), UI.field('학년', grade), UI.field('유형', type), UI.field('합산 그룹', group)]),
    UI.el('p', '합산 그룹은 1·2학기를 합쳐 글자 수를 계산하는 과목에만 씁니다. 두 학기 과목에 같은 이름을 적으세요. 해당하는지 모르면 비워 두고 기재요령을 확인하세요.', 'muted'),
    UI.box('row', buttons)
  ]);
}

function subjectList() {
  const subjects = UI.data.subjects;
  if (!subjects.length) return UI.panel('등록된 과목', [UI.el('p', '이 학기에 등록된 과목이 없습니다.', 'muted')]);
  const parts = subjects.map(function (s) {
    const ids = UI.data.enrollments[s.id] || [];
    const count = UI.data.students.filter(function (st) { return ids.indexOf(st.id) >= 0; }).length;
    const open = Subjects.choosing === s.id;
    const item = UI.box('item', [
      UI.el('strong', s.grade + '학년 ' + s.name),
      UI.el('p', [s.type, '수강 ' + count + '명', s.group ? '합산: ' + s.group : ''].filter(Boolean).join(' · '), 'muted'),
      UI.box('row', [
        UI.button(open ? '닫기' : '수강 학생 고르기', function () { Subjects.choosing = open ? null : s.id; UI.show('subject'); }),
        UI.button('고치기', function () { Subjects.editing = s.id; UI.show('subject'); }),
        UI.button('삭제', function (b) {
          if (confirm(s.name + ' 과목을 삭제할까요?')) UI.change(b, 'removeSubject', { id: s.id }, '과목을 삭제했습니다.');
        })
      ])
    ]);
    if (open) item.appendChild(studentChooser(s, ids));
    return item;
  });
  return UI.panel('등록된 과목', parts);
}

function studentChooser(subject, ids) {
  const students = UI.data.students;
  if (!students.length) return UI.el('p', '「학생 명단」에서 학생을 먼저 등록해 주세요.');
  const groups = {};
  students.forEach(function (s) {
    const key = s.grade + '학년 ' + s.klass + '반';
    (groups[key] = groups[key] || []).push(s);
  });
  const boxes = {};
  const parts = Object.keys(groups).map(function (key) {
    const field = UI.el('fieldset');
    field.appendChild(UI.el('legend', key));
    const all = UI.check('모두 고르기', groups[key].every(function (s) { return ids.indexOf(s.id) >= 0; }));
    all.box.addEventListener('change', function () {
      groups[key].forEach(function (s) { boxes[s.id].checked = all.box.checked; });
    });
    field.appendChild(all);
    groups[key].forEach(function (s) {
      const label = UI.check(s.number + ' ' + s.name + (s.status === '재학' ? '' : ' (' + s.status + ')'), ids.indexOf(s.id) >= 0);
      boxes[s.id] = label.box;
      field.appendChild(label);
    });
    return field;
  });
  parts.push(UI.button('수강 학생 저장', async function (b) {
    const chosen = Object.keys(boxes).filter(function (id) { return boxes[id].checked; });
    const ok = await UI.change(b, 'setSubjectStudents', { id: subject.id, studentIds: chosen }, '수강 학생 ' + chosen.length + '명을 저장했습니다.');
    if (ok) { Subjects.choosing = null; UI.show('subject'); }
  }, 'action'));
  return UI.box('chooser', parts);
}
