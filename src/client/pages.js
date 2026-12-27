/* 메뉴와 화면 목록. 아직 만들지 않은 화면은 준비 중으로 표시한다. */
function emptyPage(root) {
  const s = UI.state;
  if (s.ready) root.appendChild(UI.el('p', s.year + '학년도 ' + s.semester + '학기'));
  root.appendChild(UI.el('p', '준비 중인 화면입니다.', 'muted'));
}

function settingsPage(root) {
  root.appendChild(UI.el('p', '실행 중인 버전: ' + UI.state.version));
  root.appendChild(UI.el('p', '초기 설정은 없는 시트만 만듭니다. 이미 있는 시트와 자료는 바꾸지 않습니다.', 'muted'));
  const button = UI.el('button', '초기 설정 실행', 'action');
  const result = UI.el('p');
  button.type = 'button';
  result.setAttribute('role', 'status');
  button.addEventListener('click', async function () {
    button.disabled = true;
    result.textContent = '실행 중입니다.';
    try {
      const done = await UI.call('setup');
      UI.setState(await UI.call('getState'));
      result.textContent = done.message;
    } catch (e) {
      result.textContent = '초기 설정을 하지 못했습니다. ' + e.message;
    }
    button.disabled = false;
  });
  root.append(button, result);
}

const PAGES = [
  { id: 'home', title: '홈', render: emptyPage },
  { id: 'students', title: '학생 명단', render: emptyPage },
  { id: 'observations', title: '관찰 기록', render: emptyPage },
  { id: 'subject', title: '세특', render: emptyPage },
  { id: 'activity', title: '자율활동', render: emptyPage },
  { id: 'behavior', title: '행특', render: emptyPage },
  { id: 'style', title: '나의 문체', render: emptyPage },
  { id: 'rules', title: '기재규정', render: emptyPage },
  { id: 'settings', title: '설정', render: settingsPage }
];

UI.start();
