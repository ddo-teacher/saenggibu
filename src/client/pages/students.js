/* 학생 명단: 표 붙여넣기 → 미리보기 → 저장 */
const Roster = { form: { text: '', grade: '', klass: '', homeroom: false, subjectId: '' }, preview: null, editing: null };

function studentsPage(root) {
  root.append(Roster.preview ? rosterPreview() : rosterForm(), rosterTable());
}

function rosterForm() {
  const f = Roster.form;
  const text = UI.el('textarea');
  text.rows = 6;
  text.value = f.text;
  text.placeholder = '학년\t반\t번호\t이름\n1\t2\t1\t김가상';
  const grade = UI.input(f.grade, { inputMode: 'numeric', size: 4 });
  const klass = UI.input(f.klass, { inputMode: 'numeric', size: 4 });
  const homeroom = UI.check('담임반 학생', f.homeroom);
  const subject = UI.select([['', '넣지 않음']].concat(UI.data.subjects.map(function (s) {
    return [s.id, s.grade + '학년 ' + s.name];
  })), f.subjectId);
  const next = UI.button('미리보기', async function (button) {
    Roster.form = {
      text: text.value, grade: grade.value, klass: klass.value,
      homeroom: homeroom.box.checked, subjectId: subject.value
    };
    button.disabled = true;
    try {
      const rows = await UI.call('previewRoster', Object.assign(UI.term(), Roster.form));
      Roster.preview = rows.map(function (r) { return Object.assign(r, { choice: '' }); });
      UI.say('');
      UI.show('students');
    } catch (e) {
      UI.say(e.message, true);
      button.disabled = false;
    }
  }, 'action');
  return UI.panel('표 붙여넣기', [
    UI.el('p', '엑셀이나 나이스에서 학년·반·번호·이름 칸을 복사해 붙여넣으세요. 학번 칸도 읽을 수 있습니다.', 'muted'),
    UI.field('명단', text),
    UI.box('row', [UI.field('표에 학년이 없으면', grade), UI.field('표에 반이 없으면', klass)]),
    UI.box('row', [homeroom, UI.field('수강 과목에도 넣기', subject)]),
    next
  ]);
}

function rosterPreview() {
  const rows = Roster.preview;
  const count = function (kind) { return rows.filter(function (r) { return r.kind === kind; }).length; };
  const save = UI.button('저장', async function (button) {
    const ok = await UI.change(button, 'saveRoster', {
      rows: rows, homeroom: Roster.form.homeroom, subjectId: Roster.form.subjectId
    }, function (r) { return r.total + '명을 저장했습니다. 새로 등록한 학생은 ' + r.added + '명입니다.'; });
    if (ok) {
      Roster.preview = null;
      Roster.form.text = '';
      UI.show('students');
    }
  }, 'action');
  const refresh = function () {
    save.disabled = rows.some(function (r) { return r.kind === 'error' || (r.kind === 'ask' && !r.choice); });
  };
  const body = rows.map(function (r) {
    let state;
    if (r.kind === 'ask') {
      state = UI.select([['', '골라 주세요']].concat(r.candidates.map(function (c) {
        return [c.id, '같은 학생: ' + c.label];
      }), [['new', '이름만 같은 새 학생']]), r.choice);
      state.setAttribute('aria-label', r.name + ' 확인');
      state.addEventListener('change', function () { r.choice = state.value; refresh(); });
    } else {
      state = UI.el('span', r.kind === 'same' ? '이미 등록됨' : r.kind === 'new' ? '새 학생' : r.problem,
        r.kind === 'error' ? 'bad' : '');
    }
    return [r.grade, r.klass, r.number, r.name, state];
  });
  refresh();
  const parts = [UI.el('p', '전체 ' + rows.length + '명: 새 학생 ' + count('new') + '명, 이미 등록됨 ' + count('same') +
    '명, 확인 필요 ' + count('ask') + '명, 오류 ' + count('error') + '명')];
  if (count('ask')) parts.push(UI.el('p', '같은 이름의 학생이 이미 있습니다. 같은 학생인지 골라 주세요.', 'bad'));
  if (count('error')) parts.push(UI.el('p', '오류가 있으면 저장할 수 없습니다. 「다시 붙여넣기」로 돌아가 고쳐 주세요.', 'bad'));
  parts.push(UI.table(['학년', '반', '번호', '이름', '확인'], body), UI.box('row', [save,
    UI.button('다시 붙여넣기', function () { Roster.preview = null; UI.show('students'); })]));
  return UI.panel('미리보기', parts);
}

function rosterTable() {
  const students = UI.data.students;
  if (!students.length) return UI.panel('등록된 학생', [UI.el('p', '이 학년도에 등록된 학생이 없습니다.', 'muted')]);
  const rows = students.map(function (s) {
    if (Roster.editing === s.id) return rosterEditRow(s);
    return [s.grade, s.klass, s.number, s.name, s.homeroom ? '담임반' : '', s.status,
      UI.button('고치기', function () { Roster.editing = s.id; UI.show('students'); })];
  });
  return UI.panel('등록된 학생 ' + students.length + '명', [
    UI.table(['학년', '반', '번호', '이름', '담임', '상태', ''], rows)
  ]);
}

function rosterEditRow(s) {
  const named = function (label, control) { control.setAttribute('aria-label', label); return control; };
  const grade = named('학년', UI.input(s.grade, { size: 3 }));
  const klass = named('반', UI.input(s.klass, { size: 3 }));
  const number = named('번호', UI.input(s.number, { size: 3 }));
  const name = named('이름', UI.input(s.name, { size: 8 }));
  const homeroom = UI.check('담임반', s.homeroom);
  const status = named('상태', UI.select(UI.data.options.statuses, s.status));
  const close = function (ok) {
    if (!ok) return;
    Roster.editing = null;
    UI.show('students');
  };
  return [grade, klass, number, name, homeroom, status, UI.box('row', [
    UI.button('저장', async function (b) {
      close(await UI.change(b, 'editStudent', {
        id: s.id, grade: grade.value, klass: klass.value, number: number.value, name: name.value,
        homeroom: homeroom.box.checked, status: status.value
      }, '학생 정보를 저장했습니다.'));
    }, 'action'),
    UI.button('취소', function () { close(true); }),
    UI.button('명단에서 삭제', async function (b) {
      if (!confirm(s.name + ' 학생을 ' + UI.state.year + '학년도 명단과 수강 목록에서 뺄까요?')) return;
      close(await UI.change(b, 'removeStudent', { id: s.id }, '명단에서 뺐습니다.'));
    })
  ])];
}
