/*
 * 기재규정. 한도와 금지 항목은 시트에서만 읽는다.
 * 규정ID가 TEST로 시작하는 줄은 가상 학생 시험용이며 실제 학생에게는 쓰지 않는다.
 * 확인하고 승인하는 화면은 P4에서 만든다.
 */
App.Rules = (function () {
  const R = App.Repo;
  /* 시험용 초기값: PRD 2장의 2026학년도 값 */
  const SEED = [
    ['세특', '한도', '과목별 최대 분량', '500', '1500'],
    ['자율활동', '한도', '학년 단위 최대 분량', '500', '1500'],
    ['행특', '한도', '최대 분량', '300', '900'],
    ['공통', '금지', '공인어학시험: 토익, 토플, 텝스, TOEIC, TOEFL, TEPS', '', '']
  ];

  function forArea(year, area) {
    const rows = R.list('기재규정').filter(function (r) {
      return r['학년도'] === year && (r['영역'] === area || r['영역'] === '공통');
    });
    const pick = function (test) {
      const use = rows.filter(function (r) {
        return test ? r['규정ID'].indexOf('TEST') === 0 : r['규정ID'].indexOf('TEST') !== 0 && r['승인일시'];
      });
      const limit = use.find(function (r) { return r['종류'] === '한도' && r['영역'] === area; });
      const maxChars = limit ? Number(limit['최대글자']) : 0;
      const maxBytes = limit ? Number(limit['최대바이트']) : 0;
      if (!(maxChars > 0 && maxBytes > 0)) return null;
      return {
        testOnly: test, maxChars: maxChars, maxBytes: maxBytes,
        rules: use.filter(function (r) { return r['종류'] !== '한도'; })
          .map(function (r) { return { type: r['종류'], text: r['내용'] }; })
      };
    };
    return pick(false) || pick(true);
  }

  function addTest(year) {
    const has = R.list('기재규정').some(function (r) { return r['학년도'] === year && r['규정ID'].indexOf('TEST') === 0; });
    if (has) return;
    const nextId = R.idMaker('기재규정', '규정ID', 'TESTR');
    R.insert('기재규정', SEED.map(function (s) {
      return {
        '규정ID': nextId(), '학년도': year, '영역': s[0], '종류': s[1], '내용': s[2],
        '최대글자': s[3], '최대바이트': s[4], '근거쪽': '시험용'
      };
    }));
  }

  return { forArea: forArea, addTest: addTest };
})();
