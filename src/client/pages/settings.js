/* 설정: 초기 설정, 백업과 되돌리기, 가상 학생 */
const Restore = { data: null, preview: null };

function settingsPage(root) {
  root.append(setupPanel());
  if (UI.state.ready) root.append(schoolPanel(), backupPanel(), testPanel());
}

function setupPanel() {
  const result = UI.el('p');
  result.setAttribute('role', 'status');
  return UI.panel('앱 정보', [
    UI.el('p', '실행 중인 버전: ' + UI.state.version),
    UI.el('p', '초기 설정은 없는 시트만 만듭니다. 이미 있는 시트와 자료는 바꾸지 않습니다.', 'muted'),
    UI.button('초기 설정 실행', async function (button) {
      button.disabled = true;
      result.textContent = '실행 중입니다.';
      try {
        const done = await UI.call('setup');
        UI.setState(await UI.call('getState'));
        UI.say(done.message);
        UI.show('settings');
      } catch (e) {
        result.textContent = '초기 설정을 하지 못했습니다. ' + e.message;
        button.disabled = false;
      }
    }, 'action'),
    result
  ]);
}

function schoolPanel() {
  const school = UI.input(UI.state.school, { maxLength: 200 });
  return UI.panel('가릴 학교명', [
    UI.el('p', '클로드에 보내기 전에 관찰 기록 속 학교명을 가립니다. 줄여 부르는 이름도 쉼표로 이어 적으세요. 시트에만 저장됩니다.', 'muted'),
    UI.box('row', [UI.field('학교명', school), UI.button('학교명 저장', async function (b) {
      b.disabled = true;
      try {
        UI.setState(await UI.call('saveSchool', { school: school.value }));
        UI.say('학교명을 저장했습니다.');
      } catch (e) {
        UI.say(e.message, true);
      }
      b.disabled = false;
    }, 'action')])
  ]);
}

async function downloadBackup() {
  const data = await UI.call('createBackup');
  saveFile('생기부백업_' + data.createdAt.replace(' ', '_').replace(/:/g, '') + '.json', JSON.stringify(data));
}

function saveFile(name, text) {
  saveBlob(name, new Blob([text], { type: 'application/json' }));
}

function saveBlob(name, blob) {
  const link = UI.el('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(function () { URL.revokeObjectURL(link.href); }, 60000);
}

function backupPanel() {
  const file = UI.input('', { type: 'file', accept: '.json,application/json' });
  const parts = [
    UI.el('p', '백업 파일에는 학생 이름과 관찰 기록이 들어 있습니다. 다른 사람에게 보내거나 saenggibu 폴더에 두지 마세요.'),
    UI.button('백업 내려받기', async function (b) {
      b.disabled = true;
      try {
        await downloadBackup();
        UI.say('백업 파일을 만들었습니다. 내려받은 파일이 있는지 확인해 주세요.');
      } catch (e) {
        UI.say('백업하지 못했습니다. ' + e.message, true);
      }
      b.disabled = false;
    }, 'action'),
    UI.el('h3', '백업으로 되돌리기'),
    UI.field('백업 파일', file)
  ];
  file.addEventListener('change', async function () {
    if (!file.files[0]) return;
    try {
      if (Obs.queue.length) throw new Error('아직 저장 중인 관찰 기록이 있습니다. 저장이 끝난 뒤 다시 골라 주세요.');
      let data;
      try {
        data = JSON.parse(await file.files[0].text());
      } catch (e) {
        throw new Error('파일을 읽을 수 없습니다. 이 앱에서 내려받은 백업 파일인지 확인해 주세요.');
      }
      Restore.preview = await UI.call('previewRestore', { data: data });
      Restore.data = data;
      UI.say('');
    } catch (e) {
      Restore.preview = Restore.data = null;
      UI.say(e.message, true);
    }
    UI.show('settings');
  });
  if (Restore.preview) parts.push(restorePreview());
  return UI.panel('백업', parts);
}

function restorePreview() {
  const p = Restore.preview;
  const close = function () { Restore.data = Restore.preview = null; UI.show('settings'); };
  return UI.box('item', [
    UI.el('p', '백업한 때: ' + p.createdAt),
    p.rows.length ? UI.table(['시트', '지금', '되돌린 뒤'], p.rows.map(function (r) {
      return [r.name, r.before + '건', r.after + '건'];
    })) : UI.el('p', '지금과 백업 모두 자료가 없습니다.'),
    UI.el('p', '백업한 뒤에 넣은 자료는 사라집니다. 누르면 지금 자료를 먼저 파일로 내려받습니다.', 'bad'),
    UI.box('row', [
      UI.button('지금 자료를 내려받고 되돌리기', async function (b) {
        b.disabled = true;
        try {
          await downloadBackup();
          if (!confirm('지금 자료의 백업 파일이 내려받아졌나요?\n확인을 누르면 고른 백업으로 되돌립니다.')) { b.disabled = false; return; }
          UI.say('되돌리는 중입니다. 창을 닫지 마세요.');
          await UI.call('restoreBackup', { data: Restore.data });
          UI.setState(await UI.call('getState'));
          UI.say('백업한 때의 자료로 되돌렸습니다.');
          close();
        } catch (e) {
          UI.say(e.message, true);
          b.disabled = false;
        }
      }, 'action'),
      UI.button('취소', close)
    ])
  ]);
}

function testPanel() {
  return UI.panel('가상 학생', [
    UI.el('p', '1학년 99반에 가상 학생 10명과 「가상 과목」, 예시 관찰 기록을 만들어 시험합니다. 지울 때 실제 학생의 자료는 바꾸지 않습니다.', 'muted'),
    UI.box('row', [
      UI.button('가상 학생 10명 만들기', function (b) {
        UI.change(b, 'createTestData', {}, '가상 학생 10명과 가상 과목을 만들었습니다.');
      }),
      UI.button('가상 학생 지우기', function (b) {
        if (confirm('가상 학생과 그 학생들의 관찰 기록을 지울까요?')) UI.change(b, 'removeTestData', {}, '가상 학생을 지웠습니다.');
      })
    ])
  ]);
}
