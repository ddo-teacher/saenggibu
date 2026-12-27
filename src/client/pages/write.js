/*
 * 문안 검토 화면. 왼쪽에 근거, 오른쪽에 문안을 둔다.
 * 문장을 고치는 동안에는 화면에만 두었다가 「저장」할 때 새 버전으로 한 번에 보낸다.
 */
const Write = { work: null, studentId: '', sentences: null, at: -1, editing: -1, versions: null, notNames: {} };

function writePanel() {
  const root = UI.el('div');
  root.appendChild(UI.el('p', '불러오는 중입니다.', 'muted'));
  UI.call('getWork', lessonArgs()).then(function (work) {
    Write.root = root;
    writeUse(work);
  }, function (e) { root.replaceChildren(UI.el('p', '불러오지 못했습니다. ' + e.message, 'bad')); });
  return root;
}

function writeUse(work) {
  Write.work = work;
  if (!work.students.some(function (s) { return s.id === Write.studentId; })) Write.studentId = work.students.length ? work.students[0].id : '';
  writeReset();
}

function writeStudent() {
  return Write.work.students.find(function (s) { return s.id === Write.studentId; });
}

/* 저장된 문안으로 되돌려 그린다. */
function writeReset() {
  const s = writeStudent();
  Object.assign(Write, { at: -1, editing: -1, versions: null, notNames: {} });
  Write.sentences = s && s.draft ? s.draft.sentences.map(function (x) { return Object.assign({}, x); }) : [];
  UI.dirty = false;
  writeDraw();
}

function writeArgs(more) {
  const s = writeStudent();
  return lessonArgs(Object.assign({ studentId: s.id, baseVersion: s.draft ? s.draft.version : 0 }, more));
}

/* 서버에 저장하고 새 상태로 다시 그린다. */
async function writeSend(button, name, args, done) {
  button.disabled = true;
  UI.say('저장하는 중입니다.');
  try {
    const work = await UI.call(name, args);
    UI.say(done);
    writeUse(work);
    return true;
  } catch (e) {
    UI.say(e.message, true);
    button.disabled = false;
    return false;
  }
}

/* 관찰 기록이 늘었을 때 다른 메뉴에도 보이게 한다. */
function refreshData() {
  const term = UI.term();
  UI.call('getData', term).then(function (data) { if (UI.sameTerm(term)) UI.data = data; }, function () { UI.data = null; });
}

function writeDraw() {
  const s = writeStudent();
  if (!s) { Write.root.replaceChildren(UI.panel('문안 검토', [UI.el('p', '「과목」에서 수강 학생을 먼저 골라 주세요.')])); return; }
  const people = UI.box('people wide', Write.work.students.map(function (x) {
    const state = x.draft ? x.draft.status + ' · ' + x.draft.chars + '자' : x.count ? '작성 전' : '기록 없음';
    const b = UI.button(UI.place(x.place) + ' ' + x.name, function () {
      if (!UI.leave()) return;
      Write.studentId = x.id;
      writeReset();
    }, 'person');
    b.appendChild(UI.el('small', state, x.draft && x.draft.blockers.length && !x.draft.canCopy && x.draft.problems.length ? 'bad' : 'muted'));
    b.setAttribute('aria-pressed', String(x.id === s.id));
    return b;
  }));
  const done = Write.work.students.filter(function (x) { return x.draft && x.draft.canCopy; }).length;
  const parts = [UI.panel('학생 ' + Write.work.students.length + '명 · 검토 완료 ' + done + '명', [people])];
  if (!s.count && !s.draft) parts.push(writeCandidates(s));
  parts.push(UI.box('desk', [writeEvidence(s), writeDraft(s)]));
  if (s.draft && !UI.dirty) parts.push(writeReview(s), writeVersions(s));
  Write.root.replaceChildren.apply(Write.root, parts);
}

/* ---------- 왼쪽: 근거 ---------- */

function writeEvidence(s) {
  const now = Write.sentences[Write.at];
  const used = function (id) { return Write.sentences.some(function (x) { return x.evidence.indexOf(id) >= 0; }); };
  const parts = [];
  if (s.level) parts.push(UI.el('p', '성취수준 ' + s.level, 'muted'));
  if (!s.evidence.length) parts.push(UI.el('p', '기록이 없습니다.', 'muted'));
  s.evidence.forEach(function (e) {
    const on = !!now && now.evidence.indexOf(e.id) >= 0;
    const box = UI.box('proof' + (on ? ' on' : ''), [
      UI.el('p', e.text), UI.el('small', [e.tone, e.source === '직접입력' ? '' : e.source, s.draft && !used(e.id) ? '문안에 안 쓰임' : ''].filter(Boolean).join(' · '), 'muted')
    ]);
    if (on) box.setAttribute('aria-current', 'true');
    parts.push(box);
  });
  if (s.draft) s.draft.missing.forEach(function (m) { parts.push(UI.el('p', '있으면 좋은 관찰: ' + m, 'muted')); });
  return UI.panel('근거', parts);
}

/* ---------- 오른쪽: 문안 ---------- */

function writeSize(sentences) {
  const text = sentences.map(function (x) { return x.text; }).join(' ').normalize('NFC');
  const chars = Array.from(text);
  return { chars: chars.length, bytes: chars.reduce(function (n, c) { return n + (c.codePointAt(0) <= 127 ? 1 : 3); }, 0) };
}

function writeDraft(s) {
  const list = Write.sentences;
  if (!s.draft && !UI.dirty) {
    return UI.panel('문안', [
      UI.el('p', s.count ? '아직 문안이 없습니다. 「클로드 요청」에서 초안을 만들어 주세요.' : '관찰 기록이 있어야 초안을 만들 수 있습니다.', 'muted'),
      UI.button('직접 쓰기', function () { writeAdd(-1); })
    ]);
  }
  const size = writeSize(list);
  const over = s.limit && (size.chars > s.limit.maxChars || size.bytes > s.limit.maxBytes);
  const parts = [UI.el('p', size.chars + '자 / ' + size.bytes + '바이트' + (s.limit ? ' (한도 ' + s.limit.maxChars + '자, ' + s.limit.maxBytes + '바이트)' : ''), over ? 'bad' : 'muted')];
  if (s.limit && s.limit.usedChars) parts.push(UI.el('p', '합산 과목의 다른 학기 문안 ' + s.limit.usedChars + '자를 뺀 한도입니다.', 'muted'));
  parts.push(UI.el('p', '자동 검사는 보조 수단입니다. 문장을 누르면 연결된 근거가 왼쪽에 표시됩니다.', 'muted'));
  list.forEach(function (x, i) {
    if (Write.editing === i) { parts.push(writeForm(s, x, i)); return; }
    const flags = x.flags || [];
    const line = UI.button(x.text, function () { Write.at = Write.at === i ? -1 : i; writeDraw(); }, 'sentence' + (flags.length ? ' warn' : ''));
    line.setAttribute('aria-pressed', String(Write.at === i));
    parts.push(line);
    flags.forEach(function (f) {
      const near = f === '다른 학생 문안과 비슷함' && x.near ? ' (' + x.near.map(function (id) {
        const o = Write.work.students.find(function (p) { return p.id === id; });
        return o ? o.name : '다른 학생';
      }).join(', ') + ')' : '';
      parts.push(UI.el('p', f + near, 'bad'));
    });
    if (x.fact) parts.push(UI.el('p', '저장하면 이 문장이 「교사 확인」 기록으로 남고 근거가 됩니다.', 'muted'));
    if (Write.at === i) parts.push(writeTools(s, x, i));
  });
  const buttons = [UI.button('문장 추가', function () { writeAdd(list.length - 1); })];
  if (UI.dirty) {
    const save = UI.button('저장', async function (b) {
      const facts = list.some(function (x) { return x.fact; });
      const ok = await writeSend(b, 'saveDraft', writeArgs({
        sentences: list.map(function (x) { return { text: x.text, evidence: x.evidence, fact: !!x.fact }; })
      }), '새 버전으로 저장했습니다.');
      if (ok && facts) refreshData();
    }, 'action');
    save.disabled = Write.editing >= 0;
    buttons.push(save, UI.button('저장하지 않고 되돌리기', function () { if (UI.leave()) writeReset(); }));
  } else {
    buttons.push(UI.button('전체를 다른 방식으로', function () { writeAsk({ type: 'all' }); }));
    if (s.draft.problems.some(function (p) { return p.indexOf('비슷함') > 0; })) buttons.push(UI.button('표현 바꾸기', function () { writeAsk(null); }));
  }
  parts.push(UI.box('row', buttons));
  return UI.panel('문안' + (s.draft ? ' · ' + s.draft.status + ' (' + s.draft.version + '번째)' : ''), parts);
}

function writeTools(s, x, i) {
  const buttons = [UI.button('고치기', function () { Write.editing = i; writeDraw(); })];
  if (!x.evidence.length && !x.fact) {
    buttons.push(UI.button('사실임', function () {
      if (!confirm('선생님이 직접 관찰하거나 평가한 사실인가요?\n' + x.text)) return;
      x.fact = true;
      x.flags = (x.flags || []).filter(function (f) { return f !== '근거 없음'; });
      UI.dirty = true;
      writeDraw();
    }));
  }
  if (!UI.dirty) buttons.push(UI.button('다시 쓰기 요청', function () { writeAsk({ type: 'sentence', sentence: i + 1 }); }));
  buttons.push(UI.button('뒤에 문장 추가', function () { writeAdd(i); }), UI.button('문장 삭제', function () {
    Write.sentences.splice(i, 1);
    Write.at = -1;
    UI.dirty = true;
    writeDraw();
  }));
  return UI.box('row', buttons);
}

function writeAdd(after) {
  Write.sentences.splice(after + 1, 0, { text: '', evidence: [], isNew: true });
  Write.at = Write.editing = after + 1;
  UI.dirty = true;
  writeDraw();
}

function writeForm(s, x, i) {
  const text = UI.el('textarea');
  text.rows = 4;
  text.maxLength = 1000;
  text.value = x.text;
  text.setAttribute('aria-label', (i + 1) + '번째 문장');
  const count = UI.el('p', '', 'muted');
  const refresh = function () {
    const n = writeSize(Write.sentences.map(function (o, at) { return at === i ? { text: text.value } : o; }));
    count.textContent = '이 문장을 넣으면 전체 ' + n.chars + '자 / ' + n.bytes + '바이트';
  };
  text.addEventListener('input', refresh);
  refresh();
  const boxes = s.evidence.map(function (e) {
    const label = UI.check(e.text, x.evidence.indexOf(e.id) >= 0);
    label.key = e.id;
    return label;
  });
  return UI.box('item', [
    text, count, UI.el('p', '이 문장의 근거를 골라 주세요. 근거가 없으면 비워 두고, 저장하기 전에 「사실임」을 눌러 확인합니다.', 'muted'), UI.box('list', boxes),
    UI.box('row', [UI.button('문장 적용', function () {
      const value = text.value.replace(/\s+/g, ' ').trim();
      if (!value) { UI.say('문장을 적어 주세요. 지우려면 「문장 삭제」를 누르세요.', true); return; }
      const evidence = boxes.filter(function (b) { return b.box.checked; }).map(function (b) { return b.key; });
      if (value !== x.text || evidence.join() !== x.evidence.join()) UI.dirty = true;
      Write.sentences[i] = { text: value, evidence: evidence, flags: evidence.length ? [] : ['근거 없음'] };
      Write.editing = -1;
      writeDraw();
    }, 'action'), UI.button('취소', function () {
      if (x.isNew) Write.sentences.splice(i, 1);
      Write.editing = -1;
      if (x.isNew) Write.at = -1;
      writeDraw();
    })])
  ]);
}

/* 클로드에 다시 쓰기를 요청한다. ask가 없으면 자동 검사에서 걸린 점을 보낸다. */
async function writeAsk(ask) {
  const s = writeStudent();
  packReset('세특', Subjects.current);
  Object.assign(Pack, { kind: 'revise', picked: [s.id], target: s.draft.target, asks: {} });
  if (ask) Pack.asks[s.id] = [ask];
  try {
    Pack.preview = await UI.call('previewPackage', packArgs({ studentIds: [s.id] }));
    Subjects.tab = 'pack';
    UI.show('subject');
  } catch (e) {
    UI.say(e.message, true);
  }
}

/* ---------- 관찰 기록이 없는 학생 ---------- */

function writeCandidates(s) {
  const list = Write.work.candidates;
  const parts = [UI.el('p', '관찰 확인 필요: 아래는 이 학생에 대한 사실이 아닙니다. 실제로 해당하는 문장만 고르고, 다르면 고쳐 주세요. 해당하는 것이 없으면 고르지 않습니다.', 'bad')];
  if (!list.length) return UI.panel('이 학생의 관찰 기록이 없습니다', [UI.el('p', '「관찰 기록」에서 직접 입력하거나, 「수업 자료」에서 후보를 먼저 만들어 주세요.')]);
  const rows = list.map(function (m) {
    const check = UI.check('해당함', false);
    const text = UI.input(m.text, { maxLength: 500 });
    text.setAttribute('aria-label', '후보 문장');
    const tone = UI.select(UI.data.options.tones, '긍정');
    tone.setAttribute('aria-label', '성향');
    parts.push(UI.box('item', [UI.box('entry', [check, UI.field('후보 문장', text), tone])]));
    return { check: check.box, text: text, tone: tone };
  });
  parts.push(UI.button('고른 내용을 관찰 기록으로 저장', async function (b) {
    const chosen = rows.filter(function (r) { return r.check.checked; });
    if (!chosen.length) { UI.say('해당하는 문장을 골라 주세요.', true); return; }
    b.disabled = true;
    try {
      const stamp = Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
      const r = await UI.call('saveObservations', { records: chosen.map(function (c, i) {
        return Object.assign(lessonArgs(), { id: 'O' + stamp + 'c' + i, studentId: s.id, text: c.text.value, tone: c.tone.value, source: '후보확인' });
      }) });
      if (r.failed.length) throw new Error(r.saved.length + '개 저장, ' + r.failed.length + '개 저장 못 함: ' + r.failed[0].error);
      UI.say('교사 확인 기록 ' + r.saved.length + '개를 저장했습니다. 이제 초안을 요청할 수 있습니다.');
      refreshData();
      writeUse(await UI.call('getWork', lessonArgs()));
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  }, 'action'));
  return UI.panel('이 학생의 관찰 기록이 없습니다 - 후보 확인', parts);
}

/* ---------- 검토와 복사 ---------- */

function writeReview(s) {
  const d = s.draft;
  if (d.canCopy) {
    const text = UI.el('textarea');
    text.rows = 6;
    text.readOnly = true;
    text.value = d.text;
    text.setAttribute('aria-label', '검토 완료한 문안');
    const buttons = [UI.button('문안 복사', async function () {
      UI.say(await copyText(text) ? s.name + ' 학생의 문안을 복사했습니다.' : '자동으로 복사하지 못했습니다. 아래 칸을 눌러 Ctrl+A, Ctrl+C로 복사해 주세요.');
    }, 'action')];
    if (d.status !== '나이스 입력 완료') {
      buttons.push(UI.button('나이스 입력 완료로 표시', function (b) { writeSend(b, 'setDraftStatus', writeArgs({ status: '나이스 입력 완료' }), '입력 완료로 표시했습니다.'); }));
    }
    buttons.push(UI.button('검토 취소', function (b) { writeSend(b, 'setDraftStatus', writeArgs({ status: '수정 중' }), '검토 완료를 취소했습니다.'); }),
      UI.button('문체 예시로 추가', function () {
        Object.assign(StylePage, { target: '세특|' + Subjects.current, text: d.text, hide: '', items: null, ask: null, made: null, decisions: {} });
        UI.show('style');
        UI.say('「예시 추가」 칸에 넣었습니다. 이름을 확인하고 저장해 주세요.');
      }));
    return UI.panel(s.name + ' · ' + d.status, [UI.box('row', buttons), text]);
  }
  if (d.blockers.length) {
    return UI.panel('검토 완료 전에 할 일', d.blockers.map(function (b) { return UI.el('p', b, 'bad'); }));
  }
  const boxes = Write.work.checks.map(function (c) { return UI.check(c, false); });
  const names = d.words.map(function (w) { return UI.check('문안의 "' + w + '"은(는) 이름이 아니다', false); });
  const all = boxes.concat(names);
  const go = UI.button('검토 완료', function (b) {
    writeSend(b, 'reviewDraft', writeArgs({
      checks: boxes.map(function (x) { return x.box.checked; }), notNames: d.words.filter(function (w, i) { return names[i].box.checked; })
    }), '검토 완료했습니다. 이제 복사할 수 있습니다.');
  }, 'action');
  const refresh = function () { go.disabled = !all.every(function (x) { return x.box.checked; }); };
  all.forEach(function (x) { x.box.addEventListener('change', refresh); });
  refresh();
  return UI.panel('검토', [UI.el('p', '문안을 처음부터 끝까지 읽고 확인해 주세요.', 'muted')].concat(all.map(function (x) { return UI.box('', [x]); }), [go]));
}

function writeVersions(s) {
  const parts = [];
  if (!Write.versions) {
    parts.push(UI.button('이전 버전 보기', async function (b) {
      b.disabled = true;
      try {
        const id = s.id;
        const list = await UI.call('getVersions', writeArgs());
        if (Write.studentId !== id || UI.dirty) return;
        Write.versions = list;
        writeDraw();
      } catch (e) {
        UI.say(e.message, true);
        b.disabled = false;
      }
    }));
  } else {
    Write.versions.forEach(function (v) {
      const row = UI.box('item', [UI.el('strong', v.version + '번째 · ' + v.author + ' · ' + v.chars + '자 · ' + v.time), UI.el('p', v.text)]);
      if (v.version !== s.draft.version) {
        row.appendChild(UI.button('이 버전으로 되돌리기', function (b) {
          writeSend(b, 'saveDraft', writeArgs({ sentences: v.sentences }), v.version + '번째 문안을 새 버전으로 되살렸습니다.');
        }));
      }
      parts.push(row);
    });
  }
  return UI.panel('버전', parts);
}
