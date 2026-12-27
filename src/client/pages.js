/* 메뉴와 화면 목록. 아직 만들지 않은 화면은 준비 중으로 표시한다. */
function emptyPage(root) {
  const s = UI.state;
  if (s.ready) root.appendChild(UI.el('p', s.year + '학년도 ' + s.semester + '학기'));
  root.appendChild(UI.el('p', '준비 중인 화면입니다.', 'muted'));
}

const PAGES = [
  { id: 'home', title: '홈', render: emptyPage },
  { id: 'students', title: '학생 명단', render: studentsPage, needsData: true },
  { id: 'observations', title: '관찰 기록', render: observationsPage, needsData: true },
  { id: 'subject', title: '세특', render: subjectsPage, needsData: true },
  { id: 'activity', title: '자율활동', render: activitiesPage, needsData: true },
  { id: 'behavior', title: '행특', render: behaviorPage, needsData: true },
  { id: 'style', title: '나의 문체', render: stylePage, needsData: true },
  { id: 'rules', title: '기재규정', render: rulesPage, needsData: true },
  { id: 'settings', title: '설정', render: settingsPage }
];

UI.start();
