/* 나의 문체: 예시 등록과 문체 카드 */
const StylePage = { target: '행특|', text: '', hide: '', standard: '', items: null, decisions: {}, ask: null, made: null, answer: '' };

function stylePage(root) {
  const targets = [['세특|', '세특 전체']].concat(UI.data.subjects.map(function (s) {
    return ['세특|' + s.id, '세특 - ' + s.grade + '학년 ' + s.name];
  }), [['자율활동|', '자율활동'], ['행특|', '행특']]);
  if (!targets.some(function (t) { return t[0] === StylePage.target; })) StylePage.target = '행특|';
  const target = UI.select(targets, StylePage.target);
  target.addEventListener('change', function () {
    Object.assign(StylePage, { target: target.value, items: null, ask: null, made: null, answer: '', decisions: {} });
    UI.show('style');
  });
  root.append(UI.field('어떤 글의 문체인가요?', target), ownDataPage(function () {
    return UI.call('getStyle', styleArgs());
  }, function (data, run, redraw) {
    if (StylePage.items) return [stylePreview(run, redraw)];
    if (StylePage.ask) return [styleAsk(redraw)];
    return [styleExamples(data, run), styleAdd(redraw), styleCard(data, run, redraw)];
  }));
}

function styleArgs(more) {
  const t = StylePage.target.split('|');
  return Object.assign(UI.term(), { area: t[0], subjectId: t[1] }, more);
}

function styleExamples(data, run) {
  const n = data.examples.length;
  const parts = [UI.el('p', n >= 3 ? '문체를 만들기에 충분합니다.' : n ? '예시가 ' + n + '개라 문체 반영이 약할 수 있습니다. 3개 이상을 권합니다.' : '등록한 예시가 없습니다. 3개 이상을 권합니다.', n >= 3 ? 'muted' : 'bad')];
  return UI.panel('등록한 예시 ' + n + '개', parts.concat(data.examples.map(function (e) {
    return UI.box('item', [
      UI.el('p', e.text), UI.box('row', [
        UI.el('span', e.text.length + '자' + (e.standard ? ' · ' + e.standard : ''), 'muted'),
        UI.button('삭제', function (b) {
          if (confirm('이 예시를 삭제할까요?')) run(b, 'removeExample', styleArgs({ id: e.id }), '예시를 삭제했습니다.');
        })
      ])
    ]);
  })));
}

/* ---------- 예시 추가 ---------- */

function styleAdd(redraw) {
  const bind = function (node, key) {
    node.value = StylePage[key];
    node.addEventListener('input', function () { StylePage[key] = node.value; });
    return node;
  };
  const text = bind(UI.el('textarea'), 'text');
  text.rows = 6;
  const hide = bind(UI.input('', { placeholder: '예: 홍길동, 길동' }), 'hide');
  const standard = bind(UI.input('', { maxLength: 200 }), 'standard');
  const fields = [UI.field('더 가릴 낱말(쉼표로 구분)', hide)];
  if (StylePage.target.indexOf('세특') === 0) fields.push(UI.field('성취기준(선택)', standard));
  return UI.panel('예시 추가', [
    UI.el('p', '예전에 직접 쓴 글을 붙여넣으세요. 여러 개는 사이에 빈 줄을 넣습니다. 이름은 저장하기 전에 가립니다.', 'muted'),
    UI.field('예시 글', text), UI.box('row', fields),
    UI.el('p', '졸업생처럼 명단에 없는 이름은 앱이 다 찾지 못합니다. 「더 가릴 낱말」에 적어 주세요.', 'muted'),
    UI.button('이름 확인하기', async function (b) {
      b.disabled = true;
      try {
        StylePage.decisions = {};
        StylePage.items = (await UI.call('previewExamples', styleArgs({ text: text.value, hide: hide.value }))).items;
        UI.say('');
        redraw();
      } catch (e) {
        UI.say(e.message, true);
        b.disabled = false;
      }
    }, 'action')
  ]);
}

/* 이름인지 고를 낱말이 남아 있는 동안 단추를 잠근다. */
function chooser(items, decisions, label, work) {
  const go = UI.button('', work, 'action');
  const refresh = function () {
    const n = items.reduce(function (sum, e) {
      return sum + e.suspects.filter(function (x) { return !decisions[e.ref + '|' + x.word]; }).length;
    }, 0);
    go.textContent = n ? '이름인지 고를 낱말 ' + n + '개가 남았습니다' : label;
    go.disabled = n > 0;
  };
  refresh();
  return { button: go, items: items.map(function (e) { return maskedItem(e, decisions, refresh); }) };
}

function stylePreview(run, redraw) {
  const c = chooser(StylePage.items, StylePage.decisions, '예시 ' + StylePage.items.length + '개 저장', async function (b) {
    const items = StylePage.items;
    StylePage.items = null;
    const ok = await run(b, 'addExamples', styleArgs({
      text: StylePage.text, hide: StylePage.hide, standard: StylePage.standard, decisions: StylePage.decisions
    }), '예시를 저장했습니다.');
    if (ok) { StylePage.text = StylePage.hide = StylePage.standard = ''; UI.show('style'); } else StylePage.items = items;
  });
  return UI.panel('저장할 내용 확인', [
    UI.el('p', '이름이나 개인정보가 남아 있는지 직접 읽어 주세요. 남아 있으면 돌아가서 「더 가릴 낱말」에 적으세요.', 'bad')
  ].concat(c.items, [UI.box('row', [c.button, UI.button('돌아가기', function () { StylePage.items = null; redraw(); })])]));
}

/* ---------- 문체 카드 ---------- */

async function makeStyleRequest(b, redraw) {
  b.disabled = true;
  try {
    const r = await UI.call('createStylePackage', styleArgs({ decisions: StylePage.decisions }));
    StylePage.ask = r.ask || null;
    StylePage.made = r.ask ? null : r;
    UI.say(r.ask ? '' : '요청을 만들었습니다. 복사해서 클로드 새 채팅에 붙여넣으세요.');
    redraw();
  } catch (e) {
    UI.say(e.message, true);
    b.disabled = false;
  }
}

function styleAsk(redraw) {
  const c = chooser(StylePage.ask, StylePage.decisions, '요청 만들기', function (b) { makeStyleRequest(b, redraw); });
  return UI.panel('보낼 내용 보기', c.items.concat([
    UI.box('row', [c.button, UI.button('돌아가기', function () { StylePage.ask = null; redraw(); })])
  ]));
}

function styleCard(data, run, redraw) {
  const card = UI.el('textarea');
  card.rows = 9;
  card.value = data.card;
  const parts = [
    UI.el('p', '문체 카드는 내 글의 특징을 정리한 것입니다. 클로드로 만든 뒤 직접 고치거나, 처음부터 직접 써도 됩니다.', 'muted'),
    UI.field('문체 카드' + (data.cardTime ? ' (' + data.cardTime + ' 저장)' : ''), card),
    UI.button('문체 카드 저장', function (b) { run(b, 'saveStyleCard', styleArgs({ card: card.value }), '문체 카드를 저장했습니다.'); }, 'action'),
    UI.el('h3', '클로드로 문체 카드 만들기')
  ];
  const make = UI.button('문체 카드 요청 만들기', function (b) { StylePage.decisions = {}; makeStyleRequest(b, redraw); });
  make.disabled = !data.examples.length;
  parts.push(make);
  if (StylePage.made) {
    const text = UI.el('textarea');
    text.rows = 4;
    text.readOnly = true;
    text.value = StylePage.made.text;
    text.setAttribute('aria-label', '문체 카드 요청 내용');
    parts.push(UI.el('p', StylePage.made.packageId + ' · 예시 ' + StylePage.made.count + '개'), copyButton('요청 복사', text), text);
  }
  const answer = UI.el('textarea');
  answer.rows = 4;
  answer.value = StylePage.answer;
  answer.addEventListener('input', function () { StylePage.answer = answer.value; });
  parts.push(UI.field('클로드의 답을 붙여넣으세요', answer), UI.button('문체 카드 가져오기', async function (b) {
    if (data.card && !confirm('지금 문체 카드를 새 카드로 바꿀까요?')) return;
    b.disabled = true;
    try {
      const r = await UI.call('importResult', { text: answer.value });
      StylePage.answer = '';
      StylePage.made = null;
      UI.say(r.report[0].name === '문체 카드' ? '문체 카드를 가져왔습니다. 읽어 보고 고쳐 주세요.' : '문안 결과를 가져왔습니다. 해당 메뉴에서 확인해 주세요.');
      UI.show('style');
    } catch (e) {
      UI.say(e.message, true);
      b.disabled = false;
    }
  }));
  return UI.panel('문체 카드', parts);
}
