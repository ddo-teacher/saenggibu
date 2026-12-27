/* 문안. 덮어쓰지 않고 버전을 추가한다. */
App.Drafts = (function () {
  const R = App.Repo;

  function sameKey(d, k) {
    return d['학년도'] === k.year && d['학기범위'] === k.range && d['영역'] === k.area &&
      d['과목ID'] === k.subjectId && (!k.studentId || d['학생ID'] === k.studentId);
  }

  function view(d) {
    const extra = JSON.parse(d['문장근거JSON'] || '{}');
    return {
      docId: d['문안ID'], version: Number(d['버전']), studentId: d['학생ID'], text: d['본문'], status: d['상태'],
      author: d['작성방식'], chars: Number(d['글자수']), bytes: Number(d['바이트']), target: Number(d['목표글자']),
      sentences: extra.sentences || [], missing: extra.missing || [], excluded: extra.excluded || [],
      problems: extra.problems || [], from: extra.from || ''
    };
  }

  /* 학생마다 가장 새 버전만 { 학생ID: 문안 }으로 돌려준다. */
  function latest(key) {
    const out = {};
    R.list('문안').filter(function (d) { return sameKey(d, key); }).map(view).forEach(function (d) {
      if (!out[d.studentId] || out[d.studentId].version < d.version) out[d.studentId] = d;
    });
    return out;
  }

  /* 꾸러미에서 온 결과를 이미 저장했는지 본다. from은 「꾸러미ID:학생코드」 */
  function imported(packageId) {
    const out = {};
    R.list('문안', true).forEach(function (d) {
      if (d['문장근거JSON'].indexOf(packageId) < 0) return;
      const from = JSON.parse(d['문장근거JSON']).from || '';
      if (from.indexOf(packageId + ':') === 0) out[from.split(':')[1]] = true;
    });
    return out;
  }

  /* withLock 안에서 부른다. */
  function add(key, items) {
    const rows = R.list('문안', true).filter(function (d) { return sameKey(d, key); });
    const nextId = R.idMaker('문안', '문안ID', 'D');
    R.insert('문안', items.map(function (it) {
      const mine = rows.filter(function (d) { return d['학생ID'] === it.studentId; });
      const version = Math.max.apply(null, [0].concat(mine.map(function (d) { return Number(d['버전']); }))) + 1;
      return {
        '문안ID': mine.length ? mine[0]['문안ID'] : nextId(), '학년도': key.year, '학기범위': key.range,
        '학생ID': it.studentId, '영역': key.area, '과목ID': key.subjectId, '버전': version, '본문': it.text,
        '문장근거JSON': JSON.stringify(it.extra), '글자수': it.chars, '바이트': it.bytes, '목표글자': it.target,
        '상태': '초안', '작성방식': 'AI'
      };
    }));
  }

  return { latest: latest, imported: imported, add: add };
})();
