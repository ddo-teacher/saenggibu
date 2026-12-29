/* 세특의 수업 자료(성취기준·평가과제·활동·후보)와 학생별 활동·성취수준 */
const Lesson = { editing: null, plan: null, candidates: null };

function newAsk() {
  return { text: '', ask: null, decisions: {}, made: null, answer: '' };
}

function lessonArgs(more) {
  return Object.assign(UI.term(), { subjectId: Subjects.current, area: '세특' }, more);
}

function materialsPanel() {
  if (!Lesson.plan) { Lesson.plan = newAsk(); Lesson.candidates = newAsk(); }
  return ownDataPage(function () { return UI.call('getMaterials', lessonArgs()); }, function (data, run, redraw) {
    return [materialList(data, run, redraw), planPanel(redraw), candidatePanel(data, run, redraw)];
  });
}

function materialList(data, run, redraw) {
  const parts = [UI.el('p', '확인한 자료만 문안 요청에 함께 보냅니다. 클로드가 정리한 자료는 원문과 비교한 뒤 확인해 주세요.', 'muted')];
  const waiting = data.items.filter(function (m) { return !m.confirmed; });
  if (waiting.length) {
    parts.push(UI.button('확인 전 ' + waiting.length + '개 모두 원문과 같음', function (b) {
      if (confirm('아래의 확인 전 자료 ' + waiting.length + '개를 모두 원문과 비교했나요?')) {
        run(b, 'confirmMaterials', lessonArgs({ ids: waiting.map(function (m) { return m.id; }) }), '확인했습니다.');
      }
    }));
  }
  data.items.forEach(function (m) {
    if (Lesson.editing === m.id) { parts.push(materialForm(data, m, run, redraw)); return; }
    const buttons = [];
    if (!m.confirmed) buttons.push(UI.button('원문과 같음', function (b) { run(b, 'confirmMaterials', lessonArgs({ ids: [m.id] }), '확인했습니다.'); }, 'action'));
    buttons.push(UI.button('고치기', function () { Lesson.editing = m.id; redraw(); }), UI.button('삭제', function (b) {
      if (confirm('이 자료를 삭제할까요?\n' + m.text)) run(b, 'removeMaterial', lessonArgs({ id: m.id }), '삭제했습니다.');
    }));
    parts.push(UI.box('item' + (m.confirmed ? '' : ' negative'), [
      UI.el('strong', m.type + (m.code ? ' ' + m.code : '') + (m.confirmed ? '' : ' · 확인 전')), UI.el('p', m.text), UI.box('row', buttons)
    ]));
  });
  if (!Lesson.editing) parts.push(materialForm(data, null, run, redraw));
  return UI.panel('수업 자료 ' + data.items.length + '개', parts);
}

function materialForm(data, old, run, redraw) {
  const type = UI.select(data.types, old ? old.type : '활동');
  const code = UI.input(old ? old.code : '', { maxLength: 40, size: 14 });
  const text = UI.input(old ? old.text : '', { maxLength: 500 });
  const buttons = [UI.button(old ? '고친 내용 저장' : '직접 추가', async function (b) {
    const editing = Lesson.editing;
    Lesson.editing = null;
    if (!await run(b, 'saveMaterial', lessonArgs({ id: old ? old.id : '', type: type.value, code: code.value, text: text.value }), '저장했습니다.')) Lesson.editing = editing;
  }, 'action')];
  if (old) buttons.push(UI.button('취소', function () { Lesson.editing = null; redraw(); }));
  return UI.box('item', [
    UI.box('row', [UI.field('종류', type), UI.field('성취기준 번호(선택)', code)]),
    UI.box('entry', [UI.field('내용', text)]), UI.box('row', buttons)
  ]);
}

/* 과목 단위 요청: 보낼 내용 확인 → 복사 → 답 붙여넣기. state는 newAsk()로 만든다. */
function askClaude(kind, state, label, redraw, args) {
  const make = async function (b, confirmed) {
    b.disabled = true;
    try {
      const r = await UI.call('createSubjectPackage', Object.assign({}, args || lessonArgs(), { kind: kind, text: state.text, decisions: state.decisions, confirmed: confirmed }));
      state.ask = r.ask || null;
      state.made = r.ask ? null : r;
      UI.say(r.ask ? '' : '요청을 만들었습니다. 복사해서 클로드 새 채팅에 붙여넣으세요.');
      redraw();
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  };
  if (state.ask) {
    const c = chooser(state.ask, state.decisions, '요청 만들기', function (b) { make(b, true); });
    return [UI.el('p', '보낼 내용입니다. 선생님 이름처럼 명단에 없는 이름은 앱이 찾지 못합니다. 직접 읽어 주세요.', 'bad'), UI.box('list asked', c.items),
      UI.box('row', [c.button, UI.button('돌아가기', function () { state.ask = null; redraw(); })])];
  }
  const parts = [UI.button(label, function (b) { state.decisions = {}; make(b, false); }, 'action')];
  if (state.made) {
    const text = UI.el('textarea');
    text.rows = 4;
    text.readOnly = true;
    text.value = state.made.text;
    text.setAttribute('aria-label', '요청 내용');
    parts.push(UI.el('p', state.made.packageId), copyButton('요청 복사', text), text);
  }
  const answer = UI.el('textarea');
  answer.rows = 4;
  answer.value = state.answer;
  answer.addEventListener('input', function () { state.answer = answer.value; });
  parts.push(UI.field('클로드의 답을 붙여넣으세요', answer), UI.button('결과 가져오기', async function (b) {
    b.disabled = true;
    try {
      const r = await UI.call('importResult', { text: answer.value });
      Object.assign(state, newAsk());
      UI.say(r.report.map(function (x) { return x.name + ': ' + x.state + ' ' + x.notes.join(' '); }).join(' / '));
      UI.show(UI.current);
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  }));
  return parts;
}

const PLAN_MAX = 30000;

/* 파일의 글자를 붙여넣기 칸 뒤에 이어 넣는다. 읽는 동안 과목을 바꾸면 버린다. */
async function planFiles(state, files, redraw) {
  state.busy = true;
  redraw();
  const errors = [];
  let done = 0;
  for (const f of files) {
    try {
      UI.say('파일을 읽는 중입니다: ' + f.name);
      const text = await docText(f);
      state.text = (state.text.trim() ? state.text.trim() + '\n\n' : '') + text;
      state.made = null;
      done++;
    } catch (e) {
      errors.push(e.message);
    }
  }
  state.busy = false;
  if (Lesson.plan !== state) { UI.say('과목을 바꿔서 읽던 파일은 넣지 않았습니다. 다시 넣어 주세요.', true); return; }
  UI.say((done ? '파일 ' + done + '개의 글자를 넣었습니다. 이 과목과 관계없는 부분은 지워 주세요. ' : '') + errors.join(' / '), errors.length > 0);
  redraw();
}

function planPanel(redraw) {
  const state = Lesson.plan;
  const parts = [];
  if (state.busy) return UI.panel('평가계획서 넣어 정리하기', [UI.el('p', '파일을 읽는 중입니다. 창을 닫지 마세요.', 'muted')]);
  if (!state.ask) {
    const text = UI.el('textarea');
    text.rows = 6;
    text.value = state.text;
    const size = UI.el('p');
    const count = function () {
      const n = text.value.trim().length;
      size.textContent = n.toLocaleString() + '자 / 한 번에 ' + PLAN_MAX.toLocaleString() + '자까지' + (n > PLAN_MAX ? ' - 필요한 부분만 남겨 주세요.' : '');
      size.className = n > PLAN_MAX ? 'bad' : 'muted';
    };
    text.addEventListener('input', function () { state.text = text.value; count(); });
    count();
    parts.push(UI.el('p', '평가계획서나 성취기준 파일을 넣거나 글을 붙여넣으면 클로드가 목록으로 정리합니다. 다른 과목 내용과 사람 이름은 지워 주세요.', 'muted'),
      fileDrop('여기에 HWPX나 PDF 파일을 끌어다 놓거나 아래에서 고르세요. 파일은 이 컴퓨터에서만 읽습니다.', '파일 고르기(여러 개 가능)',
        { accept: '.hwpx,.pdf,.docx,.txt', multiple: true }, function (files) { planFiles(state, files, redraw); }),
      UI.field('평가계획서·성취기준', text), size);
  }
  return UI.panel('평가계획서 넣어 정리하기', parts.concat(askClaude('materials', state, '보낼 내용 보기', redraw)));
}

function candidatePanel(data, run, redraw) {
  const parts = [UI.el('p', '관찰 기록이 없는 학생에게 해당하는지 고를 후보 문장입니다. 학생에 대한 사실이 아니며, 「문안 검토」에서 하나씩 확인해야 기록이 됩니다.', 'muted')];
  data.candidates.forEach(function (m) {
    parts.push(UI.box('item', [UI.el('p', m.text), UI.button('삭제', function (b) { run(b, 'removeMaterial', lessonArgs({ id: m.id }), '삭제했습니다.'); })]));
  });
  return UI.panel('기록이 없는 학생용 후보 ' + data.candidates.length + '개', parts.concat(askClaude('candidates', Lesson.candidates, '후보 요청 보기', redraw)));
}

/* ---------- 학생별 활동·성취수준 ---------- */

function worksPanel() {
  return ownDataPage(function () { return UI.call('getMaterials', lessonArgs()); }, function (data, run) {
    const ids = UI.data.enrollments[Subjects.current] || [];
    const students = UI.data.students.filter(function (s) { return ids.indexOf(s.id) >= 0; });
    const acts = data.items.filter(function (m) { return m.confirmed && m.type !== '성취기준'; });
    if (!students.length) return [UI.panel('활동·성취수준', [UI.el('p', '「과목」에서 수강 학생을 먼저 골라 주세요.')])];
    const boxes = {};
    const levels = {};
    const mark = function () { UI.dirty = true; };
    const rows = students.map(function (s) {
      levels[s.id] = UI.select(data.levelNames.map(function (l) { return [l, l || '-']; }), data.levels[s.id] || '');
      levels[s.id].setAttribute('aria-label', s.name + ' 성취수준');
      levels[s.id].addEventListener('change', mark);
      boxes[s.id] = acts.map(function (m) {
        const label = UI.check('', (data.works[s.id] || []).indexOf(m.id) >= 0);
        label.box.setAttribute('aria-label', s.name + ' - ' + m.text);
        label.box.addEventListener('change', mark);
        return label;
      });
      return [UI.place(s) + ' ' + s.name, levels[s.id]].concat(boxes[s.id]);
    });
    const all = ['모두 표시', ''].concat(acts.map(function (m, i) {
      return UI.button('모두', function () {
        const on = students.some(function (s) { return !boxes[s.id][i].box.checked; });
        students.forEach(function (s) { boxes[s.id][i].box.checked = on; });
        mark();
      });
    }));
    const table = UI.table(['학생', '성취수준'].concat(acts.map(function (m) { return m.text; })), [all].concat(rows));
    table.classList.add('works');
    return [UI.panel('활동·성취수준', [
      UI.el('p', '학생이 실제로 수행한 활동만 표시하세요. 성취수준은 비워 두어도 됩니다. 점수와 등급은 문안에 쓰지 않습니다.', 'muted'),
      acts.length ? '' : UI.el('p', '「수업 자료」에서 평가과제나 활동을 먼저 확인해 주세요.'), table,
      UI.button('저장', async function (b) {
        const works = {};
        const values = {};
        students.forEach(function (s) {
          values[s.id] = levels[s.id].value;
          works[s.id] = acts.filter(function (m, i) { return boxes[s.id][i].box.checked; }).map(function (m) { return m.id; });
        });
        UI.dirty = false;
        if (!await run(b, 'saveStudentWorks', lessonArgs({ works: works, levels: values }), '저장했습니다.')) UI.dirty = true;
      }, 'action')
    ])];
  });
}
