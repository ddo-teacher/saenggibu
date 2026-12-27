/* 기재규정: 원문과 대조해 한 줄씩 승인한다. */
const RulesPage = { editing: null };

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
    if (!data.rows.length) {
      parts.push(UI.panel('규정', [
        UI.el('p', '아직 규정이 없습니다.'),
        data.hasDefaults ? UI.button(UI.state.year + '학년도 초기값 불러오기', function (b) {
          run(b, 'addDefaultRules', args(), '초기값을 불러왔습니다. 아직 승인되지 않았습니다.');
        }, 'action') : UI.el('p', '이 학년도의 초기값이 없습니다. 아래에서 직접 추가해 주세요.')
      ]));
    } else {
      parts.push(UI.panel('규정 ' + data.rows.length + '줄', data.rows.map(function (r) {
        return RulesPage.editing === r.id ? ruleForm(data, r, run, redraw) : ruleItem(r, run, redraw);
      })));
    }
    if (!RulesPage.editing) parts.push(UI.panel('규정 추가', [ruleForm(data, null, run, redraw)]));
    return parts;
  }));
}

function ruleItem(r, run, redraw) {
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
  return UI.box('item' + (r.approved ? '' : ' negative'), [
    UI.el('strong', r.area + ' · ' + r.type), UI.el('p', r.text + limit, r.unsure ? 'bad' : ''), UI.box('row', buttons)
  ]);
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
