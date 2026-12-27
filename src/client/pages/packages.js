/*
 * 클로드와 주고받기. 세특과 행특 메뉴에서 함께 쓴다.
 * 세특의 문안은 write.js에서 검토한다. 행특의 검토 화면은 P7에서 만든다.
 */
const Pack = { size: 5 };

function packReset(area, subjectId) {
  Object.assign(Pack, {
    area: area, subjectId: subjectId, kind: 'draft', target: '', picked: null, preview: null, decisions: {}, asks: {}, made: [], report: null, answer: ''
  });
}

function behaviorPage(root) {
  root.appendChild(packagePanel('행특', ''));
}

function packagePanel(area, subjectId) {
  if (Pack.area !== area || Pack.subjectId !== subjectId) packReset(area, subjectId);
  const root = UI.el('div');
  packLoad(root);
  return root;
}

function packArgs(more) {
  return Object.assign(UI.term(), {
    area: Pack.area, subjectId: Pack.subjectId, kind: Pack.kind, targetChars: Pack.target, decisions: Pack.decisions, asks: Pack.asks
  }, more);
}

async function packLoad(root) {
  root.replaceChildren(UI.el('p', '문안 상태를 불러오는 중입니다.', 'muted'));
  try {
    const work = await UI.call('getWork', packArgs());
    root.replaceChildren();
    const redraw = function () { packLoad(root); };
    if (Pack.preview) root.appendChild(packPreview(work, redraw));
    else {
      root.append(packRequest(work, redraw), packImport(redraw));
      if (Pack.area === '행특') root.appendChild(packDrafts(work));
    }
  } catch (e) {
    root.replaceChildren(UI.el('p', '불러오지 못했습니다. ' + e.message, 'bad'));
  }
}

/* ---------- 1. 요청 만들기 ---------- */

function packRequest(work, redraw) {
  const parts = [];
  if (!work.limit) {
    parts.push(UI.el('p', '「기재규정」에서 이 영역과 공통 규정을 모두 승인해야 요청을 만들 수 있습니다. 가상 학생으로 시험하려면 「설정」에서 가상 학생을 만들어 주세요.'));
    return UI.panel('클로드에 보낼 요청 만들기', parts);
  }
  if (work.limit.testOnly) parts.push(UI.el('p', '시험용 규정을 쓰고 있습니다. 가상 학생의 요청만 만들 수 있습니다.', 'bad'));
  if (!work.students.length) {
    parts.push(UI.el('p', '대상 학생이 없습니다.'));
    return UI.panel('클로드에 보낼 요청 만들기', parts);
  }
  parts.push(UI.el('p', '문체 카드 ' + (work.style.card ? '있음' : '없음') + ' · 함께 보낼 문체 예시 ' + work.style.examples + '개' +
    (work.style.card || work.style.examples ? '' : ' (「나의 문체」에서 등록하면 내 글과 더 비슷해집니다)'), 'muted'));
  if (!Pack.target) Pack.target = work.limit.maxChars;
  const kind = UI.select([['draft', '초안'], ['revise', '고치기 요청'], ['factcheck', '사실 점검(새 채팅에서)']], Pack.kind);
  kind.addEventListener('change', function () { Pack.kind = kind.value; Pack.picked = null; Pack.made = []; redraw(); });
  const target = UI.input(String(Pack.target), { type: 'number', min: 50, max: work.limit.maxChars });
  target.addEventListener('change', function () { Pack.target = Number(target.value); });
  const size = UI.input(String(Pack.size), { type: 'number', min: 1, max: 10 });
  size.addEventListener('change', function () { Pack.size = Math.min(10, Math.max(1, Math.floor(Number(size.value)) || 5)); size.value = Pack.size; });
  parts.push(UI.box('row', [UI.field('종류', kind), UI.field('목표 글자 수(최대 ' + work.limit.maxChars + '자, ' + work.limit.maxBytes + '바이트)', target),
    UI.field('한 꾸러미 인원(채팅 5명, 클로드 코드 10명 권장)', size)]));

  /* 초안은 문안이 없는 학생, 고치기는 걸린 학생을 미리 골라 둔다. */
  const fits = function (s) {
    if (Pack.kind === 'draft') return s.count > 0 && !s.draft;
    if (!s.draft || s.draft.canCopy) return false;
    return Pack.kind === 'factcheck' || s.draft.problems.length > 0;
  };
  const picked = Pack.picked || (Pack.picked = work.students.filter(fits).map(function (s) { return s.id; }));
  const boxes = work.students.map(function (s) {
    const label = UI.check(UI.place(s.place) + ' ' + s.name + ' · 기록 ' + s.count + '건' +
      (s.limit && s.limit.usedChars ? ' · 합산 후 남은 ' + s.limit.maxChars + '자' : '') +
      (s.draft ? ' · ' + s.draft.status + ' ' + s.draft.chars + '자' + (s.draft.problems.length ? ' (고칠 점 있음)' : '') : ''), picked.indexOf(s.id) >= 0);
    label.box.disabled = Pack.kind === 'draft' ? !s.count : !s.draft;
    label.box.addEventListener('change', function () {
      const at = picked.indexOf(s.id);
      if (label.box.checked && at < 0) picked.push(s.id);
      if (!label.box.checked && at >= 0) picked.splice(at, 1);
    });
    return label;
  });
  const empty = work.students.filter(function (s) { return !s.count; }).length;
  if (Pack.area === '세특' && Pack.kind === 'draft' && empty) parts.push(UI.el('p', '관찰 기록이 없는 학생 ' + empty + '명은 「문안 검토」에서 후보를 확인한 뒤 요청할 수 있습니다.', 'muted'));
  parts.push(UI.box('list', boxes), UI.button('보낼 내용 보기', async function (b) {
    const order = work.students.map(function (s) { return s.id; }).filter(function (id) { return picked.indexOf(id) >= 0; });
    if (!order.length) { UI.say('학생을 골라 주세요.', true); return; }
    b.disabled = true;
    try {
      Pack.decisions = {};
      Pack.asks = {};
      Pack.preview = await UI.call('previewPackage', packArgs({ studentIds: order }));
      Pack.made = [];
      UI.say('');
      redraw();
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  }, 'action'));
  if (Pack.made.length) parts.push(packMade());
  return UI.panel('1. 클로드에 보낼 요청 만들기', parts);
}

/* ---------- 보낼 내용 보기 ---------- */

function packPreview(work, redraw) {
  const students = Pack.preview.students;
  const style = Pack.preview.style;
  const styleItems = style.examples.concat(style.card || [], style.materials);
  const exampleIds = style.examples.map(function (e) { return e.ref; });
  const ready = students.filter(function (s) { return !s.skip; });
  const open = function () {
    return ready.reduce(function (all, s) { return all.concat(s.evidence, s.current); }, styleItems).reduce(function (n, e) {
      return n + e.suspects.filter(function (x) { return !Pack.decisions[e.ref + '|' + x.word]; }).length;
    }, 0);
  };
  const make = UI.button('', async function (b) {
    b.disabled = true;
    const ids = ready.map(function (s) { return s.id; });
    try {
      while (ids.length) {
        UI.say('요청을 만드는 중입니다. 남은 학생 ' + ids.length + '명');
        Pack.made.push(await UI.call('createPackage', packArgs({ studentIds: ids.slice(0, Pack.size), exampleIds: exampleIds })));
        ids.splice(0, Pack.size);
      }
      Pack.preview = null;
      Pack.report = null;
      UI.say('요청 꾸러미 ' + Pack.made.length + '개를 만들었습니다.');
      redraw();
    } catch (e) {
      UI.say(e.message, true);
      if (Pack.made.length) {
        Pack.preview = null;
        Pack.picked = ids;
        redraw();
      }
      refresh();
    }
  }, 'action');
  const refresh = function () {
    const n = open();
    make.textContent = n ? '이름인지 고를 낱말 ' + n + '개가 남았습니다' : ready.length + '명의 요청 만들기';
    make.disabled = n > 0 || !ready.length;
  };
  const line = function (e) { return maskedItem(e, Pack.decisions, refresh); };
  refresh();
  return UI.panel('보낼 내용 보기', [
    UI.el('p', '명단에 없는 사람의 이름은 앱이 찾지 못합니다. 이름이나 개인정보가 남아 있는지 직접 읽어 주세요.', 'bad')
  ].concat(styleItems.length ? [UI.box('item', [UI.el('h3', '함께 보낼 문체·수업 자료')].concat(styleItems.map(line)))] : [], students.map(function (s) {
    const part = UI.box('item', [UI.el('h3', s.name + (s.skip ? ' - 제외: ' + s.skip : ''))]);
    s.dropped.forEach(function (d) {
      part.appendChild(UI.el('p', '보내지 않음: ' + d.text + ' (민감한 내용 "' + d.word + '", 기재 가능 여부는 별도 규정 확인)', 'bad'));
    });
    if (!s.skip) {
      part.append.apply(part, s.evidence.map(line));
      if (s.current.length) part.append.apply(part, [UI.el('h3', '지금 문안')].concat(s.current.map(line)));
      s.problems.forEach(function (p) { part.appendChild(UI.el('p', '고칠 점: ' + p)); });
      if (s.avoid.length) part.appendChild(UI.el('p', '피할 표현(다른 학생들이 이미 씀): ' + s.avoid.join(' / '), 'muted'));
    }
    return part;
  }), [UI.box('row', [make, UI.button('돌아가기', function () { Pack.preview = null; Pack.asks = {}; redraw(); })])]));
}

function packMade() {
  return UI.box('item', [UI.el('h3', '만든 요청')].concat(Pack.made.map(function (p) {
    const text = UI.el('textarea');
    text.rows = 4;
    text.readOnly = true;
    text.value = p.text;
    text.setAttribute('aria-label', p.packageId + ' 요청 내용');
    return UI.box('item', [
      UI.el('strong', p.packageId + ' · ' + p.count + '명'),
      UI.box('row', [
        copyButton('요청 복사(클로드 채팅)', text),
        UI.button('요청 파일 받기(클로드 코드)', function () { saveFile(p.packageId + '.json', p.file); })
      ]),
      text
    ]);
  }), [UI.el('p', '이 화면을 떠나면 만든 요청이 사라집니다. 그 전에 복사하거나 파일로 받으세요.', 'muted')]));
}

/* 가린 글 한 줄과, 이름인지 고르는 칸 */
function maskedItem(e, decisions, refresh) {
  const box = UI.box('item', [UI.el('p', e.text)]);
  if (e.text !== e.original) box.appendChild(UI.el('p', '원래 글: ' + e.original, 'muted'));
  e.suspects.forEach(function (x) {
    const key = e.ref + '|' + x.word;
    const choice = UI.select([['', '골라 주세요'], ['keep', '이름 아님 - 그대로 둠'], ['mask', '이름임 - 가림']], decisions[key] || '');
    choice.addEventListener('change', function () { decisions[key] = choice.value; refresh(); });
    box.appendChild(UI.field('"' + x.word + '"은(는) 이름이나 학번일 수 있습니다', choice));
  });
  return box;
}

function copyButton(label, area) {
  return UI.button(label, async function () {
    UI.say(await copyText(area) ? '복사했습니다. 클로드 새 채팅에 붙여넣으세요.' : '자동으로 복사하지 못했습니다. 아래 칸을 눌러 Ctrl+A, Ctrl+C로 복사해 주세요.');
  });
}

async function copyText(area) {
  try {
    await navigator.clipboard.writeText(area.value);
    return true;
  } catch (e) {
    area.focus();
    area.select();
    return document.execCommand('copy');
  }
}

/* ---------- 2. 결과 가져오기 ---------- */

function packImport(redraw) {
  const text = UI.el('textarea');
  text.rows = 5;
  text.value = Pack.answer;
  text.addEventListener('input', function () { Pack.answer = text.value; });
  const files = UI.input('', { type: 'file', accept: '.json,application/json', multiple: true });
  const run = async function (inputs) {
    Pack.report = [];
    let failed = false;
    for (const it of inputs) {
      UI.say('결과를 검사하는 중입니다.');
      try {
        Pack.report.push(await UI.call('importResult', { text: it.text }));
      } catch (e) {
        failed = true;
        Pack.report.push({ packageId: it.name, error: e.message, report: [] });
      }
    }
    if (!failed) Pack.answer = '';
    Pack.picked = null;
    /* 가져온 꾸러미만 치운다. 아직 답을 받지 않은 요청은 남긴다. */
    Pack.made = Pack.made.filter(function (p) {
      return !Pack.report.some(function (r) { return r.packageId === p.packageId && !r.error; });
    });
    UI.say(failed ? '읽지 못한 결과가 있습니다. 아래 내용을 확인해 주세요.' : '결과를 가져왔습니다.' + (Pack.area === '세특' ? ' 「문안 검토」에서 읽고 고쳐 주세요.' : ''), failed);
    redraw();
  };
  files.addEventListener('change', async function () {
    const list = [];
    for (const f of files.files) list.push({ name: f.name, text: await f.text() });
    if (list.length) run(list);
  });
  const parts = [
    UI.field('클로드의 답을 붙여넣으세요', text),
    UI.box('row', [UI.button('결과 가져오기', function (b) {
      b.disabled = true;
      run([{ name: '붙여넣은 결과', text: text.value }]);
    }, 'action'), UI.field('결과 파일 올리기(여러 개 가능)', files)])
  ];
  (Pack.report || []).forEach(function (r) {
    parts.push(UI.el('h3', r.packageId));
    if (r.error) parts.push(UI.el('p', r.error, 'bad'));
    else parts.push(UI.table(['학생', '결과', '분량', '확인할 점'], r.report.map(function (x) {
      return [x.name, x.state, x.size || '', UI.box('notes', x.notes.map(function (n) { return UI.el('p', n); }))];
    })));
  });
  return UI.panel('2. 결과 가져오기', parts);
}

/* ---------- 3. 가져온 초안 ---------- */

function packDrafts(work) {
  const list = work.students.filter(function (s) { return s.draft; });
  if (!list.length) return UI.panel('3. 가져온 초안', [UI.el('p', '아직 가져온 초안이 없습니다.', 'muted')]);
  const evidence = {};
  UI.data.observations.forEach(function (o) { evidence[o.id] = o.text; });
  return UI.panel('3. 가져온 초안', [
    UI.el('p', '자동 검사는 보조 수단입니다. 사실과 맞는지는 교사가 직접 확인해야 합니다. 고치기와 복사는 P7에서 만듭니다.', 'muted')
  ].concat(list.map(function (s) {
    const d = s.draft;
    const box = UI.box('item', [
      UI.el('strong', s.name), UI.el('p', d.version + '번째 문안 · ' + d.chars + '자 / ' + d.bytes + '바이트 · ' + d.status, 'muted')
    ]);
    d.sentences.forEach(function (x) {
      box.append(UI.el('p', x.text), UI.el('p', '근거: ' + (x.evidence.map(function (id) {
        return evidence[id] || '다른 학기 또는 지운 기록';
      }).join(' / ') || '없음') + (x.flags.length ? ' · ' + x.flags.join(', ') : ''), x.flags.length ? 'bad' : 'muted'));
    });
    d.problems.forEach(function (p) { box.appendChild(UI.el('p', '고칠 점: ' + p, 'bad')); });
    d.missing.forEach(function (m) { box.appendChild(UI.el('p', '있으면 좋은 관찰: ' + m)); });
    d.excluded.forEach(function (x) { box.appendChild(UI.el('p', '뺀 근거: ' + (evidence[x.evidence] || '') + ' - ' + x.reason)); });
    return box;
  })));
}
