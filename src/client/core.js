/* 화면 공통 기능. 사용자가 입력한 글은 반드시 textContent로만 표시한다. */
const UI = {
  state: null,
  current: 'home',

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

  el: function (tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  },

  notice: function (text) {
    const box = document.getElementById('notice');
    box.textContent = text || '';
    box.hidden = !text;
  },

  setState: function (state) {
    UI.state = state;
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
      UI.notice('학기를 바꾸지 못했습니다. ' + e.message);
    }
  },

  show: function (id) {
    UI.current = id;
    document.querySelectorAll('#menu button').forEach(function (b) {
      if (b.dataset.id === id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    const page = PAGES.find(function (p) { return p.id === id; });
    const root = document.getElementById('page');
    root.replaceChildren(UI.el('h1', page.title));
    page.render(root);
  },

  start: async function () {
    const menu = document.getElementById('menu');
    PAGES.forEach(function (p) {
      const button = UI.el('button', p.title);
      button.type = 'button';
      button.dataset.id = p.id;
      button.addEventListener('click', function () { UI.show(p.id); });
      menu.appendChild(button);
    });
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
