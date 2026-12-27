/*
 * 기재규정(PRD 4.1). 한도와 금지 항목은 시트에서만 읽는다.
 * 교사가 원문과 대조해 승인한 줄만 실제 학생에게 쓴다.
 * 규정ID가 TEST로 시작하는 줄은 가상 학생 시험용이다.
 */
App.Rules = (function () {
  const AREAS = ['공통', '세특', '자율활동', '행특'];
  const TYPES = ['한도', '금지', '원칙'];
  const UNSURE = '기재요령 확인 필요';
  const R = App.Repo;

  /* PRD 2장의 2026학년도 값. 승인 전에는 쓰이지 않는다. */
  const LIMITS = [
    ['세특', '한도', '과목별 최대 분량', '500', '1500'],
    ['자율활동', '한도', '학년 단위 최대 분량', '500', '1500'],
    ['행특', '한도', '최대 분량', '300', '900']
  ];
  const TEST_SCORES = ['공통', '금지', '공인어학시험: 토익, 토플, 텝스, TOEIC, TOEFL, TEPS', '', ''];
  const DEFAULTS = {
    '2026': LIMITS.concat([
      TEST_SCORES,
      ['공통', '금지', '구체적인 기관명, 재학 학교를 알 수 있는 내용', '', ''],
      ['공통', '원칙', '학생이 써서 낸 서술형 문장을 그대로 옮기지 않는다', '', ''],
      ['행특', '원칙', '부정적 행동특성은 누가 기록을 바탕으로 적는다', '', ''],
      ['공통', '금지', UNSURE + ' - 금지 항목 전체 목록(원문을 보고 항목마다 한 줄씩 추가)', '', ''],
      ['공통', '원칙', UNSURE + ' - 자격증 명칭과 취득 사실을 항목별로 적을 수 있는지', '', ''],
      ['세특', '원칙', UNSURE + ' - 전문교과와 NCS 실무과목의 세특 입력 방식', '', ''],
      ['세특', '원칙', UNSURE + ' - 1·2학기를 합쳐 500자로 계산하는 과목의 범위', '', ''],
      ['자율활동', '원칙', UNSURE + ' - 활동 날짜 표기 방식', '', '']
    ])
  };

  const isTest = function (r) { return r['규정ID'].indexOf('TEST') === 0; };

  function rowsOf(year) {
    return R.list('기재규정').filter(function (r) { return r['학년도'] === year; });
  }

  function toRecord(year, id, s) {
    return { '규정ID': id, '학년도': year, '영역': s[0], '종류': s[1], '내용': s[2], '최대글자': s[3], '최대바이트': s[4], '근거쪽': s[5] || '' };
  }

  /* ---------- 문안 작성에 쓸 규정 ---------- */

  function forArea(year, area) {
    const rows = rowsOf(year).filter(function (r) { return r['영역'] === area || r['영역'] === '공통'; });
    const real = rows.filter(function (r) { return !isTest(r); });
    const waiting = real.filter(function (r) { return !r['승인일시']; }).length;
    const pick = function (use, test) {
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
    return (waiting ? null : pick(real, false)) || pick(rows.filter(isTest), true);
  }

  function addTest(year) {
    if (rowsOf(year).some(isTest)) return;
    const nextId = R.idMaker('기재규정', '규정ID', 'TESTR');
    R.insert('기재규정', LIMITS.concat([TEST_SCORES]).map(function (s) {
      return toRecord(year, nextId(), s.concat(['시험용']));
    }));
  }

  /* ---------- 확인하고 승인하기 ---------- */

  function view(args) {
    const year = String(args.year);
    const real = rowsOf(year).filter(function (r) { return !isTest(r); });
    return {
      doc: App.RuleDoc.info(year), areas: AREAS, types: TYPES, hasDefaults: !!DEFAULTS[year],
      rows: real.map(function (r) {
        return {
          id: r['규정ID'], area: r['영역'], type: r['종류'], text: r['내용'], maxChars: r['최대글자'],
          maxBytes: r['최대바이트'], page: basis(r['근거쪽']).page, quote: basis(r['근거쪽']).quote, approved: r['승인일시'], unsure: r['내용'].indexOf(UNSURE) >= 0
        };
      }).sort(function (a, b) {
        return AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || TYPES.indexOf(a.type) - TYPES.indexOf(b.type);
      }),
      status: AREAS.slice(1).map(function (area) {
        const rules = forArea(year, area);
        return {
          area: area, ready: !!rules && !rules.testOnly,
          waiting: real.filter(function (r) { return !r['승인일시'] && (r['영역'] === area || r['영역'] === '공통'); }).length
        };
      })
    };
  }

  /* 근거쪽 칸에는 「PDF 112쪽 | 원문에서 옮긴 문장」처럼 쪽과 인용을 함께 둔다. */
  function basis(cell) {
    const at = cell.indexOf(' | ');
    return at < 0 ? { page: cell, quote: '' } : { page: cell.slice(0, at), quote: cell.slice(at + 3) };
  }

  /* 쪽을 그대로 두면 인용도 남기고, 쪽을 바꾸면 인용은 뺀다. */
  function basisCell(old, page) {
    const text = String(page || '').replace(/\|/g, '/').trim();
    return basis(old).quote && basis(old).page === text ? old : text;
  }

  function find(args) {
    const row = rowsOf(String(args.year)).find(function (r) { return r['규정ID'] === args.id && !isTest(r); });
    if (!row) throw new Error('규정을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');
    return row;
  }

  function change(work) {
    return function (args) {
      R.withLock(function () { work(args, String(args.year)); });
      return view(args);
    };
  }

  const addDefaults = change(function (args, year) {
    if (!DEFAULTS[year]) throw new Error(year + '학년도의 초기값이 없습니다. 기재요령을 보고 직접 추가해 주세요.');
    if (rowsOf(year).some(function (r) { return !isTest(r); })) throw new Error('이미 규정이 있습니다.');
    const nextId = R.idMaker('기재규정', '규정ID', 'R');
    R.insert('기재규정', DEFAULTS[year].map(function (s) { return toRecord(year, nextId(), s); }));
  });

  /* 승인한 줄을 고치면 승인이 풀린다. */
  const save = change(function (args, year) {
    if (App.years().indexOf(year) < 0) throw new Error('등록되지 않은 학년도입니다.');
    const text = String(args.text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    const limit = args.type === '한도';
    if (AREAS.indexOf(args.area) < 0 || TYPES.indexOf(args.type) < 0) throw new Error('영역과 종류를 골라 주세요.');
    if (!text || text.length > 1000) throw new Error('내용을 1~1,000자로 적어 주세요.');
    const number = function (v) { return /^[1-9]\d{0,4}$/.test(String(v)); };
    if (limit && args.area === '공통') throw new Error('한도는 세특, 자율활동, 행특 중 하나에 적어 주세요.');
    if (limit && !(number(args.maxChars) && number(args.maxBytes))) throw new Error('최대 글자와 최대 바이트를 숫자로 적어 주세요.');
    const same = limit && rowsOf(year).some(function (r) {
      return !isTest(r) && r['규정ID'] !== args.id && r['종류'] === '한도' && r['영역'] === args.area;
    });
    if (same) throw new Error(args.area + '의 한도가 이미 있습니다. 있는 줄을 고쳐 주세요.');
    const values = toRecord(year, args.id, [args.area, args.type, text, limit ? args.maxChars : '', limit ? args.maxBytes : '', basisCell(args.id ? find(args)['근거쪽'] : '', args.page)]);
    values['승인일시'] = '';
    if (args.id) { R.update('기재규정', [{ i: find(args)._i, values: values }]); return; }
    values['규정ID'] = R.idMaker('기재규정', '규정ID', 'R')();
    R.insert('기재규정', [values]);
  });

  const approve = change(function (args) {
    const row = find(args);
    const page = String(args.page || '').trim();
    if (row['내용'].indexOf(UNSURE) >= 0) throw new Error('「고치기」로 원문의 내용을 적고 "' + UNSURE + '" 표시를 지운 뒤 승인해 주세요.');
    if (!page || page.length > 40) throw new Error('기재요령의 근거 쪽을 적어 주세요.');
    R.update('기재규정', [{ i: row._i, values: { '근거쪽': basisCell(row['근거쪽'], page), '승인일시': R.now() } }]);
  });

  const unapprove = change(function (args) {
    R.update('기재규정', [{ i: find(args)._i, values: { '승인일시': '' } }]);
  });

  const remove = change(function (args) { R.remove('기재규정', [find(args)]); });

  /*
   * 클로드가 기재요령에서 찾은 규정을 승인 전 상태로 넣는다. withLock 안에서 부른다.
   * 인용한 문장이 원문에 없으면 넣지 않는다. 이미 있는 한도는 바꾸지 않고 다른 점만 알린다.
   */
  function addFound(year, results, known) {
    const Doc = App.RuleDoc;
    const text = {};
    Object.keys(known).forEach(function (p) { text[p] = Doc.squash(known[p]); });
    const rows = rowsOf(year).filter(function (r) { return !isTest(r); });
    const nextId = R.idMaker('기재규정', '규정ID', 'R');
    const added = [];
    const changed = [];
    const report = results.map(function (x) {
      const s = x && typeof x === 'object' ? x : {};
      const body = String(s.text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
      const line = { name: (body ? String(s.area) + ' ' + String(s.type) + ' - ' : '') + (body || '빈 항목'), state: '넣지 않음', notes: [] };
      const no = function (why) { line.notes.push(why); return line; };
      const limit = s.type === '한도';
      if (AREAS.indexOf(s.area) < 0 || TYPES.indexOf(s.type) < 0 || !body || body.length > 1000 || (limit && s.area === '공통')) return no('형식이 올바르지 않습니다.');
      const quote = String(s.quote || '').normalize('NFC').replace(/\s+/g, ' ').replace(/\|/g, '/').trim().slice(0, 300);
      const key = Doc.squash(quote);
      const has = function (p) { return key.length >= 8 && !!text[p] && text[p].indexOf(key) >= 0; };
      const page = has(String(s.page)) ? String(s.page) : Object.keys(text).find(has);
      if (!page) return no('인용한 문장이 기재요령 원문에 없습니다. 필요하면 원문을 보고 직접 추가해 주세요.');
      const where = 'PDF ' + page + '쪽 | ' + quote;
      const number = function (v) { return Number(String(v === undefined || v === null ? '' : v).replace(/,/g, '')) || 0; };
      const chars = number(s.maxChars);
      const bytes = number(s.maxBytes) || chars * 3;
      if (limit && !(chars > 0 && chars < 100000 && chars % 1 === 0 && bytes < 100000 && bytes % 1 === 0)) return no('한도의 글자 수를 읽지 못했습니다.');
      const same = rows.concat(added).find(function (r) {
        return r['영역'] === s.area && r['종류'] === s.type && (limit || Doc.squash(r['내용']) === Doc.squash(body));
      });
      if (same) {
        if (limit && (Number(same['최대글자']) !== chars || Number(same['최대바이트']) !== bytes)) {
          line.state = '확인 필요';
          return no('원문에서 찾은 값은 ' + chars + '자, ' + bytes + '바이트(PDF ' + page + '쪽)인데 지금 줄은 ' + same['최대글자'] + '자, ' + same['최대바이트'] + '바이트입니다. 원문을 보고 맞는 값으로 고쳐 주세요.');
        }
        line.state = '이미 있음';
        if (same._i !== undefined && !same['승인일시'] && !same['근거쪽']) {
          same['근거쪽'] = where;
          changed.push({ i: same._i, values: { '근거쪽': where } });
          line.notes.push('원문의 쪽과 문장을 붙였습니다.');
        }
        return line;
      }
      added.push(toRecord(year, nextId(), [s.area, s.type, body, limit ? String(chars) : '', limit ? String(bytes) : '', where]));
      line.state = '추가함';
      if (limit && !number(s.maxBytes)) line.notes.push('바이트는 한글 1자 3바이트로 계산했습니다.');
      return line;
    });
    R.update('기재규정', changed);
    R.insert('기재규정', added);
    return { saved: added.length + changed.length, report: report };
  }

  return {
    addFound: addFound, forArea: forArea, addTest: addTest,
    view: view, addDefaults: addDefaults, save: save, approve: approve, unapprove: unapprove, remove: remove
  };
})();
