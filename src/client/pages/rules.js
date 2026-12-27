/* 기재규정: 원문과 대조해 한 줄씩 승인한다. */
const RulesPage = { editing: null, busy: false, pages: '', made: null, answer: '', report: null, word: '', found: null, open: {} };

/* 자기 자료를 따로 불러오는 화면의 공통 틀. draw(자료, 실행)이 화면 조각들을 돌려준다. */
function ownDataPage(load, draw) {
  const root = UI.el('div');
  const show = function (data) {
    const run = async function (button, name, args, done) {
      if (button) button.disabled = true;
      UI.say('저장하는 중입니다.');
      try {
        const next = await UI.call(name, args);
        UI.say(done);
        show(next);
        return true;
      } catch (e) {
        UI.say(e.message, true);
        if (button) button.disabled = false;
        return false;
      }
    };
    root.replaceChildren.apply(root, draw(data, run, function () { show(data); }));
  };
  root.appendChild(UI.el('p', '불러오는 중입니다.', 'muted'));
  load().then(show, function (e) { root.replaceChildren(UI.el('p', '불러오지 못했습니다. ' + e.message, 'bad')); });
  return root;
}

function rulesPage(root) {
  const args = function (more) { return Object.assign(UI.term(), more); };
  root.appendChild(ownDataPage(function () { return UI.call('getRules', UI.term()); }, function (data, run, redraw) {
    const parts = [UI.panel(UI.state.year + '학년도 준비 상태', data.status.map(function (s) {
      return UI.el('p', s.area + ': ' + (s.ready ? '승인 완료' : s.waiting ? '승인할 규정 ' + s.waiting + '줄 남음' : '한도가 없습니다'), s.ready ? '' : 'bad');
    }).concat([UI.el('p', '해당 영역과 「공통」의 모든 줄을 승인해야 실제 학생의 문안을 쓸 수 있습니다. 기재요령 원문을 보며 한 줄씩 확인하세요.', 'muted')]))];
    parts.push(ruleDocPanel(data, redraw));
    if (data.doc) parts.push(ruleAskPanel(redraw), ruleFindPanel(redraw));
    if (!data.rows.length) {
      parts.push(UI.panel('규정', [
        UI.el('p', '아직 규정이 없습니다.'),
        data.hasDefaults ? UI.button(UI.state.year + '학년도 초기값 불러오기', function (b) {
          run(b, 'addDefaultRules', args(), '초기값을 불러왔습니다. 아직 승인되지 않았습니다.');
        }, 'action') : UI.el('p', '이 학년도의 초기값이 없습니다. 아래에서 직접 추가해 주세요.')
      ]));
    } else {
      parts.push(UI.panel('규정 ' + data.rows.length + '줄', data.rows.map(function (r) {
        return RulesPage.editing === r.id ? ruleForm(data, r, run, redraw) : ruleItem(r, run, redraw, data.doc);
      })));
    }
    if (!RulesPage.editing) parts.push(UI.panel('규정 추가', [ruleForm(data, null, run, redraw)]));
    return parts;
  }));
}

/* ---------- 기재요령 파일 ---------- */

function ruleDocPanel(data, redraw) {
  const year = UI.state.year;
  if (RulesPage.busy) return UI.panel(year + '학년도 기재요령 파일', [UI.el('p', '파일을 읽는 중입니다. 창을 닫지 마세요.', 'muted')]);
  const file = UI.input('', { type: 'file', accept: '.pdf,application/pdf' });
  const take = async function (f) {
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) { UI.say('PDF 파일만 읽을 수 있습니다. 한글(HWP) 파일은 한글에서 PDF로 저장한 뒤 올려 주세요.', true); return; }
    if (data.doc && !confirm(year + '학년도 기재요령을 이 파일로 바꿀까요? 이미 승인한 규정은 그대로 남습니다.')) return;
    RulesPage.busy = true;
    redraw();
    try {
      const args = { year: year, name: f.name, pages: await ruleDocText(f) };
      UI.say('저장하는 중입니다.');
      const reply = await UI.call('saveRuleDoc', args);
      if (reply.ask) {
        if (!confirm(reply.ask.join('\n') + '\n그래도 ' + year + '학년도 기재요령으로 등록할까요?')) throw new Error('등록하지 않았습니다.');
        await UI.call('saveRuleDoc', Object.assign(args, { force: true }));
      }
      Object.assign(RulesPage, { made: null, answer: '', report: null, found: null, open: {} });
      UI.say(year + '학년도 기재요령을 등록했습니다.');
    } catch (e) {
      UI.say(e.message, true);
    }
    RulesPage.busy = false;
    if (UI.current === 'rules') UI.show('rules');
  };
  file.addEventListener('change', function () { take(file.files[0]); });
  const drop = UI.box('drop', [UI.el('p', '여기에 PDF 파일을 끌어다 놓거나 아래에서 고르세요.'), UI.field(data.doc ? '다른 파일로 바꾸기' : '기재요령 PDF', file)]);
  drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('on'); });
  drop.addEventListener('dragleave', function () { drop.classList.remove('on'); });
  drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('on'); take(e.dataTransfer.files[0]); });
  return UI.panel(year + '학년도 기재요령 파일', [
    data.doc ? UI.el('p', '등록됨: ' + data.doc.name + ' · ' + data.doc.pages + '쪽 · ' + data.doc.time) : UI.el('p', '「' + year + '학년도 학교생활기록부 기재요령(고등학교)」 PDF를 등록하면 이 학년도의 규정을 찾아 정리할 수 있습니다.'),
    UI.el('p', '파일의 글자만 내 구글 시트에 저장합니다. 학년도마다 하나씩 따로 기억합니다.', 'muted'), drop
  ]);
}

async function ruleDocText(file) {
  const pdf = await openPdf(file);
  const pages = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      if (n % 10 === 1) UI.say('글자를 읽는 중입니다. ' + n + ' / ' + pdf.numPages + '쪽');
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      pages.push(content.items.map(function (i) { return i.str + (i.hasEOL ? '\n' : ''); }).join(''));
      page.cleanup();
    }
  } finally {
    pdf.destroy();
  }
  return pages;
}

/* ---------- 규정 찾아 정리하기 ---------- */

function ruleAskPanel(redraw) {
  const pages = UI.input(RulesPage.pages, { placeholder: '예: 35-42, 50' });
  pages.addEventListener('input', function () { RulesPage.pages = pages.value; });
  const parts = [
    UI.el('p', '앱이 관련 쪽을 골라 클로드에 보낼 요청을 만듭니다. 클로드가 찾은 규정은 원문에 그 문장이 있을 때만 아래 목록에 들어가고, 승인하기 전에는 쓰이지 않습니다.', 'muted'),
    UI.box('row', [UI.field('꼭 넣을 PDF 쪽(선택)', pages), UI.button('규정 정리 요청 만들기', async function (b) {
      b.disabled = true;
      try {
        RulesPage.made = (await UI.call('createRulePackages', { year: UI.state.year, pages: pages.value })).made;
        RulesPage.report = null;
        UI.say('요청 ' + RulesPage.made.length + '개를 만들었습니다.');
      } catch (e) {
        UI.say(e.message, true);
      }
      redraw();
    }, 'action')])
  ];
  (RulesPage.made || []).forEach(function (m, i) {
    const text = UI.el('textarea');
    text.rows = 3;
    text.readOnly = true;
    text.value = m.text;
    text.setAttribute('aria-label', (i + 1) + '번째 요청 내용');
    parts.push(UI.box('item', [UI.el('strong', '요청 ' + (i + 1) + ' / ' + RulesPage.made.length + (m.done ? ' · 가져옴' : '')),
      UI.el('p', 'PDF ' + m.pages.join(', ') + '쪽', 'muted'), copyButton('요청 복사(클로드 새 채팅)', text), text]));
  });
  const answer = UI.el('textarea');
  answer.rows = 4;
  answer.value = RulesPage.answer;
  answer.addEventListener('input', function () { RulesPage.answer = answer.value; });
  parts.push(UI.field('클로드의 답을 하나씩 붙여넣으세요', answer), UI.button('결과 가져오기', async function (b) {
    b.disabled = true;
    try {
      const r = await UI.call('importResult', { text: answer.value });
      (RulesPage.made || []).forEach(function (m) { if (m.packageId === r.packageId) m.done = true; });
      RulesPage.report = r.report;
      RulesPage.answer = '';
      UI.say('규정 ' + r.saved + '줄을 가져왔습니다. 원문과 비교한 뒤 승인해 주세요.');
      if (UI.current === 'rules') UI.show('rules');
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  }, 'action'));
  if (RulesPage.report) {
    const table = UI.table(['결과', '규정', '확인할 점'], RulesPage.report.map(function (x) {
      return [UI.el('span', x.state, x.state === '확인 필요' || x.state === '넣지 않음' ? 'bad' : ''), UI.el('div', x.name, 'notes'), UI.el('div', x.notes.join(' '), 'notes')];
    }));
    parts.push(RulesPage.report.length ? table : UI.el('p', '이 요청의 쪽에서는 규정을 찾지 못했습니다.'));
  }
  return UI.panel('기재요령에서 규정 정리하기', parts);
}

/* ---------- 원문 찾기 ---------- */

/* 그 쪽의 글을 펼치고 접는 단추 */
function rulePageButton(page, key, redraw) {
  const open = RulesPage.open[key];
  const button = UI.button(open ? '접기' : 'PDF ' + page + '쪽 원문 보기', async function (b) {
    if (open) { delete RulesPage.open[key]; redraw(); return; }
    b.disabled = true;
    try {
      RulesPage.open[key] = (await UI.call('findInRuleDoc', { year: UI.state.year, page: page })).text || '이 쪽에는 글자가 없습니다.';
      redraw();
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  });
  return open ? UI.box('', [button, UI.el('p', open, 'source')]) : button;
}

function ruleFindPanel(redraw) {
  const word = UI.input(RulesPage.word, { maxLength: 40, placeholder: '예: 자격증' });
  const go = async function () {
    RulesPage.word = word.value;
    try {
      RulesPage.found = await UI.call('findInRuleDoc', { year: UI.state.year, word: word.value });
      UI.say('');
      redraw();
    } catch (e) {
      UI.say(e.message, true);
    }
  };
  word.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) go(); });
  const parts = [UI.box('row', [UI.field('찾을 말', word), UI.button('원문에서 찾기', go)])];
  if (RulesPage.found) {
    const f = RulesPage.found;
    parts.push(UI.el('p', f.total ? '이 말이 있는 쪽: 모두 ' + f.total + '개' + (f.total > f.hits.length ? ' (앞의 ' + f.hits.length + '개만 보여 줍니다)' : '') : '찾지 못했습니다.'));
    parts.push(UI.box('list', f.hits.map(function (h) {
      return UI.box('item', [UI.el('p', '… ' + h.text + ' …'), rulePageButton(h.page, 'f' + h.page, redraw)]);
    })));
  }
  return UI.panel('기재요령 원문 찾기', parts);
}

/* ---------- 규정 한 줄 ---------- */

function ruleItem(r, run, redraw, doc) {
  const args = function (more) { return Object.assign(UI.term(), { id: r.id }, more); };
  const page = UI.input(r.page, { size: 8, maxLength: 40, placeholder: '예: 112쪽' });
  const buttons = [];
  if (r.approved) {
    buttons.push(UI.el('span', '승인됨 · 근거 ' + r.page), UI.button('승인 취소', function (b) {
      run(b, 'unapproveRule', args(), '승인을 취소했습니다.');
    }));
  } else if (!r.unsure) {
    buttons.push(UI.field('근거 쪽', page), UI.button('원문과 같음 - 승인', function (b) {
      run(b, 'approveRule', args({ page: page.value }), '승인했습니다.');
    }, 'action'));
  }
  buttons.push(UI.button('고치기', function () { RulesPage.editing = r.id; redraw(); }), UI.button('삭제', function (b) {
    if (confirm('이 규정을 삭제할까요?\n' + r.text)) run(b, 'removeRule', args(), '규정을 삭제했습니다.');
  }));
  const limit = r.type === '한도' ? ' · ' + r.maxChars + '자, ' + r.maxBytes + '바이트' : '';
  const parts = [UI.el('strong', r.area + ' · ' + r.type), UI.el('p', r.text + limit, r.unsure ? 'bad' : '')];
  const at = r.page.match(/^PDF (\d+)쪽$/);
  if (r.quote) parts.push(UI.el('p', '원문(' + r.page + '): "' + r.quote + '"', 'source'));
  if (doc && at) parts.push(rulePageButton(Number(at[1]), r.id, redraw));
  if (r.unsure && doc) parts.push(UI.el('p', '기재요령에서 가져온 줄이 이 내용을 담고 있으면 이 줄은 삭제하세요. 없으면 「원문 찾기」로 확인해 고쳐 주세요.', 'muted'));
  return UI.box('item' + (r.approved ? '' : ' negative'), parts.concat(UI.box('row', buttons)));
}

function ruleForm(data, old, run, redraw) {
  const r = old || { area: '공통', type: '금지', text: '', maxChars: '', maxBytes: '', page: '' };
  const area = UI.select(data.areas, r.area);
  const type = UI.select(data.types, r.type);
  const text = UI.el('textarea');
  text.rows = 2;
  text.value = r.text;
  const chars = UI.input(r.maxChars, { inputMode: 'numeric', size: 6 });
  const bytes = UI.input(r.maxBytes, { inputMode: 'numeric', size: 6 });
  const page = UI.input(r.page, { size: 8, maxLength: 40 });
  const limits = UI.box('row', [UI.field('최대 글자', chars), UI.field('최대 바이트', bytes)]);
  const refresh = function () { limits.hidden = type.value !== '한도'; };
  type.addEventListener('change', refresh);
  refresh();
  const buttons = [UI.button(old ? '고친 내용 저장' : '추가', async function (b) {
    const editing = RulesPage.editing;
    RulesPage.editing = null;
    const ok = await run(b, 'saveRule', Object.assign(UI.term(), {
      id: old ? old.id : '', area: area.value, type: type.value, text: text.value,
      maxChars: chars.value.trim(), maxBytes: bytes.value.trim(), page: page.value
    }), '저장했습니다. 원문과 대조한 뒤 승인해 주세요.');
    if (!ok) RulesPage.editing = editing;
  }, 'action')];
  if (old) buttons.push(UI.button('취소', function () { RulesPage.editing = null; redraw(); }));
  return UI.box('item', [
    UI.box('row', [UI.field('영역', area), UI.field('종류', type), UI.field('근거 쪽', page)]),
    UI.field('내용', text), limits,
    UI.el('p', '금지할 낱말을 앱이 찾게 하려면 「설명: 낱말1, 낱말2」처럼 적으세요. 원문을 확인한 줄에서는 "기재요령 확인 필요" 표시를 지우세요.', 'muted'),
    UI.box('row', buttons)
  ]);
}
