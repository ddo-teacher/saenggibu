/* 화면 공통 기능. 사용자가 입력한 글은 반드시 textContent로만 표시한다. */
const UI = {
  state: null,
  data: null,
  current: 'home',
  turn: 0,
  dirty: false,

  /* 저장하지 않은 내용이 있으면 떠나도 되는지 묻는다. */
  leave: function () {
    if (UI.dirty && !confirm('저장하지 않은 내용이 있습니다. 버리고 이동할까요?')) return false;
    UI.dirty = false;
    return true;
  },

  /* 서버 기능 부르기 */
  call: function (name, args) {
    return new Promise(function (resolve, reject) {
      google.script.run
        .withSuccessHandler(function (text) {
          const result = JSON.parse(text);
          if (result.ok) resolve(result.data);
          else reject(new Error(result.error));
        })
        .withFailureHandler(function (e) { reject(new Error(e.message || String(e))); })
        .api(name, JSON.stringify(args || {}));
    });
  },

  term: function () {
    return { year: UI.state.year, semester: UI.state.semester };
  },

  /* 자료를 바꾸고 새 자료로 화면을 다시 그린다. 실패하면 화면을 그대로 두고 false를 돌려준다. */
  change: async function (button, name, args, done) {
    if (button) button.disabled = true;
    const term = UI.term();
    UI.say('저장하는 중입니다.');
    try {
      const reply = await UI.call(name, Object.assign(term, args));
      if (UI.sameTerm(term)) UI.data = reply.data;
      UI.say(typeof done === 'function' ? done(reply.result) : done);
      UI.show(UI.current);
      return true;
    } catch (e) {
      UI.say(e.message, true);
      if (button) button.disabled = false;
      return false;
    }
  },

  sameTerm: function (term) {
    return term.year === UI.state.year && term.semester === UI.state.semester;
  },

  /* ---------- 화면 조각 만들기 ---------- */

  el: function (tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  },

  box: function (className, children) {
    const node = UI.el('div', undefined, className);
    node.append.apply(node, children);
    return node;
  },

  button: function (text, work, className) {
    const node = UI.el('button', text, className || 'plain');
    node.type = 'button';
    node.addEventListener('click', function () { work(node); });
    return node;
  },

  input: function (value, attrs) {
    const node = document.createElement('input');
    Object.assign(node, attrs || {});
    node.value = value || '';
    return node;
  },

  /* options: ['값'] 또는 [['값', '보이는 글']] */
  select: function (options, value) {
    const node = document.createElement('select');
    options.forEach(function (o) {
      const pair = Array.isArray(o) ? o : [o, o];
      const option = UI.el('option', pair[1]);
      option.value = pair[0];
      node.appendChild(option);
    });
    if (value !== undefined) node.value = value;
    return node;
  },

  check: function (text, checked) {
    const label = UI.el('label', undefined, 'check');
    const box = UI.input('', { type: 'checkbox' });
    box.checked = !!checked;
    label.append(box, text);
    label.box = box;
    return label;
  },

  field: function (text, control) {
    const label = UI.el('label', text, 'field');
    label.appendChild(control);
    return label;
  },

  panel: function (title, children) {
    const node = UI.el('section', undefined, 'panel');
    node.appendChild(UI.el('h2', title));
    node.append.apply(node, children || []);
    return node;
  },

  table: function (headers, rows) {
    const table = UI.el('table');
    const head = UI.el('tr');
    headers.forEach(function (h) { head.appendChild(UI.el('th', h)); });
    const thead = UI.el('thead');
    thead.appendChild(head);
    const body = UI.el('tbody');
    rows.forEach(function (cells) {
      const tr = UI.el('tr');
      cells.forEach(function (c) {
        const td = UI.el('td');
        td.append(c instanceof Node ? c : String(c));
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    table.append(thead, body);
    return UI.box('scroll', [table]);
  },

  /* 화면을 다시 그려도 남는 안내 */
  say: function (text, isError) {
    const box = document.getElementById('message');
    box.textContent = text || '';
    box.hidden = !text;
    box.classList.toggle('error', !!isError);
    clearTimeout(UI.sayTimer);
    if (text && !isError) UI.sayTimer = setTimeout(function () { box.hidden = true; }, 5000);
  },

  notice: function (text) {
    const box = document.getElementById('notice');
    box.textContent = text || '';
    box.hidden = !text;
  },

  place: function (s) {
    return s.grade + '-' + s.klass + '-' + s.number;
  },

  /* ---------- 학년도·학기와 메뉴 ---------- */

  setState: function (state) {
    UI.state = state;
    UI.data = null;
    const year = document.getElementById('year');
    year.replaceChildren.apply(year, state.years.map(function (y) {
      const option = UI.el('option', y + '학년도');
      option.value = y;
      return option;
    }));
    year.value = state.year;
    document.getElementById('semester').value = state.semester;
    UI.lockTerm(!state.ready);
    if (state.fallback) {
      UI.notice('새 버전을 불러오지 못해 마지막으로 성공한 ' + state.version + '으로 실행 중입니다. ' + state.problem);
    } else if (!state.ready) {
      UI.notice('아직 초기 설정이 끝나지 않았습니다. 「설정」 메뉴에서 초기 설정을 실행해 주세요.');
    } else {
      UI.notice('');
    }
  },

  lockTerm: function (locked) {
    document.getElementById('year').disabled = locked;
    document.getElementById('semester').disabled = locked;
  },

  changeTerm: async function () {
    const before = UI.state;
    if (!UI.leave()) {
      document.getElementById('year').value = before.year;
      document.getElementById('semester').value = before.semester;
      return;
    }
    const args = {
      year: document.getElementById('year').value,
      semester: document.getElementById('semester').value
    };
    UI.lockTerm(true);
    try {
      UI.setState(await UI.call('setTerm', args));
      UI.show(UI.current);
    } catch (e) {
      UI.setState(before);
      UI.show(UI.current);
      UI.say('학기를 바꾸지 못했습니다. ' + e.message, true);
    }
  },

  show: async function (id) {
    const turn = ++UI.turn;
    UI.current = id;
    document.querySelectorAll('#menu button').forEach(function (b) {
      if (b.dataset.id === id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    const page = PAGES.find(function (p) { return p.id === id; });
    const root = document.getElementById('page');
    if (page.needsData && UI.state.ready && !UI.data) {
      root.replaceChildren(UI.el('h1', page.title), UI.el('p', '불러오는 중입니다.', 'muted'));
      const term = UI.term();
      try {
        const data = await UI.call('getData', term);
        if (UI.sameTerm(term)) UI.data = data;
      } catch (e) {
        if (turn === UI.turn) root.replaceChildren(UI.el('h1', page.title), UI.el('p', '불러오지 못했습니다. ' + e.message));
        return;
      }
      if (turn !== UI.turn) return;
    }
    root.replaceChildren(UI.el('h1', page.title));
    if (page.needsData && !UI.state.ready) {
      root.appendChild(UI.el('p', '「설정」에서 초기 설정을 먼저 실행해 주세요.'));
      return;
    }
    page.render(root);
  },

  start: async function () {
    const menu = document.getElementById('menu');
    PAGES.forEach(function (p) {
      const button = UI.button(p.title, function () { if (UI.leave()) UI.show(p.id); });
      button.className = '';
      button.dataset.id = p.id;
      menu.appendChild(button);
    });
    window.addEventListener('beforeunload', function (e) { if (UI.dirty) e.preventDefault(); });
    document.getElementById('year').addEventListener('change', UI.changeTerm);
    document.getElementById('semester').addEventListener('change', UI.changeTerm);
    try {
      UI.setState(await UI.call('getState'));
      UI.show(UI.current);
    } catch (e) {
      UI.notice('앱을 시작하지 못했습니다. ' + e.message);
    }
  }
};
