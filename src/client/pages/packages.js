/*
 * 클로드와 주고받기. 세특과 행특 메뉴에서 함께 쓴다.
 * 문안은 write.js에서 검토한다.
 */
const Pack = { size: 5 };

function packReset(area, subjectId, range) {
  Object.assign(Pack, {
    area: area, subjectId: subjectId, range: range, activities: null, cautionOk: false, kind: 'draft', target: '', picked: null, preview: null, decisions: {}, asks: {}, made: [], report: null, answer: '',
    handling: {}, changed: false, agreed: false, scenes: {}
  });
}

/* 행특 메뉴 */
const Behavior = { tab: 'pack' };

function behaviorPage(root) {
  root.append(UI.box('chips', [['pack', '1. 클로드 요청'], ['write', '2. 문안 검토']].map(function (t) {
    const b = UI.button(t[1], function () {
      if (!UI.leave()) return;
      Behavior.tab = t[0];
      UI.show('behavior');
    }, 'tab');
    b.setAttribute('aria-pressed', String(Behavior.tab === t[0]));
    return b;
  })), UI.el('p', '담임반 학생의 1·2학기 행특 기록을 함께 씁니다. 기록은 「관찰 기록」에서 「행특 - 담임반」을 골라 넣습니다.', 'muted'),
  Behavior.tab === 'write' ? writePanel('행특', '') : packagePanel('행특', ''));
}

function packagePanel(area, subjectId, range) {
  if (Pack.area !== area || Pack.subjectId !== subjectId || Pack.range !== range) packReset(area, subjectId, range);
  const root = UI.el('div');
  packLoad(root);
  return root;
}

function packArgs(more) {
  return Object.assign(UI.term(), {
    area: Pack.area, subjectId: Pack.subjectId, kind: Pack.kind, targetChars: Pack.target, decisions: Pack.decisions, asks: Pack.asks, handling: Pack.handling,
    range: Pack.range, activities: Pack.kind === 'draft' ? Pack.activities : null, cautionOk: Pack.cautionOk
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

  if (Pack.area === '자율활동' && Pack.kind === 'draft') parts.push(packActivities(work.activities));

  /* 초안은 문안이 없는 학생, 고치기는 걸린 학생을 미리 골라 둔다. */
  const fits = function (s) {
    if (Pack.kind === 'draft') return s.count > 0 && !s.draft;
    if (!s.draft || s.draft.canCopy) return false;
    return Pack.kind === 'factcheck' || s.draft.problems.length > 0;
  };
  const picked = Pack.picked || (Pack.picked = work.students.filter(fits).map(function (s) { return s.id; }));
  const boxes = work.students.map(function (s) {
    const label = UI.check(UI.place(s.place) + ' ' + s.name + ' · 기록 ' + s.count + '건' +
      (s.pending && s.pending.sheets ? ' · 확인 전 기록지 ' + s.pending.sheets + '건' : '') + (s.pending && s.pending.unknown ? ' · 참여 여부를 정하지 않은 활동 ' + s.pending.unknown + '개' : '') +
      (s.limit && s.limit.usedChars ? ' · 다른 학기를 뺀 ' + s.limit.maxChars + '자' : '') +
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
      Object.assign(Pack, { decisions: {}, asks: {}, handling: {}, changed: false, agreed: false, scenes: {}, cautionOk: false });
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

/* 이번 글에 넣을 활동 고르기. 모두 고르면 null로 두어 나중에 더한 활동도 들어가게 한다. */
function packActivities(activities) {
  const boxes = activities.map(function (a) {
    const c = UI.check(a.date + ' ' + a.topic, !Pack.activities || Pack.activities.indexOf(a.id) >= 0);
    c.box.addEventListener('change', function () {
      const chosen = activities.filter(function (x, i) { return boxes[i].box.checked; }).map(function (x) { return x.id; });
      Pack.activities = chosen.length === activities.length ? null : chosen;
    });
    return c;
  });
  return UI.box('', [UI.el('h3', '이번 글에 넣을 활동'),
    boxes.length ? UI.box('list', boxes) : UI.el('p', '이 범위에 등록한 활동이 없습니다. 「1. 활동 등록」에서 등록해 주세요.', 'bad'),
    UI.el('p', '학생이 참여하지 않은 활동은 자동으로 빠집니다.', 'muted')]);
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
  const negatives = Pack.kind === 'factcheck' ? [] : students.reduce(function (all, s) {
    return all.concat(s.negatives.map(function (n) { return { id: s.id, name: s.name, item: n }; }));
  }, []);
  const undecided = negatives.some(function (n) { return !n.item.decided; });
  const cautions = ready.reduce(function (all, s) { return all.concat(s.cautions.map(function (c) { return { name: s.name, text: c.text, word: c.word }; })); }, []);
  const waiting = function () { return ready.filter(function (s) { return s.scenes.length && !Pack.scenes[s.id]; }).length; };
  /* 처리 방식이나 기록을 바꾼 뒤, 바뀐 내용으로 다시 보여 준다. */
  const again = async function (b) {
    b.disabled = true;
    try {
      Pack.preview = await UI.call('previewPackage', packArgs({ studentIds: students.map(function (s) { return s.id; }) }));
      Pack.changed = false;
      UI.say('');
      redraw();
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  };
  const make = UI.button('', async function (b) {
    if (Pack.changed) { again(b); return; }
    b.disabled = true;
    negatives.forEach(function (n) { Pack.handling[n.item.ref] = n.item.handling; });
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
    const left = Pack.changed ? '' : n ? '이름인지 고를 낱말 ' + n + '개가 남았습니다'
      : undecided && !Pack.agreed ? '위의 「부정적 내용 확인」을 먼저 해 주세요'
        : cautions.length && !Pack.cautionOk ? '위의 「학생 본인의 일인지 확인」을 먼저 해 주세요'
        : waiting() ? '특성이 보인 장면을 ' + waiting() + '명 더 확인해 주세요' : '';
    make.textContent = Pack.changed ? '바꾼 방식으로 다시 보기' : left || ready.length + '명의 요청 만들기';
    make.disabled = !Pack.changed && (!!left || !ready.length);
  };
  const line = function (e) { return maskedItem(e, Pack.decisions, refresh); };
  refresh();
  return UI.panel('보낼 내용 보기', [
    UI.el('p', '명단에 없는 사람의 이름은 앱이 찾지 못합니다. 이름이나 개인정보가 남아 있는지 직접 읽어 주세요.', 'bad')
  ].concat(negatives.length ? [packNegatives(negatives, undecided, refresh)] : [], cautions.length ? [packCautions(cautions, refresh)] : [], styleItems.length ? [UI.box('item', [UI.el('h3', '함께 보낼 문체·수업 자료')].concat(styleItems.map(line)))] : [], students.map(function (s) {
    const part = UI.box('item', [UI.el('h3', s.name + (s.skip ? ' - 제외: ' + s.skip : ''))]);
    s.dropped.forEach(function (d) {
      part.appendChild(UI.el('p', '보내지 않음: ' + d.text + ' (민감한 내용 "' + d.word + '", 기재 가능 여부는 별도 규정 확인)', 'bad'));
    });
    if (!s.skip) {
      if (s.scenes.length) part.appendChild(packScene(s, again, refresh));
      part.append.apply(part, s.evidence.map(line));
      if (s.current.length) part.append.apply(part, [UI.el('h3', '지금 문안')].concat(s.current.map(line)));
      s.problems.forEach(function (p) { part.appendChild(UI.el('p', '고칠 점: ' + p)); });
      if (s.avoid.length) part.appendChild(UI.el('p', '피할 표현(다른 학생들이 이미 씀): ' + s.avoid.join(' / '), 'muted'));
    }
    return part;
  }), [UI.box('row', [make, UI.button('돌아가기', function () { Pack.preview = null; Pack.asks = {}; redraw(); })])]));
}

/* 행특의 부정적 기록을 어떻게 쓸지 고르는 칸. 처음 쓰는 기록이 있으면 확인해야 요청을 만들 수 있다. */
const HANDLING = [['순화', '순화해서 작성'], ['제외', '이번 글에서 제외'], ['사실 중심', '사실 중심으로 작성']];

function packNegatives(list, undecided, refresh) {
  const parts = [
    UI.el('h3', '부정적 내용 확인 ' + list.length + '건'),
    UI.el('p', '순화: 사실은 그대로 두고 표현을 부드럽게 씁니다. 사실 중심: 꾸미지 않고 관찰한 사실만 씁니다. 부정적 행동특성은 날짜별 누가 기록을 남겨 두는 것이 좋습니다.', 'muted')
  ];
  list.forEach(function (n) {
    const e = n.item;
    const dated = list.filter(function (x) { return x.id === n.id && x.item.date; }).length;
    const choice = UI.select(HANDLING, e.handling);
    choice.addEventListener('change', function () {
      Pack.handling[e.ref] = choice.value;
      Pack.changed = true;
      refresh();
    });
    parts.push(UI.box('item negative', [
      UI.el('p', n.name + ' - ' + e.text),
      UI.el('p', (e.date ? '기록한 날짜 ' + e.date : '날짜 없음') + ' · 이 학생의 날짜 있는 부정적 기록 ' + dated + '건', e.date ? 'muted' : 'bad'),
      UI.field('처리 방식', choice)
    ]));
  });
  if (undecided) {
    const agree = UI.check('처리 방식을 확인했습니다', Pack.agreed);
    agree.box.addEventListener('change', function () { Pack.agreed = agree.box.checked; refresh(); });
    parts.push(agree);
  }
  return UI.box('item', parts);
}

/* 활동 주제와 같은 민감한 낱말이 든 기록지. 학생이 겪은 일이면 보내지 않아야 한다. */
function packCautions(list, refresh) {
  const ok = UI.check('모두 읽었고 학생 본인이 겪은 일이 아닙니다', Pack.cautionOk);
  ok.box.addEventListener('change', function () { Pack.cautionOk = ok.box.checked; refresh(); });
  return UI.box('item', [UI.el('h3', '학생 본인의 일인지 확인 ' + list.length + '건'),
    UI.el('p', '활동 주제에 있는 민감한 낱말이 기록지에도 있습니다. 배운 내용이면 괜찮지만, 학생이 겪은 일이면 보내지 말고 「2. 기록지 입력」에서 그 부분을 지워 주세요.', 'bad')
  ].concat(list.map(function (c) { return UI.el('p', c.name + ' - ' + c.text + ' ("' + c.word + '")'); }), [ok]));
}

/* 성격 낱말만 있는 학생에게 장면을 먼저 묻는다. */
function packScene(s, again, refresh) {
  const text = UI.input('', { maxLength: 1000, placeholder: '실제로 본 장면' });
  const none = UI.check('떠오르는 장면이 없음(짧게 작성)', Pack.scenes[s.id]);
  none.box.addEventListener('change', function () { Pack.scenes[s.id] = none.box.checked; refresh(); });
  return UI.box('item', [
    UI.el('p', '성격을 나타내는 말만 있습니다(' + s.scenes.join(', ') + '). 이 특성이 보인 장면이 있나요?', 'bad'),
    UI.box('entry', [UI.field(s.name + ' 학생의 장면', text), UI.button('기록에 추가', async function (b) {
      if (!text.value.trim()) { UI.say('장면을 적어 주세요.', true); return; }
      b.disabled = true;
      try {
        const r = await UI.call('saveObservations', { records: [Object.assign(UI.term(), {
          id: obsNewId(), studentId: s.id, area: '행특', subjectId: '', text: text.value, tone: '긍정', kind: '있었던 일', date: '', source: '직접입력'
        })] });
        if (r.failed.length) throw new Error(r.failed[0].error);
        refreshData();
        again(b);
      } catch (e) {
        UI.say(e.message, true);
        b.disabled = false;
      }
    })]), none
  ]);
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
  const box = UI.box('item', [UI.el('p', e.text + (e.handling ? ' (부정 · ' + e.handling + ')' : '') + (e.kind ? ' (' + e.kind + ')' : ''))]);
  if (e.text !== e.original) box.appendChild(UI.el('p', '원래 글: ' + e.original, 'muted'));
  e.suspects.forEach(function (x) {
    const key = e.ref + '|' + x.word;
    const choice = UI.select([['', '골라 주세요'], ['keep', '이름 아님 - 그대로 둠'], ['mask', '이름임 - 가림']], decisions[key] || '');
    choice.dataset.key = key;
    choice.addEventListener('change', function () {
      decisions[key] = choice.value;
      /* 같은 활동이 여러 학생에게 나오면 한 번만 고르면 된다. */
      document.querySelectorAll('select[data-key]').forEach(function (o) { if (o.dataset.key === key) o.value = choice.value; });
      refresh();
    });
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
    UI.say(failed ? '읽지 못한 결과가 있습니다. 아래 내용을 확인해 주세요.' : '결과를 가져왔습니다.' + ' 「문안 검토」에서 읽고 고쳐 주세요.', failed);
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
