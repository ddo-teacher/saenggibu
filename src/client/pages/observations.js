/* 관찰 기록: 학생별 입력과 반 전체 빠른 체크 */
const Obs = {
  target: '', mode: 'one', studentId: '', keyword: '', tone: '보통', kind: '', date: '',
  draft: '', picked: {}, editing: null, editKeywords: false,
  queue: [], sending: false, failed: false
};

/* ---------- 저장 대기열: 입력은 바로 화면에 보이고, 저장은 뒤에서 차례로 한다 ---------- */

function obsNewId() {
  return 'O' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

function obsAdd(studentIds, text) {
  const t = obsTarget();
  const list = studentIds.map(function (id) {
    return {
      id: obsNewId(), year: UI.state.year, semester: UI.state.semester, studentId: id,
      area: t.area, subjectId: t.subjectId, text: text, tone: Obs.tone, kind: Obs.kind, date: Obs.date, source: '직접입력'
    };
  });
  Obs.queue = Obs.queue.concat(list);
  if (Obs.tone === '부정') Obs.tone = '보통';
  obsSend();
}

async function obsSend() {
  if (Obs.sending || !Obs.queue.length) return;
  Obs.sending = true;
  Obs.failed = false;
  obsStatus();
  const batch = Obs.queue.slice(0, 200);
  try {
    const reply = await UI.call('saveObservations', { records: batch });
    Obs.queue = Obs.queue.filter(function (o) { return batch.indexOf(o) < 0; });
    batch.forEach(function (o) {
      if (reply.saved.indexOf(o.id) >= 0 && UI.data && UI.sameTerm(o) &&
          !UI.data.observations.some(function (x) { return x.id === o.id; })) UI.data.observations.push(o);
    });
    if (reply.failed.length) {
      const names = reply.failed.map(function (f) {
        const o = batch.find(function (x) { return x.id === f.id; });
        return '"' + o.text + '" - ' + f.error;
      });
      UI.say('저장하지 못한 기록: ' + names.join(' / '), true);
      if (UI.current === 'observations') UI.show('observations');
    }
  } catch (e) {
    Obs.failed = true;
  }
  Obs.sending = false;
  obsStatus();
  obsShowRecords();
  if (!Obs.failed) obsSend();
}

function obsStatus() {
  const box = document.getElementById('obs-status');
  if (!box) return;
  box.replaceChildren();
  if (Obs.failed) {
    box.append(UI.el('span', '저장하지 못한 기록 ' + Obs.queue.length + '건이 있습니다. 창을 닫지 마세요. ', 'bad'),
      UI.button('다시 저장', obsSend));
  } else {
    box.append(Obs.queue.length ? '저장 중 ' + Obs.queue.length + '건' : '모두 저장됨');
  }
}

window.addEventListener('beforeunload', function (e) {
  if (Obs.queue.length) e.preventDefault();
});

/* ---------- 고른 대상과 학생 ---------- */

function obsTargets() {
  return UI.data.subjects.map(function (s) {
    return { key: '세특:' + s.id, label: '세특 - ' + s.grade + '학년 ' + s.name, area: '세특', subjectId: s.id };
  }).concat([
    { key: '행특', label: '행특 - 담임반', area: '행특', subjectId: '' },
    { key: '자율활동', label: '자율활동 - 담임반', area: '자율활동', subjectId: '' }
  ]);
}

function obsTarget() {
  const all = obsTargets();
  return all.find(function (t) { return t.key === Obs.target; }) || all[0];
}

function obsStudents(t) {
  const ids = UI.data.enrollments[t.subjectId] || [];
  return UI.data.students.filter(function (s) {
    return s.status !== '전출' && (t.area === '세특' ? ids.indexOf(s.id) >= 0 : s.homeroom);
  });
}

function obsRecords(t) {
  const waiting = Obs.queue.filter(function (o) {
    return UI.sameTerm(o) && !UI.data.observations.some(function (x) { return x.id === o.id; });
  });
  return UI.data.observations.concat(waiting).filter(function (o) {
    return o.area === t.area && o.subjectId === t.subjectId;
  });
}

/* 쓰던 글이 다른 학생에게 기록되지 않도록 옮기기 전에 묻는다. */
function obsLeave() {
  if (Obs.draft.trim() && !confirm('쓰던 내용을 저장하지 않았습니다. 지우고 옮길까요?')) return false;
  Object.assign(Obs, { draft: '', editing: null, tone: '보통' });
  return true;
}

/* ---------- 화면 ---------- */

function observationsPage(root) {
  const t = obsTarget();
  Obs.target = t.key;
  const students = obsStudents(t);
  const target = UI.select(obsTargets().map(function (x) { return [x.key, x.label]; }), t.key);
  target.addEventListener('change', function () {
    if (obsLeave()) Object.assign(Obs, { target: target.value, kind: '', keyword: '', picked: {}, editKeywords: false });
    UI.show('observations');
  });
  const mode = function (id, text) {
    const b = UI.button(text, function () {
      if (obsLeave()) Obs.mode = id;
      UI.show('observations');
    }, 'tab');
    b.setAttribute('aria-pressed', String(Obs.mode === id));
    return b;
  };
  const status = UI.el('p', undefined, 'muted');
  status.id = 'obs-status';
  status.setAttribute('role', 'status');
  root.append(UI.box('row', [UI.field('무엇을 기록하나요?', target), mode('one', '학생별 입력'), mode('all', '반 전체 체크')]), status);
  obsStatus();
  if (!students.length) {
    root.appendChild(UI.el('p', t.area === '세특'
      ? '이 과목의 수강 학생이 없습니다. 「세특」 메뉴에서 수강 학생을 골라 주세요.'
      : '담임반 학생이 없습니다. 「학생 명단」에서 담임반 학생으로 등록해 주세요.'));
    return;
  }
  root.append(Obs.mode === 'one' ? obsOne(t, students) : obsAll(t, students), obsKeywordPanel(t));
}

/* 행특은 분류가 다르다. 예전에 고른 분류가 목록에 없으면 함께 보여 준다. */
function obsKinds(area, now) {
  const list = area === '행특' ? UI.data.options.behaviorKinds : UI.data.options.kinds;
  return [['', '없음']].concat(now && list.indexOf(now) < 0 ? [now] : [], list);
}

function obsChoices() {
  const radios = UI.el('fieldset', undefined, 'tones');
  radios.appendChild(UI.el('legend', '성향'));
  UI.data.options.tones.forEach(function (tone) {
    const label = UI.el('label', undefined, 'check');
    const radio = UI.input('', { type: 'radio', name: 'tone' });
    radio.checked = Obs.tone === tone;
    radio.addEventListener('change', function () { Obs.tone = tone; });
    label.append(radio, tone);
    radios.appendChild(label);
  });
  const kind = UI.select(obsKinds(obsTarget().area), Obs.kind);
  kind.addEventListener('change', function () { Obs.kind = kind.value; });
  const date = UI.input(Obs.date, { type: 'date' });
  date.addEventListener('change', function () { Obs.date = date.value; });
  return UI.box('row', [radios, UI.field('분류(선택)', kind), UI.field('날짜(선택)', date)]);
}

function obsOne(t, students) {
  const records = obsRecords(t);
  const count = function (id) { return records.filter(function (o) { return o.studentId === id; }).length; };
  let at = students.findIndex(function (s) { return s.id === Obs.studentId; });
  if (at < 0) at = 0;
  const student = students[at];
  Obs.studentId = student.id;
  const go = function (id) {
    if (obsLeave()) Obs.studentId = id;
    UI.show('observations');
  };
  const pick = UI.select(students.map(function (s) {
    return [s.id, UI.place(s) + ' ' + s.name + ' (' + count(s.id) + '건)'];
  }), student.id);
  pick.setAttribute('aria-label', '학생');
  pick.addEventListener('change', function () { go(pick.value); });
  const before = UI.button('◀ 이전', function () { go(students[at - 1].id); });
  const after = UI.button('다음 ▶', function () { go(students[at + 1].id); });
  before.disabled = at === 0;
  after.disabled = at === students.length - 1;

  const text = UI.input(Obs.draft, { maxLength: 1000, placeholder: '관찰한 내용을 쓰고 Enter' });
  text.id = 'obs-text';
  text.autocomplete = 'off';
  text.addEventListener('input', function () { Obs.draft = text.value; });
  const form = UI.el('form', undefined, 'entry');
  const add = UI.el('button', '추가', 'action');
  form.append(UI.field(student.name + ' 학생 관찰 내용', text), add);
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    const value = text.value.trim();
    if (!value) return;
    Obs.draft = '';
    obsAdd([student.id], value);
    UI.show('observations');
    document.getElementById('obs-text').focus();
  });
  const words = UI.box('chips', (UI.data.keywords[t.key] || []).map(function (w) {
    const has = records.some(function (o) { return o.studentId === student.id && o.text === w; });
    const chip = UI.button(has ? '✓ ' + w : w, function () { obsAdd([student.id], w); UI.show('observations'); }, 'chip');
    chip.disabled = has;
    return chip;
  }));
  const mine = UI.el('div');
  mine.id = 'obs-records';
  obsShowRecords(mine);
  return UI.panel('학생별 입력', [
    UI.box('row', [before, pick, after]), form, words, obsChoices(), mine
  ]);
}

/* 입력 칸은 건드리지 않고 기록 목록만 다시 그린다. */
function obsShowRecords(node) {
  const root = node || document.getElementById('obs-records');
  if (!root || Obs.editing && !node) return;
  const list = obsRecords(obsTarget()).filter(function (o) { return o.studentId === Obs.studentId; });
  root.replaceChildren(UI.el('h3', '기록 ' + list.length + '건'));
  if (list.length) root.append.apply(root, list.map(obsItem));
  else root.append(UI.el('p', '아직 기록이 없습니다.', 'muted'));
}

function obsItem(o) {
  const waiting = Obs.queue.indexOf(o) >= 0;
  if (Obs.editing === o.id) return obsEditItem(o);
  const info = [o.tone, o.kind, o.date, waiting ? '저장 대기' : ''].filter(Boolean).join(' · ');
  const edit = UI.button('고치기', function () { Obs.editing = o.id; UI.show('observations'); });
  const remove = UI.button('삭제', function (b) {
    if (confirm('이 기록을 삭제할까요?\n' + o.text)) UI.change(b, 'removeObservation', { id: o.id }, '기록을 삭제했습니다.');
  });
  edit.disabled = remove.disabled = waiting;
  return UI.box('item' + (o.tone === '부정' ? ' negative' : ''), [
    UI.el('p', o.text), UI.box('row', [UI.el('span', info, 'muted'), edit, remove])
  ]);
}

function obsEditItem(o) {
  const text = UI.el('textarea');
  text.rows = 2;
  text.value = o.text;
  const tone = UI.select(UI.data.options.tones, o.tone);
  const kind = UI.select(obsKinds(o.area, o.kind), o.kind);
  const date = UI.input(o.date, { type: 'date' });
  return UI.box('item', [
    UI.field('내용', text),
    UI.box('row', [UI.field('성향', tone), UI.field('분류', kind), UI.field('날짜', date)]),
    UI.box('row', [
      UI.button('저장', async function (b) {
        const ok = await UI.change(b, 'editObservation', {
          id: o.id, text: text.value, tone: tone.value, kind: kind.value, date: date.value
        }, '기록을 고쳤습니다.');
        if (ok) { Obs.editing = null; UI.show('observations'); }
      }, 'action'),
      UI.button('취소', function () { Obs.editing = null; UI.show('observations'); })
    ])
  ]);
}

function obsAll(t, students) {
  const words = UI.data.keywords[t.key] || [];
  const records = obsRecords(t);
  if (!words.length) return UI.panel('반 전체 체크', [UI.el('p', '아래 「자주 쓰는 키워드」를 먼저 넣어 주세요.')]);
  if (words.indexOf(Obs.keyword) < 0) { Obs.keyword = words[0]; Obs.picked = {}; }
  const chips = UI.box('chips', words.map(function (w) {
    const chip = UI.button(w, function () { Obs.keyword = w; Obs.picked = {}; Obs.tone = '보통'; UI.show('observations'); }, 'chip');
    chip.setAttribute('aria-pressed', String(w === Obs.keyword));
    return chip;
  }));
  const save = UI.button('', function () {
    obsAdd(Object.keys(Obs.picked), Obs.keyword);
    Obs.picked = {};
    UI.show('observations');
  }, 'action');
  const refresh = function () {
    const n = Object.keys(Obs.picked).length;
    save.textContent = n + '명에게 기록하기';
    save.disabled = !n;
  };
  const people = UI.box('people', students.map(function (s) {
    const has = records.some(function (o) { return o.studentId === s.id && o.text === Obs.keyword; });
    const b = UI.button(s.number + ' ' + s.name + (has ? ' ✓' : ''), function () {
      if (Obs.picked[s.id]) delete Obs.picked[s.id];
      else Obs.picked[s.id] = true;
      b.setAttribute('aria-pressed', String(!!Obs.picked[s.id]));
      refresh();
    }, 'person');
    b.setAttribute('aria-pressed', String(!!Obs.picked[s.id]));
    b.disabled = has;
    return b;
  }));
  refresh();
  return UI.panel('반 전체 체크', [
    UI.el('p', '키워드를 고르고 실제로 해당하는 학생만 누르세요. ✓는 이미 기록된 학생입니다.', 'muted'),
    chips, UI.el('h3', Obs.keyword), people, obsChoices(), save
  ]);
}

function obsKeywordPanel(t) {
  const words = UI.data.keywords[t.key] || [];
  if (words.length && !Obs.editKeywords) {
    return UI.button('자주 쓰는 키워드 고치기', function () { Obs.editKeywords = true; UI.show('observations'); });
  }
  const text = UI.el('textarea');
  text.rows = 6;
  text.value = words.join('\n');
  text.placeholder = '실습 후 정리를 잘함\n도면을 꼼꼼히 확인함';
  return UI.panel('자주 쓰는 키워드', [
    UI.field('한 줄에 하나씩', text),
    UI.button('키워드 저장', async function (b) {
      const ok = await UI.change(b, 'saveKeywords', { target: t.key, text: text.value }, '키워드를 저장했습니다.');
      if (ok) { Obs.editKeywords = false; UI.show('observations'); }
    }, 'action')
  ]);
}
