/* 나의 문체(PRD 4.4). 예시는 이름을 가린 뒤에만 저장한다. */
App.Style = (function () {
  const AREAS = ['세특', '자율활동', '행특'];
  const MAX_USED = 3;
  const R = App.Repo;
  /* 명단에 없는 이름을 짐작할 때 쓰는 흔한 성 */
  const FAMILY = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진';
  const isTest = function (r) { return r['예시ID'].indexOf('TEST') === 0; };

  /* subjectId가 비어 있으면 그 영역 전체에 쓰는 예시다. */
  function keyOf(args) {
    if (AREAS.indexOf(args.area) < 0) throw new Error('영역을 골라 주세요.');
    const subjectId = args.area === '세특' ? String(args.subjectId || '') : '';
    if (subjectId) App.Subjects.requireOpen(subjectId, String(args.year));
    return { area: args.area, subjectId: subjectId };
  }

  function examplesOf(area, subjectIds) {
    return R.list('문체예시').filter(function (e) {
      return e['영역'] === area && subjectIds.indexOf(e['과목ID']) >= 0;
    });
  }

  function cardRow(area, subjectId) {
    return R.list('문체카드').find(function (c) { return c['영역'] === area && c['과목ID'] === subjectId; });
  }

  function view(args) {
    const key = keyOf(args);
    const card = cardRow(key.area, key.subjectId);
    return {
      examples: examplesOf(key.area, [key.subjectId]).map(function (e) {
        return { id: e['예시ID'], text: e['예시글'], standard: e['성취기준'] };
      }),
      card: card ? card['내용'] : '', cardTime: card ? card['수정일시'] : ''
    };
  }

  /* ---------- 예시 저장 ---------- */

  function cleanText(value) {
    return String(value || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  }

  function guessNames(text) {
    const found = [];
    const rules = [
      new RegExp('(?<![가-힣])[' + FAMILY + '][가-힣]{1,3}(?=\\s?(?:학생|군|양)(?![가-힣]{2}))', 'g'),
      new RegExp('(?:^|[.]\\s*)([' + FAMILY + '][가-힣]{2})(?=(?:은|는|이|가|의)\\s)', 'g')
    ];
    rules.forEach(function (rule) {
      let m;
      while ((m = rule.exec(text))) {
        const word = m[1] || m[0];
        if (/함$/.test(word)) continue; /* "성실함이"처럼 문장 첫머리의 명사형은 이름이 아니다. */
        if (found.indexOf(word) < 0) found.push(word);
      }
    });
    return found;
  }

  /* 빈 줄로 나뉜 예시를 하나씩 가린다. hide는 교사가 직접 적은 가릴 낱말이다. */
  function prepare(args) {
    keyOf(args);
    const mask = App.Mask.prepare();
    if (!mask.hasSchool) throw new Error('「설정」에 가릴 학교명을 먼저 적어 주세요.');
    const hide = String(args.hide || '').split(/[,\n]/).map(cleanText).filter(Boolean)
      .sort(function (a, b) { return b.length - a.length; });
    if (hide.some(function (w) { return w.length < 2; })) throw new Error('더 가릴 낱말은 두 글자 이상으로 적어 주세요.');
    const decisions = args.decisions || {};
    const parts = String(args.text || '').replace(/\r/g, '').split(/\n\s*\n/).map(cleanText).filter(Boolean);
    if (!parts.length) throw new Error('예시를 붙여넣어 주세요.');
    if (parts.length > 20) throw new Error('한 번에 20개까지 넣을 수 있습니다.');
    if (parts.some(function (p) { return p.length > 3000; })) throw new Error('예시 하나는 3,000자까지 넣을 수 있습니다. 예시 사이에 빈 줄을 넣어 주세요.');
    return {
      mask: mask,
      items: parts.map(function (original, i) {
        const decide = function (word) { return decisions[i + '|' + word]; };
        const m = mask.text(hide.reduce(function (t, w) { return t.split(w).join('[학생]'); }, original), '', decide);
        guessNames(m.text).forEach(function (word) {
          if (m.suspects.some(function (s) { return s.word === word; })) return;
          const choice = decide(word) || '';
          m.suspects.push({ word: word, choice: choice });
          if (choice === 'mask') m.text = m.text.split(word).join('[학생]');
        });
        return { ref: String(i), original: original, text: m.text, suspects: m.suspects };
      })
    };
  }

  function preview(args) {
    return { items: prepare(args).items };
  }

  function add(args) {
    const key = keyOf(args);
    R.withLock(function () {
      const p = prepare(args);
      p.items.forEach(function (it) {
        const open = it.suspects.find(function (s) { return !s.choice; });
        if (open) throw new Error('"' + open.word + '"이 이름인지 먼저 골라 주세요.');
        if (p.mask.findName(it.text)) throw new Error('이름이나 학교명이 남아 있어 저장하지 않았습니다.');
      });
      const nextId = R.idMaker('문체예시', '예시ID', 'E');
      R.insert('문체예시', p.items.map(function (it) {
        return { '예시ID': nextId(), '영역': key.area, '과목ID': key.subjectId, '성취기준': cleanText(args.standard), '예시글': it.text };
      }));
    });
    return view(args);
  }

  function remove(args) {
    R.withLock(function () {
      const row = R.list('문체예시').find(function (e) { return e['예시ID'] === args.id; });
      if (!row) throw new Error('예시를 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
      R.remove('문체예시', [row]);
    });
    return view(args);
  }

  /* ---------- 문체 카드 ---------- */

  /* withLock 안에서 부른다. 앞의 카드는 지운 표시만 하고 새 줄로 남긴다. */
  function putCard(area, subjectId, value) {
    const text = String(value || '').normalize('NFC').replace(/\r/g, '').split('\n')
      .map(function (l) { return l.trim(); }).filter(Boolean).join('\n');
    if (text.length > 4000) throw new Error('문체 카드는 4,000자까지 쓸 수 있습니다.');
    if (App.Mask.prepare().findName(text)) throw new Error('문체 카드에 이름이나 학교명이 있습니다.');
    const old = cardRow(area, subjectId);
    if (old) R.remove('문체카드', [old]);
    if (text) R.insert('문체카드', [{ '영역': area, '과목ID': subjectId, '내용': text }]);
  }

  function saveCard(args) {
    const key = keyOf(args);
    R.withLock(function () { putCard(key.area, key.subjectId, args.card); });
    return view(args);
  }

  /* 베껴 쓰기 검사에 쓸 예시 글 */
  function textsOf(area, subjectId) {
    return examplesOf(area, subjectId ? [subjectId, ''] : ['']).map(function (e) { return e['예시글']; });
  }

  /* ---------- 문안 요청에 넣을 문체 자료 ---------- */

  function pieces(text) {
    const out = {};
    text.replace(/\[[^\]]*\]/g, ' ').split(/[^가-힣A-Za-z0-9]+/).forEach(function (w) {
      for (let i = 0; i + 2 <= w.length; i++) out[w.slice(i, i + 2)] = true;
    });
    return out;
  }

  /* 근거와 두 글자 조각이 많이 겹치는 예시부터 고른다. ids가 있으면 화면에서 확인한 그 예시만 쓴다. */
  function forWriting(area, subjectId, evidenceText, real, ids) {
    const keys = subjectId ? [subjectId, ''] : [''];
    const all = examplesOf(area, keys).filter(function (e) { return !real || !isTest(e); });
    const wanted = pieces(evidenceText);
    const score = function (e) {
      const own = Object.keys(pieces(e['예시글'] + ' ' + e['성취기준']));
      return own.filter(function (p) { return wanted[p]; }).length / Math.sqrt(own.length || 1) + (e['과목ID'] ? 0.5 : 0);
    };
    const chosen = ids
      ? all.filter(function (e) { return ids.indexOf(e['예시ID']) >= 0; })
      : all.map(function (e) { return { e: e, score: score(e) }; }).sort(function (a, b) { return b.score - a.score; })
        .slice(0, MAX_USED).map(function (x) { return x.e; });
    const card = keys.map(function (k) { return cardRow(area, k); }).find(Boolean);
    const fromTest = card && examplesOf(area, [card['과목ID']]).some(isTest);
    return {
      card: card && !(real && fromTest) ? card['내용'] : '',
      examples: chosen.slice(0, MAX_USED).map(function (e) { return { id: e['예시ID'], text: e['예시글'] }; })
    };
  }

  /* ---------- 시험용 ---------- */

  function addTest(items) {
    const nextId = R.idMaker('문체예시', '예시ID', 'TESTE');
    R.insert('문체예시', items.map(function (it) {
      return { '예시ID': nextId(), '영역': it[0], '과목ID': it[1], '예시글': it[2] };
    }));
  }

  /* 가상 예시로 만든 문체 카드가 실제 문안에 쓰이지 않게 함께 지운다. */
  function removeTest() {
    const test = R.list('문체예시').filter(isTest);
    R.remove('문체카드', R.list('문체카드').filter(function (c) {
      return test.some(function (e) { return e['영역'] === c['영역'] && e['과목ID'] === c['과목ID']; });
    }));
    R.remove('문체예시', test);
  }

  return {
    keyOf: keyOf, view: view, preview: preview, add: add, remove: remove, saveCard: saveCard, putCard: putCard,
    textsOf: textsOf, forWriting: forWriting, addTest: addTest, removeTest: removeTest
  };
})();
